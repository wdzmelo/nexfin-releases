import { addDays, addMonthsClamped, firstDayOfMonth, lastDayOfMonth, todayISO } from "@/lib/dates";
import { type Cents } from "@/lib/money";
import { ctxCond, fromDec, type Q, type ViewContext } from "./common";
import { listCards } from "./cards";
import { listAssets, listPlans } from "./investments";
import { dre, monthlySeries, patrimony, type Dashboard } from "./reports";

export type CategoryDelta = { name: string; current: Cents; previous: Cents; delta: Cents };
export type CardUse = { id: string; name: string; limit: Cents; used: Cents; available: Cents; pct: number };
export type InvoiceSoon = { id: string; cardName: string; dueDate: string; open: Cents; overdue: boolean };
export type SavingsAsset = { id: string; name: string; currentValue: Cents; netContributed: Cents; monthContributed: Cents; nextDate: string | null; nextAmount: Cents | null };

export type DashboardExtras = {
  /** Taxa de poupança do período (resultado ÷ receitas); null sem receitas. */
  savingsRate: number | null;
  /** Aportado (líquido de retiradas) em investimentos com conta, no período. */
  contributed: Cents;
  /** Ritmo de gasto do mês corrente (por competência, até hoje). */
  pace: { spent: Cents; daily: Cents; projected: Cents; day: number; daysInMonth: number; monthIncome: Cents };
  /** Mês corrente x anterior (por vencimento, como o Dashboard). */
  compare: { currentExpense: Cents; previousExpense: Cents; currentIncome: Cents; previousIncome: Cents; up: CategoryDelta[]; down: CategoryDelta[] };
  /** Despesas do período: recorrentes (fixas) x o resto. */
  fixed: { fixed: Cents; variable: Cents; shareOfIncome: number | null };
  cards: CardUse[];
  invoices: InvoiceSoon[];
  /** Contas (e faturas) a vencer em 7 dias e atrasadas (de qualquer data). */
  dueSoon: { next7: Cents; next7Count: number; overdue: Cents; overdueCount: number };
  /** Saldo de hoje − a pagar + a receber até o fim do mês corrente (inclui atrasados). */
  projectedBalance: { value: Cents; payUntilEom: Cents; receiveUntilEom: Cents };
  composition: { accounts: Cents; investments: Cents; otherAssets: Cents; debts: Cents };
  savings: SavingsAsset[];
  /** Quantos meses de despesa médias (últimos 3 meses fechados) cobrem contas + investimentos. */
  reserve: { liquid: Cents; avgExpense: Cents; months: number | null };
};

export async function dashboardExtras(q: Q, ws: string, ctx: ViewContext, range: { from: string; to: string }, d: Dashboard): Promise<DashboardExtras> {
  const today = todayISO();
  const ms = firstDayOfMonth(today), me = lastDayOfMonth(today);
  const prevStart = addMonthsClamped(ms, -1), prevEnd = lastDayOfMonth(prevStart);

  const [contrib, pace, cur, prev, fixedQ, cards, invQ, dueQ, pat, assets, monthMov, hist] = await Promise.all([
    q.query<{ n: string }>(
      `select coalesce(sum(case m.kind when 'contribution' then m.amount when 'withdrawal' then -m.amount else 0 end),0)::text as n
         from investment_movements m join assets a on a.id = m.asset_id
        where m.workspace_id=$1 and m.account_id is not null and m.occurred_on between $2 and $3 ${ctxCond(ctx, "a")}`,
      [ws, range.from, range.to],
    ),
    dre(q, ws, ctx, ms, today),
    dre(q, ws, ctx, ms, me, { basis: "due" }),
    dre(q, ws, ctx, prevStart, prevEnd, { basis: "due" }),
    q.query<{ n: string }>(
      `select coalesce(sum(t.amount),0)::text as n from transactions t
        where t.workspace_id=$1 and t.canceled_at is null and t.kind='expense' and t.reversal_of is null and t.recurrence_rule_id is not null
          and t.due_date between $2 and $3 ${ctxCond(ctx, "t")}`,
      [ws, range.from, range.to],
    ),
    listCards(q, ws, ctx),
    q.query<{ id: string; card: string; due: string; open: string }>(
      `select i.invoice_id as id, c.name as card, i.due_date::text as due, i.open_amount::text as open
         from v_invoice_totals i join credit_cards c on c.id = i.card_id
        where i.workspace_id=$1 and i.open_amount > 0 and i.status <> 'paid' ${ctxCond(ctx, "c")}
        order by i.due_date, c.name limit 6`,
      [ws],
    ),
    q.query<{ dir: string; overdue: string | null; overdue_n: string; next7: string | null; next7_n: string; eom: string | null }>(
      `select dir,
              sum(open) filter (where due < $2)::text as overdue, count(*) filter (where due < $2)::text as overdue_n,
              sum(open) filter (where due >= $2 and due <= $3)::text as next7, count(*) filter (where due >= $2 and due <= $3)::text as next7_n,
              sum(open) filter (where due <= $4)::text as eom
         from (
           select v.kind::text as dir, v.due_date as due, v.open_amount as open from v_transactions v
            where v.workspace_id=$1 and v.card_id is null and v.open_amount > 0 ${ctxCond(ctx, "v")}
           union all
           select 'expense', i.due_date, i.open_amount from v_invoice_totals i join credit_cards c on c.id = i.card_id
            where i.workspace_id=$1 and i.open_amount > 0 and i.status <> 'paid' ${ctxCond(ctx, "c")}
         ) x group by dir`,
      [ws, today, addDays(today, 7), me],
    ),
    patrimony(q, ws, ctx, today),
    listAssets(q, ws, ctx, "investments"),
    q.query<{ asset_id: string; n: string }>(
      `select m.asset_id, sum(case m.kind when 'contribution' then m.amount when 'withdrawal' then -m.amount else 0 end)::text as n
         from investment_movements m where m.workspace_id=$1 and m.account_id is not null and m.occurred_on between $2 and $3 group by m.asset_id`,
      [ws, ms, me],
    ),
    monthlySeries(q, ws, ctx, prevEnd, 3, "due"),
  ]);

  const day = Number(today.slice(8)), daysInMonth = Number(me.slice(8));
  const spent = pace.totalExpense;
  const daily = Math.round(spent / day);

  const curMap = new Map(cur.expense.map((c) => [c.name, c.total]));
  const prevMap = new Map(prev.expense.map((c) => [c.name, c.total]));
  const deltas: CategoryDelta[] = [...new Set([...curMap.keys(), ...prevMap.keys()])].map((name) => {
    const current = curMap.get(name) ?? 0, previous = prevMap.get(name) ?? 0;
    return { name, current, previous, delta: current - previous };
  });
  const up = deltas.filter((x) => x.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 3);
  const down = deltas.filter((x) => x.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3);

  const fixedTotal = Math.min(fromDec(fixedQ.rows[0].n), Math.max(d.expenseMonth, 0));
  const row = (dir: string) => dueQ.rows.find((x) => x.dir === dir);
  const num = (v: string | null | undefined) => (v ? fromDec(v) : 0);
  const exp = row("expense"), inc = row("income");
  const payEom = num(exp?.eom), recEom = num(inc?.eom);

  const plans = await listPlans(q, ws, assets.map((a) => a.id));
  const movMap = new Map(monthMov.rows.map((x) => [x.asset_id, fromDec(x.n)]));
  const savings: SavingsAsset[] = assets.map((a) => {
    let nextDate: string | null = null, nextAmount: Cents | null = null;
    for (const p of plans.get(a.id) ?? []) {
      for (let k = 0; k < 1200 && (p.months == null || k < p.months); k++) {
        const dt = addMonthsClamped(p.startOn, k);
        if (dt > today) { if (nextDate === null || dt < nextDate) { nextDate = dt; nextAmount = p.amount; } break; }
      }
    }
    return { id: a.id, name: a.name, currentValue: a.currentValue, netContributed: a.netContributed, monthContributed: movMap.get(a.id) ?? 0, nextDate, nextAmount };
  }).sort((a, b) => (a.nextDate ? 0 : 1) - (b.nextDate ? 0 : 1) || b.currentValue - a.currentValue).slice(0, 6);

  const withData = hist.filter((m) => m.expense > 0);
  const avgExpense = withData.length ? Math.round(withData.reduce((s, m) => s + m.expense, 0) / withData.length) : 0;
  const liquid = d.totalBalance + pat.investments;

  return {
    savingsRate: d.incomeMonth > 0 ? d.resultMonth / d.incomeMonth : null,
    contributed: fromDec(contrib.rows[0].n),
    pace: { spent, daily, projected: daily * daysInMonth, day, daysInMonth, monthIncome: cur.totalIncome },
    compare: { currentExpense: cur.totalExpense, previousExpense: prev.totalExpense, currentIncome: cur.totalIncome, previousIncome: prev.totalIncome, up, down },
    fixed: { fixed: fixedTotal, variable: Math.max(d.expenseMonth - fixedTotal, 0), shareOfIncome: d.incomeMonth > 0 ? fixedTotal / d.incomeMonth : null },
    cards: cards.map((c) => ({ id: c.id, name: c.name, limit: c.limit, used: c.committed, available: c.available, pct: c.limit > 0 ? (c.committed / c.limit) * 100 : 0 })),
    invoices: invQ.rows.map((x) => ({ id: x.id, cardName: x.card, dueDate: x.due, open: fromDec(x.open), overdue: x.due < today })),
    dueSoon: { next7: num(exp?.next7), next7Count: Number(exp?.next7_n ?? 0), overdue: num(exp?.overdue), overdueCount: Number(exp?.overdue_n ?? 0) },
    projectedBalance: { value: d.totalBalance - payEom + recEom, payUntilEom: payEom, receiveUntilEom: recEom },
    composition: { accounts: pat.accounts, investments: pat.investments, otherAssets: pat.otherAssets, debts: pat.debts },
    savings,
    reserve: { liquid, avgExpense, months: avgExpense > 0 ? liquid / avgExpense : null },
  };
}
