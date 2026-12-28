import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { Receipt } from "lucide-react";
import { requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { listCards, listInvoicePurchases, listInvoices } from "@/server/finance/cards";
import { listPayments } from "@/server/finance/transactions";
import { formatDateBR, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { monthLabel, STATUS_LABELS } from "@/lib/labels";
import { buyOnCard, payInvoice, removePayment, removeTx } from "@/features/finance/actions-tx";
import { loadLookups } from "@/features/finance/options";
import { paymentFields } from "@/features/finance/forms";

export const metadata: Metadata = { title: "Faturas do cartão" };

export default async function CardDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fatura?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const filtro = sp.fatura === "abertas" || sp.fatura === "pagas" || sp.fatura === "futuras" ? sp.fatura : "todas";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { workspaceId: ws } = await requireWorkspace();
  const db = await getDb();
  const card = (await listCards(db, ws, "consolidated", true)).find((c) => c.id === id);
  if (!card) notFound();
  const l = await loadLookups(ws);
  // Ordem cronológica (janeiro em cima, dezembro embaixo); filtro por situação: pagas × em aberto (abertas + fechadas não pagas).
  const invoices = (await listInvoices(db, ws, id))
    .sort((a, b) => (a.referenceMonth < b.referenceMonth ? -1 : a.referenceMonth > b.referenceMonth ? 1 : 0))
    .filter((i) => (filtro === "pagas" ? i.status === "paid" : filtro === "abertas" ? i.status === "open" || i.status === "closed" : filtro === "futuras" ? i.status === "upcoming" : true));
  const detail = await Promise.all(invoices.map(async (i) => ({ i, purchases: await listInvoicePurchases(db, ws, i.id), pays: await listPayments(db, ws, { invoiceId: i.id }) })));

  return (
    <>
      <PageHeader title={card.name} description={`Limite ${formatBRL(card.limit)} · usado ${formatBRL(card.committed)} · disponível ${formatBRL(card.available)} · fecha dia ${card.closingDay} e vence dia ${card.dueDay}`} />
      <div className="mb-4 flex flex-wrap gap-3">
        <FormDialog title={`Nova compra em ${card.name}`} description="A compra entra na fatura conforme o dia de fechamento. Parcelas vão para as faturas seguintes." fields={[
          { name: "description", label: "Descrição", type: "text", required: true },
          { name: "amount", label: "Valor total (R$)", type: "money", required: true, half: true },
          { name: "installments", label: "Parcelas", type: "number", defaultValue: "1", half: true, hint: "1 = à vista" },
          { name: "competenceDate", label: "Data da compra", type: "date", required: true, defaultValue: todayISO(), half: true },
          { name: "categoryId", label: "Categoria", type: "select", options: l.categoryOptions("expense"), half: true },
          { name: "notes", label: "Observações", type: "textarea" },
        ]} action={buyOnCard.bind(null, id)} triggerLabel="Nova compra" triggerIcon="plus" submitLabel="Lançar compra" />
        <Button asChild variant="ghost"><Link href="/cartoes">Voltar aos cartões</Link></Button>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar faturas">
        <span className="text-xs text-slate">Faturas:</span>
        {([["todas", "Todas"], ["abertas", "Em aberto"], ["futuras", "Futuras"], ["pagas", "Pagas"]] as const).map(([v, label]) => (
          <Button key={v} asChild size="sm" variant={filtro === v ? "secondary" : "ghost"}>
            <Link href={v === "todas" ? `/cartoes/${id}` : `/cartoes/${id}?fatura=${v}`} aria-current={filtro === v ? "true" : undefined}>{label}</Link>
          </Button>
        ))}
      </div>
      {detail.length === 0 ? <Card><EmptyState icon={Receipt} title={filtro === "todas" ? "Sem faturas ainda" : filtro === "pagas" ? "Nenhuma fatura paga" : filtro === "futuras" ? "Nenhuma fatura futura" : "Nenhuma fatura em aberto"} description={filtro === "todas" ? "A primeira compra neste cartão cria a fatura automaticamente." : "Troque o filtro em \"Faturas\" para ver as outras."} /></Card> : (
        <div className="space-y-4">
          {detail.map(({ i, purchases, pays }) => {
            const st = STATUS_LABELS[i.status];
            return (
              <Card key={i.id}>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line p-4">
                  <div><h2 className="font-display text-base font-semibold text-snow first-letter:uppercase">{monthLabel(i.referenceMonth)}</h2><p className="text-xs text-slate">Fecha {formatDateBR(i.closingDate)} · vence {formatDateBR(i.dueDate)}</p></div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                  <dl className="ml-auto grid grid-cols-3 gap-4 text-right text-xs"><div><dt className="text-slate">Total</dt><dd className="text-sm text-snow">{formatBRL(i.total)}</dd></div><div><dt className="text-slate">Pago</dt><dd className="text-sm text-success">{formatBRL(i.paid)}</dd></div><div><dt className="text-slate">Em aberto</dt><dd className="text-sm text-snow">{formatBRL(i.open)}</dd></div></dl>
                  {i.open > 0 && i.status !== "upcoming" ? <FormDialog title="Pagar fatura" description={`${monthLabel(i.referenceMonth)} — em aberto: ${formatBRL(i.open)}. O pagamento sai da conta escolhida e não conta como nova despesa.`} fields={paymentFields(l, { open: i.open, accountId: null, defaultAccountId: card.defaultPaymentAccountId })} action={payInvoice.bind(null, i.id)} triggerLabel="Pagar fatura" triggerIcon="wallet" triggerSize="sm" submitLabel="Pagar" /> : null}
                </div>
                {purchases.length > 0 ? (
                  <TableWrap><Table><thead><tr><Th>Data</Th><Th>Compra</Th><Th>Categoria</Th><Th align="right">Valor</Th><Th>Ações</Th></tr></thead><tbody>
                    {purchases.map((p) => (
                      <tr key={p.id} className={p.canceled ? "opacity-50 line-through" : undefined}>
                        <Td className="whitespace-nowrap">{formatDateBR(p.competenceDate)}</Td><Td>{p.description}{p.installment ? <span className="ml-2 text-xs text-slate">parcela {p.installment}</span> : null}</Td><Td className="text-slate">{p.categoryName ?? "—"}</Td><Td align="right">{formatBRL(p.amount)}</Td>
                        <Td>{i.status !== "paid" ? <ConfirmAction label="Excluir compra" icon="trash" title="Excluir compra?" description="A compra sai da fatura e deixa de ocupar o limite. Não dá para desfazer; se precisar, lance de novo." confirmLabel="Excluir" danger action={removeTx.bind(null, p.id, "one")} /> : null}</Td>
                      </tr>))}
                  </tbody></Table></TableWrap>
                ) : <p className="p-4 text-sm text-slate">Nenhuma compra nesta fatura.</p>}
                {pays.length > 0 ? <div className="border-t border-line p-4 text-xs text-slate"><p className="mb-1.5 font-medium text-snow">Pagamentos</p><ul className="space-y-1">{pays.map((p) => (<li key={p.id} className="flex items-center gap-2"><span>{formatDateBR(p.paidOn)} · {p.accountName} · {formatBRL(p.total)}</span><ConfirmAction label="Excluir pagamento" icon="trash" title="Excluir pagamento da fatura?" description="O valor volta para a conta e a fatura volta a ficar em aberto." confirmLabel="Excluir" danger action={removePayment.bind(null, p.id)} /></li>))}</ul></div> : null}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
