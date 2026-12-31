import type { Metadata } from "next";
import { Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormDialog } from "@/components/form/form-dialog";
import { CollapsibleGroup } from "@/components/form/collapsible-group";
import { ConfirmAction } from "@/components/form/confirm-action";
import { requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { listCategories, type CategoryRow } from "@/server/finance/categories";
import { archiveCategory, removeCategory, saveCategory } from "@/features/finance/actions-core";
import { loadLookups } from "@/features/finance/options";

export const metadata: Metadata = { title: "Categorias" };

const GROUPS = [{ value: "essential", label: "Despesas" }, { value: "free", label: "Livre" }];
const COLORS = [["#1769FF", "Azul"], ["#19C6D2", "Ciano"], ["#18B981", "Verde"], ["#F05B6E", "Vermelho"], ["#F59E0B", "Âmbar"], ["#8B5CF6", "Roxo"], ["#94A3B8", "Cinza"]].map(([value, label]) => ({ value, label }));

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ arquivadas?: string }> }) {
  const [{ workspaceId: ws }, sp] = await Promise.all([requireWorkspace(), searchParams]);
  const showArchived = sp.arquivadas === "1";
  const cats = await listCategories(await getDb(), ws, { includeArchived: showArchived });
  const l = await loadLookups(ws);

  /** Conteúdo de uma linha (nome, selo, uso e ações). Arquivada fica esmaecida e ganha "Desarquivar". */
  const byId = new Map(cats.map((c) => [c.id, c]));
  const rowContent = (c: CategoryRow, subs = 0) => (
    <>
      <span className="size-3 rounded-full border border-line" style={{ background: c.color ?? "#94A3B8" }} aria-hidden />
      <span className={`font-medium ${c.archived ? "opacity-60" : ""}`}>{c.name}</span>
      {c.kind === "expense" && (c.budgetGroup ?? (c.parentId ? byId.get(c.parentId)?.budgetGroup : null)) === "free" ? <Badge tone="info">Livre</Badge> : null}
      {c.isSystem ? <Badge tone="info">Padrão</Badge> : null}
      {c.archived ? <Badge tone="neutral">Arquivada</Badge> : null}
      {subs > 0 ? <span className="text-xs text-slate">{subs} subcategoria{subs > 1 ? "s" : ""}</span> : null}
      <span className="text-xs text-slate">{c.usage} lançamento(s)</span>
      <span className="ml-auto flex items-center gap-1">
        <FormDialog title="Editar categoria" fields={[{ name: "name", label: "Nome", type: "text", required: true, defaultValue: c.name }, { name: "color", label: "Cor", type: "select", options: COLORS, defaultValue: c.color ?? "", half: true }, ...(c.kind === "expense" ? [{ name: "budgetGroup", label: "Grupo na regra 50/30/20", type: "select" as const, options: c.parentId ? [{ value: "", label: "Seguir a categoria principal" }, ...GROUPS] : GROUPS, defaultValue: c.budgetGroup ?? (c.parentId ? "" : "essential"), half: true }] : [])]} action={saveCategory.bind(null, c.id)} triggerLabel="Editar" triggerIcon="pencil" triggerVariant="ghost" iconOnly />
        <ConfirmAction label={c.archived ? "Desarquivar" : "Arquivar"} icon={c.archived ? "restore" : "archive"} title={c.archived ? "Desarquivar categoria?" : "Arquivar categoria?"} description={c.archived ? "Ela volta a aparecer nos formulários e nas listas." : "Ela deixa de aparecer nos formulários. Os lançamentos existentes mantêm a categoria e os relatórios continuam contando com ela."} confirmLabel={c.archived ? "Desarquivar" : "Arquivar"} action={archiveCategory.bind(null, c.id, !c.archived)} />
        <ConfirmAction label="Excluir" icon="trash" title="Excluir categoria?" description="Só é possível excluir categorias sem lançamentos, orçamentos ou subcategorias." confirmLabel="Excluir" danger action={removeCategory.bind(null, c.id)} />
      </span>
    </>
  );

  const section = (kind: "income" | "expense", title: string) => {
    const list = cats.filter((c) => c.kind === kind);
    const ids = new Set(list.map((c) => c.id));
    // Raízes: sem pai, ou cujo pai não está na lista (ex.: pai arquivado e oculto).
    const roots = list.filter((c) => !c.parentId || !ids.has(c.parentId));
    const childrenOf = (id: string) => list.filter((c) => c.parentId === id);
    return (
      <Card key={kind}>
        <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
        <CardContent className="pt-3">
          {list.length === 0 ? <p className="text-sm text-slate">Nenhuma categoria.</p> : (
            <ul className="divide-y divide-line/60">
              {roots.map((c) => {
                const subs = childrenOf(c.id);
                if (subs.length === 0) {
                  return <li key={c.id} className="flex flex-wrap items-center gap-2 py-2.5 pl-8">{rowContent(c)}</li>;
                }
                return (
                  <CollapsibleGroup key={c.id} name={c.name} count={subs.length} header={rowContent(c, subs.length)}>
                    {subs.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-2 border-t border-line/60 py-2.5 first:border-t-0">{rowContent(s)}</li>)}
                  </CollapsibleGroup>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <>
      <PageHeader title="Categorias" description="Classificam receitas e despesas e alimentam o orçamento e os relatórios. Dá para criar uma subcategoria dentro de cada categoria." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FormDialog title="Nova categoria" fields={[
          { name: "kind", label: "Tipo", type: "select", required: true, defaultValue: "expense", options: [{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }], half: true },
          { name: "name", label: "Nome", type: "text", required: true },
          { name: "parentId", label: "Subcategoria de (opcional)", type: "select", options: l.parentCategoryOptions },
          { name: "color", label: "Cor", type: "select", options: COLORS },
          { name: "budgetGroup", label: "Grupo na regra 50/30/20", type: "select", options: [{ value: "", label: "Padrão (Despesas, ou o grupo da categoria principal)" }, ...GROUPS], showIf: [{ field: "kind", in: ["expense"] }], defaultValue: "" },
        ]} action={saveCategory.bind(null, null)} triggerLabel="Nova categoria" triggerIcon="plus" submitLabel="Criar" />
        <Button asChild variant="ghost"><a href={showArchived ? "/categorias" : "/categorias?arquivadas=1"}>{showArchived ? "Ocultar arquivadas" : "Mostrar arquivadas"}</a></Button>
      </div>
      {cats.length === 0 ? <Card><EmptyState icon={Tags} title="Nenhuma categoria" description="Crie a primeira categoria para classificar seus lançamentos." /></Card> : (
        <div className="grid gap-4 lg:grid-cols-2">{section("expense", "Despesas")}{section("income", "Receitas")}</div>
      )}
    </>
  );
}
