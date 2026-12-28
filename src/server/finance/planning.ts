import { addMonthsClamped, firstDayOfMonth, isValidISODate, lastDayOfMonth } from "@/lib/dates";
import { percentage, type Cents } from "@/lib/money";
import { DomainError, ctxCond, dec, fromDec, resolveCompany, type Q, type RealContext, type ViewContext } from "./common";

export type BudgetRow = {
  id: string;
  categoryId: string;
  categoryName: string;
  context: RealContext;
  companyName: string | null;
  budget: Cents;
  spent: Cents;
  remaining: Cents;
  pct: number;
  threshold: number;
  state: "ok" | "alert" | "over";
};

/** Orçado x realizado (despesa por competência) do mês. */
export async function listBudgets(q: Q, ws: string, ctx: ViewContext, month: string): Promise<{ rows: BudgetRow[]; unbudgeted: { name: string; spent: Cents }[] }> {
  const m = firstDayOfMonth(month), end = lastDayOfMonth(month);
  const r = await q.query<Record<string, string | number | null>>(
    `select b.id, b.category_id, c.name as category_name, b.context, co.name as company_name, b.amount::text as amount, b.alert_threshold_pct,
            coalesce((
              select sum(case when t.reversal_of is null then t.amount else -t.amount end)
                from transactions t left join transactions o on o.id = t.reversal_of
               where t.workspace_id = b.workspace_id and t.canceled_at is null and t.context = b.context
                 and (b.company_id is null or t.company_id = b.company_id)
                 and coalesce(t.category_id, o.category_id) in (select x.id from categories x where x.id = b.category_id or x.parent_id = b.category_id)
                 and (case when t.reversal_of is null then t.kind else o.kind end) = 'expense'
                 and t.competence_date between $2 and $3), 0)::text as spent
       from budgets b join categories c on c.id = b.category_id left join companies co on co.id = b.company_id
      where b.workspace_id=$1 and b.month=$2 ${ctxCond(ctx, "b")} order by lower(c.name)`,
    [ws, m, end],
  );
  const rows: BudgetRow[] = r.rows.map((x) => {
    const budget = fromDec(x.amount as string), spent = fromDec(x.spent as string);
    const pct = percentage(spent, budget);
    const threshold = Number(x.alert_threshold_pct);
    return {
      id: x.id as string,
      categoryId: x.category_id as string,
      categoryName: x.category_name as string,
      context: x.context as RealContext,
      companyName: x.company_name as string | null,
      budget,
      spent,
      remaining: budget - spent,
      pct,
      threshold,
      state: spent > budget ? "over" : pct >= threshold ? "alert" : "ok",
    };
  });

  // Gastos em categorias sem orçamento definido (aviso, nunca valor inventado).
  const u = await q.query<{ name: string; spent: string }>(
    `select coalesce(p.name || ' › ' || c.name, c.name, 'Sem categoria') as name, sum(case when t.reversal_of is null then t.amount else -t.amount end)::text as spent
       from transactions t left join transactions o on o.id = t.reversal_of
       left join categories c on c.id = coalesce(t.category_id, o.category_id) left join categories p on p.id = c.parent_id
      where t.workspace_id=$1 and t.canceled_at is null and t.competence_date between $2 and $3
        and (case when t.reversal_of is null then t.kind else o.kind end) = 'expense' ${ctxCond(ctx, "t")}
        and not exists (select 1 from budgets b where b.workspace_id=t.workspace_id and b.month=$4 and b.context=t.context
                          and b.category_id in (c.id, c.parent_id))
      group by 1 having sum(case when t.reversal_of is null then t.amount else -t.amount end) > 0 order by 2 desc`,
    [ws, m, end, m],
  );
  return { rows, unbudgeted: u.rows.map((x) => ({ name: x.name, spent: fromDec(x.spent) })) };
}

export async function upsertBudget(q: Q, ws: string, input: { context: RealContext; companyId?: string | null; categoryId: string; month: string; amount: Cents; threshold: number }): Promise<void> {
  if (!isValidISODate(input.month)) throw new DomainError("Mês inválido.");
  if (input.amount < 0) throw new DomainError("O valor orçado não pode ser negativo.");
  const companyId = await resolveCompany(q, ws, input.context, input.companyId);
  const cat = await q.query<{ kind: string }>("select kind from categories where workspace_id=$1 and id=$2", [ws, input.categoryId]);
  if (!cat.rows[0]) throw new DomainError("Categoria não encontrada.");
  if (cat.rows[0].kind !== "expense") throw new DomainError("Orçamento é definido para categorias de despesa.");
  const month = firstDayOfMonth(input.month);
  const ex = await q.query<{ id: string }>(
    "select id from budgets where workspace_id=$1 and context=$2 and company_id is not distinct from $3 and category_id=$4 and month=$5",
    [ws, input.context, companyId, input.categoryId, month],
  );
  if (ex.rows[0]) {
    await q.query("update budgets set amount=$2, alert_threshold_pct=$3 where id=$1", [ex.rows[0].id, dec(input.amount), input.threshold]);
  } else {
    await q.query(
      "insert into budgets (workspace_id, context, company_id, category_id, month, amount, alert_threshold_pct) values ($1,$2,$3,$4,$5,$6,$7)",
      [ws, input.context, companyId, input.categoryId, month, dec(input.amount), input.threshold],
    );
  }
}

/** Edita um item do planejamento (categoria, mês, valor e alerta). Recusa se o destino já tem orçamento. */
export async function updateBudget(q: Q, ws: string, id: string, input: { categoryId: string; month: string; amount: Cents; threshold: number }): Promise<void> {
  if (!isValidISODate(input.month)) throw new DomainError("Mês inválido.");
  if (input.amount < 0) throw new DomainError("O valor orçado não pode ser negativo.");
  const cur = await q.query<{ context: string; company_id: string | null }>("select context::text as context, company_id from budgets where workspace_id=$1 and id=$2", [ws, id]);
  if (!cur.rows[0]) throw new DomainError("Orçamento não encontrado.");
  const cat = await q.query<{ kind: string }>("select kind from categories where workspace_id=$1 and id=$2", [ws, input.categoryId]);
  if (!cat.rows[0]) throw new DomainError("Categoria não encontrada.");
  if (cat.rows[0].kind !== "expense") throw new DomainError("Orçamento é definido para categorias de despesa.");
  const month = firstDayOfMonth(input.month);
  const clash = await q.query(
    "select 1 from budgets where workspace_id=$1 and id<>$2 and context=$3::finance_context and company_id is not distinct from $4 and category_id=$5 and month=$6",
    [ws, id, cur.rows[0].context, cur.rows[0].company_id, input.categoryId, month],
  );
  if (clash.rows.length) throw new DomainError("Essa categoria já tem orçamento nesse mês. Edite o existente.");
  await q.query("update budgets set category_id=$3, month=$4, amount=$5, alert_threshold_pct=$6, updated_at=now() where workspace_id=$1 and id=$2", [ws, id, input.categoryId, month, dec(input.amount), input.threshold]);
}

export async function deleteBudget(q: Q, ws: string, id: string): Promise<void> {
  await q.query("delete from budgets where workspace_id=$1 and id=$2", [ws, id]);
}

/** Copia os orçamentos do mês anterior para `month` (sem sobrescrever os já definidos). */
export async function copyBudgetsFromPreviousMonth(q: Q, ws: string, month: string): Promise<number> {
  const m = firstDayOfMonth(month);
  const r = await q.query(
    `insert into budgets (workspace_id, context, company_id, category_id, month, amount, alert_threshold_pct)
     select workspace_id, context, company_id, category_id, $2, amount, alert_threshold_pct from budgets where workspace_id=$1 and month=$3
     on conflict do nothing`,
    [ws, m, addMonthsClamped(m, -1)],
  );
  return r.affectedRows ?? 0;
}
