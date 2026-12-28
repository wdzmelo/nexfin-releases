import { isValidISODate, todayISO } from "@/lib/dates";
import type { Cents } from "@/lib/money";
import { DomainError, ctxCond, dec, fromDec, resolveCompany, type Q, type RealContext, type ViewContext } from "./common";

export type AssetClass = "fixed_income" | "variable_income" | "fund" | "crypto" | "real_estate" | "vehicle" | "other";
export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  fixed_income: "Renda fixa",
  variable_income: "Renda variável",
  fund: "Fundos",
  crypto: "Criptoativos",
  real_estate: "Imóvel",
  vehicle: "Veículo",
  other: "Outro bem",
};
export const INVESTMENT_CLASSES: AssetClass[] = ["fixed_income", "variable_income", "fund", "crypto"];

export type AssetRow = {
  id: string;
  name: string;
  class: AssetClass;
  context: RealContext;
  companyName: string | null;
  acquiredOn: string | null;
  netContributed: Cents;
  reportedYield: Cents;
  currentValue: Cents;
  valuedOn: string | null;
  hasValuation: boolean;
  /** valor atual − líquido aportado: só calculado quando há dados informados. */
  result: Cents;
  notes: string | null;
};

export async function listAssets(q: Q, ws: string, ctx: ViewContext, kind: "investments" | "goods" | "all" = "all"): Promise<AssetRow[]> {
  const classes = kind === "investments" ? INVESTMENT_CLASSES : kind === "goods" ? (["real_estate", "vehicle", "other"] as AssetClass[]) : null;
  const params: unknown[] = [ws];
  let filter = "";
  if (classes) { params.push(classes); filter = ` and a.class::text = any($${params.length}::text[])`; }
  const r = await q.query<Record<string, string | null>>(
    `select a.id, a.name, a.class::text as class, a.context::text as context, co.name as company_name, a.acquired_on, a.notes,
            coalesce((select sum(case m.kind when 'contribution' then m.amount when 'withdrawal' then -m.amount else 0 end) from investment_movements m where m.asset_id=a.id),0)::text as net,
            coalesce((select sum(m.amount) from investment_movements m where m.asset_id=a.id and m.kind='yield'),0)::text as yield,
            (select v.value from asset_valuations v where v.asset_id=a.id order by v.valued_on desc limit 1)::text as val,
            (select v.valued_on from asset_valuations v where v.asset_id=a.id order by v.valued_on desc limit 1) as val_on
       from assets a left join companies co on co.id=a.company_id
      where a.workspace_id=$1 and a.archived_at is null ${filter} ${ctxCond(ctx, "a")} order by lower(a.name)`,
    params,
  );
  return r.rows.map((x) => {
    const net = fromDec(x.net), yld = fromDec(x.yield);
    const hasValuation = x.val != null;
    const current = hasValuation ? fromDec(x.val) : net + yld;
    return {
      id: x.id as string, name: x.name as string, class: x.class as AssetClass, context: x.context as RealContext, companyName: x.company_name,
      acquiredOn: x.acquired_on, netContributed: net, reportedYield: yld, currentValue: current, valuedOn: x.val_on, hasValuation, result: current - net, notes: x.notes,
    };
  });
}

export async function createAsset(q: Q, ws: string, input: { name: string; class: AssetClass; context: RealContext; companyId?: string | null; acquiredOn?: string | null; notes?: string | null; initialValue?: Cents | null }): Promise<string> {
  const companyId = await resolveCompany(q, ws, input.context, input.companyId);
  const r = await q.query<{ id: string }>(
    "insert into assets (workspace_id, context, company_id, class, name, acquired_on, notes) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [ws, input.context, companyId, input.class, input.name, input.acquiredOn || null, input.notes || null],
  );
  if (input.initialValue != null && input.initialValue > 0) {
    await q.query("insert into asset_valuations (workspace_id, asset_id, valued_on, value) values ($1,$2,$3,$4)", [ws, r.rows[0].id, input.acquiredOn || todayISO(), dec(input.initialValue)]);
  }
  return r.rows[0].id;
}

export async function updateAsset(q: Q, ws: string, id: string, input: { name: string; class: AssetClass; acquiredOn?: string | null; notes?: string | null }): Promise<void> {
  const r = await q.query("update assets set name=$3, class=$4, acquired_on=$5, notes=$6 where workspace_id=$1 and id=$2", [ws, id, input.name, input.class, input.acquiredOn || null, input.notes || null]);
  if (r.affectedRows === 0) throw new DomainError("Investimento não encontrado.");
}

/** Exclui o ativo de vez, com avaliações e movimentos (cascata). */
export async function deleteAsset(q: Q, ws: string, id: string): Promise<void> {
  const r = await q.query("delete from assets where workspace_id=$1 and id=$2", [ws, id]);
  if (r.affectedRows === 0) throw new DomainError("Investimento não encontrado.");
}

export async function archiveAsset(q: Q, ws: string, id: string): Promise<void> {
  await q.query("update assets set archived_at = now() where workspace_id=$1 and id=$2", [ws, id]);
}

export async function addValuation(q: Q, ws: string, assetId: string, date: string, value: Cents): Promise<void> {
  if (!isValidISODate(date)) throw new DomainError("Data inválida.");
  if (value < 0) throw new DomainError("O valor não pode ser negativo.");
  const ok = await q.query("select 1 from assets where workspace_id=$1 and id=$2", [ws, assetId]);
  if (!ok.rows.length) throw new DomainError("Ativo não encontrado.");
  await q.query(
    `insert into asset_valuations (workspace_id, asset_id, valued_on, value) values ($1,$2,$3,$4)
     on conflict (asset_id, valued_on) do update set value = excluded.value`,
    [ws, assetId, date, dec(value)],
  );
}

export type MovementKind = "contribution" | "withdrawal" | "yield";
export async function addMovement(q: Q, ws: string, assetId: string, input: { kind: MovementKind; amount: Cents; date: string; notes?: string | null }): Promise<void> {
  if (!isValidISODate(input.date)) throw new DomainError("Data inválida.");
  if (input.amount <= 0) throw new DomainError("O valor deve ser maior que zero.");
  const ok = await q.query("select 1 from assets where workspace_id=$1 and id=$2", [ws, assetId]);
  if (!ok.rows.length) throw new DomainError("Ativo não encontrado.");
  await q.query("insert into investment_movements (workspace_id, asset_id, kind, amount, occurred_on, notes) values ($1,$2,$3,$4,$5,$6)", [ws, assetId, input.kind, dec(input.amount), input.date, input.notes || null]);
}

export type MovementRow = { id: string; kind: MovementKind; amount: Cents; date: string; notes: string | null };
export async function listMovements(q: Q, ws: string, assetId: string): Promise<MovementRow[]> {
  const r = await q.query<Record<string, string | null>>("select id, kind::text as kind, amount::text, occurred_on, notes from investment_movements where workspace_id=$1 and asset_id=$2 order by occurred_on desc, created_at desc", [ws, assetId]);
  return r.rows.map((x) => ({ id: x.id as string, kind: x.kind as MovementKind, amount: fromDec(x.amount), date: x.occurred_on as string, notes: x.notes }));
}

export async function deleteMovement(q: Q, ws: string, id: string): Promise<void> {
  await q.query("delete from investment_movements where workspace_id=$1 and id=$2", [ws, id]);
}

export type LiabilityRow = { id: string; name: string; context: RealContext; companyName: string | null; original: Cents; current: Cents; balanceOn: string | null; contractedOn: string | null; notes: string | null };

export async function listLiabilities(q: Q, ws: string, ctx: ViewContext): Promise<LiabilityRow[]> {
  const r = await q.query<Record<string, string | null>>(
    `select l.id, l.name, l.context::text as context, co.name as company_name, l.original_amount::text as original, l.notes, l.contracted_on::text as contracted_on,
            (select b.balance from liability_balances b where b.liability_id=l.id order by b.balance_on desc limit 1)::text as cur,
            (select b.balance_on from liability_balances b where b.liability_id=l.id order by b.balance_on desc limit 1) as cur_on
       from liabilities l left join companies co on co.id=l.company_id
      where l.workspace_id=$1 and l.archived_at is null ${ctxCond(ctx, "l")} order by lower(l.name)`,
    [ws],
  );
  return r.rows.map((x) => ({ id: x.id as string, name: x.name as string, context: x.context as RealContext, companyName: x.company_name, original: fromDec(x.original), current: x.cur != null ? fromDec(x.cur) : fromDec(x.original), balanceOn: x.cur_on, contractedOn: x.contracted_on, notes: x.notes }));
}

export async function createLiability(q: Q, ws: string, input: { name: string; context: RealContext; companyId?: string | null; original: Cents; contractedOn?: string | null; notes?: string | null }): Promise<string> {
  const companyId = await resolveCompany(q, ws, input.context, input.companyId);
  const r = await q.query<{ id: string }>(
    "insert into liabilities (workspace_id, context, company_id, name, original_amount, contracted_on, notes) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [ws, input.context, companyId, input.name, dec(input.original), input.contractedOn || null, input.notes || null],
  );
  return r.rows[0].id;
}

export async function addLiabilityBalance(q: Q, ws: string, liabilityId: string, date: string, balance: Cents): Promise<void> {
  if (!isValidISODate(date)) throw new DomainError("Data inválida.");
  if (balance < 0) throw new DomainError("O saldo não pode ser negativo.");
  const ok = await q.query("select 1 from liabilities where workspace_id=$1 and id=$2", [ws, liabilityId]);
  if (!ok.rows.length) throw new DomainError("Dívida não encontrada.");
  await q.query(
    `insert into liability_balances (workspace_id, liability_id, balance_on, balance) values ($1,$2,$3,$4)
     on conflict (liability_id, balance_on) do update set balance = excluded.balance`,
    [ws, liabilityId, date, dec(balance)],
  );
}

export async function updateLiability(q: Q, ws: string, id: string, input: { name: string; original: Cents; contractedOn?: string | null; notes?: string | null }): Promise<void> {
  const r = await q.query("update liabilities set name=$3, original_amount=$4, contracted_on=$5, notes=$6 where workspace_id=$1 and id=$2", [ws, id, input.name, dec(input.original), input.contractedOn || null, input.notes || null]);
  if (r.affectedRows === 0) throw new DomainError("Dívida não encontrada.");
}

/** Exclui a dívida de vez, com o histórico de saldos (cascata). */
export async function deleteLiability(q: Q, ws: string, id: string): Promise<void> {
  const r = await q.query("delete from liabilities where workspace_id=$1 and id=$2", [ws, id]);
  if (r.affectedRows === 0) throw new DomainError("Dívida não encontrada.");
}

export async function archiveLiability(q: Q, ws: string, id: string): Promise<void> {
  await q.query("update liabilities set archived_at = now() where workspace_id=$1 and id=$2", [ws, id]);
}
