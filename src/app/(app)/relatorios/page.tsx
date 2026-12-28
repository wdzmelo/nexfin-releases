import { DateRangePicker } from "@/components/form/date-range-picker";
import type { Metadata } from "next";
import { FileDown } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { NexFinLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { LineSeriesChart } from "@/components/charts/charts";
import { PrintButton } from "@/components/form/print-button";
import { DreTable } from "@/features/finance/components/dre-table";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ensureInvestmentPlans } from "@/server/finance/investments";
import { buildReport, defaultPeriod, REPORT_TYPES, type ReportType } from "@/server/finance/export";
import { cashflow } from "@/server/finance/reports";
import { ensureRecurrences, RECURRENCE_HORIZON_DAYS } from "@/server/finance/transactions";
import { addDays, firstDayOfMonth, formatDateBR, isValidISODate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { monthShort } from "@/lib/labels";

export const metadata: Metadata = { title: "Relatórios" };

const TABS: Record<ReportType, string> = { dre: "DRE gerencial", fluxo: "Fluxo de caixa", lancamentos: "Lançamentos", contas: "Saldos por conta" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ tipo?: string; de?: string; ate?: string }> }) {
  const [{ workspaceId: ws }, ctx, sp] = await Promise.all([requireWorkspace(), getFinanceContext(), searchParams]);
  const tipo = (REPORT_TYPES as readonly string[]).includes(sp.tipo ?? "") ? (sp.tipo as ReportType) : "dre";
  const def = defaultPeriod(todayISO());
  const from = sp.de && isValidISODate(sp.de) ? sp.de : def.from;
  const to = sp.ate && isValidISODate(sp.ate) ? sp.ate : def.to;
  const db = await getDb();
  await ensureInvestmentPlans(db, ws, todayISO());
  await ensureRecurrences(db, ws, null, addDays(todayISO(), RECURRENCE_HORIZON_DAYS));
  const table = await buildReport(db, ws, ctx, tipo, from, to, 6);
  const flow = tipo === "fluxo" ? await cashflow(db, ws, ctx, firstDayOfMonth(from), 6) : null;
  const q = new URLSearchParams({ tipo, de: from, ate: to });
  const fmt = (c: { type: string }, v: string | number | null) => (v === null || v === "" ? "" : c.type === "money" ? formatBRL(Number(v)) : c.type === "date" ? formatDateBR(String(v)) : String(v));
  const boldRow = (r: Record<string, string | number | null>) => tipo === "dre" && /^(Total|RESULTADO|RECEITAS|DESPESAS)/.test(String(r.section)) || r.name === "TOTAL" || r.month === "Saldo inicial";

  return (
    <>
      {/* Só na impressão/PDF: marca monocromática sobre fundo branco. */}
      <NexFinLogo variant="mono-dark" width={150} className="mb-4 !hidden print:!flex" />
      <PageHeader title="Relatórios" description="Relatórios gerenciais calculados dos seus lançamentos. Exporte para Excel ou CSV, ou imprima/salve em PDF." />
      <nav className="no-print mb-4 flex flex-wrap gap-2" aria-label="Tipo de relatório">
        {REPORT_TYPES.map((t) => (<Button key={t} asChild variant={t === tipo ? "primary" : "secondary"} size="sm"><a href={`/relatorios?tipo=${t}&de=${from}&ate=${to}`}>{TABS[t]}</a></Button>))}
      </nav>
      <form method="get" className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4" aria-label="Período">
        <input type="hidden" name="tipo" value={tipo} />
        <DateRangePicker from={from} to={to} allowAll={false} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button asChild variant="secondary"><a href={`/api/export?${q}&formato=xlsx`}><FileDown aria-hidden />Excel</a></Button>
          <Button asChild variant="secondary"><a href={`/api/export?${q}&formato=csv`}><FileDown aria-hidden />CSV</a></Button>
          <PrintButton />
        </div>
      </form>

      <Card>
        <CardHeader><CardTitle className="font-display text-lg">{table.title}</CardTitle><p className="text-sm text-slate">{table.subtitle}</p></CardHeader>
        <CardContent>
          {table.rows.length === 0 || (tipo !== "contas" && table.rows.length <= 1 && tipo !== "fluxo") ? (
            <EmptyState icon={FileDown} title="Sem dados no período" description="Não há lançamentos neste período e ambiente. Ajuste as datas ou registre lançamentos." />
          ) : (
            <>
              {flow ? <div className="mb-6"><LineSeriesChart data={flow.rows.map((r) => ({ label: monthShort(r.month), balance: r.balance, net: r.net }))} lines={[{ key: "balance", name: "Saldo acumulado", color: "#19C6D2" }, { key: "net", name: "Variação do mês", color: "#1769FF" }]} /></div> : null}
              {tipo === "dre" ? <DreTable rows={table.rows as { section: string; category: string; value: number | null }[]} /> : (
              <TableWrap><Table>
                <thead><tr>{table.columns.map((c) => <Th key={c.key} align={c.type === "money" ? "right" : undefined}>{c.header}</Th>)}</tr></thead>
                <tbody>{table.rows.map((r, i) => (
                  <tr key={i} className={boldRow(r) ? "bg-midnight/40 font-semibold" : undefined}>
                    {table.columns.map((c) => { const v = r[c.key] ?? null; return <Td key={c.key} align={c.type === "money" ? "right" : undefined} className={c.type === "money" && Number(v) < 0 ? "text-danger" : undefined}>{fmt(c, v)}</Td>; })}
                  </tr>))}</tbody>
              </Table></TableWrap>)}
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
