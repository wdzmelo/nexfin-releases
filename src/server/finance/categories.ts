import { DomainError, type Q } from "./common";

export type CategoryKind = "income" | "expense";
export type CategoryRow = {
  id: string;
  name: string;
  kind: CategoryKind;
  parentId: string | null;
  parentName: string | null;
  appliesTo: "personal" | "business" | "both";
  color: string | null;
  budgetGroup: "essential" | "free" | null;
  isSystem: boolean;
  archived: boolean;
  usage: number;
};

export async function listCategories(q: Q, ws: string, opts: { kind?: CategoryKind; includeArchived?: boolean } = {}): Promise<CategoryRow[]> {
  const r = await q.query<Record<string, unknown>>(
    `select c.id, c.name, c.kind, c.parent_id, p.name as parent_name, c.applies_to, c.color, c.is_system, c.budget_group,
            (c.archived_at is not null) as archived,
            (select count(*)::int from transactions t where t.category_id = c.id) as usage
       from categories c left join categories p on p.id = c.parent_id
      where c.workspace_id = $1 ${opts.includeArchived ? "" : "and c.archived_at is null"} ${opts.kind ? "and c.kind = '" + (opts.kind === "income" ? "income" : "expense") + "'" : ""}
      order by c.kind, coalesce(p.name, c.name), c.parent_id nulls first, c.name`,
    [ws],
  );
  return r.rows.map((x) => ({
    id: x.id as string,
    name: x.name as string,
    kind: x.kind as CategoryKind,
    parentId: (x.parent_id as string) ?? null,
    parentName: (x.parent_name as string) ?? null,
    appliesTo: x.applies_to as CategoryRow["appliesTo"],
    color: (x.color as string) ?? null,
    budgetGroup: x.budget_group === "free" ? "free" : x.budget_group === "essential" ? "essential" : null,
    isSystem: Boolean(x.is_system),
    archived: Boolean(x.archived),
    usage: Number(x.usage),
  }));
}

export type CategoryInput = { name: string; kind: CategoryKind; parentId?: string | null; appliesTo: "personal" | "business" | "both"; color?: string | null; budgetGroup?: "essential" | "free" | null };

export async function createCategory(q: Q, ws: string, input: CategoryInput): Promise<string> {
  if (input.parentId) {
    const p = await q.query<{ kind: string; parent_id: string | null }>("select kind, parent_id from categories where workspace_id=$1 and id=$2", [ws, input.parentId]);
    if (!p.rows[0]) throw new DomainError("Categoria pai não encontrada.");
    if (p.rows[0].kind !== input.kind) throw new DomainError("A subcategoria precisa ser do mesmo tipo da categoria pai.");
    if (p.rows[0].parent_id) throw new DomainError("Só é possível um nível de subcategoria.");
  }
  try {
    const r = await q.query<{ id: string }>(
      "insert into categories (workspace_id, name, kind, parent_id, applies_to, color, budget_group) values ($1,$2,$3,$4,$5,$6,$7) returning id",
      [ws, input.name, input.kind, input.parentId || null, input.appliesTo, input.color || null, input.kind === "expense" ? input.budgetGroup ?? null : null],
    );
    return r.rows[0].id;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new DomainError("Já existe uma categoria com esse nome.");
    throw e;
  }
}

export async function updateCategory(q: Q, ws: string, id: string, input: { name: string; appliesTo: "personal" | "business" | "both"; color?: string | null; budgetGroup?: "essential" | "free" | null }): Promise<void> {
  try {
    const r = await q.query("update categories set name=$3, applies_to=$4, color=$5, budget_group=case when $7 then $6 else budget_group end where workspace_id=$1 and id=$2", [ws, id, input.name, input.appliesTo, input.color || null, input.budgetGroup ?? null, input.budgetGroup !== undefined]);
    if (r.affectedRows === 0) throw new DomainError("Categoria não encontrada.");
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new DomainError("Já existe uma categoria com esse nome.");
    throw e;
  }
}

export async function setCategoryArchived(q: Q, ws: string, id: string, archived: boolean): Promise<void> {
  await q.query("update categories set archived_at = case when $3 then now() else null end where workspace_id=$1 and id=$2", [ws, id, archived]);
}

export async function deleteCategory(q: Q, ws: string, id: string): Promise<void> {
  const used = await q.query(
    `select 1 from transactions where workspace_id=$1 and category_id=$2
     union all select 1 from budgets where workspace_id=$1 and category_id=$2
     union all select 1 from categories where workspace_id=$1 and parent_id=$2 limit 1`,
    [ws, id],
  );
  if (used.rows.length) throw new DomainError("Categoria em uso (lançamentos, orçamentos ou subcategorias). Arquive-a em vez de excluir.");
  await q.query("delete from categories where workspace_id=$1 and id=$2", [ws, id]);
}
