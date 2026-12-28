import type { Metadata } from "next";
import { Landmark } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { ACCOUNT_TYPE_LABELS, accountLinks, accountMovements, listAccounts, type MovementKind } from "@/server/finance/accounts";
import { formatBRL } from "@/lib/money";
import { formatDateBR, todayISO } from "@/lib/dates";
import { ensureInvestmentPlans } from "@/server/finance/investments";
import { Fragment } from "react";
import { archiveAccount, reconcileAccount, removeAccount, saveAccount } from "@/features/finance/actions-core";
import { reais } from "@/features/finance/forms";
import type { FieldDef } from "@/components/form/form-dialog";

export const metadata: Metadata = { title: "Contas bancárias" };

const MOVE_LABEL: Record<MovementKind, { label: string; sign: 1 | -1 }> = {
  income: { label: "Receita", sign: 1 },
  expense: { label: "Despesa", sign: -1 },
  invoice: { label: "Pagamento de fatura", sign: -1 },
  transfer_in: { label: "Transferência recebida", sign: 1 },
  transfer_out: { label: "Transferência enviada", sign: -1 },
};

const TYPE_OPTIONS = Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => ({ value, label }));

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ arquivadas?: string }> }) {
  const [{ workspaceId: ws }, ctx, sp] = await Promise.all([requireWorkspace(), getFinanceContext(), searchParams]);
  const showArchived = sp.arquivadas === "1";
  await ensureInvestmentPlans(await getDb(), ws, todayISO());
  const accounts = await listAccounts(await getDb(), ws, ctx, { includeArchived: showArchived });
  const movements = await accountMovements(await getDb(), ws, accounts.map((a) => a.id));
  const links = await accountLinks(await getDb(), ws, accounts.map((a) => a.id));
  const total = accounts.filter((a) => !a.archived).reduce((s, a) => s + a.currentBalance, 0);
  const archivedTotal = accounts.filter((a) => a.archived).reduce((s, a) => s + a.currentBalance, 0);
  const hasArchived = accounts.some((a) => a.archived);

  const newFields: FieldDef[] = [
    { name: "name", label: "Nome da conta / instituição", type: "text", required: true, placeholder: "Ex.: Nubank, Itaú, Carteira" },
    { name: "type", label: "Tipo", type: "select", required: true, options: TYPE_OPTIONS, defaultValue: "checking", half: true },
    { name: "openingBalance", label: "Saldo inicial (R$)", type: "money", half: true, hint: "Saldo na data em que você começa a usar o NexFin. Use - se estiver negativo." },
    { name: "openedOn", label: "Data do saldo inicial", type: "date", half: true },
    { name: "agency", label: "Agência", type: "text", half: true },
    { name: "accountNumber", label: "Número da conta", type: "text", half: true },
  ];

  return (
    <>
      <PageHeader title="Contas bancárias" description="Contas, carteiras e saldos. O saldo atual é calculado a partir do saldo inicial, dos lançamentos marcados como pagos/recebidos, dos pagamentos de fatura e das transferências." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FormDialog title="Nova conta" fields={newFields} action={saveAccount.bind(null, null)} triggerLabel="Nova conta" triggerIcon="plus" submitLabel="Criar conta" />
        <Button asChild variant="ghost"><a href={showArchived ? "/contas" : "/contas?arquivadas=1"}>{showArchived ? "Ocultar arquivadas" : "Mostrar arquivadas"}</a></Button>
        <span className="ml-auto text-sm text-slate">Saldo total{hasArchived ? " (ativas)" : ""}: <strong className="font-display text-base text-snow">{formatBRL(total)}</strong>{hasArchived ? <> · Arquivadas: <strong className="text-snow">{formatBRL(archivedTotal)}</strong></> : null}</span>
      </div>
      <Card>
        {accounts.length === 0 ? (
          <EmptyState icon={Landmark} title="Nenhuma conta cadastrada" description="Cadastre suas contas (banco, carteira, conta digital) com o saldo inicial. Depois, todo recebimento, pagamento e transferência atualiza o saldo automaticamente." />
        ) : (
          <TableWrap>
            <Table>
              <thead><tr><Th>Conta</Th><Th>Tipo</Th><Th align="right">Saldo inicial</Th><Th align="right">Saldo atual</Th><Th>Ações</Th></tr></thead>
              <tbody>
                {accounts.map((a) => (
                  <Fragment key={a.id}>
                  <tr className={a.archived ? "opacity-50" : undefined}>
                    <Td><div className="font-medium">{a.name}</div>{a.agency || a.accountNumber ? <div className="text-xs text-slate">{[a.agency && `Ag. ${a.agency}`, a.accountNumber && `Conta ${a.accountNumber}`].filter(Boolean).join(" · ")}</div> : null}{a.archived ? <Badge>Arquivada</Badge> : null}</Td>
                    <Td className="text-slate">{ACCOUNT_TYPE_LABELS[a.type]}</Td>
                    <Td align="right" className="text-slate">{formatBRL(a.openingBalance)}</Td>
                    <Td align="right" className={a.currentBalance < 0 ? "text-danger" : "text-snow"}>{formatBRL(a.currentBalance)}</Td>
                    <Td>
                      <div className="flex items-center gap-1">
                        <FormDialog title="Conferir saldo com o extrato" description={`${a.name} — saldo no NexFin: ${formatBRL(a.currentBalance)}`} fields={[{ name: "statement", label: "Saldo no extrato do banco (R$)", type: "money", required: true, hint: "Compara com o saldo do NexFin e mostra a diferença, sem alterar nada." }]} action={reconcileAccount.bind(null, a.id)} triggerLabel="Conferir" triggerIcon="check" triggerVariant="secondary" triggerSize="sm" submitLabel="Comparar" keepOpenWithResult />
                        <FormDialog title="Editar conta" fields={[
                          { name: "name", label: "Nome", type: "text", required: true, defaultValue: a.name },
                          { name: "type", label: "Tipo", type: "select", required: true, options: TYPE_OPTIONS, defaultValue: a.type, half: true },
                          { name: "openingBalance", label: "Saldo inicial (R$)", type: "money", defaultValue: reais(a.openingBalance), half: true },
                          { name: "agency", label: "Agência", type: "text", defaultValue: a.agency ?? "", half: true },
                          { name: "accountNumber", label: "Número da conta", type: "text", defaultValue: a.accountNumber ?? "", half: true },
                        ]} action={saveAccount.bind(null, a.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly />
                        <ConfirmAction label={a.archived ? "Desarquivar" : "Arquivar"} icon={a.archived ? "restore" : "archive"} title={a.archived ? "Desarquivar conta?" : "Arquivar conta?"} description={a.archived ? "A conta volta a aparecer nas listas e formulários." : "A conta sai da lista e dos formulários (lançamentos e transferências). O saldo e o histórico continuam no Dashboard, no Patrimônio e nos relatórios; dá para desarquivar quando quiser."} confirmLabel={a.archived ? "Desarquivar" : "Arquivar"} action={archiveAccount.bind(null, a.id, !a.archived)} />
                        <ConfirmAction label="Excluir" icon="trash" title="Excluir conta?" description="Só é possível excluir contas sem nenhuma movimentação. Esta ação não pode ser desfeita." confirmLabel="Excluir" danger action={removeAccount.bind(null, a.id)} />
                      </div>
                    </Td>
                  </tr>
                  <tr className={a.archived ? "opacity-50" : undefined}>
                    <td colSpan={5} className="px-4 pb-3 pt-0">
                      <details className="group rounded-md border border-line bg-midnight/40 px-3 py-2 text-sm">
                        <summary className="cursor-pointer select-none font-medium text-slate hover:text-snow">Movimentações ({(movements.get(a.id) ?? []).length})</summary>
                        {(movements.get(a.id) ?? []).length === 0 ? (
                          <p className="mt-2 text-slate">Nenhuma movimentação nesta conta ainda.</p>
                        ) : (
                          <ul className="mt-2 divide-y divide-line">
                            {(movements.get(a.id) ?? []).map((m, i) => {
                              const meta = MOVE_LABEL[m.kind];
                              return (
                                <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                                  <span className="w-24 text-slate">{formatDateBR(m.date)}</span>
                                  <span className="min-w-0 flex-1 truncate">{m.description}</span>
                                  <span className={meta.sign > 0 ? "text-success" : "text-danger"}>{meta.label}</span>
                                  <span className={`w-32 text-right tabular-nums ${meta.sign > 0 ? "text-success" : "text-danger"}`}>{meta.sign > 0 ? "+" : "−"}{formatBRL(m.amount)}</span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        {(links.get(a.id)?.cards.length ?? 0) > 0 ? (
                          <div className="mt-3 border-t border-line pt-2">
                            <p className="text-xs font-medium text-slate">Vinculado a esta conta — impede a exclusão da conta</p>
                            <ul className="mt-1 divide-y divide-line">
                              {links.get(a.id)!.cards.map((c) => (
                                <li key={c} className="flex gap-4 py-1.5"><span className="w-24 text-slate">—</span><span>{c}: conta usada para pagar a fatura</span></li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {(movements.get(a.id) ?? []).length >= 30 ? <p className="mt-2 text-xs text-slate">Mostrando as 30 mais recentes.</p> : null}
                      </details>
                    </td>
                  </tr>
                  </Fragment>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
    </>
  );
}
