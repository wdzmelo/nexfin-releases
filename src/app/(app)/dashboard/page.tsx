import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, BarChart3 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CategoryPie, IncomeExpenseChart, LineSeriesChart } from "@/components/charts/charts";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ensureInvestmentPlans } from "@/server/finance/investments";
import { dashboard, patrimonyEvolution } from "@/server/finance/reports";
import { dashboardExtras } from "@/server/finance/dashboard-extras";
import { budgetRuleProgress } from "@/server/finance/budget-rule";
import { listBudgets } from "@/server/finance/planning";
import { ensureRecurrences, RECURRENCE_HORIZON_DAYS } from "@/server/finance/transactions";
import { addDays, formatDateBR, todayISO } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import { monthShort } from "@/lib/labels";
import { Kpi, SectionTitle, type KpiData } from "./parts";
import { DateRangePicker } from "@/components/form/date-range-picker";
import { rangeLabel } from "@/lib/range-label";
import { firstDayOfMonth, isValidISODate, lastDayOfMonth } from "@/lib/dates";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  const [{ workspaceId: ws }, ctx, sp] = await Promise.all([requireWorkspace(), getFinanceContext(), searchParams]);
  const today = todayISO();
  const from = sp.de && isValidISODate(sp.de) ? sp.de : firstDayOfMonth(today);
  const to = sp.ate && isValidISODate(sp.ate) && sp.ate >= from ? sp.ate : sp.de && isValidISODate(sp.de) ? from : lastDayOfMonth(today);
  const db = await getDb();
  await ensureInvestmentPlans(db, ws, todayISO());
  await ensureRecurrences(db, ws, null, addDays(todayISO(), RECURRENCE_HORIZON_DAYS));
  const [d, budgets, evolution] = await Promise.all([dashboard(db, ws, ctx, { from, to }), listBudgets(db, ws, ctx, todayISO()), patrimonyEvolution(db, ws, ctx, 6)]);
  const [x, rule] = await Promise.all([dashboardExtras(db, ws, ctx, { from, to }, d), budgetRuleProgress(db, ws, ctx, todayISO())]);
  const empty = d.accountCount === 0 && d.transactionCount === 0;
  const kpis: { label: string; value: number; tone?: "income" | "expense" | "result"; hint?: string }[] = [
    { label: "Saldo total", value: d.totalBalance, tone: "result", hint: "Soma das contas" },
    { label: "Receitas do período", value: d.incomeMonth, tone: "income", hint: "Por vencimento" },
    { label: "Despesas do período", value: d.expenseMonth, tone: "expense", hint: "Por vencimento" },
    { label: "Resultado financeiro", value: d.resultMonth, tone: "result", hint: "Receitas − despesas" },
    { label: "A pagar", value: d.toPay, hint: d.overdueToPay > 0 ? `${formatBRL(d.overdueToPay)} atrasado` : "Despesas não pagas e faturas em aberto" },
    { label: "A receber", value: d.toReceive, hint: d.overdueToReceive > 0 ? `${formatBRL(d.overdueToReceive)} atrasado` : "Receitas ainda não recebidas" },
    { label: "Total investido", value: d.invested },
    { label: "Patrimônio líquido", value: d.netWorth, tone: "result", hint: evolution.length >= 2 ? `Mês anterior: ${formatBRL(evolution[evolution.length - 2].netWorth)}` : undefined },
  ];
  const alerts = budgets.rows.filter((b) => b.state !== "ok");
  const toneClass = (t: string | undefined, v: number) => (t === "income" ? "text-success" : t === "expense" ? "text-snow" : t === "result" && v < 0 ? "text-danger" : "text-snow");

  const pct0 = (v: number) => `${Math.round(v)}%`;
  const budgetTotal = budgets.rows.reduce((s, b) => s + b.budget, 0), budgetSpent = budgets.rows.reduce((s, b) => s + b.spent, 0);
  const worstBudget = [...budgets.rows].sort((a, b) => b.pct - a.pct)[0];
  const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + formatBRL(Math.abs(v));
  const varPct = (cur: number, prev: number) => (prev > 0 ? `${cur >= prev ? "+" : "−"}${Math.round((Math.abs(cur - prev) / prev) * 100)}%` : "—");
  const extraKpis: { label: string; value: string; hint?: string; danger?: boolean }[] = [
    { label: "Taxa de poupança", value: x.savingsRate === null ? "—" : `${(x.savingsRate * 100).toFixed(1).replace(".", ",")}%`, hint: x.savingsRate === null ? "Sem receitas no período" : `Aportado em investimentos no período: ${formatBRL(x.contributed)}`, danger: x.savingsRate !== null && x.savingsRate < 0 },
    { label: "Saldo projetado no fim do mês", value: formatBRL(x.projectedBalance.value), hint: `Saldo − ${formatBRL(x.projectedBalance.payUntilEom)} a pagar + ${formatBRL(x.projectedBalance.receiveUntilEom)} a receber`, danger: x.projectedBalance.value < 0 },
    { label: "Meses de reserva", value: x.reserve.months === null ? "—" : `${x.reserve.months.toFixed(1).replace(".", ",")} meses`, hint: x.reserve.months === null ? "Sem despesas nos 3 meses anteriores" : `Contas + investimentos ÷ despesa média de ${formatBRL(x.reserve.avgExpense)}/mês` },
    { label: "Gasto por dia (mês atual)", value: formatBRL(x.pace.daily), hint: `Projeção do mês: ${formatBRL(x.pace.projected)} (gasto até hoje: ${formatBRL(x.pace.spent)})` },
  ];

  const all: KpiData[] = [
    ...kpis.map((k) => ({ label: k.label, text: formatBRL(k.value), hint: k.hint, color: toneClass(k.tone, k.value) })),
    ...extraKpis.map((k) => ({ label: k.label, text: k.value, hint: k.hint, color: k.danger ? "text-danger" : "text-snow" })),
  ];
  const byLabel = (l: string): KpiData => all.find((k) => k.label === l) ?? { label: l, text: "—", color: "text-snow" };
  const topRise = x.compare.up[0];
  const headline = `Neste período você recebeu ${formatBRL(d.incomeMonth)} e gastou ${formatBRL(d.expenseMonth)}, ${d.resultMonth >= 0 ? "ficando com" : "ficando"} ${d.resultMonth >= 0 ? formatBRL(d.resultMonth) + " de sobra" : formatBRL(Math.abs(d.resultMonth)) + " no vermelho"}.${topRise ? ` A maior alta de gasto sobre o mês anterior é em ${topRise.name} (${sign(topRise.delta)}).` : ""}`;

  return (
    <>
      <PageHeader title="Dashboard" description={`Visão consolidada de ${rangeLabel(d.from, d.to)}. Saldo e patrimônio são de hoje; receitas, despesas, A pagar, A receber e gráficos seguem o período.`} />
      <div className="mb-4"><DateRangePicker from={from} to={to} allowAll={false} /></div>

      {empty ? (
        <Card className="mb-6">
          <EmptyState icon={BarChart3} title="Comece cadastrando suas contas" description="Os indicadores abaixo são calculados a partir do que você lança: nenhum número é inventado. Cadastre uma conta bancária com o saldo inicial e registre sua primeira receita ou despesa.">
            <div className="flex flex-wrap justify-center gap-3"><Button asChild><a href="/contas">Cadastrar conta</a></Button><Button asChild variant="secondary"><a href="/transacoes">Novo lançamento</a></Button></div>
          </EmptyState>
        </Card>
      ) : null}

      {d.overdueToPay > 0 || alerts.length > 0 ? (
        <div className="mb-4 space-y-2">
          {d.overdueToPay > 0 ? <Alert tone="error"><AlertTriangle className="mr-1 inline size-4" aria-hidden /> Você tem {formatBRL(d.overdueToPay)} em contas e faturas vencidas e não pagas. <Link className="text-cyan underline" href="/despesas">Ver despesas</Link></Alert> : null}
          {alerts.length > 0 ? <Alert tone="info">Orçamento: {alerts.map((a) => `${a.categoryName} (${formatPct(a.pct)}%)`).join(", ")}. <a className="text-cyan underline" href="/planejamento">Ver planejamento</a></Alert> : null}
        </div>
      ) : null}

      {!empty ? <p className="mb-6 max-w-3xl text-base leading-relaxed text-snow">{headline}</p> : null}

      <section aria-label="Resumo do período" className="grid gap-4 lg:grid-cols-4">
        <Card className="bg-surface-2 lg:col-span-2 lg:row-span-2">
          <CardContent className="flex h-full flex-col justify-between gap-6 p-6 sm:p-8">
            <p className="text-sm text-slate">{byLabel("Saldo total").label}</p>
            <div>
              <p className={`font-display text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl ${toneClass("result", d.totalBalance)}`}>{formatBRL(d.totalBalance)}</p>
              <p className="mt-2 text-xs text-slate">{byLabel("Saldo total").hint}</p>
            </div>
          </CardContent>
        </Card>
        {["Receitas do período", "Despesas do período"].map((l) => <Kpi key={l} k={byLabel(l)} />)}
        <Kpi k={byLabel("Resultado financeiro")} className="lg:col-span-2" />
      </section>

      <SectionTitle>Contas a pagar e a receber</SectionTitle>
      <section aria-label="A pagar e a receber" className="grid gap-4 sm:grid-cols-3">
        {["A pagar", "A receber"].map((l) => <Kpi key={l} k={byLabel(l)} />)}
        <Kpi k={byLabel("Saldo projetado no fim do mês")} />
      </section>

      <SectionTitle>Patrimônio e hábitos</SectionTitle>
      <section aria-label="Patrimônio e saúde financeira" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {["Patrimônio líquido", "Total investido", "Meses de reserva", "Taxa de poupança", "Gasto por dia (mês atual)"].map((l) => <Kpi key={l} k={byLabel(l)} />)}
      </section>

      <SectionTitle>Evolução e categorias</SectionTitle>
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Receitas x despesas por mês</CardTitle></CardHeader>
          <CardContent><IncomeExpenseChart data={d.series.map((p) => ({ label: monthShort(p.month), income: p.income, expense: p.expense }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Despesas por categoria</CardTitle></CardHeader>
          <CardContent>{d.topExpenses.length === 0 ? <p className="py-16 text-center text-sm text-slate">Sem despesas no período.</p> : <CategoryPie data={d.topExpenses.map((c) => ({ name: c.name, value: c.total, color: c.color }))} />}</CardContent>
        </Card>
      </div>

      <SectionTitle>Orçamento e comparativos</SectionTitle>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Mês atual × anterior</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between"><span className="text-slate">Despesas</span><span className="tabular-nums">{formatBRL(x.compare.currentExpense)} <span className="text-xs text-slate">({varPct(x.compare.currentExpense, x.compare.previousExpense)} vs {formatBRL(x.compare.previousExpense)})</span></span></div>
            <div className="flex justify-between"><span className="text-slate">Receitas</span><span className="tabular-nums">{formatBRL(x.compare.currentIncome)} <span className="text-xs text-slate">({varPct(x.compare.currentIncome, x.compare.previousIncome)} vs {formatBRL(x.compare.previousIncome)})</span></span></div>
            <div>
              <p className="mb-1 text-xs text-slate">Categorias que mais subiram</p>
              {x.compare.up.length === 0 ? <p className="text-xs text-slate">Nenhuma.</p> : x.compare.up.map((c) => <div key={c.name} className="flex justify-between"><span>{c.name}</span><span className="tabular-nums text-danger">{sign(c.delta)}</span></div>)}
            </div>
            <div>
              <p className="mb-1 text-xs text-slate">Categorias que mais caíram</p>
              {x.compare.down.length === 0 ? <p className="text-xs text-slate">Nenhuma.</p> : x.compare.down.map((c) => <div key={c.name} className="flex justify-between"><span>{c.name}</span><span className="tabular-nums text-success">{sign(c.delta)}</span></div>)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Gastos fixos × variáveis</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {d.expenseMonth <= 0 ? <p className="text-slate">Sem despesas no período.</p> : (
              <>
                <ProgressBar pct={(x.fixed.fixed / d.expenseMonth) * 100} tone="bg-cyan" />
                <div className="flex justify-between"><span className="text-slate">Fixos (recorrentes)</span><span className="tabular-nums">{formatBRL(x.fixed.fixed)}</span></div>
                <div className="flex justify-between"><span className="text-slate">Variáveis</span><span className="tabular-nums">{formatBRL(x.fixed.variable)}</span></div>
                <p className="text-xs text-slate">{x.fixed.shareOfIncome === null ? "Sem receitas no período para comparar." : `Os fixos comprometem ${pct0(x.fixed.shareOfIncome * 100)} da renda do período.`}</p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Orçamento do mês</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {rule ? (
              <div className="space-y-2 border-b border-line/60 pb-3">
                <p className="text-xs text-slate">Regra {rule.rule.essentialPct}/{rule.rule.investPct}/{rule.rule.freePct} sobre a receita prevista de {formatBRL(rule.income)}</p>
                {rule.groups.map((g) => (
                  <div key={g.key} className="space-y-1">
                    <div className="flex justify-between"><span>{g.label} ({g.pct}%)</span><span className="tabular-nums text-slate">{formatBRL(g.actual)} / {formatBRL(g.target)}</span></div>
                    <ProgressBar pct={g.used} tone={g.key === "invest" ? "bg-success" : undefined} />
                  </div>
                ))}
              </div>
            ) : null}
            {budgets.rows.length === 0 ? <p className="text-slate">{rule ? "Sem orçamentos por categoria." : "Nenhum orçamento definido."} <a className="text-cyan underline" href="/planejamento">{rule ? "Ver planejamento" : "Criar no Planejamento"}</a></p> : (
              <>
                <ProgressBar pct={budgetTotal > 0 ? (budgetSpent / budgetTotal) * 100 : 0} />
                <div className="flex justify-between"><span className="text-slate">Gasto ÷ planejado</span><span className="tabular-nums">{formatBRL(budgetSpent)} / {formatBRL(budgetTotal)}</span></div>
                {worstBudget ? <p className="text-xs text-slate">Mais consumida: {worstBudget.categoryName} ({pct0(worstBudget.pct)}).</p> : null}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <SectionTitle>Cartões e vencimentos</SectionTitle>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Limite usado por cartão</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            {x.cards.length === 0 ? <p className="text-slate">Nenhum cartão cadastrado.</p> : x.cards.map((c) => (
              <div key={c.id} className="space-y-1.5">
                <div className="flex justify-between"><Link href={`/cartoes/${c.id}`} className="hover:underline">{c.name}</Link><span className="tabular-nums text-slate">{formatBRL(c.used)} de {formatBRL(c.limit)} · {pct0(c.pct)}</span></div>
                <ProgressBar pct={c.pct} />
                <p className="text-xs text-slate">Disponível: {formatBRL(c.available)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Próximas faturas e contas a vencer</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-line/60 p-3"><p className="text-xs text-slate">Vence em 7 dias ({x.dueSoon.next7Count})</p><p className="mt-1 font-display text-lg font-semibold tabular-nums">{formatBRL(x.dueSoon.next7)}</p></div>
              <div className="rounded-lg border border-line/60 p-3"><p className="text-xs text-slate">Atrasado ({x.dueSoon.overdueCount})</p><p className={`mt-1 font-display text-lg font-semibold tabular-nums ${x.dueSoon.overdue > 0 ? "text-danger" : ""}`}>{formatBRL(x.dueSoon.overdue)}</p></div>
            </div>
            {x.invoices.length === 0 ? <p className="text-slate">Nenhuma fatura em aberto.</p> : (
              <ul className="divide-y divide-line/60">
                {x.invoices.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 py-2"><span className="w-20 shrink-0 text-slate">{formatDateBR(i.dueDate)}</span><span className="grow">Fatura {i.cardName}</span>{i.overdue ? <Badge tone="danger">Atrasada</Badge> : null}<span className="w-28 text-right tabular-nums">{formatBRL(i.open)}</span></li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <SectionTitle>Patrimônio</SectionTitle>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Evolução do patrimônio líquido</CardTitle></CardHeader>
          <CardContent><LineSeriesChart data={evolution.map((e) => ({ label: monthShort(e.month), netWorth: e.netWorth, assets: e.assets, debts: e.debts }))} lines={[{ key: "netWorth", name: "Patrimônio líquido", color: "#19C6D2" }, { key: "assets", name: "Ativos", color: "#18B981" }, { key: "debts", name: "Dívidas", color: "#F05B6E" }]} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Onde está o patrimônio</CardTitle></CardHeader>
          <CardContent>
            {x.composition.accounts + x.composition.investments + x.composition.otherAssets <= 0 ? <p className="py-16 text-center text-sm text-slate">Sem ativos cadastrados.</p> : (
              <CategoryPie label="Gráfico de composição do patrimônio" data={[{ name: "Contas", value: Math.max(x.composition.accounts, 0), color: "#1769FF" }, { name: "Investimentos", value: x.composition.investments, color: "#19C6D2" }, { name: "Bens", value: x.composition.otherAssets, color: "#18B981" }].filter((v) => v.value > 0)} />
            )}
            <p className="mt-2 text-xs text-slate">Dívidas (cartão e financiamentos): {formatBRL(x.composition.debts)}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle>Caixinhas e aportes</CardTitle></CardHeader>
        <CardContent>
          {x.savings.length === 0 ? <p className="text-sm text-slate">Nenhum investimento cadastrado. <Link className="text-cyan underline" href="/investimentos">Ir para Investimentos</Link></p> : (
            <ul className="divide-y divide-line/60 text-sm">
              {x.savings.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                  <Link href={`/investimentos/${s.id}`} className="grow hover:underline">{s.name}</Link>
                  <span className="text-xs text-slate">Aportado no mês: {formatBRL(s.monthContributed)}</span>
                  <span className="text-xs text-slate">{s.nextDate ? `Próximo aporte: ${formatDateBR(s.nextDate)} · ${formatBRL(s.nextAmount ?? 0)}` : "Sem aporte automático"}</span>
                  <span className="w-28 text-right tabular-nums">{formatBRL(s.currentValue)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader><CardTitle>Próximos vencimentos (14 dias) e atrasados</CardTitle></CardHeader>
        <CardContent>
          {d.upcoming.length === 0 ? <p className="text-sm text-slate">Nada a vencer nos próximos 14 dias.</p> : (
            <ul className="divide-y divide-line/60">
              {d.upcoming.map((u) => (
                <li key={u.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="w-20 shrink-0 text-slate">{formatDateBR(u.dueDate)}</span><span className="grow">{u.description}</span>
                  {u.overdue ? <Badge tone="danger">Atrasado</Badge> : null}<Badge tone={u.kind === "income" ? "success" : "neutral"}>{u.kind === "income" ? "Receber" : "Pagar"}</Badge>
                  <span className="w-28 text-right tabular-nums">{formatBRL(u.open)}</span>
                </li>))}
            </ul>)}
        </CardContent>
      </Card>
    </>
  );
}
