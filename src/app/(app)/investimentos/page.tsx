import type { Metadata } from "next";
import { ChartLine } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ASSET_CLASS_LABELS, INVESTMENT_CLASSES, listAssets, listMovements } from "@/server/finance/investments";
import { formatDateBR, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { editAsset, eraseAsset, removeAsset, removeMovement, saveAsset, saveMovement, saveValuation } from "@/features/finance/actions-more";

export const metadata: Metadata = { title: "Investimentos" };
const MOVE = [{ value: "contribution", label: "Aporte" }, { value: "withdrawal", label: "Resgate" }, { value: "yield", label: "Rendimento informado" }];
const MOVE_LABEL = Object.fromEntries(MOVE.map((m) => [m.value, m.label]));

export default async function InvestmentsPage() {
  const [{ workspaceId: ws }, ctx] = await Promise.all([requireWorkspace(), getFinanceContext()]);
  const db = await getDb();
  const assets = await listAssets(db, ws, ctx, "investments");
  const moves = new Map(await Promise.all(assets.map(async (a) => [a.id, await listMovements(db, ws, a.id)] as const)));
  const net = assets.reduce((s, a) => s + a.netContributed, 0), current = assets.reduce((s, a) => s + a.currentValue, 0);

  return (
    <>
      <PageHeader title="Investimentos" description="Acompanhe aportes, resgates e o valor atual de cada investimento. O NexFin nunca presume rentabilidade: só usa valores que você informa." />
      <div className="mb-4">
        <FormDialog title="Novo investimento" fields={[
          { name: "name", label: "Nome", type: "text", required: true, placeholder: "Ex.: CDB Banco X, Tesouro Selic" },
          { name: "class", label: "Classe", type: "select", required: true, options: INVESTMENT_CLASSES.map((c) => ({ value: c, label: ASSET_CLASS_LABELS[c] })), half: true },
          { name: "initialValue", label: "Valor atual (opcional, R$)", type: "money", half: true, hint: "Registra a primeira avaliação." },
          { name: "acquiredOn", label: "Data de início", type: "date", half: true },
          { name: "notes", label: "Observações", type: "textarea" },
        ]} action={saveAsset} triggerLabel="Novo investimento" triggerIcon="plus" submitLabel="Cadastrar" />
      </div>
      {assets.length > 0 ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          {[["Aportado (líquido)", net], ["Valor atual", current], ["Resultado informado", current - net]].map(([label, v]) => (
            <div key={label as string} className="rounded-card border border-line bg-surface px-4 py-3"><p className="text-xs text-slate">{label}</p><p className={`mt-1 font-display text-lg font-semibold ${label === "Resultado informado" && (v as number) < 0 ? "text-danger" : "text-snow"}`}>{formatBRL(v as number)}</p></div>
          ))}
        </div>
      ) : null}
      <Card>
        {assets.length === 0 ? <EmptyState icon={ChartLine} title="Nenhum investimento cadastrado" description="Cadastre seus investimentos e registre aportes, resgates e avaliações. O valor atual vem da última avaliação que você informar." /> : (
          <TableWrap><Table>
            <thead><tr><Th>Investimento</Th><Th>Classe</Th><Th align="right">Aportado</Th><Th align="right">Valor atual</Th><Th align="right">Resultado</Th><Th>Ações</Th></tr></thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.id}>
                  <Td>
                    <div className="font-medium">{a.name}</div>
                    <div className="text-xs text-slate">{a.hasValuation ? `Avaliado em ${formatDateBR(a.valuedOn!)}` : "Sem avaliação: usando aportes + rendimentos informados"}</div>
                    {(moves.get(a.id) ?? []).length > 0 ? (
                      <details className="mt-1 text-xs text-slate"><summary className="cursor-pointer">Movimentos ({moves.get(a.id)!.length})</summary>
                        <ul className="mt-1 space-y-1">{moves.get(a.id)!.map((m) => (<li key={m.id} className="flex items-center gap-2"><span>{formatDateBR(m.date)} · {MOVE_LABEL[m.kind]} · {formatBRL(m.amount)}</span><ConfirmAction label="Excluir movimento" icon="trash" title="Excluir movimento?" description="O valor aportado/resgatado deste ativo será recalculado." confirmLabel="Excluir" danger action={removeMovement.bind(null, m.id)} /></li>))}</ul>
                      </details>) : null}
                  </Td>
                  <Td><Badge>{ASSET_CLASS_LABELS[a.class]}</Badge></Td>
                  <Td align="right">{formatBRL(a.netContributed)}</Td><Td align="right">{formatBRL(a.currentValue)}</Td>
                  <Td align="right" className={a.result < 0 ? "text-danger" : a.result > 0 ? "text-success" : ""}>{formatBRL(a.result)}</Td>
                  <Td><div className="flex flex-wrap gap-1">
                    <FormDialog title={`Movimento: ${a.name}`} fields={[{ name: "kind", label: "Tipo", type: "select", required: true, options: MOVE, defaultValue: "contribution", half: true }, { name: "amount", label: "Valor (R$)", type: "money", required: true, half: true }, { name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO() }, { name: "notes", label: "Observações", type: "text" }]} action={saveMovement.bind(null, a.id)} triggerLabel="Movimento" triggerIcon="plus" triggerVariant="secondary" triggerSize="sm" />
                    <FormDialog title={`Avaliação: ${a.name}`} description="Informe o valor do investimento em uma data (ex.: saldo do extrato da corretora)." fields={[{ name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO(), half: true }, { name: "value", label: "Valor (R$)", type: "money", required: true, half: true }]} action={saveValuation.bind(null, a.id)} triggerLabel="Avaliar" triggerIcon="check" triggerVariant="secondary" triggerSize="sm" />
                    <FormDialog title="Editar investimento" fields={[
                      { name: "name", label: "Nome", type: "text", required: true, defaultValue: a.name },
                      { name: "class", label: "Classe", type: "select", required: true, options: INVESTMENT_CLASSES.map((c) => ({ value: c, label: ASSET_CLASS_LABELS[c] })), defaultValue: a.class, half: true },
                      { name: "acquiredOn", label: "Data de início", type: "date", defaultValue: a.acquiredOn ?? "", half: true },
                      { name: "notes", label: "Observações", type: "textarea", defaultValue: a.notes ?? "" },
                    ]} action={editAsset.bind(null, a.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly />
                    <ConfirmAction label="Arquivar" icon="archive" title="Arquivar investimento?" description="Ele deixa de contar no patrimônio e nas listas. O histórico é mantido." confirmLabel="Arquivar" action={removeAsset.bind(null, a.id)} />
                    <ConfirmAction label="Excluir" icon="trash" title="Excluir investimento?" description="Apaga o investimento com todas as avaliações e movimentos dele. Não dá para desfazer. Para só tirar da lista mantendo o histórico, use Arquivar." confirmLabel="Excluir" danger action={eraseAsset.bind(null, a.id)} />
                  </div></Td>
                </tr>))}
            </tbody>
          </Table></TableWrap>
        )}
      </Card>
      <Alert tone="info" className="mt-4">Para mover dinheiro de uma conta para um investimento, registre também uma transferência para uma conta do tipo “Conta de investimento”: o aporte aqui acompanha o investimento, mas não altera o saldo das suas contas.</Alert>
    </>
  );
}
