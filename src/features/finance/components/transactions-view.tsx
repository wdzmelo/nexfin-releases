import { Receipt } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { ConfirmAction } from "@/components/form/confirm-action";
import { DateRangePicker } from "@/components/form/date-range-picker";
import { getDb } from "@/server/db";
import { requireWorkspace, getFinanceContext } from "@/lib/auth/dal";
import { listTransactions, ensureRecurrences, RECURRENCE_HORIZON_DAYS, type TxFilters, type TxRow } from "@/server/finance/transactions";
import { addDays, formatDateBR, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { STATUS_LABELS } from "@/lib/labels";
import { createTx, duplicateTx, editTx, removeTx, stopRecurrenceTx, toggleTxPaid } from "../actions-tx";
import { reais } from "../forms";
import { TransactionDialog } from "./transaction-dialog";
import type { CategoryLite } from "@/components/form/category-picker";
import { loadLookups } from "../options";

export type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const PAGE = 100;

export async function TransactionsView({
  title,
  description,
  kind,
  basePath,
  searchParams,
}: {
  title: string;
  description: string;
  kind?: "income" | "expense";
  basePath: string;
  searchParams: SearchParams;
}) {
  const [{ workspaceId: ws }, ctx] = await Promise.all([requireWorkspace(), getFinanceContext()]);
  const db = await getDb();
  await ensureRecurrences(db, ws, null, addDays(todayISO(), RECURRENCE_HORIZON_DAYS));
  const lookups = await loadLookups(ws);

  const sp = searchParams;
  const status = one(sp.situacao);
  const filters: TxFilters = {
    kind,
    status: (status || undefined) as TxFilters["status"],
    q: one(sp.busca) || undefined,
    categoryId: one(sp.categoria) || undefined,
    accountId: one(sp.conta) || undefined,
    from: one(sp.de) || undefined,
    to: one(sp.ate) || undefined,
    dateField: one(sp.data) === "movimento" ? "due" : "competence",
    order: "desc",
    limit: PAGE,
    offset: Math.max(Number(one(sp.pagina) || 1) - 1, 0) * PAGE,
  };
  const { rows, total } = await listTransactions(db, ws, ctx, filters);
  const page = Math.max(Number(one(sp.pagina) || 1), 1);

  const sumPlanned = rows.reduce((s, r) => s + r.open, 0);
  const sumAmount = rows.reduce((s, r) => s + r.amount, 0);
  const catOptions = lookups.categoryOptions(kind ?? "any");
  const categoriesLite: CategoryLite[] = lookups.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind, parentId: c.parentId }));
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "pagina") p.set(k, v);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `${basePath}?${p.toString()}`;
  };

  return (
    <>
      <PageHeader title={title} description={description} />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TransactionDialog
          mode="new"
          kind={kind}
          title={kind === "income" ? "Nova receita" : kind === "expense" ? "Nova despesa" : "Novo lançamento"}
          triggerLabel={kind === "income" ? "Nova receita" : kind === "expense" ? "Nova despesa" : "Novo lançamento"}
          categories={categoriesLite}
          accounts={lookups.accountOptions}
          cards={lookups.cardOptions}
          action={createTx}
          submitLabel="Lançar"
        />
        <DateRangePicker from={one(sp.de)} to={one(sp.ate)} emptyLabel="Todo o período" />
        {one(sp.de) && one(sp.ate) ? <span className="text-xs text-slate">{one(sp.data) === "movimento" ? "Filtrando pela data do movimento" : "Filtrando por competência"}</span> : null}
      </div>

      <form method="get" className="mb-4 grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-6" aria-label="Filtros">
        <Input name="busca" defaultValue={one(sp.busca)} placeholder="Buscar descrição" aria-label="Buscar descrição" className="lg:col-span-2" />
        <Select name="situacao" defaultValue={status} aria-label="Situação">
          <option value="">Todas as situações</option>
          <option value="open">{kind === "income" ? "A receber" : kind === "expense" ? "A pagar" : "A pagar/receber"}</option>
          <option value="overdue">Atrasados</option>
          <option value="paid">{kind === "income" ? "Recebidos" : kind === "expense" ? "Pagos" : "Pagos/recebidos"}</option>
        </Select>
        <Select name="categoria" defaultValue={one(sp.categoria)} aria-label="Categoria">
          <option value="">Todas as categorias</option>
          {catOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        <Select name="conta" defaultValue={one(sp.conta)} aria-label="Conta">
          <option value="">Todas as contas</option>
          {lookups.accountOptionsAny.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        <Select name="data" defaultValue={one(sp.data)} aria-label="Filtrar período por">
          <option value="">Período por competência</option>
          <option value="movimento">Período por data do movimento</option>
        </Select>
        <input type="hidden" name="de" defaultValue={one(sp.de)} />
        <input type="hidden" name="ate" defaultValue={one(sp.ate)} />
        <div className="flex gap-2 lg:col-span-2">
          <Button type="submit" variant="secondary">Filtrar</Button>
          <Button asChild variant="ghost"><a href={basePath}>Limpar</a></Button>
        </div>
      </form>

      <div className="mb-4 grid gap-3 sm:grid-cols-3" aria-label="Resumo da lista">
        <Summary label="Lançamentos" value={String(total)} />
        <Summary label="Total listado" value={formatBRL(sumAmount)} />
        <Summary label={kind === "income" ? "A receber (listado)" : kind === "expense" ? "A pagar (listado)" : "A pagar/receber (listado)"} value={formatBRL(sumPlanned)} />
      </div>

      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={Receipt} title="Nenhum lançamento encontrado" description={Object.values(sp).some(Boolean) ? "Nenhum lançamento corresponde aos filtros. Ajuste a busca ou limpe os filtros." : "Use o botão acima para registrar o primeiro lançamento. Tudo é calculado a partir do que você lança."} />
        ) : (
          <TableWrap>
            <Table>
              <thead>
                <tr>
                  <Th>Data</Th>
                  <Th>Descrição</Th>
                  <Th>Categoria</Th>
                  <Th>Conta / cartão</Th>
                  <Th align="right">Valor</Th>
                  <Th>Situação</Th>
                  <Th>Ações</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Row key={r.id} r={r} lookups={lookups} categories={categoriesLite} />
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
        {total > PAGE ? (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-slate">
            <span>Página {page} de {Math.ceil(total / PAGE)}</span>
            <div className="flex gap-2">
              {page > 1 ? <Button asChild variant="secondary" size="sm"><a href={qs({ pagina: String(page - 1) })}>Anterior</a></Button> : null}
              {page * PAGE < total ? <Button asChild variant="secondary" size="sm"><a href={qs({ pagina: String(page + 1) })}>Próxima</a></Button> : null}
            </div>
          </div>
        ) : null}
      </Card>
    </>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-line bg-surface px-4 py-3">
      <p className="text-xs text-slate">{label}</p>
      <p className="mt-1 font-display text-lg font-semibold text-snow">{value}</p>
    </div>
  );
}

type Lookups = Awaited<ReturnType<typeof loadLookups>>;

function Row({ r, lookups, categories }: { r: TxRow; lookups: Lookups; categories: CategoryLite[] }) {
  const st = STATUS_LABELS[r.status];
  const isCard = Boolean(r.cardId);
  const isDone = r.status === "paid" || r.status === "received";
  const sign = r.kind === "income" ? "+" : "−";
  return (
    <tr>
      <Td className="whitespace-nowrap">{formatDateBR(r.dueDate)}</Td>
      <Td>
        <div className="font-medium">{r.description}</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {r.installment ? <Badge>Parcela {r.installment}</Badge> : null}
          {r.recurrenceRuleId ? <Badge tone="info">Recorrente</Badge> : null}
        </div>
      </Td>
      <Td className="text-slate">{r.categoryName ?? "—"}</Td>
      <Td className="text-slate">{r.cardName ?? r.accountName ?? <span className="text-warning">Sem conta</span>}</Td>
      <Td align="right" className={`whitespace-nowrap ${r.kind === "income" ? "text-success" : "text-snow"}`}>{sign} {formatBRL(r.amount)}</Td>
      <Td><Badge tone={st.tone}>{r.status === "pending" ? (r.kind === "income" ? "A receber" : "A pagar") : st.label}</Badge></Td>
      <Td>
        <div data-row-actions className="flex items-center gap-1">
          {isCard ? null : isDone ? (
            <ConfirmAction label={r.kind === "income" ? "Desmarcar recebido" : "Desmarcar pago"} icon="undo" iconOnly={false} title={r.kind === "income" ? "Desmarcar como recebido?" : "Desmarcar como pago?"} description="O valor deixa de contar no saldo da conta e nos relatórios de realizado. O lançamento continua na lista como pendente." confirmLabel="Desmarcar" action={toggleTxPaid.bind(null, r.id, false)} />
          ) : (
            <ConfirmAction label={r.kind === "income" ? "Marcar como recebido" : "Marcar como pago"} icon="check" iconOnly={false} variant="secondary" title={r.kind === "income" ? "Marcar como recebido?" : "Marcar como pago?"} description={`O valor entra no saldo da conta ${r.accountName ? `“${r.accountName}” ` : ""}e nos relatórios de realizado, com a data de hoje. Você pode desmarcar depois.`} confirmLabel="Marcar" action={toggleTxPaid.bind(null, r.id, true)} />
          )}
          <TransactionDialog mode="edit" title="Editar lançamento" submitLabel="Salvar" categories={categories} accounts={lookups.accountOptionsAny} cards={[]} initial={{ kind: r.kind, description: r.description, amount: reais(r.amount), categoryId: r.categoryId ?? "", accountId: r.accountId ?? "", competenceDate: r.competenceDate, dueDate: r.dueDate, notes: r.notes ?? "", isCard, paid: r.lastPaidOn !== null }} action={editTx.bind(null, r.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly />
          <ConfirmAction label="Duplicar" icon="copy" title="Duplicar lançamento?" description="Cria uma cópia com a data de hoje, sem parcelas ou recorrência." confirmLabel="Duplicar" action={duplicateTx.bind(null, r.id)} />
          {r.recurrenceRuleId ? <ConfirmAction label="Encerrar recorrência" icon="archive" title="Encerrar recorrência?" description="As ocorrências futuras (competência depois de hoje) serão excluídas. As passadas permanecem." confirmLabel="Encerrar" danger action={stopRecurrenceTx.bind(null, r.recurrenceRuleId)} /> : null}
          <ConfirmAction label="Excluir" icon="trash" title="Excluir lançamento?" description="O lançamento será apagado de vez e o valor deixa de contar no saldo e nos relatórios. Não dá para desfazer." confirmLabel="Excluir" danger action={removeTx.bind(null, r.id, "one")} />
          {r.installment || r.recurrenceRuleId ? <ConfirmAction label="Excluir série" icon="trash" title={r.installment ? "Excluir todas as parcelas?" : "Excluir todas as ocorrências?"} description="Apaga de vez todos os lançamentos desta série. Não dá para desfazer." confirmLabel="Excluir série" danger action={removeTx.bind(null, r.id, "series")} /> : null}
        </div>
      </Td>
    </tr>
  );
}
