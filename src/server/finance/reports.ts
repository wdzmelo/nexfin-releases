import { addDays, addMonthsClamped, firstDayOfMonth, lastDayOfMonth, todayISO } from "@/lib/dates";
import { type Cents } from "@/lib/money";
import { ctxCond, fromDec, type Q, type ViewContext } from "./common";

/**
 * Livro de competência: lançamentos não cancelados. Estornos herdam o tipo e a categoria do
 * original com sinal negativo — assim reembolsar uma despesa REDUZ a despesa, não vira receita.
 * `basis`: "competence" (padrão) usa a data de competência; "due" usa o vencimento (compra no cartão = vencimento da fatura).
 */
const ledgerSql = (basis: Basis) => `ledger as (
  select t.id, t.context, t.company_id, t.cost_center_id,
         ${basis === "due" ? "t.due_date" : "t.competence_date"} as competence_date, t.due_date,
         case when t.reversal_of is null then t.kind else o.kind end as ekind,
         case when t.reversal_of is null then t.amount else -t.amount end as eamount,
         coalesce(t.category_id, o.category_id) as ecat
    from transactions t left join transactions o on o.id = t.reversal_of
   where t.workspace_id = $1 and t.canceled_at is null
)`;

export type Basis = "competence" | "due";

export type CategoryTotal = { categoryId: string | null; name: string; color: string | null; total: Cents };

async function byCategory(q: Q, ws: string, ctx: ViewContext, kind: "income" | "expense", from: string, to: string, companyId?: string | null, costCenterId?: string | null, basis: Basis = "competence"): Promise<CategoryTotal[]> {
  const params: unknown[] = [ws, kind, from, to];
  let extra = "";
  if (companyId) { params.push(companyId); extra += ` and l.company_id = $${params.length}`; }
  if (costCenterId) { params.push(costCenterId); extra += ` and l.cost_center_id = $${params.length}`; }
  const r = await q.query<{ id: string | null; name: string | null; color: string | null; total: string }>(
    `with ${ledgerSql(basis)}
     select c.id, case when p.name is not null then p.name || ' › ' || c.name else c.name end as name, c.color, sum(l.eamount)::text as total
       from ledger l left join categories c on c.id = l.ecat left join categories p on p.id = c.parent_id
      where l.ekind = $2::transaction_kind and l.competence_date between $3 and $4 ${ctxCond(ctx, "l")} ${extra}
      group by c.id, c.name, p.name, c.color having sum(l.eamount) <> 0 order by sum(l.eamount) desc`,
    params,
  );
  return r.rows.map((x) => ({ categoryId: x.id, name: x.name ?? "Sem categoria", color: x.color, total: fromDec(x.total) }));
}

export type Dre = { from: string; to: string; income: CategoryTotal[]; expense: CategoryTotal[]; totalIncome: Cents; totalExpense: Cents; result: Cents };

/** DRE gerencial por competência. */
export async function dre(q: Q, ws: string, ctx: ViewContext, from: string, to: string, opts: { companyId?: string | null; costCenterId?: string | null; basis?: Basis } = {}): Promise<Dre> {
  const [income, expense] = await Promise.all([
    byCategory(q, ws, ctx, "income", from, to, opts.companyId, opts.costCenterId, opts.basis),
    byCategory(q, ws, ctx, "expense", from, to, opts.companyId, opts.costCenterId, opts.basis),
  ]);
  const totalIncome = income.reduce((s, x) => s + x.total, 0);
  const totalExpense = expense.reduce((s, x) => s + x.total, 0);
  return { from, to, income, expense, totalIncome, totalExpense, result: totalIncome - totalExpense };
}

export type MonthPoint = { month: string; income: Cents; expense: Cents; result: Cents };

/** Receita e despesa (competência) dos últimos `months` meses, terminando em `endMonth`. */
export async function monthlySeries(q: Q, ws: string, ctx: ViewContext, endMonth: string, months: number, basis: Basis = "competence"): Promise<MonthPoint[]> {
  const start = addMonthsClamped(firstDayOfMonth(endMonth), -(months - 1));
  const r = await q.query<{ m: string; ekind: string; total: string }>(
    `with ${ledgerSql(basis)}
     select date_trunc('month', l.competence_date)::date as m, l.ekind, sum(l.eamount)::text as total
       from ledger l where l.competence_date between $2 and $3 ${ctxCond(ctx, "l")} group by 1, 2`,
    [ws, start, lastDayOfMonth(endMonth)],
  );
  const out: MonthPoint[] = [];
  for (let i = 0; i < months; i++) {
    const month = addMonthsClamped(start, i);
    const inc = r.rows.filter((x) => x.m === month && x.ekind === "income").reduce((s, x) => s + fromDec(x.total), 0);
    const exp = r.rows.filter((x) => x.m === month && x.ekind === "expense").reduce((s, x) => s + fromDec(x.total), 0);
    out.push({ month, income: inc, expense: exp, result: inc - exp });
  }
  return out;
}

/** Saldo total das contas numa data (saldo inicial + lançamentos marcados como pagos/recebidos até a data + pagamentos de fatura + transferências). */
export async function balanceAsOf(q: Q, ws: string, ctx: ViewContext, date: string): Promise<Cents> {
  const r = await q.query<{ total: string }>(
    `select (
       coalesce((select sum(a.opening_balance) from accounts a where a.workspace_id=$1 ${ctxCond(ctx, "a")}), 0)
     + coalesce((select sum(case when t.kind='income' then t.amount else -t.amount end)
                   from transactions t join accounts a on a.id=t.account_id
                  where t.workspace_id=$1 and t.card_id is null and t.canceled_at is null and t.paid_on <= $2 ${ctxCond(ctx, "a")}), 0)
     + coalesce((select sum(-p.amount) from payments p join accounts a on a.id=p.account_id
                  where p.workspace_id=$1 and p.invoice_id is not null and p.paid_on <= $2 ${ctxCond(ctx, "a")}), 0)
     + coalesce((select sum(case m.kind when 'withdrawal' then m.amount else -m.amount end)
                   from investment_movements m join accounts a on a.id=m.account_id
                  where m.workspace_id=$1 and m.occurred_on <= $2 ${ctxCond(ctx, "a")}), 0)
     + coalesce((select sum(case when ta.id is not null then tr.amount else 0 end) - sum(case when fa.id is not null then tr.amount else 0 end)
                   from transfers tr
                   left join accounts ta on ta.id=tr.to_account_id ${ctx === "consolidated" ? "" : `and ta.context='${ctx}'`}
                   left join accounts fa on fa.id=tr.from_account_id ${ctx === "consolidated" ? "" : `and fa.context='${ctx}'`}
                  where tr.workspace_id=$1 and tr.transferred_on <= $2), 0)
     )::text as total`,
    [ws, date],
  );
  return fromDec(r.rows[0].total);
}

export type CashflowRow = { month: string; inRealized: Cents; outRealized: Cents; inProjected: Cents; outProjected: Cents; net: Cents; balance: Cents };

/**
 * Fluxo de caixa mensal. "Realizado" = lançamentos marcados como pago/recebido (na data da marcação) + pagamentos de fatura;
 * "previsto" = lançamentos ainda não marcados (por data) e faturas de cartão ainda em aberto (por vencimento, sem contar a compra duas vezes).
 */
export async function cashflow(q: Q, ws: string, ctx: ViewContext, fromMonth: string, months: number): Promise<{ openingBalance: Cents; rows: CashflowRow[] }> {
  const start = firstDayOfMonth(fromMonth);
  const end = lastDayOfMonth(addMonthsClamped(start, months - 1));
  const opening = await balanceAsOf(q, ws, ctx, addDays(start, -1));
  const today = todayISO();

  const paid = await q.query<{ m: string; dir: string; total: string }>(
    `select date_trunc('month', d)::date as m, dir, sum(v)::text as total from (
        select t.paid_on as d, case when t.kind = 'expense' then 'out' else 'in' end as dir, t.amount as v
          from transactions t join accounts a on a.id = t.account_id
         where t.workspace_id=$1 and t.card_id is null and t.canceled_at is null and t.paid_on is not null and t.paid_on <= $4 ${ctxCond(ctx, "a")}
        union all
        select p.paid_on, 'out', p.amount from payments p join accounts a on a.id = p.account_id
         where p.workspace_id=$1 and p.invoice_id is not null ${ctxCond(ctx, "a")}
        union all
        select m.occurred_on, case when m.kind = 'withdrawal' then 'in' else 'out' end, m.amount from investment_movements m join accounts a on a.id = m.account_id
         where m.workspace_id=$1 ${ctxCond(ctx, "a")}
     ) x where d between $2 and $3 group by 1, 2`,
    [ws, start, end, today],
  );
  const open = await q.query<{ m: string; dir: string; total: string }>(
    `select date_trunc('month', due)::date as m, dir, sum(open)::text as total from (
        select t.due_date as due, t.kind::text as dir, t.amount as open
          from transactions t join accounts a on a.id = t.account_id
         where t.workspace_id=$1 and t.card_id is null and t.canceled_at is null and t.paid_on is null and $4::date is not null ${ctxCond(ctx, "a")}
        union all
        select i.due_date, 'expense', i.open_amount
          from v_invoice_totals i join credit_cards c on c.id = i.card_id
         where i.workspace_id=$1 and i.open_amount > 0 and i.status <> 'paid' ${ctxCond(ctx, "c")}
     ) x where due between $2 and $3 group by 1, 2`,
    [ws, start, end, today],
  );
  // Lançamentos não marcados e faturas em aberto de meses anteriores ao início aparecem (como atrasados) no 1º mês.
  const overdue = await q.query<{ dir: string; total: string }>(
    `select dir, coalesce(sum(v), 0)::text as total from (
        select t.kind::text as dir, t.amount as v from transactions t join accounts a on a.id = t.account_id
         where t.workspace_id=$1 and t.card_id is null and t.canceled_at is null and t.paid_on is null and t.due_date < $2 ${ctxCond(ctx, "a")}
        union all
        select 'expense', i.open_amount from v_invoice_totals i join credit_cards c on c.id = i.card_id
         where i.workspace_id=$1 and i.open_amount > 0 and i.status <> 'paid' and i.due_date < $2 ${ctxCond(ctx, "c")}
     ) x group by dir`,
    [ws, start],
  );

  const rows: CashflowRow[] = [];
  let balance = opening;
  for (let i = 0; i < months; i++) {
    const month = addMonthsClamped(start, i);
    const sum = (set: { m: string; dir: string; total: string }[], dir: string) => set.filter((x) => x.m === month && x.dir === dir).reduce((s, x) => s + fromDec(x.total), 0);
    let inP = sum(open.rows, "income");
    let outP = sum(open.rows, "expense");
    if (i === 0) {
      inP += overdue.rows.filter((x) => x.dir === "income").reduce((s, x) => s + fromDec(x.total), 0);
      outP += overdue.rows.filter((x) => x.dir === "expense").reduce((s, x) => s + fromDec(x.total), 0);
    }
    const inR = sum(paid.rows, "in");
    const outR = sum(paid.rows, "out");
    const net = inR + inP - outR - outP;
    balance += net;
    rows.push({ month, inRealized: inR, outRealized: outR, inProjected: inP, outProjected: outP, net, balance });
  }
  return { openingBalance: opening, rows };
}

export type Patrimony = { asOf: string; accounts: Cents; investments: Cents; otherAssets: Cents; assets: Cents; cardDebt: Cents; liabilities: Cents; debts: Cents; netWorth: Cents };

/** Valor de cada ativo na data: última avaliação informada até a data; sem avaliação, o líquido aportado + rendimentos informados. */
async function assetValues(q: Q, ws: string, ctx: ViewContext, asOf: string): Promise<{ investments: Cents; other: Cents }> {
  const r = await q.query<{ class: string; value: string }>(
    `select a.class::text as class, coalesce(
        (select v.value + coalesce((select sum(case m.kind when 'withdrawal' then -m.amount else m.amount end) from investment_movements m
                                     where m.asset_id = a.id and m.account_id is not null and m.occurred_on > v.valued_on and m.occurred_on <= $2), 0)
           from asset_valuations v where v.asset_id = a.id and v.valued_on <= $2 order by v.valued_on desc limit 1),
        (select sum(case m.kind when 'withdrawal' then -m.amount else m.amount end) from investment_movements m where m.asset_id = a.id and m.occurred_on <= $2),
        0)::text as value
       from assets a where a.workspace_id=$1 and a.archived_at is null ${ctxCond(ctx, "a")}`,
    [ws, asOf],
  );
  let investments = 0, other = 0;
  for (const x of r.rows) {
    if (["fixed_income", "variable_income", "fund", "crypto"].includes(x.class)) investments += fromDec(x.value);
    else other += fromDec(x.value);
  }
  return { investments, other };
}

export async function patrimony(q: Q, ws: string, ctx: ViewContext, asOf: string = todayISO()): Promise<Patrimony> {
  const accounts = await balanceAsOf(q, ws, ctx, asOf);
  const { investments, other } = await assetValues(q, ws, ctx, asOf);
  const liab = await q.query<{ total: string }>(
    `select coalesce(sum(coalesce(
        (select b.balance from liability_balances b where b.liability_id = l.id and b.balance_on <= $2 order by b.balance_on desc limit 1),
        case when l.contracted_on is null or l.contracted_on <= $2 then l.original_amount else 0 end)), 0)::text as total
       from liabilities l where l.workspace_id=$1 and l.archived_at is null ${ctxCond(ctx, "l")}`,
    [ws, asOf],
  );
  const card = await q.query<{ total: string }>(
    `select (coalesce((select sum(t.amount) from transactions t join credit_cards c on c.id=t.card_id
                        where t.workspace_id=$1 and t.canceled_at is null and t.competence_date <= $2 ${ctxCond(ctx, "c")}), 0)
           - coalesce((select sum(p.principal_applied) from payments p join invoices i on i.id=p.invoice_id join credit_cards c on c.id=i.card_id
                        where p.workspace_id=$1 and p.paid_on <= $2 ${ctxCond(ctx, "c")}), 0))::text as total`,
    [ws, asOf],
  );
  const liabilities = fromDec(liab.rows[0].total);
  const cardDebt = Math.max(fromDec(card.rows[0].total), 0);
  const assets = accounts + investments + other;
  return { asOf, accounts, investments, otherAssets: other, assets, cardDebt, liabilities, debts: cardDebt + liabilities, netWorth: assets - cardDebt - liabilities };
}

export async function patrimonyEvolution(q: Q, ws: string, ctx: ViewContext, months: number): Promise<{ month: string; netWorth: Cents; assets: Cents; debts: Cents }[]> {
  const today = todayISO();
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const monthStart = addMonthsClamped(firstDayOfMonth(today), -i);
    const asOf = i === 0 ? today : lastDayOfMonth(monthStart);
    const p = await patrimony(q, ws, ctx, asOf);
    out.push({ month: monthStart, netWorth: p.netWorth, assets: p.assets, debts: p.debts });
  }
  return out;
}

export type DueItem = { id: string; description: string; kind: "income" | "expense"; open: Cents; dueDate: string; overdue: boolean };

export type Dashboard = {
  month: string;
  from: string;
  to: string;
  totalBalance: Cents;
  incomeMonth: Cents;
  expenseMonth: Cents;
  resultMonth: Cents;
  toPay: Cents;
  toReceive: Cents;
  overdueToPay: Cents;
  overdueToReceive: Cents;
  invested: Cents;
  netWorth: Cents;
  series: MonthPoint[];
  topExpenses: CategoryTotal[];
  upcoming: DueItem[];
  accountCount: number;
  transactionCount: number;
};

export async function dashboard(q: Q, ws: string, ctx: ViewContext, range?: { from: string; to: string }): Promise<Dashboard> {
  const from = range?.from ?? firstDayOfMonth(todayISO()), to = range?.to ?? lastDayOfMonth(todayISO());
  const spanMonths = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
  const today = todayISO();
  const [totalBalance, d, series, pat, counts] = await Promise.all([
    balanceAsOf(q, ws, ctx, today),
    dre(q, ws, ctx, from, to, { basis: "due" }),
    monthlySeries(q, ws, ctx, to, Math.min(Math.max(spanMonths, 6), 24), "due"),
    patrimony(q, ws, ctx, today),
    q.query<{ accounts: number; txs: number }>(
      `select (select count(*)::int from accounts a where a.workspace_id=$1 and a.archived_at is null ${ctxCond(ctx, "a")}) as accounts,
              (select count(*)::int from transactions t where t.workspace_id=$1 and t.canceled_at is null ${ctxCond(ctx, "t")}) as txs`,
      [ws],
    ),
  ]);
  const open = await q.query<{ dir: string; overdue: boolean; total: string }>(
    `select dir, overdue, sum(open)::text as total from (
        select v.kind::text as dir, v.is_overdue as overdue, v.open_amount as open from v_transactions v
         where v.workspace_id=$1 and v.card_id is null and v.open_amount > 0 and v.due_date between $2 and $3 ${ctxCond(ctx, "v")}
        union all
        select 'expense', (i.due_date < br_today()), i.open_amount from v_invoice_totals i join credit_cards c on c.id=i.card_id
         where i.workspace_id=$1 and i.open_amount > 0 and i.status <> 'paid' and i.due_date between $2 and $3 ${ctxCond(ctx, "c")}
     ) x group by dir, overdue`,
    [ws, from, to],
  );
  const pick = (dir: string, overdue?: boolean) => open.rows.filter((x) => x.dir === dir && (overdue === undefined || x.overdue === overdue)).reduce((s, x) => s + fromDec(x.total), 0);

  const up = await q.query<{ id: string; description: string; kind: string; open: string; due: string }>(
    `select v.id, v.description, v.kind::text as kind, v.open_amount::text as open, v.due_date as due from v_transactions v
      where v.workspace_id=$1 and v.card_id is null and v.open_amount > 0 and v.due_date <= $2 ${ctxCond(ctx, "v")}
      order by v.due_date, v.created_at limit 8`,
    [ws, addDays(today, 14)],
  );
  return {
    month: from,
    from,
    to,
    totalBalance,
    incomeMonth: d.totalIncome,
    expenseMonth: d.totalExpense,
    resultMonth: d.result,
    toPay: pick("expense"),
    toReceive: pick("income"),
    overdueToPay: pick("expense", true),
    overdueToReceive: pick("income", true),
    invested: pat.investments,
    netWorth: pat.netWorth,
    series,
    topExpenses: d.expense.slice(0, 6),
    upcoming: up.rows.map((x) => ({ id: x.id, description: x.description, kind: x.kind as "income" | "expense", open: fromDec(x.open), dueDate: x.due, overdue: x.due < today })),
    accountCount: counts.rows[0].accounts,
    transactionCount: counts.rows[0].txs,
  };
}
