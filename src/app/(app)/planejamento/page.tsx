import type { Metadata } from "next";
import { ChevronRight, Target } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { listBudgets } from "@/server/finance/planning";
import { budgetRuleProgress } from "@/server/finance/budget-rule";
import { ProgressBar } from "@/components/ui/progress-bar";
import { addMonthsClamped, firstDayOfMonth, formatDateBR, isValidISODate, lastDayOfMonth, todayISO } from "@/lib/dates";
import { DateRangePicker } from "@/components/form/date-range-picker";
import { rangeLabel } from "@/lib/range-label";
import { formatBRL, formatPct } from "@/lib/money";
import { monthLabel } from "@/lib/labels";
import { copyBudgets, disableRule, editBudget, enableRule, removeBudget, saveBudget, saveRule } from "@/features/finance/actions-more";
import { loadLookups } from "@/features/finance/options";
import { reais } from "@/features/finance/forms";

export const metadata: Metadata = { title: "Planejamento financeiro" };

export default async function PlanningPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  const [{ workspaceId: ws }, ctx, sp] = await Promise.all([requireWorkspace(), getFinanceContext(), searchParams]);
  const today = todayISO();
  const from = sp.de && isValidISODate(sp.de) ? sp.de : firstDayOfMonth(today);
  const to = sp.ate && isValidISODate(sp.ate) && sp.ate >= from ? sp.ate : sp.de && isValidISODate(sp.de) ? lastDayOfMonth(from) : lastDayOfMonth(today);
  const month = firstDayOfMonth(from);
  const months: string[] = [];
  for (let m = month; m <= to && months.length < 24; m = addMonthsClamped(m, 1)) months.push(m);
  const multi = months.length > 1;
  const db = await getDb();
  const perMonth = await Promise.all(months.map(async (m) => ({ m, ...(await listBudgets(db, ws, ctx, m)) })));
  const rows = perMonth.flatMap((x) => x.rows.map((r) => ({ ...r, month: x.m })));
  const unbudgetedMap = new Map<string, number>();
  for (const x of perMonth) for (const u of x.unbudgeted) unbudgetedMap.set(u.name, (unbudgetedMap.get(u.name) ?? 0) + u.spent);
  const unbudgeted = [...unbudgetedMap].map(([name, spent]) => ({ name, spent })).sort((a, b) => b.spent - a.spent);
  const [l, ruleP] = await Promise.all([loadLookups(ws), budgetRuleProgress(db, ws, ctx, month)]);
  const totalBudget = rows.reduce((s, r) => s + r.budget, 0), totalSpent = rows.reduce((s, r) => s + r.spent, 0);
  const alerts = rows.filter((r) => r.state !== "ok");

  return (
    <>
      <PageHeader title="Planejamento financeiro" description={`Orçamento mensal por categoria de despesa, comparado com o que você realmente gastou (competência). Período: ${rangeLabel(from, to)}.`} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DateRangePicker from={from} to={to} allowAll={false} />
        <div className="ml-auto flex flex-wrap gap-2">
          <FormDialog title="Definir orçamento" description="Se a categoria já tem orçamento neste mês, o valor é atualizado." fields={[
            { name: "categoryId", label: "Categoria de despesa", type: "select", required: true, options: l.categoryOptions("expense") },
            { name: "amount", label: "Valor orçado (R$)", type: "money", required: true, half: true },
            { name: "threshold", label: "Avisar ao atingir (%)", type: "number", defaultValue: "80", half: true },
            { name: "month", label: "Mês", type: "date", required: true, defaultValue: month, half: true },
          ]} action={saveBudget} triggerLabel="Definir orçamento" triggerIcon="plus" submitLabel="Salvar" />
          <ConfirmAction label="Copiar do mês anterior" iconOnly={false} variant="secondary" title="Copiar orçamentos?" description={`Copia os orçamentos de ${monthLabel(addMonthsClamped(month, -1))} para ${monthLabel(month)} (primeiro mês do período), sem sobrescrever os que você já definiu.`} confirmLabel="Copiar" action={copyBudgets.bind(null, month)} />
        </div>
      </div>

      {ruleP ? (
        <Card className="mb-4">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Regra {ruleP.rule.essentialPct}/{ruleP.rule.investPct}/{ruleP.rule.freePct} de {monthLabel(ruleP.month)}</CardTitle>
            <div className="flex gap-2">
              <FormDialog title="Percentuais da regra" description="Os três precisam somar 100%." fields={[
                { name: "essentialPct", label: "Despesas (%)", type: "number", required: true, defaultValue: String(ruleP.rule.essentialPct), half: true },
                { name: "investPct", label: "Investir e poupar (%)", type: "number", required: true, defaultValue: String(ruleP.rule.investPct), half: true },
                { name: "freePct", label: "Livre (%)", type: "number", required: true, defaultValue: String(ruleP.rule.freePct), half: true },
              ]} action={saveRule} triggerLabel="Alterar percentuais" triggerIcon="pencil" triggerVariant="secondary" submitLabel="Salvar" />
              <ConfirmAction label="Desativar" iconOnly={false} variant="ghost" title="Desativar a regra?" description="Só remove a regra e as metas por grupo. Seus orçamentos por categoria e os lançamentos não mudam." confirmLabel="Desativar" action={disableRule} />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-slate">Receita prevista do mês (recebida + a receber): <span className="font-medium text-snow">{formatBRL(ruleP.income)}</span>. Os percentuais são aplicados sobre esse valor.</p>
            {ruleP.income === 0 ? <Alert tone="info">Não há receitas lançadas neste mês: as metas ficam em R$ 0,00 até você lançar o salário ou outras receitas.</Alert> : null}
            <div className="grid gap-4 md:grid-cols-3">
              {ruleP.groups.map((g) => (
                <div key={g.key} className="space-y-2 rounded-lg border border-line/60 p-4">
                  <div className="flex items-baseline justify-between"><p className="font-medium">{g.label}</p><Badge tone={g.used > 100 && g.key !== "invest" ? "danger" : "neutral"}>{g.pct}%</Badge></div>
                  <ProgressBar pct={g.used} tone={g.key === "invest" ? "bg-success" : undefined} />
                  <dl className="space-y-0.5 text-sm">
                    <div className="flex justify-between"><dt className="text-slate">Meta</dt><dd className="tabular-nums">{formatBRL(g.target)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate">{g.key === "invest" ? "Aportado" : "Gasto"}</dt><dd className="tabular-nums">{formatBRL(g.actual)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate">{g.key === "invest" ? "Falta aportar" : "Resta"}</dt><dd className={`tabular-nums ${g.key !== "invest" && g.remaining < 0 ? "text-danger" : g.key === "invest" && g.remaining <= 0 ? "text-success" : ""}`}>{formatBRL(g.key === "invest" ? Math.max(g.remaining, 0) : g.remaining)}</dd></div>
                  </dl>
                  <details className="group border-t border-line/60 pt-2 text-sm">
                    <summary className="flex cursor-pointer list-none items-center gap-1 text-cyan hover:underline [&::-webkit-details-marker]:hidden"><ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />Ver lançamentos ({g.entries.length})</summary>
                    {g.entries.length === 0 ? <p className="mt-2 text-xs text-slate">Nenhum lançamento neste grupo no mês.</p> : (
                      <ul className="mt-2 divide-y divide-line/60">
                        {g.entries.map((e) => (
                          <li key={e.id} className="flex items-start gap-2 py-2">
                            <span className="w-12 shrink-0 text-xs text-slate">{formatDateBR(e.date).slice(0, 5)}</span>
                            <span className="min-w-0 grow">
                              <span className="block truncate font-medium" title={e.description}>{e.description}</span>
                              <span className="block text-xs text-slate">{e.category} · {e.source}</span>
                              {e.tag ? <span className="mt-0.5 inline-block"><Badge tone="neutral">{e.tag}</Badge></span> : null}
                            </span>
                            <span className={`shrink-0 tabular-nums ${e.amount < 0 && g.key !== "invest" ? "text-success" : ""}`}>{formatBRL(e.amount)}</span>
                          </li>))}
                        <li className="flex justify-between pt-2 font-medium"><span>Total</span><span className="tabular-nums">{formatBRL(g.actual)}</span></li>
                      </ul>
                    )}
                  </details>
                  <p className="text-xs text-slate">{g.key === "essential" ? "Todas as categorias de despesa que não estão em Livre." : g.key === "invest" ? "Aportes do mês em investimentos (menos retiradas)." : ruleP.freeCategories.length ? `Categorias: ${ruleP.freeCategories.join(", ")}.` : "Nenhuma categoria no grupo Livre ainda."}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate">Para mover uma categoria entre Despesas e Livre, edite-a em <a className="text-cyan underline" href="/categorias">Categorias</a> (campo &ldquo;Grupo na regra 50/30/20&rdquo;). {multi ? `Mostrando ${monthLabel(ruleP.month)}, primeiro mês do período.` : ""}</p>
          </CardContent>
        </Card>
      ) : (
        <Card className="mb-4">
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-medium">Regra 50/30/20</p><p className="text-sm text-slate">Divide a receita prevista do mês em Despesas (50%), Investir e poupar (30%) e Livre (20%), e mostra meta × realizado de cada grupo. Você pode alterar os percentuais.</p></div>
            <ConfirmAction label="Ativar regra 50/30/20" iconOnly={false} variant="secondary" title="Ativar a regra 50/30/20?" description="Cria as metas por grupo sobre a receita prevista. Seus orçamentos por categoria continuam como estão." confirmLabel="Ativar" action={enableRule} />
          </CardContent>
        </Card>
      )}

      {alerts.length > 0 ? <Alert tone="error" className="mb-4">{alerts.map((a) => `${a.categoryName}${multi ? ` (${monthLabel(a.month)})` : ""}: ${a.state === "over" ? "estourou" : "perto do limite"} (${formatPct(a.pct)}%)`).join(" · ")}</Alert> : null}

      <Card>
        {rows.length === 0 ? <EmptyState icon={Target} title="Nenhum orçamento no período" description="Defina quanto pretende gastar em cada categoria. O NexFin compara com os gastos reais e avisa quando você se aproxima do limite." /> : (
          <TableWrap><Table>
            <thead><tr><Th>Categoria</Th>{multi ? <Th>Mês</Th> : null}<Th align="right">Orçado</Th><Th align="right">Gasto</Th><Th align="right">Saldo</Th><Th>Uso</Th><Th>Ações</Th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td><div className="font-medium">{r.categoryName}</div></Td>
                  {multi ? <Td className="capitalize text-slate">{monthLabel(r.month)}</Td> : null}
                  <Td align="right">{formatBRL(r.budget)}</Td><Td align="right">{formatBRL(r.spent)}</Td>
                  <Td align="right" className={r.remaining < 0 ? "text-danger" : "text-success"}>{formatBRL(r.remaining)}</Td>
                  <Td className="min-w-40"><div className="flex items-center gap-2"><div className="h-2 grow overflow-hidden rounded-full bg-midnight" role="progressbar" aria-valuenow={Math.min(r.pct, 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uso do orçamento de ${r.categoryName}`}><div className={`h-full ${r.state === "over" ? "bg-danger" : r.state === "alert" ? "bg-warning" : "bg-electric"}`} style={{ width: `${Math.min(r.pct, 100)}%` }} /></div><Badge tone={r.state === "over" ? "danger" : r.state === "alert" ? "warning" : "neutral"}>{formatPct(r.pct)}%</Badge></div></Td>
                  <Td><div className="flex gap-1"><FormDialog title={`Editar orçamento: ${r.categoryName}`} fields={[{ name: "categoryId", label: "Categoria de despesa", type: "select", required: true, options: l.categoryOptions("expense"), defaultValue: r.categoryId }, { name: "amount", label: "Valor orçado (R$)", type: "money", required: true, defaultValue: reais(r.budget), half: true }, { name: "threshold", label: "Avisar ao atingir (%)", type: "number", defaultValue: String(r.threshold), half: true }, { name: "month", label: "Mês", type: "date", required: true, defaultValue: r.month, half: true }]} action={editBudget.bind(null, r.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly /><ConfirmAction label="Excluir" icon="trash" title="Excluir orçamento?" description="Remove apenas este item do planejamento; os lançamentos não são afetados." confirmLabel="Excluir" danger action={removeBudget.bind(null, r.id)} /></div></Td>
                </tr>))}
              <tr className="bg-midnight/40"><Td className="font-semibold">Total</Td>{multi ? <Td /> : null}<Td align="right" className="font-semibold">{formatBRL(totalBudget)}</Td><Td align="right" className="font-semibold">{formatBRL(totalSpent)}</Td><Td align="right" className={`font-semibold ${totalBudget - totalSpent < 0 ? "text-danger" : "text-success"}`}>{formatBRL(totalBudget - totalSpent)}</Td><Td /><Td /></tr>
            </tbody>
          </Table></TableWrap>
        )}
      </Card>
      {unbudgeted.length > 0 ? <Card className="mt-4 p-4"><h2 className="mb-2 text-sm font-semibold text-snow">Gastos sem orçamento no período</h2><ul className="space-y-1 text-sm text-slate">{unbudgeted.map((u) => <li key={u.name} className="flex justify-between"><span>{u.name}</span><span className="text-snow">{formatBRL(u.spent)}</span></li>)}</ul></Card> : null}
    </>
  );
}
