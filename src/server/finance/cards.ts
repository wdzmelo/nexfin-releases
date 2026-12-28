import { addMonthsClamped, firstDayOfMonth, lastDayOfMonth, todayISO } from "@/lib/dates";
import { DomainError, ctxCond, dec, fromDec, resolveCompany, type Q, type RealContext, type ViewContext } from "./common";
import type { Cents } from "@/lib/money";

/** Dia `day` do mês de `monthStart`, limitado ao último dia (ex.: dia 31 em fevereiro). */
function dayOfMonth(monthStart: string, day: number): string {
  const last = Number(lastDayOfMonth(monthStart).slice(8));
  return `${monthStart.slice(0, 8)}${String(Math.min(day, last)).padStart(2, "0")}`;
}

export type InvoiceDates = { referenceMonth: string; closingDate: string; dueDate: string };

/**
 * Em qual fatura cai uma compra.
 * Regra: compra até o dia do fechamento (inclusive) entra na fatura que fecha neste mês;
 * depois disso, na do mês seguinte. O mês de referência é o mês do fechamento.
 * O vencimento é no mesmo mês do fechamento se o dia de vencimento for maior que o de fechamento;
 * caso contrário, no mês seguinte.
 */
export function invoiceDatesFor(closingDay: number, dueDay: number, purchaseDate: string): InvoiceDates {
  let ref = firstDayOfMonth(purchaseDate);
  if (purchaseDate > dayOfMonth(ref, closingDay)) ref = addMonthsClamped(ref, 1);
  const closingDate = dayOfMonth(ref, closingDay);
  const dueMonth = dueDay > closingDay ? ref : addMonthsClamped(ref, 1);
  return { referenceMonth: ref, closingDate, dueDate: dayOfMonth(dueMonth, dueDay) };
}

export type CardRow = {
  id: string;
  name: string;
  brand: string | null;
  context: RealContext;
  companyName: string | null;
  limit: Cents;
  committed: Cents;
  available: Cents;
  closingDay: number;
  dueDay: number;
  defaultPaymentAccountId: string | null;
  archived: boolean;
};

export async function listCards(q: Q, ws: string, ctx: ViewContext, includeArchived = false): Promise<CardRow[]> {
  const r = await q.query<Record<string, string | number | boolean | null>>(
    `select c.id, c.name, c.brand, c.context, co.name as company_name, l.credit_limit::text as lim, l.committed::text as committed,
            l.available::text as available, c.closing_day, c.due_day, c.default_payment_account_id, (c.archived_at is not null) as archived
       from credit_cards c join v_card_limits l on l.card_id = c.id left join companies co on co.id = c.company_id
      where c.workspace_id=$1 ${includeArchived ? "" : "and c.archived_at is null"} ${ctxCond(ctx, "c")} order by c.archived_at is not null, lower(c.name)`,
    [ws],
  );
  return r.rows.map((x) => ({
    id: x.id as string,
    name: x.name as string,
    brand: x.brand as string | null,
    context: x.context as RealContext,
    companyName: x.company_name as string | null,
    limit: fromDec(x.lim as string),
    committed: fromDec(x.committed as string),
    available: fromDec(x.available as string),
    closingDay: Number(x.closing_day),
    dueDay: Number(x.due_day),
    defaultPaymentAccountId: x.default_payment_account_id as string | null,
    archived: Boolean(x.archived),
  }));
}

export type CardInput = {
  name: string;
  brand?: string | null;
  context: RealContext;
  companyId?: string | null;
  limit: Cents;
  closingDay: number;
  dueDay: number;
  defaultPaymentAccountId?: string | null;
};

export async function createCard(q: Q, ws: string, input: CardInput): Promise<string> {
  const companyId = await resolveCompany(q, ws, input.context, input.companyId);
  const r = await q.query<{ id: string }>(
    `insert into credit_cards (workspace_id, context, company_id, name, brand, credit_limit, closing_day, due_day, default_payment_account_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [ws, input.context, companyId, input.name, input.brand || null, dec(input.limit), input.closingDay, input.dueDay, input.defaultPaymentAccountId || null],
  );
  return r.rows[0].id;
}

export async function updateCard(q: Q, ws: string, id: string, input: Pick<CardInput, "name" | "brand" | "limit" | "defaultPaymentAccountId"> & { closingDay?: number; dueDay?: number }): Promise<void> {
  const cur = await q.query<{ closing_day: number; due_day: number }>("select closing_day, due_day from credit_cards where workspace_id=$1 and id=$2", [ws, id]);
  if (cur.rows.length === 0) throw new DomainError("Cartão não encontrado.");
  const closingDay = input.closingDay ?? cur.rows[0].closing_day;
  const dueDay = input.dueDay ?? cur.rows[0].due_day;
  await q.query(
    "update credit_cards set name=$3, brand=$4, credit_limit=$5, default_payment_account_id=$6, closing_day=$7, due_day=$8 where workspace_id=$1 and id=$2",
    [ws, id, input.name, input.brand || null, dec(input.limit), input.defaultPaymentAccountId || null, closingDay, dueDay],
  );
  if (closingDay !== cur.rows[0].closing_day || dueDay !== cur.rows[0].due_day) {
    // Faturas ainda não pagas passam a usar as novas datas (mês de referência e compras já lançadas ficam como estão);
    // faturas pagas não mudam. Compras novas seguem a nova regra.
    const open = await q.query<{ id: string; reference_month: string }>("select id, reference_month::text from invoices where workspace_id=$1 and card_id=$2 and status <> 'paid'", [ws, id]);
    for (const inv of open.rows) {
      const d = invoiceDatesFor(closingDay, dueDay, inv.reference_month);
      await q.query("update invoices set closing_date=$3, due_date=$4 where workspace_id=$1 and id=$2", [ws, inv.id, d.closingDate, d.dueDate]);
    }
  }
}

/** Exclui só cartão sem compras nem pagamentos de fatura; senão a orientação é arquivar. */
export async function deleteCard(q: Q, ws: string, id: string): Promise<void> {
  const purchases = await q.query<{ n: string }>("select count(*)::text as n from transactions where workspace_id=$1 and card_id=$2", [ws, id]);
  const paid = await q.query<{ n: string }>("select count(*)::text as n from payments p join invoices i on i.id=p.invoice_id where p.workspace_id=$1 and i.card_id=$2", [ws, id]);
  const np = Number(purchases.rows[0].n), nf = Number(paid.rows[0].n);
  if (np > 0 || nf > 0) {
    const why = [np > 0 ? `${np} compra(s) lançada(s)` : "", nf > 0 ? `${nf} pagamento(s) de fatura` : ""].filter(Boolean).join(" e ");
    throw new DomainError(`Não dá para excluir: o cartão tem ${why}. Arquive-o para manter o histórico, ou exclua essas compras antes.`);
  }
  const r = await q.query("delete from credit_cards where workspace_id=$1 and id=$2", [ws, id]);
  if (r.affectedRows === 0) throw new DomainError("Cartão não encontrado.");
}

export async function setCardArchived(q: Q, ws: string, id: string, archived: boolean): Promise<void> {
  await q.query("update credit_cards set archived_at = case when $3 then now() else null end where workspace_id=$1 and id=$2", [ws, id, archived]);
}

/** Obtém (ou cria) a fatura em que a compra deve cair; faturas já pagas empurram a compra para a seguinte. */
export async function ensureInvoice(
  q: Q,
  ws: string,
  card: { id: string; closingDay: number; dueDay: number },
  purchaseDate: string,
): Promise<{ id: string; dueDate: string }> {
  let date = purchaseDate;
  for (let guard = 0; guard < 24; guard++) {
    const d = invoiceDatesFor(card.closingDay, card.dueDay, date);
    await q.query(
      `insert into invoices (workspace_id, card_id, reference_month, closing_date, due_date) values ($1,$2,$3,$4,$5)
       on conflict (card_id, reference_month) do nothing`,
      [ws, card.id, d.referenceMonth, d.closingDate, d.dueDate],
    );
    const inv = await q.query<{ id: string; status: string; due_date: string }>(
      "select id, status, due_date from invoices where card_id=$1 and reference_month=$2",
      [card.id, d.referenceMonth],
    );
    if (inv.rows[0].status !== "paid") return { id: inv.rows[0].id, dueDate: inv.rows[0].due_date };
    date = addMonthsClamped(d.referenceMonth, 1);
  }
  throw new DomainError("Não foi possível definir a fatura da compra.");
}

export type InvoiceRow = {
  id: string;
  cardId: string;
  referenceMonth: string;
  closingDate: string;
  dueDate: string;
  /** upcoming = ciclo ainda não começou (a fatura ainda não foi gerada). */
  status: "upcoming" | "open" | "closed" | "paid";
  total: Cents;
  paid: Cents;
  open: Cents;
};

export async function listInvoices(q: Q, ws: string, cardId: string): Promise<InvoiceRow[]> {
  const r = await q.query<Record<string, string>>(
    `select invoice_id, card_id, reference_month, closing_date, due_date,
            case when status = 'paid' then 'paid' when br_today() > closing_date then 'closed' else 'open' end as status,
            total_amount::text, paid_amount::text, open_amount::text
       from v_invoice_totals where workspace_id=$1 and card_id=$2 order by reference_month desc`,
    [ws, cardId],
  );
  return r.rows.map((x) => ({
    id: x.invoice_id,
    cardId: x.card_id,
    referenceMonth: x.reference_month,
    closingDate: x.closing_date,
    dueDate: x.due_date,
    status: (x.status === "open" && todayISO() <= addMonthsClamped(x.closing_date, -1) ? "upcoming" : x.status) as InvoiceRow["status"],
    total: fromDec(x.total_amount),
    paid: fromDec(x.paid_amount),
    open: fromDec(x.open_amount),
  }));
}

export type InvoicePurchase = { id: string; description: string; amount: Cents; competenceDate: string; installment: string | null; categoryName: string | null; canceled: boolean };

export async function listInvoicePurchases(q: Q, ws: string, invoiceId: string): Promise<InvoicePurchase[]> {
  const r = await q.query<Record<string, string | number | null>>(
    `select t.id, t.description, t.amount::text, t.competence_date, t.installment_number, p.installments, c.name as category_name, (t.canceled_at is not null) as canceled
       from transactions t left join categories c on c.id=t.category_id left join installment_plans p on p.id=t.installment_plan_id
      where t.workspace_id=$1 and t.invoice_id=$2 order by t.competence_date, t.created_at`,
    [ws, invoiceId],
  );
  return r.rows.map((x) => ({
    id: x.id as string,
    description: x.description as string,
    amount: fromDec(x.amount as string),
    competenceDate: x.competence_date as string,
    installment: x.installment_number ? `${x.installment_number}/${x.installments}` : null,
    categoryName: x.category_name as string | null,
    canceled: Boolean(x.canceled),
  }));
}

/** Atualiza o status gravado da fatura: "paid" quando quitada, "open" caso contrário. */
export async function syncInvoiceStatus(q: Q, invoiceId: string): Promise<void> {
  await q.query(
    `update invoices i set status = case when t.total_amount > 0 and t.paid_amount >= t.total_amount then 'paid'::invoice_status else 'open'::invoice_status end
       from v_invoice_totals t where t.invoice_id = i.id and i.id = $1`,
    [invoiceId],
  );
}
