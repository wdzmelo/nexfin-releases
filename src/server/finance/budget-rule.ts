import { firstDayOfMonth, lastDayOfMonth } from "@/lib/dates";
import { type Cents } from "@/lib/money";
import { ctxCond, DomainError, fromDec, type Q, type ViewContext } from "./common";
import { dre } from "./reports";

export type BudgetRule = { essentialPct: number; investPct: number; freePct: number };
export type RuleGroupKey = "essential" | "invest" | "free";
export type RuleEntry = { id: string; date: string; description: string; category: string; source: string; tag: string | null; amount: Cents };
export type RuleGroup = { key: RuleGroupKey; label: string; pct: number; target: Cents; actual: Cents; remaining: Cents; used: number; entries: RuleEntry[] };
export type RuleProgress = { month: string; rule: BudgetRule; income: Cents; groups: RuleGroup[]; freeCategories: string[] };

export const DEFAULT_RULE: BudgetRule = { essentialPct: 50, investPct: 30, freePct: 20 };

export async function getBudgetRule(q: Q, ws: string): Promise<BudgetRule | null> {
  const r = await q.query<{ e: number; i: number; f: number }>("select essential_pct as e, invest_pct as i, free_pct as f from budget_rules where workspace_id=$1", [ws]);
  const x = r.rows[0];
  return x ? { essentialPct: Number(x.e), investPct: Number(x.i), freePct: Number(x.f) } : null;
}

export async function saveBudgetRule(q: Q, ws: string, rule: BudgetRule): Promise<void> {
  const parts = [rule.essentialPct, rule.investPct, rule.freePct];
  if (parts.some((p) => !Number.isInteger(p) || p < 0 || p > 100)) throw new DomainError("Use percentuais inteiros de 0 a 100.");
  const sum = parts.reduce((s, p) => s + p, 0);
  if (sum !== 100) throw new DomainError(`Os três percentuais precisam somar 100% (agora somam ${sum}%).`);
  await q.query(
    `insert into budget_rules (workspace_id, essential_pct, invest_pct, free_pct) values ($1,$2,$3,$4)
     on conflict (workspace_id) do update set essential_pct=$2, invest_pct=$3, free_pct=$4, updated_at=now()`,
    [ws, rule.essentialPct, rule.investPct, rule.freePct],
  );
}

export async function removeBudgetRule(q: Q, ws: string): Promise<void> {
  await q.query("delete from budget_rules where workspace_id=$1", [ws]);
}

/**
 * Meta × realizado do mês pela regra: a base é a receita PREVISTA (recebida + a receber, por competência).
 * Despesas e Livre somam as despesas do mês pelo grupo da categoria; Investir soma os aportes do mês
 * (aportes com conta, menos retiradas).
 */
export async function budgetRuleProgress(q: Q, ws: string, ctx: ViewContext, month: string): Promise<RuleProgress | null> {
  const rule = await getBudgetRule(q, ws);
  if (!rule) return null;
  const from = firstDayOfMonth(month), to = lastDayOfMonth(month);
  const [d, cats, inv, txs, movs] = await Promise.all([
    dre(q, ws, ctx, from, to),
    q.query<{ id: string; name: string; grp: string }>(
      `select c.id, c.name, coalesce(c.budget_group, p.budget_group, 'essential') as grp from categories c left join categories p on p.id = c.parent_id
        where c.workspace_id=$1 and c.kind='expense'`,
      [ws],
    ),
    q.query<{ n: string }>(
      `select coalesce(sum(case m.kind when 'contribution' then m.amount when 'withdrawal' then -m.amount else 0 end),0)::text as n
         from investment_movements m join assets a on a.id = m.asset_id
        where m.workspace_id=$1 and m.account_id is not null and m.occurred_on between $2 and $3 ${ctxCond(ctx, "a")}`,
      [ws, from, to],
    ),
    q.query<{ id: string; d: string; description: string; amt: string; cat: string | null; cat_id: string | null; source: string | null; inst: number | null; inst_total: number | null; refund: boolean }>(
      `select t.id, t.competence_date::text as d, t.description,
              (case when t.reversal_of is null then t.amount else -t.amount end)::text as amt,
              case when cp.name is not null then cp.name || ' › ' || cc.name else cc.name end as cat, cc.id as cat_id,
              coalesce(cd.name, ac.name) as source, t.installment_number as inst, ip.installments as inst_total, (t.reversal_of is not null) as refund
         from transactions t
         left join transactions o on o.id = t.reversal_of
         left join categories cc on cc.id = coalesce(t.category_id, o.category_id)
         left join categories cp on cp.id = cc.parent_id
         left join credit_cards cd on cd.id = coalesce(t.card_id, o.card_id)
         left join accounts ac on ac.id = coalesce(t.account_id, o.account_id)
         left join installment_plans ip on ip.id = t.installment_plan_id
        where t.workspace_id=$1 and t.canceled_at is null and (case when t.reversal_of is null then t.kind else o.kind end) = 'expense'
          and t.competence_date between $2 and $3 ${ctxCond(ctx, "t")}
        order by t.competence_date, t.created_at`,
      [ws, from, to],
    ),
    q.query<{ id: string; d: string; asset: string; kind: string; amt: string; account: string }>(
      `select m.id, m.occurred_on::text as d, a.name as asset, m.kind::text as kind, m.amount::text as amt, ac.name as account
         from investment_movements m join assets a on a.id = m.asset_id join accounts ac on ac.id = m.account_id
        where m.workspace_id=$1 and m.account_id is not null and m.kind in ('contribution','withdrawal') and m.occurred_on between $2 and $3 ${ctxCond(ctx, "a")}
        order by m.occurred_on, m.created_at`,
      [ws, from, to],
    ),
  ]);
  const groupOf = new Map(cats.rows.map((c) => [c.id, c.grp]));
  let essential = 0, free = 0;
  for (const c of d.expense) {
    if (c.categoryId && groupOf.get(c.categoryId) === "free") free += c.total; else essential += c.total;
  }
  const income = Math.max(d.totalIncome, 0);
  const mk = (key: RuleGroupKey, label: string, pct: number, actual: Cents, entries: RuleEntry[]): RuleGroup => {
    const target = Math.round((income * pct) / 100);
    return { key, label, pct, target, actual, remaining: target - actual, used: target > 0 ? (actual / target) * 100 : actual > 0 ? 100 : 0, entries };
  };
  const expenseEntries = (grp: "essential" | "free"): RuleEntry[] =>
    txs.rows
      .filter((t) => (t.cat_id && groupOf.get(t.cat_id) === "free" ? "free" : "essential") === grp)
      .map((t) => ({ id: t.id, date: t.d, description: t.description, category: t.cat ?? "Sem categoria", source: t.source ?? "—", tag: t.refund ? "Estorno" : t.inst && t.inst_total ? `Parcela ${t.inst}/${t.inst_total}` : null, amount: fromDec(t.amt) }));
  const investEntries: RuleEntry[] = movs.rows.map((m) => ({ id: m.id, date: m.d, description: m.asset, category: "Investimento", source: m.account, tag: m.kind === "contribution" ? "Aporte" : "Retirada", amount: m.kind === "contribution" ? fromDec(m.amt) : -fromDec(m.amt) }));
  return {
    month: from,
    rule,
    income,
    groups: [
      mk("essential", "Despesas", rule.essentialPct, essential, expenseEntries("essential")),
      mk("invest", "Investir e poupar", rule.investPct, fromDec(inv.rows[0].n), investEntries),
      mk("free", "Livre", rule.freePct, free, expenseEntries("free")),
    ],
    freeCategories: cats.rows.filter((c) => c.grp === "free").map((c) => c.name).sort((a, b) => a.localeCompare(b, "pt-BR")),
  };
}
