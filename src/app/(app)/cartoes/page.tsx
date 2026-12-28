import type { Metadata } from "next";
import { CreditCard } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { listCards } from "@/server/finance/cards";
import { formatBRL, percentage, formatPct } from "@/lib/money";
import { archiveCard, eraseCard, saveCard } from "@/features/finance/actions-more";
import { loadLookups } from "@/features/finance/options";
import { reais } from "@/features/finance/forms";

export const metadata: Metadata = { title: "Cartões de crédito" };

export default async function CardsPage({ searchParams }: { searchParams: Promise<{ arquivados?: string }> }) {
  const [{ workspaceId: ws }, ctx, sp] = await Promise.all([requireWorkspace(), getFinanceContext(), searchParams]);
  const showArchived = sp.arquivados === "1";
  const cards = await listCards(await getDb(), ws, ctx, showArchived);
  const l = await loadLookups(ws);

  return (
    <>
      <PageHeader title="Cartões de crédito" description="Limite, faturas e compras. A compra conta como despesa na data em que foi feita; o pagamento da fatura só movimenta o caixa." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FormDialog title="Novo cartão" fields={[
          { name: "name", label: "Nome do cartão", type: "text", required: true, placeholder: "Ex.: Nubank Platinum" },
          { name: "brand", label: "Bandeira (opcional)", type: "text", half: true },
          { name: "limit", label: "Limite (R$)", type: "money", required: true, half: true },
          { name: "closingDay", label: "Dia de fechamento", type: "number", required: true, half: true, hint: "Compras até este dia entram na fatura do mês." },
          { name: "dueDay", label: "Dia de vencimento", type: "number", required: true, half: true },
          { name: "defaultPaymentAccountId", label: "Conta padrão para pagar a fatura", type: "select", options: l.accountOptionsAny },
        ]} action={saveCard.bind(null, null)} triggerLabel="Novo cartão" triggerIcon="plus" submitLabel="Criar cartão" />
        <Button asChild variant="ghost"><a href={showArchived ? "/cartoes" : "/cartoes?arquivados=1"}>{showArchived ? "Ocultar arquivados" : "Mostrar arquivados"}</a></Button>
      </div>
      {cards.length === 0 ? (
        <Card><EmptyState icon={CreditCard} title={showArchived ? "Nenhum cartão" : "Nenhum cartão cadastrado"} description={showArchived ? "Não há cartões cadastrados nem arquivados." : "Cadastre seus cartões com limite e datas de fechamento e vencimento. As compras são separadas por fatura automaticamente. Cartões arquivados ficam em \"Mostrar arquivados\"."} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => {
            const used = percentage(c.committed, c.limit);
            return (
              <Card key={c.id} className={c.archived ? "opacity-70" : undefined}>
                <CardContent className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div><h2 className="font-display text-base font-semibold text-snow">{c.name}</h2><p className="text-xs text-slate">{[c.brand].filter(Boolean).join(" · ")}</p></div>
                    <div className="flex flex-wrap justify-end gap-1.5">{c.archived ? <Badge tone="neutral">Arquivado</Badge> : null}<Badge tone={used >= 90 ? "danger" : used >= 70 ? "warning" : "info"}>{formatPct(used)}% do limite</Badge></div>
                  </div>
                  <div>
                    <div className="h-2 overflow-hidden rounded-full bg-midnight" role="progressbar" aria-valuenow={Math.min(used, 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Limite utilizado"><div className={`h-full ${used >= 90 ? "bg-danger" : "bg-electric"}`} style={{ width: `${Math.min(used, 100)}%` }} /></div>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-xs"><div><dt className="text-slate">Limite</dt><dd className="mt-0.5 text-sm text-snow">{formatBRL(c.limit)}</dd></div><div><dt className="text-slate">Usado</dt><dd className="mt-0.5 text-sm text-snow">{formatBRL(c.committed)}</dd></div><div><dt className="text-slate">Disponível</dt><dd className={`mt-0.5 text-sm ${c.available < 0 ? "text-danger" : "text-success"}`}>{formatBRL(c.available)}</dd></div></dl>
                  </div>
                  <p className="text-xs text-slate">Fecha dia {c.closingDay} · vence dia {c.dueDay} · melhor dia de compra: dia {c.closingDay >= 31 ? 1 : c.closingDay + 1}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm"><a href={`/cartoes/${c.id}`}>Faturas e compras</a></Button>
                    <FormDialog title="Editar cartão" fields={[
                      { name: "name", label: "Nome", type: "text", required: true, defaultValue: c.name },
                      { name: "brand", label: "Bandeira", type: "text", defaultValue: c.brand ?? "", half: true },
                      { name: "limit", label: "Limite (R$)", type: "money", required: true, defaultValue: reais(c.limit), half: true },
                      { name: "closingDay", label: "Dia de fechamento", type: "number", required: true, defaultValue: String(c.closingDay), half: true, hint: "O melhor dia de compra é o dia seguinte ao fechamento. Vale para novas compras; faturas em aberto têm as datas ajustadas." },
                      { name: "dueDay", label: "Dia de vencimento", type: "number", required: true, defaultValue: String(c.dueDay), half: true },
                      { name: "defaultPaymentAccountId", label: "Conta padrão da fatura", type: "select", options: l.accountOptionsAny, defaultValue: c.defaultPaymentAccountId ?? "" },
                    ]} action={saveCard.bind(null, c.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly />
                    <ConfirmAction label={c.archived ? "Desarquivar" : "Arquivar"} icon={c.archived ? "restore" : "archive"} title={c.archived ? "Desarquivar cartão?" : "Arquivar cartão?"} description={c.archived ? "O cartão volta a aceitar novas compras e a aparecer nas listas e formulários." : "O cartão deixa de aceitar novas compras e some das listas e formulários. Faturas, histórico e relatórios são mantidos; dá para desarquivar quando quiser."} confirmLabel={c.archived ? "Desarquivar" : "Arquivar"} action={archiveCard.bind(null, c.id, !c.archived)} />
                    <ConfirmAction label="Excluir" icon="trash" title="Excluir cartão?" description="Só é possível excluir cartões sem compras nem pagamentos de fatura. Esta ação não pode ser desfeita; para manter o histórico, use Arquivar." confirmLabel="Excluir" danger action={eraseCard.bind(null, c.id)} />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {cards.some((c) => c.available < 0) ? <Alert tone="error" className="mt-4">Há cartão acima do limite.</Alert> : null}
    </>
  );
}
