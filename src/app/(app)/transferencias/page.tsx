import type { Metadata } from "next";
import { ArrowLeftRight } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Alert } from "@/components/ui/alert";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { FormDialog } from "@/components/form/form-dialog";
import { ConfirmAction } from "@/components/form/confirm-action";
import { DateRangePicker } from "@/components/form/date-range-picker";
import { requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { listTransfers } from "@/server/finance/transfers";
import { formatDateBR, isValidISODate, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { removeTransfer, saveTransfer } from "@/features/finance/actions-core";
import { loadLookups } from "@/features/finance/options";

export const metadata: Metadata = { title: "Transferências" };

export default async function TransfersPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  const [{ workspaceId: ws }, sp] = await Promise.all([requireWorkspace(), searchParams]);
  const from = sp.de && isValidISODate(sp.de) ? sp.de : undefined;
  const to = sp.ate && isValidISODate(sp.ate) ? sp.ate : undefined;
  const transfers = await listTransfers(await getDb(), ws, { from, to });
  const totalMoved = transfers.reduce((s, t) => s + t.amount, 0);
  const l = await loadLookups(ws);
  const accOpts = l.accountOptionsAny;

  return (
    <>
      <PageHeader title="Transferências" description="Movimentam dinheiro entre as suas contas. Não são receita nem despesa e não alteram o resultado." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {accOpts.length < 2 ? <Alert tone="info">Cadastre pelo menos duas contas em Contas bancárias para registrar transferências.</Alert> : (
          <FormDialog title="Nova transferência" fields={[
            { name: "fromAccountId", label: "Conta de origem", type: "select", required: true, options: accOpts, half: true },
            { name: "toAccountId", label: "Conta de destino", type: "select", required: true, options: accOpts, half: true },
            { name: "amount", label: "Valor (R$)", type: "money", required: true, half: true },
            { name: "date", label: "Data", type: "date", required: true, defaultValue: todayISO(), half: true },
            { name: "description", label: "Descrição (opcional)", type: "text" },
          ]} action={saveTransfer} triggerLabel="Nova transferência" triggerIcon="plus" submitLabel="Transferir" />
        )}
        <DateRangePicker from={from} to={to} />
        {transfers.length > 0 ? <span className="ml-auto text-sm text-slate">{transfers.length} transferência(s) · movimentado <strong className="text-snow">{formatBRL(totalMoved)}</strong></span> : null}
      </div>
      <Card>
        {transfers.length === 0 ? <EmptyState icon={ArrowLeftRight} title={from || to ? "Nenhuma transferência no período" : "Nenhuma transferência"} description="Quando você mover dinheiro entre contas próprias, o registro aparece aqui e os dois saldos são atualizados." /> : (
          <TableWrap><Table>
            <thead><tr><Th>Data</Th><Th>Origem</Th><Th>Destino</Th><Th>Descrição</Th><Th align="right">Valor</Th><Th>Ações</Th></tr></thead>
            <tbody>{transfers.map((t) => (
              <tr key={t.id}>
                <Td className="whitespace-nowrap">{formatDateBR(t.date)}</Td><Td>{t.fromName}</Td><Td>{t.toName}</Td><Td className="text-slate">{t.description ?? "—"}</Td>
                <Td align="right">{formatBRL(t.amount)}</Td>
                <Td><ConfirmAction label="Excluir transferência" icon="trash" title="Excluir transferência?" description="Os saldos das duas contas voltam ao que eram antes desta transferência." confirmLabel="Excluir" danger action={removeTransfer.bind(null, t.id)} /></Td>
              </tr>))}</tbody>
          </Table></TableWrap>
        )}
      </Card>
    </>
  );
}
