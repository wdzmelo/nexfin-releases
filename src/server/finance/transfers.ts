import { isValidISODate, todayISO } from "@/lib/dates";
import type { Cents } from "@/lib/money";
import { DomainError, dec, fromDec, type Q } from "./common";

export type TransferRow = { id: string; fromId: string; fromName: string; toId: string; toName: string; amount: Cents; date: string; description: string | null };

export async function listTransfers(q: Q, ws: string, opts: { from?: string; to?: string; limit?: number } = {}): Promise<TransferRow[]> {
  const params: unknown[] = [ws];
  let where = "t.workspace_id = $1";
  if (opts.from) { params.push(opts.from); where += ` and t.transferred_on >= $${params.length}`; }
  if (opts.to) { params.push(opts.to); where += ` and t.transferred_on <= $${params.length}`; }
  const r = await q.query<Record<string, string | null>>(
    `select t.id, t.from_account_id, fa.name as from_name, t.to_account_id, ta.name as to_name, t.amount::text, t.transferred_on, t.description
       from transfers t join accounts fa on fa.id=t.from_account_id join accounts ta on ta.id=t.to_account_id
      where ${where} order by t.transferred_on desc, t.created_at desc limit ${Math.min(opts.limit ?? 200, 1000)}`,
    params,
  );
  return r.rows.map((x) => ({ id: x.id as string, fromId: x.from_account_id as string, fromName: x.from_name as string, toId: x.to_account_id as string, toName: x.to_name as string, amount: fromDec(x.amount), date: x.transferred_on as string, description: x.description }));
}

/** Transferência entre contas próprias: movimenta saldos, mas não é receita nem despesa. */
export async function createTransfer(q: Q, ws: string, userId: string, input: { fromAccountId: string; toAccountId: string; amount: Cents; date: string; description?: string | null }): Promise<string> {
  if (!isValidISODate(input.date)) throw new DomainError("Data inválida.");
  if (input.date > todayISO()) throw new DomainError("A data da transferência não pode ser futura.");
  if (input.amount <= 0) throw new DomainError("O valor deve ser maior que zero.");
  if (input.fromAccountId === input.toAccountId) throw new DomainError("Origem e destino precisam ser contas diferentes.");
  const accs = await q.query<{ id: string; context: string; company_id: string | null; archived_at: string | null }>(
    "select id, context, company_id, archived_at from accounts where workspace_id=$1 and id = any($2::uuid[])",
    [ws, [input.fromAccountId, input.toAccountId]],
  );
  if (accs.rows.length !== 2) throw new DomainError("Conta não encontrada.");
  if (accs.rows.some((a) => a.archived_at)) throw new DomainError("Uma das contas está arquivada.");
  const r = await q.query<{ id: string }>(
    "insert into transfers (workspace_id, from_account_id, to_account_id, amount, transferred_on, description, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [ws, input.fromAccountId, input.toAccountId, dec(input.amount), input.date, input.description || null, userId],
  );
  return r.rows[0].id;
}

export async function deleteTransfer(q: Q, ws: string, id: string): Promise<void> {
  const r = await q.query("delete from transfers where workspace_id=$1 and id=$2", [ws, id]);
  if (r.affectedRows === 0) throw new DomainError("Transferência não encontrada.");
}
