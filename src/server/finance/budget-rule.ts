import { firstDayOfMonth, lastDayOfMonth } from "@/lib/dates";
import { type Cents } from "@/lib/money";
import { ctxCond, DomainError, fromDec, type Q, type ViewContext } from "./common";
import { dre } from "./reports";

export type BudgetRule = { essentialPct: number; investPct: number; freePct: number };
export type RuleGroupKey = "essential" | "invest" | "free";
export type RuleGroup = { key: RuleGroupKey; label: string; pct: number; target: Cents; actual: Cents; remaining: Cents; used: number };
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
  const [d, cats, inv] = await Promise.all([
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
  ]);
  const groupOf = new Map(cats.rows.map((c) => [c.id, c.grp]));
  let essential = 0, free = 0;
  for (const c of d.expense) {
    if (c.categoryId && groupOf.get(c.categoryId) === "free") free += c.total; else essential += c.total;
  }
  const income = Math.max(d.totalIncome, 0);
  const mk = (key: RuleGroupKey, label: string, pct: number, actual: Cents): RuleGroup => {
    const target = Math.round((income * pct) / 100);
    return { key, label, pct, target, actual, remaining: target - actual, used: target > 0 ? (actual / target) * 100 : actual > 0 ? 100 : 0 };
  };
  return {
    month: from,
    rule,
    income,
    groups: [
      mk("essential", "Despesas", rule.essentialPct, essential),
      mk("invest", "Investir e poupar", rule.investPct, fromDec(inv.rows[0].n)),
      mk("free", "Livre", rule.freePct, free),
    ],
    freeCategories: cats.rows.filter((c) => c.grp === "free").map((c) => c.name).sort((a, b) => a.localeCompare(b, "pt-BR")),
  };
}
