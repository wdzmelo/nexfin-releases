import { addDays, addMonthsClamped, isValidISODate, todayISO } from "@/lib/dates";
import { splitInstallments, type Cents } from "@/lib/money";
import { DomainError, ctxCond, dec, fromDec, resolveCompany, type Q, type RealContext, type ViewContext } from "./common";
import { ensureInvoice, syncInvoiceStatus } from "./cards";

export type Kind = "income" | "expense";
/** pending = a pagar/receber (no prazo); overdue = vencido e não marcado; paid/received = marcado como pago/recebido. */
export type TxStatus = "pending" | "overdue" | "paid" | "received";

export type TxRow = {
  id: string;
  kind: Kind;
  description: string;
  amount: Cents;
  open: Cents;
  paid: Cents;
  status: TxStatus;
  competenceDate: string;
  dueDate: string;
  lastPaidOn: string | null;
  context: RealContext;
  companyName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  accountId: string | null;
  accountName: string | null;
  cardId: string | null;
  cardName: string | null;
  installment: string | null;
  recurrenceRuleId: string | null;
  reversalOf: string | null;
  notes: string | null;
};

export type TxFilters = {
  kind?: Kind;
  status?: "open" | TxStatus;
  q?: string;
  categoryId?: string;
  accountId?: string;
  cardId?: string;
  from?: string;
  to?: string;
  dateField?: "competence" | "due";
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
  /** Esconde compras de cartão (elas são cobradas pela fatura). */
  excludeCard?: boolean;
};

function whereFor(ws: string, ctx: ViewContext, f: TxFilters): { sql: string; params: unknown[] } {
  const params: unknown[] = [ws];
  let sql = `v.workspace_id = $1${ctxCond(ctx, "v")}`;
  const add = (cond: string, value: unknown) => {
    params.push(value);
    sql += ` and ${cond.replace("?", `$${params.length}`)}`;
  };
  if (f.kind) add("v.kind = ?::transaction_kind", f.kind);
  if (f.status === "open") sql += " and v.status in ('pending','overdue')";
  else if (f.status === "paid") sql += " and v.status in ('paid','received')";
  else if (f.status) add("v.status = ?", f.status);
  if (f.q) add("v.description ilike ?", `%${f.q.replace(/[%_\\]/g, "\\$&")}%`);
  if (f.categoryId) add("v.category_id = ?", f.categoryId);
  if (f.accountId) add("v.account_id = ?", f.accountId);
  if (f.cardId) add("v.card_id = ?", f.cardId);
  const field = f.dateField === "due" ? "v.due_date" : "v.competence_date";
  if (f.from) add(`${field} >= ?`, f.from);
  if (f.to) add(`${field} <= ?`, f.to);
  if (f.excludeCard) sql += " and v.card_id is null";
  return { sql, params };
}

export async function listTransactions(q: Q, ws: string, ctx: ViewContext, f: TxFilters = {}): Promise<{ rows: TxRow[]; total: number }> {
  const { sql, params } = whereFor(ws, ctx, f);
  const dateCol = f.dateField === "due" ? "v.due_date" : "v.competence_date";
  const dir = f.order === "asc" ? "asc" : "desc";
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 1000);
  const offset = Math.max(f.offset ?? 0, 0);
  const r = await q.query<Record<string, string | number | null>>(
    `select v.id, v.kind, v.description, v.amount::text as amount, v.open_amount::text as open_amount, v.paid_principal::text as paid,
            v.status, v.competence_date, v.due_date, v.last_paid_on, v.context, co.name as company_name,
            v.category_id, cat.name as category_name, v.account_id, acc.name as account_name, v.card_id, card.name as card_name,
            v.installment_number, pl.installments as plan_total, v.recurrence_rule_id, v.reversal_of, v.notes
       from v_transactions v
       left join categories cat on cat.id = v.category_id
       left join accounts acc on acc.id = v.account_id
       left join credit_cards card on card.id = v.card_id
       left join companies co on co.id = v.company_id
       left join installment_plans pl on pl.id = v.installment_plan_id
      where ${sql}
      order by ${dateCol} ${dir}, v.created_at ${dir}
      limit ${limit} offset ${offset}`,
    params,
  );
  const c = await q.query<{ n: number }>(`select count(*)::int as n from v_transactions v where ${sql}`, params);
  return {
    total: c.rows[0].n,
    rows: r.rows.map((x) => ({
      id: x.id as string,
      kind: x.kind as Kind,
      description: x.description as string,
      amount: fromDec(x.amount as string),
      open: fromDec(x.open_amount as string),
      paid: fromDec(x.paid as string),
      status: x.status as TxStatus,
      competenceDate: x.competence_date as string,
      dueDate: x.due_date as string,
      lastPaidOn: x.last_paid_on as string | null,
      context: x.context as RealContext,
      companyName: x.company_name as string | null,
      categoryId: x.category_id as string | null,
      categoryName: x.category_name as string | null,
      accountId: x.account_id as string | null,
      accountName: x.account_name as string | null,
      cardId: x.card_id as string | null,
      cardName: x.card_name as string | null,
      installment: x.installment_number ? `${x.installment_number}/${x.plan_total}` : null,
      recurrenceRuleId: x.recurrence_rule_id as string | null,
      reversalOf: x.reversal_of as string | null,
      notes: x.notes as string | null,
    })),
  };
}

export type RecurrenceInput = { frequency: "weekly" | "monthly" | "yearly"; every: number; endDate?: string | null; maxOccurrences?: number | null };

export type NewTransaction = {
  kind: Kind;
  description: string;
  amount: Cents;
  context: RealContext;
  companyId?: string | null;
  costCenterId?: string | null;
  categoryId?: string | null;
  accountId?: string | null;
  cardId?: string | null;
  competenceDate: string;
  dueDate?: string | null;
  installments?: number;
  recurrence?: RecurrenceInput | null;
  /** Já pago/recebido: só para lançamentos simples (sem cartão, parcelas ou recorrência). */
  paid?: boolean;
  notes?: string | null;
  idempotencyKey?: string | null;
};

function assertDate(v: string, label: string) {
  if (!isValidISODate(v)) throw new DomainError(`${label} inválida.`);
}

export async function createTransaction(q: Q, ws: string, userId: string, input: NewTransaction): Promise<{ ids: string[] }> {
  assertDate(input.competenceDate, "Data de competência");
  const due = input.dueDate || input.competenceDate;
  assertDate(due, "Data de vencimento");
  if (input.amount <= 0) throw new DomainError("O valor deve ser maior que zero.");
  const n = input.installments ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 480) throw new DomainError("Número de parcelas inválido.");
  if (n > 1 && input.recurrence) throw new DomainError("Um lançamento não pode ser parcelado e recorrente ao mesmo tempo.");
  if (!input.cardId && !input.accountId) throw new DomainError("Escolha a conta do lançamento.");
  if (input.paid && (input.cardId || n > 1 || input.recurrence)) throw new DomainError("Só um lançamento simples (sem cartão, parcelas ou recorrência) pode ser marcado como pago/recebido na criação.");

  // Cartão define ambiente e empresa; sem cartão, vale o informado.
  let context = input.context;
  let companyId = input.companyId ?? null;
  let card: { id: string; closingDay: number; dueDay: number } | null = null;
  if (input.cardId) {
    if (input.kind !== "expense") throw new DomainError("Compras no cartão são despesas.");
    if (input.accountId) throw new DomainError("Uma compra no cartão não tem conta de pagamento (ela é paga pela fatura).");
    const c = await q.query<{ id: string; context: RealContext; company_id: string | null; closing_day: number; due_day: number; archived_at: string | null }>(
      "select id, context, company_id, closing_day, due_day, archived_at from credit_cards where workspace_id=$1 and id=$2",
      [ws, input.cardId],
    );
    if (!c.rows[0]) throw new DomainError("Cartão não encontrado.");
    if (c.rows[0].archived_at) throw new DomainError("Este cartão está arquivado.");
    context = c.rows[0].context;
    companyId = c.rows[0].company_id;
    card = { id: c.rows[0].id, closingDay: c.rows[0].closing_day, dueDay: c.rows[0].due_day };
  } else {
    companyId = await resolveCompany(q, ws, context, companyId);
  }

  if (input.accountId) {
    const a = await q.query<{ context: RealContext; company_id: string | null; archived_at: string | null }>(
      "select context, company_id, archived_at from accounts where workspace_id=$1 and id=$2",
      [ws, input.accountId],
    );
    if (!a.rows[0]) throw new DomainError("Conta não encontrada.");
    if (a.rows[0].context !== context) throw new DomainError("A conta escolhida pertence a outro ambiente (pessoal/empresarial).");
    if (a.rows[0].archived_at) throw new DomainError("Esta conta está arquivada.");
  }
  if (input.categoryId) {
    const c = await q.query<{ kind: Kind; applies_to: string }>("select kind, applies_to from categories where workspace_id=$1 and id=$2", [ws, input.categoryId]);
    if (!c.rows[0]) throw new DomainError("Categoria não encontrada.");
    if (c.rows[0].kind !== input.kind) throw new DomainError("A categoria não é do mesmo tipo do lançamento.");
    if (c.rows[0].applies_to !== "both" && c.rows[0].applies_to !== context) throw new DomainError("A categoria não se aplica a este ambiente.");
  }
  if (input.costCenterId) {
    if (context !== "business") throw new DomainError("Centro de custo só existe no ambiente empresarial.");
    const cc = await q.query("select 1 from cost_centers where workspace_id=$1 and id=$2 and company_id=$3", [ws, input.costCenterId, companyId]);
    if (!cc.rows.length) throw new DomainError("Centro de custo não pertence à empresa.");
  }

  const base = {
    context,
    companyId,
    costCenterId: input.costCenterId || null,
    kind: input.kind,
    categoryId: input.categoryId || null,
    accountId: input.accountId || null,
    notes: input.notes || null,
  };

  const insert = async (p: {
    description: string; amount: Cents; competence: string; due: string; cardId?: string | null; invoiceId?: string | null;
    planId?: string | null; planNumber?: number | null; ruleId?: string | null; key?: string | null;
  }) => {
    const r = await q.query<{ id: string }>(
      `insert into transactions (workspace_id, context, company_id, cost_center_id, kind, description, amount, category_id, account_id, card_id, invoice_id,
                                 competence_date, due_date, installment_plan_id, installment_number, recurrence_rule_id, idempotency_key, notes, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) returning id`,
      [ws, base.context, base.companyId, base.costCenterId, base.kind, p.description, dec(p.amount), base.categoryId, base.accountId, p.cardId ?? null, p.invoiceId ?? null,
        p.competence, p.due, p.planId ?? null, p.planNumber ?? null, p.ruleId ?? null, p.key ?? null, base.notes, userId],
    );
    return r.rows[0].id;
  };

  // Idempotência: o mesmo envio repetido (duplo clique) não cria o lançamento duas vezes.
  if (input.idempotencyKey) {
    const dup = await q.query<{ id: string }>("select id from transactions where workspace_id=$1 and idempotency_key=$2", [ws, input.idempotencyKey]);
    if (dup.rows[0]) return { ids: [dup.rows[0].id] };
  }

  const ids: string[] = [];
  const description = input.description;

  if (n > 1) {
    const plan = await q.query<{ id: string }>(
      "insert into installment_plans (workspace_id, description, total_amount, installments) values ($1,$2,$3,$4) returning id",
      [ws, description, dec(input.amount), n],
    );
    const amounts = splitInstallments(input.amount, n);
    for (let i = 0; i < n; i++) {
      const competence = addMonthsClamped(input.competenceDate, i);
      let dueDate = addMonthsClamped(due, i);
      let invoiceId: string | null = null;
      if (card) {
        const inv = await ensureInvoice(q, ws, card, competence);
        invoiceId = inv.id;
        dueDate = inv.dueDate;
      }
      ids.push(await insert({ description: `${description} (${i + 1}/${n})`, amount: amounts[i], competence, due: dueDate, cardId: card?.id, invoiceId, planId: plan.rows[0].id, planNumber: i + 1 }));
    }
    return { ids };
  }

  let invoiceId: string | null = null;
  let dueDate = due;
  if (card) {
    const inv = await ensureInvoice(q, ws, card, input.competenceDate);
    invoiceId = inv.id;
    dueDate = inv.dueDate;
  }

  let ruleId: string | null = null;
  if (input.recurrence) {
    const rc = input.recurrence;
    if (rc.endDate) assertDate(rc.endDate, "Data final da recorrência");
    if (rc.endDate && rc.endDate < input.competenceDate) throw new DomainError("A data final da recorrência é anterior ao início.");
    const rule = await q.query<{ id: string }>(
      "insert into recurrence_rules (workspace_id, frequency, every, anchor_date, end_date, max_occurrences) values ($1,$2,$3,$4,$5,$6) returning id",
      [ws, rc.frequency, rc.every, input.competenceDate, rc.endDate || null, rc.maxOccurrences || null],
    );
    ruleId = rule.rows[0].id;
  }

  const id = await insert({ description, amount: input.amount, competence: input.competenceDate, due: dueDate, cardId: card?.id, invoiceId, ruleId, key: input.idempotencyKey });
  ids.push(id);
  if (input.paid) await setTransactionPaid(q, ws, id, true);
  if (ruleId) {
    // Com número de ocorrências definido, todas já são criadas agora, para aparecerem mês a mês até o fim.
    const rc = input.recurrence!;
    const last = rc.maxOccurrences ? occurrenceDate(input.competenceDate, rc.frequency, rc.every, rc.maxOccurrences - 1) : "";
    const horizon = addDays(todayISO(), RECURRENCE_HORIZON_DAYS);
    await ensureRecurrences(q, ws, userId, last > horizon ? last : horizon);
  }
  return { ids };
}

/** Quantos dias à frente as ocorrências de recorrência são geradas. */
export const RECURRENCE_HORIZON_DAYS = 120;

function occurrenceDate(anchor: string, frequency: string, every: number, k: number): string {
  if (frequency === "weekly") return addDays(anchor, 7 * every * k);
  if (frequency === "yearly") return addMonthsClamped(anchor, 12 * every * k);
  return addMonthsClamped(anchor, every * k);
}

/**
 * Gera as ocorrências que faltam das recorrências ativas até `until`.
 * É idempotente (índice único por regra+competência): rodar várias vezes não duplica,
 * e uma ocorrência excluída à mão (guardada em skipped_dates) não é recriada.
 */
export async function ensureRecurrences(q: Q, ws: string, userId: string | null, until: string): Promise<number> {
  const rules = await q.query<{ id: string; frequency: string; every: number; anchor_date: string; end_date: string | null; max_occurrences: number | null; skipped: string[] | null }>(
    "select id, frequency, every, anchor_date, end_date, max_occurrences, skipped_dates::text[] as skipped from recurrence_rules where workspace_id=$1 and active",
    [ws],
  );
  let created = 0;
  for (const rule of rules.rows) {
    const tpl = await q.query<Record<string, string | null>>(
      `select * from transactions where recurrence_rule_id=$1 order by competence_date, created_at limit 1`,
      [rule.id],
    );
    const t = tpl.rows[0];
    if (!t) continue;
    // Recorrência no cartão: cada ocorrência vai para o mesmo cartão e para a fatura do mês dela.
    const card = t.card_id
      ? (await q.query<{ id: string; closing_day: number; due_day: number }>("select id, closing_day, due_day from credit_cards where workspace_id=$1 and id=$2", [ws, t.card_id])).rows[0]
      : undefined;
    const cardRef = card ? { id: card.id, closingDay: card.closing_day, dueDay: card.due_day } : null;
    if (cardRef) {
      // Conserta ocorrências criadas por versões antigas, que perderam o cartão (apareciam "sem conta").
      const lost = await q.query<{ id: string; competence_date: string }>(
        "select id, competence_date::text as competence_date from transactions where workspace_id=$1 and recurrence_rule_id=$2 and card_id is null", [ws, rule.id]);
      for (const l of lost.rows) {
        const inv = await ensureInvoice(q, ws, cardRef, l.competence_date);
        await q.query("update transactions set card_id=$3, invoice_id=$4, account_id=null, due_date=$5 where workspace_id=$1 and id=$2", [ws, l.id, cardRef.id, inv.id, inv.dueDate]);
      }
    }
    const offsetDays = Math.round((Date.parse(`${t.due_date}T00:00:00Z`) - Date.parse(`${t.competence_date}T00:00:00Z`)) / 86_400_000);
    for (let k = 1; ; k++) {
      if (rule.max_occurrences && k >= rule.max_occurrences) break;
      const date = occurrenceDate(rule.anchor_date, rule.frequency, rule.every, k);
      if (date > until || (rule.end_date && date > rule.end_date)) break;
      if (rule.skipped?.includes(date)) continue;
      const inv = cardRef ? await ensureInvoice(q, ws, cardRef, date) : null;
      const r = await q.query(
        `insert into transactions (workspace_id, context, company_id, cost_center_id, kind, description, amount, category_id, account_id,
                                   competence_date, due_date, recurrence_rule_id, notes, created_by, card_id, invoice_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         on conflict (recurrence_rule_id, competence_date) where recurrence_rule_id is not null do nothing`,
        [ws, t.context, t.company_id, t.cost_center_id, t.kind, t.description, t.amount, t.category_id, t.account_id, date, inv ? inv.dueDate : addDays(date, offsetDays), rule.id, t.notes, userId, cardRef?.id ?? null, inv?.id ?? null],
      );
      created += r.affectedRows ?? 0;
    }
  }
  return created;
}

/** Encerra a recorrência: exclui as ocorrências futuras (competência depois de hoje). As passadas permanecem. */
export async function stopRecurrence(q: Q, ws: string, ruleId: string): Promise<void> {
  await q.query("update recurrence_rules set active=false where workspace_id=$1 and id=$2", [ws, ruleId]);
  await q.query("delete from transactions where workspace_id=$1 and recurrence_rule_id=$2 and competence_date > $3", [ws, ruleId, todayISO()]);
}

export type TxPatch = { paid?: boolean; description: string; amount: Cents; categoryId?: string | null; accountId?: string | null; competenceDate: string; dueDate: string; notes?: string | null };

export async function updateTransaction(q: Q, ws: string, id: string, p: TxPatch): Promise<void> {
  const cur = await q.query<Record<string, string | null>>("select * from transactions where workspace_id=$1 and id=$2", [ws, id]);
  const t = cur.rows[0];
  if (!t) throw new DomainError("Lançamento não encontrado.");
  if (p.amount <= 0) throw new DomainError("O valor deve ser maior que zero.");
  assertDate(p.competenceDate, "Data de competência");
  assertDate(p.dueDate, "Vencimento");
  if (t.card_id && (p.competenceDate !== t.competence_date)) throw new DomainError("A data de uma compra no cartão não pode mudar (ela define a fatura). Exclua e lance de novo.");
  if (!t.card_id && !p.accountId) throw new DomainError("Escolha a conta do lançamento.");
  if (p.categoryId) {
    const c = await q.query<{ kind: string }>("select kind from categories where workspace_id=$1 and id=$2", [ws, p.categoryId]);
    if (!c.rows[0]) throw new DomainError("Categoria não encontrada.");
    if (c.rows[0].kind !== t.kind) throw new DomainError("A categoria não é do mesmo tipo do lançamento.");
  }
  if (p.accountId && !t.card_id) {
    const a = await q.query<{ context: string }>("select context from accounts where workspace_id=$1 and id=$2", [ws, p.accountId]);
    if (!a.rows[0]) throw new DomainError("Conta não encontrada.");
    if (a.rows[0].context !== t.context) throw new DomainError("A conta escolhida pertence a outro ambiente.");
  }
  await q.query(
    `update transactions set description=$3, amount=$4, category_id=$5, account_id=$6, competence_date=$7, due_date=$8, notes=$9
      where workspace_id=$1 and id=$2`,
    [ws, id, p.description, dec(p.amount), p.categoryId || null, t.card_id ? null : p.accountId || null, p.competenceDate, t.card_id ? t.due_date : p.dueDate, p.notes || null],
  );
  if (!t.card_id && p.paid !== undefined) await setTransactionPaid(q, ws, id, p.paid);
}

/**
 * Marca ou desmarca "pago/recebido". Marcar grava a data de hoje e o valor passa a contar no saldo da conta e nos
 * relatórios de realizado; desmarcar tira tudo isso. Não cria lançamento reverso nem estorno.
 * Compras no cartão não se marcam: são pagas pela fatura.
 */
export async function setTransactionPaid(q: Q, ws: string, id: string, paid: boolean): Promise<void> {
  const cur = await q.query<{ card_id: string | null; account_id: string | null; paid_on: string | null }>(
    "select card_id, account_id, paid_on::text as paid_on from transactions where workspace_id=$1 and id=$2",
    [ws, id],
  );
  const t = cur.rows[0];
  if (!t) throw new DomainError("Lançamento não encontrado.");
  if (t.card_id) throw new DomainError("Compra no cartão é paga pela fatura, não se marca como paga.");
  if (paid && !t.account_id) throw new DomainError("Escolha a conta do lançamento antes de marcar como pago/recebido.");
  const on = paid ? (t.paid_on ?? todayISO()) : null;
  await q.query("update transactions set paid_on=$3 where workspace_id=$1 and id=$2", [ws, id, on]);
}

/**
 * Exclui o lançamento de vez (o valor deixa de contar no saldo). Com `series`, exclui também as
 * demais parcelas ou ocorrências da mesma série. É assim que se "estorna": exclui e, se preciso, lança de novo.
 */
export async function deleteTransaction(q: Q, ws: string, id: string, scope: "one" | "series" = "one"): Promise<number> {
  const cur = await q.query<{ recurrence_rule_id: string | null; installment_plan_id: string | null }>(
    "select recurrence_rule_id, installment_plan_id from transactions where workspace_id=$1 and id=$2",
    [ws, id],
  );
  const t = cur.rows[0];
  if (!t) throw new DomainError("Lançamento não encontrado.");
  let ids = [id];
  if (scope === "series" && (t.recurrence_rule_id || t.installment_plan_id)) {
    const r = await q.query<{ id: string }>(
      "select id from transactions where workspace_id=$1 and (($2::uuid is not null and recurrence_rule_id=$2) or ($3::uuid is not null and installment_plan_id=$3))",
      [ws, t.recurrence_rule_id, t.installment_plan_id],
    );
    ids = r.rows.map((x) => x.id);
  }
  if (scope === "one" && t.recurrence_rule_id) {
    await q.query(
      `update recurrence_rules set skipped_dates = array_append(skipped_dates, (select competence_date from transactions where workspace_id=$1 and id=$3))
        where workspace_id=$1 and id=$2`,
      [ws, t.recurrence_rule_id, id],
    );
  }
  const marks = (n: number, from = 2) => Array.from({ length: n }, (_, i) => `$${i + from}`).join(",");
  const invoices = await q.query<{ invoice_id: string }>(
    `select distinct invoice_id from transactions where workspace_id=$1 and invoice_id is not null and id in (${marks(ids.length)})`,
    [ws, ...ids],
  );
  await q.query(`delete from transactions where workspace_id=$1 and reversal_of in (${marks(ids.length)})`, [ws, ...ids]);
  await q.query(`delete from transactions where workspace_id=$1 and id in (${marks(ids.length)})`, [ws, ...ids]);
  if (t.recurrence_rule_id) await q.query("delete from recurrence_rules r where r.workspace_id=$1 and r.id=$2 and not exists (select 1 from transactions x where x.recurrence_rule_id=r.id)", [ws, t.recurrence_rule_id]);
  if (t.installment_plan_id) await q.query("delete from installment_plans p where p.workspace_id=$1 and p.id=$2 and not exists (select 1 from transactions x where x.installment_plan_id=p.id)", [ws, t.installment_plan_id]);
  for (const inv of invoices.rows) await syncInvoiceStatus(q, inv.invoice_id);
  return ids.length;
}

/** Cópia do lançamento para hoje, sem parcelas ou recorrência. */
export async function duplicateTransaction(q: Q, ws: string, userId: string, id: string): Promise<string> {
  const cur = await q.query<Record<string, string | null>>("select * from transactions where workspace_id=$1 and id=$2", [ws, id]);
  const t = cur.rows[0];
  if (!t) throw new DomainError("Lançamento não encontrado.");
  const today = todayISO();
  const { ids } = await createTransaction(q, ws, userId, {
    kind: t.kind as Kind,
    description: (t.description as string).replace(/ \(\d+\/\d+\)$/, ""),
    amount: fromDec(t.amount),
    context: t.context as RealContext,
    companyId: t.company_id,
    costCenterId: t.cost_center_id,
    categoryId: t.category_id,
    accountId: t.account_id,
    cardId: t.card_id,
    competenceDate: today,
    dueDate: today,
    notes: t.notes,
  });
  return ids[0];
}

export type PaymentInput = {
  invoiceId: string;
  accountId: string;
  paidOn: string;
  principal: Cents;
  interest?: Cents;
  penalty?: Cents;
  discount?: Cents;
  notes?: string | null;
};

/** Pagamento de fatura de cartão (aceita pagamento parcial). Lançamentos comuns não têm baixa. */
export async function registerPayment(q: Q, ws: string, p: PaymentInput, userId: string | null = null): Promise<string> {
  assertDate(p.paidOn, "Data do pagamento");
  if (p.paidOn > todayISO()) throw new DomainError("A data do pagamento não pode ser futura.");
  if (p.principal <= 0) throw new DomainError("O valor pago deve ser maior que zero.");
  if (!p.accountId) throw new DomainError("Escolha a conta.");
  const interest = p.interest ?? 0, penalty = p.penalty ?? 0, discount = p.discount ?? 0;
  if (interest < 0 || penalty < 0 || discount < 0) throw new DomainError("Juros, multa e desconto não podem ser negativos.");
  if (discount > p.principal + interest + penalty) throw new DomainError("O desconto é maior que o valor pago.");

  const acc = await q.query<{ context: RealContext; archived_at: string | null }>("select context, archived_at from accounts where workspace_id=$1 and id=$2", [ws, p.accountId]);
  if (!acc.rows[0]) throw new DomainError("Conta não encontrada.");
  if (acc.rows[0].archived_at) throw new DomainError("Esta conta está arquivada.");

  const inv = await q.query<{ open_amount: string; context: RealContext }>(
      `select v.open_amount::text, c.context from v_invoice_totals v join credit_cards c on c.id=v.card_id where v.workspace_id=$1 and v.invoice_id=$2`,
      [ws, p.invoiceId],
    );
  if (!inv.rows[0]) throw new DomainError("Fatura não encontrada.");
  if (inv.rows[0].context !== acc.rows[0].context) throw new DomainError("A conta pertence a outro ambiente.");
  if (p.principal > fromDec(inv.rows[0].open_amount)) throw new DomainError("O valor é maior que o saldo em aberto da fatura.");

  const r = await q.query<{ id: string }>(
    `insert into payments (workspace_id, transaction_id, invoice_id, account_id, paid_on, principal_applied, interest, penalty, discount, notes, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [ws, null, p.invoiceId, p.accountId, p.paidOn, dec(p.principal), dec(interest), dec(penalty), dec(discount), p.notes || null, userId],
  );
  await syncInvoiceStatus(q, p.invoiceId);
  return r.rows[0].id;
}

/** Remove um pagamento de fatura. */
export async function deletePayment(q: Q, ws: string, id: string): Promise<void> {
  const r = await q.query<{ invoice_id: string | null }>("delete from payments where workspace_id=$1 and id=$2 returning invoice_id", [ws, id]);
  if (!r.rows[0]) throw new DomainError("Pagamento não encontrado.");
  if (r.rows[0].invoice_id) await syncInvoiceStatus(q, r.rows[0].invoice_id);
}

export type PaymentRow = { id: string; paidOn: string; accountName: string; principal: Cents; interest: Cents; penalty: Cents; discount: Cents; total: Cents; notes: string | null };

export async function listPayments(q: Q, ws: string, target: { invoiceId: string }): Promise<PaymentRow[]> {
  const r = await q.query<Record<string, string | null>>(
    `select p.id, p.paid_on, a.name as account_name, p.principal_applied::text as principal, p.interest::text, p.penalty::text, p.discount::text, p.amount::text as total, p.notes
       from payments p join accounts a on a.id = p.account_id
      where p.workspace_id=$1 and p.invoice_id = $2 order by p.paid_on, p.created_at`,
    [ws, target.invoiceId],
  );
  return r.rows.map((x) => ({ id: x.id as string, paidOn: x.paid_on as string, accountName: x.account_name as string, principal: fromDec(x.principal), interest: fromDec(x.interest), penalty: fromDec(x.penalty), discount: fromDec(x.discount), total: fromDec(x.total), notes: x.notes }));
}
