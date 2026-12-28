import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChartLine } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { ConfirmAction } from "@/components/form/confirm-action";
import { DateRangePicker } from "@/components/form/date-range-picker";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ASSET_CLASS_LABELS, ensureInvestmentPlans, listAssets, listMovements, listPlans } from "@/server/finance/investments";
import { formatDateBR, isValidISODate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { monthLabel } from "@/lib/labels";
import { removeMovement } from "@/features/finance/actions-more";
import { loadLookups } from "@/features/finance/options";
import { InvestmentActions, MOVE_LABEL, PlanLines } from "@/features/finance/components/investment-actions";

export const metadata: Metadata = { title: "Aportes do investimento" };

const FILTERS = [["todos", "Todos"], ["aportes", "Aportes"], ["resgates", "Resgates"], ["rendimentos", "Rendimentos"]] as const;
const KIND_OF: Record<string, string> = { aportes: "contribution", resgates: "withdrawal", rendimentos: "yield" };

export default async function InvestmentDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tipo?: string; de?: string; ate?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const filtro = sp.tipo && sp.tipo in KIND_OF ? sp.tipo : "todos";
  const from = sp.de && isValidISODate(sp.de) ? sp.de : undefined;
  const to = sp.ate && isValidISODate(sp.ate) ? sp.ate : undefined;
  const qs = (tipo: string) => { const p = new URLSearchParams(); if (tipo !== "todos") p.set("tipo", tipo); if (from) p.set("de", from); if (to) p.set("ate", to); const q = p.toString(); return q ? `?${q}` : ""; };
  const [{ workspaceId: ws }, ctx] = await Promise.all([requireWorkspace(), getFinanceContext()]);
  const db = await getDb();
  await ensureInvestmentPlans(db, ws, todayISO());
  const asset = (await listAssets(db, ws, ctx, "investments")).find((a) => a.id === id);
  if (!asset) notFound();
  const l = await loadLookups(ws);
  const plans = (await listPlans(db, ws, [id])).get(id) ?? [];
  const all = await listMovements(db, ws, id);
  // Ordem cronológica (mais antigo em cima), agrupada por mês, como nas faturas do cartão.
  const shown = all.filter((m) => (filtro === "todos" || m.kind === KIND_OF[filtro]) && (!from || m.date >= from) && (!to || m.date <= to)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const months = new Map<string, typeof shown>();
  for (const m of shown) { const k = `${m.date.slice(0, 7)}-01`; months.set(k, [...(months.get(k) ?? []), m]); }
  const sum = (rows: typeof shown, kind: string) => rows.filter((m) => m.kind === kind).reduce((s, m) => s + m.amount, 0);

  return (
    <>
      <PageHeader title={asset.name} description={`${ASSET_CLASS_LABELS[asset.class]} · aportado ${formatBRL(asset.netContributed)} · valor atual ${formatBRL(asset.currentValue)} · resultado informado ${formatBRL(asset.result)}`} />
      <div className="mb-2 flex flex-wrap gap-3">
        <InvestmentActions assetId={id} name={asset.name} accountOptions={l.accountOptionsAny} />
        <Button asChild variant="ghost"><Link href="/investimentos">Voltar aos investimentos</Link></Button>
      </div>
      <div className="mb-4"><PlanLines plans={plans} /></div>
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar movimentos">
        <span className="text-xs text-slate">Mostrar:</span>
        {FILTERS.map(([v, label]) => (
          <Button key={v} asChild size="sm" variant={filtro === v ? "secondary" : "ghost"}>
            <Link href={`/investimentos/${id}${qs(v)}`} aria-current={filtro === v ? "true" : undefined}>{label}</Link>
          </Button>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden />
        <DateRangePicker from={from} to={to} />
        {shown.length > 0 ? <span className="ml-auto text-sm text-slate">{shown.length} {shown.length === 1 ? "movimento" : "movimentos"} no filtro</span> : null}
      </div>
      {months.size === 0 ? (
        <Card><EmptyState icon={ChartLine} title={all.length === 0 ? "Nenhum movimento ainda" : "Nada neste filtro ou período"} description={all.length === 0 ? "Use “Movimento” para registrar um aporte, ou “Aporte mensal” para que ele aconteça sozinho todo mês." : "Troque o tipo ou o período acima para ver os outros movimentos."} /></Card>
      ) : (
        <div className="space-y-4">
          {[...months.entries()].map(([month, rows]) => (
            <Card key={month}>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line p-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-snow first-letter:uppercase">{monthLabel(month)}</h2>
                  <p className="text-xs text-slate">{rows.length} {rows.length === 1 ? "movimento" : "movimentos"}</p>
                </div>
                <dl className="ml-auto grid grid-cols-3 gap-4 text-right text-xs">
                  <div><dt className="text-slate">Aportes</dt><dd className="text-sm text-snow">{formatBRL(sum(rows, "contribution"))}</dd></div>
                  <div><dt className="text-slate">Resgates</dt><dd className="text-sm text-snow">{formatBRL(sum(rows, "withdrawal"))}</dd></div>
                  <div><dt className="text-slate">Rendimentos</dt><dd className="text-sm text-snow">{formatBRL(sum(rows, "yield"))}</dd></div>
                </dl>
              </div>
              <TableWrap><Table>
                <thead><tr><Th>Data</Th><Th>Tipo</Th><Th>Conta</Th><Th>Observações</Th><Th align="right">Valor</Th><Th>Ações</Th></tr></thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.id}>
                      <Td className="whitespace-nowrap">{formatDateBR(m.date)}</Td>
                      <Td><Badge tone={m.kind === "withdrawal" ? "warning" : m.kind === "yield" ? "success" : "neutral"}>{MOVE_LABEL[m.kind]}</Badge>{m.automatic ? <span className="ml-2 text-xs text-slate">automático</span> : null}</Td>
                      <Td className="text-slate">{m.accountName ? `${m.kind === "withdrawal" ? "para" : "de"} ${m.accountName}` : "—"}</Td>
                      <Td className="text-slate">{m.notes && m.notes !== "Aporte mensal automático" ? m.notes : "—"}</Td>
                      <Td align="right">{formatBRL(m.amount)}</Td>
                      <Td><ConfirmAction label="Excluir movimento" icon="trash" title="Excluir movimento?" description={m.accountName ? `O valor do aporte/resgate será recalculado e o saldo da conta ${m.accountName} volta ao que era antes.${m.automatic ? " Este aporte automático não será gerado de novo." : ""}` : "O valor aportado/resgatado deste ativo será recalculado."} confirmLabel="Excluir" danger action={removeMovement.bind(null, m.id)} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table></TableWrap>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
