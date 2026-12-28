import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, BarChart3 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CategoryPie, IncomeExpenseChart } from "@/components/charts/charts";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ensureInvestmentPlans } from "@/server/finance/investments";
import { dashboard, patrimonyEvolution } from "@/server/finance/reports";
import { listBudgets } from "@/server/finance/planning";
import { ensureRecurrences, RECURRENCE_HORIZON_DAYS } from "@/server/finance/transactions";
import { addDays, formatDateBR, todayISO } from "@/lib/dates";
import { formatBRL, formatPct } from "@/lib/money";
import { monthShort } from "@/lib/labels";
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
  const [d, budgets, evolution] = await Promise.all([dashboard(db, ws, ctx, { from, to }), listBudgets(db, ws, ctx, todayISO()), patrimonyEvolution(db, ws, ctx, 2)]);
  const empty = d.accountCount === 0 && d.transactionCount === 0;
  const kpis: { label: string; value: number; tone?: "income" | "expense" | "result"; hint?: string }[] = [
    { label: "Saldo total", value: d.totalBalance, tone: "result", hint: "Soma das contas" },
    { label: "Receitas do período", value: d.incomeMonth, tone: "income", hint: "Por competência" },
    { label: "Despesas do período", value: d.expenseMonth, tone: "expense", hint: "Por competência" },
    { label: "Resultado financeiro", value: d.resultMonth, tone: "result", hint: "Receitas − despesas" },
    { label: "A pagar", value: d.toPay, hint: d.overdueToPay > 0 ? `${formatBRL(d.overdueToPay)} atrasado` : "Despesas não pagas e faturas em aberto" },
    { label: "A receber", value: d.toReceive, hint: d.overdueToReceive > 0 ? `${formatBRL(d.overdueToReceive)} atrasado` : "Receitas ainda não recebidas" },
    { label: "Total investido", value: d.invested },
    { label: "Patrimônio líquido", value: d.netWorth, tone: "result", hint: evolution.length === 2 ? `Mês anterior: ${formatBRL(evolution[0].netWorth)}` : undefined },
  ];
  const alerts = budgets.rows.filter((b) => b.state !== "ok");
  const toneClass = (t: string | undefined, v: number) => (t === "income" ? "text-success" : t === "expense" ? "text-snow" : t === "result" && v < 0 ? "text-danger" : "text-snow");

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

      <section aria-label="Indicadores" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}><CardContent className="space-y-1.5">
            <p className="text-sm text-slate">{k.label}</p>
            <p className={`font-display text-2xl font-semibold ${toneClass(k.tone, k.value)}`}>{formatBRL(k.value)}</p>
            {k.hint ? <p className="text-xs text-slate">{k.hint}</p> : null}
          </CardContent></Card>
        ))}
      </section>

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
