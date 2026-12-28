import { DomainError, ctxCond, dec, fromDec, resolveCompany, type Q, type RealContext, type ViewContext } from "./common";
import type { Cents } from "@/lib/money";

export type AccountType = "checking" | "savings" | "cash" | "investment" | "digital_wallet" | "other";
export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: "Conta corrente",
  savings: "Poupança",
  cash: "Dinheiro",
  investment: "Conta de investimento",
  digital_wallet: "Carteira digital",
  other: "Outra",
};

export type AccountRow = {
  id: string;
  name: string;
  type: AccountType;
  context: RealContext;
  companyId: string | null;
  companyName: string | null;
  agency: string | null;
  accountNumber: string | null;
  openingBalance: Cents;
  currentBalance: Cents;
  archived: boolean;
};

export async function listAccounts(q: Q, ws: string, ctx: ViewContext, opts: { includeArchived?: boolean } = {}): Promise<AccountRow[]> {
  const r = await q.query<Record<string, string | null>>(
    `select a.id, a.name, a.type, a.context, a.company_id, c.name as company_name, a.agency, a.account_number,
            b.opening_balance::text as opening_balance, b.current_balance::text as current_balance,
            (a.archived_at is not null) as archived
       from accounts a
       join v_account_balances b on b.account_id = a.id
       left join companies c on c.id = a.company_id
      where a.workspace_id = $1 ${opts.includeArchived ? "" : "and a.archived_at is null"} ${ctxCond(ctx, "a")}
      order by a.archived_at is not null, a.context, lower(a.name)`,
    [ws],
  );
  return r.rows.map((x) => ({
    id: x.id as string,
    name: x.name as string,
    type: x.type as AccountType,
    context: x.context as RealContext,
    companyId: x.company_id,
    companyName: x.company_name,
    agency: x.agency,
    accountNumber: x.account_number,
    openingBalance: fromDec(x.opening_balance),
    currentBalance: fromDec(x.current_balance),
    archived: Boolean(x.archived),
  }));
}

export type AccountInput = {
  name: string;
  type: AccountType;
  context: RealContext;
  companyId?: string | null;
  agency?: string | null;
  accountNumber?: string | null;
  openingBalance: Cents;
  openedOn?: string | null;
};

export async function createAccount(q: Q, ws: string, input: AccountInput): Promise<string> {
  const companyId = await resolveCompany(q, ws, input.context, input.companyId);
  const dup = await q.query(
    "select 1 from accounts where workspace_id = $1 and lower(name) = lower($2) and archived_at is null and context = $3",
    [ws, input.name, input.context],
  );
  if (dup.rows.length) throw new DomainError("Já existe uma conta com esse nome.");
  const r = await q.query<{ id: string }>(
    `insert into accounts (workspace_id, context, company_id, name, type, agency, account_number, opening_balance, opened_on)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [ws, input.context, companyId, input.name, input.type, input.agency || null, input.accountNumber || null, dec(input.openingBalance), input.openedOn || null],
  );
  return r.rows[0].id;
}

/** O ambiente da conta não muda depois de criada (os lançamentos dependem dele). */
export async function updateAccount(q: Q, ws: string, id: string, input: Omit<AccountInput, "context" | "companyId">): Promise<void> {
  const r = await q.query(
    `update accounts set name=$3, type=$4, agency=$5, account_number=$6, opening_balance=$7, opened_on=$8
      where workspace_id=$1 and id=$2`,
    [ws, id, input.name, input.type, input.agency || null, input.accountNumber || null, dec(input.openingBalance), input.openedOn || null],
  );
  if (r.affectedRows === 0) throw new DomainError("Conta não encontrada.");
}

export async function setAccountArchived(q: Q, ws: string, id: string, archived: boolean): Promise<void> {
  await q.query("update accounts set archived_at = case when $3 then now() else null end where workspace_id=$1 and id=$2", [ws, id, archived]);
}

export type AccountLinks = { cards: string[] };

/** O que prende a conta além das movimentações: cartões que a usam para pagar a fatura. */
export async function accountLinks(q: Q, ws: string, accountIds: string[]): Promise<Map<string, AccountLinks>> {
  const out = new Map<string, AccountLinks>();
  if (accountIds.length === 0) return out;
  const c = await q.query<{ account_id: string; name: string }>(
    "select default_payment_account_id as account_id, name from credit_cards where workspace_id=$1 and default_payment_account_id = any($2::uuid[])",
    [ws, accountIds],
  );
  for (const r of c.rows) { let l = out.get(r.account_id); if (!l) { l = { cards: [] }; out.set(r.account_id, l); } l.cards.push(r.name); }
  return out;
}

/** Exclui só contas sem nenhum vínculo; senão explica o que prende a conta e sugere arquivar. */
export async function deleteAccount(q: Q, ws: string, id: string): Promise<void> {
  const moved = await q.query(
    `select 1 from transactions where account_id=$2 and workspace_id=$1
     union all select 1 from payments where account_id=$2 and workspace_id=$1
     union all select 1 from transfers where workspace_id=$1 and (from_account_id=$2 or to_account_id=$2)
     union all select 1 from investment_movements where workspace_id=$1 and account_id=$2 limit 1`,
    [ws, id],
  );
  const links = (await accountLinks(q, ws, [id])).get(id);
  const reasons: string[] = [];
  if (moved.rows.length) reasons.push("tem lançamentos, pagamentos de fatura, transferências ou aportes registrados");
  if (links?.cards.length) reasons.push(`é a conta de pagamento de: ${links.cards.join(", ")}`);
  if (reasons.length) throw new DomainError(`Não dá para excluir: a conta ${reasons.join("; ")}. Arquive-a, ou exclua/mude esses itens antes.`);
  await q.query("delete from accounts where workspace_id=$1 and id=$2", [ws, id]);
}

export type MovementKind = "income" | "expense" | "invoice" | "transfer_in" | "transfer_out";
export type AccountMovement = { date: string; kind: MovementKind; description: string; amount: Cents };

/** Últimas movimentações de cada conta (lançamentos, pagamentos de fatura e transferências), da mais recente para a mais antiga. */
export async function accountMovements(q: Q, ws: string, accountIds: string[], limit = 30): Promise<Map<string, AccountMovement[]>> {
  const out = new Map<string, AccountMovement[]>();
  if (accountIds.length === 0) return out;
  const r = await q.query<{ account_id: string; date: string; kind: MovementKind; description: string; amount: string }>(
    `select * from (
       select t.account_id, t.paid_on::text as date, t.kind::text as kind, t.description, t.amount::text as amount, t.created_at as ord
         from transactions t
        where t.workspace_id=$1 and t.card_id is null and t.canceled_at is null and t.paid_on is not null and t.account_id = any($2::uuid[])
       union all
       select p.account_id, p.paid_on::text, 'invoice', 'Pagamento de fatura de cartão', p.amount::text, p.created_at
         from payments p
        where p.workspace_id=$1 and p.invoice_id is not null and p.account_id = any($2::uuid[])
       union all
       select tr.to_account_id, tr.transferred_on::text, 'transfer_in', coalesce(nullif(tr.description,''), 'Transferência recebida'), tr.amount::text, tr.created_at
         from transfers tr where tr.workspace_id=$1 and tr.to_account_id = any($2::uuid[])
       union all
       select tr.from_account_id, tr.transferred_on::text, 'transfer_out', coalesce(nullif(tr.description,''), 'Transferência enviada'), tr.amount::text, tr.created_at
         from transfers tr where tr.workspace_id=$1 and tr.from_account_id = any($2::uuid[])
       union all
       select m.account_id, m.occurred_on::text, case when m.kind = 'withdrawal' then 'transfer_in' else 'transfer_out' end,
              case when m.kind = 'withdrawal' then 'Resgate de ' else 'Aporte em ' end || ia.name, m.amount::text, m.created_at
         from investment_movements m join assets ia on ia.id = m.asset_id
        where m.workspace_id=$1 and m.account_id = any($2::uuid[])
     ) m order by date desc, ord desc`,
    [ws, accountIds],
  );
  for (const row of r.rows) {
    const list = out.get(row.account_id) ?? [];
    if (list.length < limit) list.push({ date: row.date, kind: row.kind, description: row.description, amount: fromDec(row.amount) });
    out.set(row.account_id, list);
  }
  return out;
}
