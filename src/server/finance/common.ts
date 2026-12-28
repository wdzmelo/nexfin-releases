import type { PGlite } from "@electric-sql/pglite";
import { fromDecimalString, toDecimalString, type Cents } from "@/lib/money";

/** Banco ou transação: qualquer coisa que execute `query`. */
export type Q = Pick<PGlite, "query">;
export type ViewContext = "personal" | "business" | "consolidated";
export type RealContext = "personal" | "business";

/** Erro de regra de negócio, com mensagem segura para exibir ao usuário. */
export class DomainError extends Error {}

export const dec = (value: Cents): string => toDecimalString(value);
export const fromDec = (value: string | null | undefined): Cents => (value == null ? 0 : fromDecimalString(value));

/** Filtro por ambiente. `ctx` é um enum fechado, portanto seguro para interpolar. */
export function ctxCond(ctx: ViewContext, alias: string): string {
  return ctx === "consolidated" ? "" : ` and ${alias}.context = '${ctx === "business" ? "business" : "personal"}'`;
}

/** Resolve a empresa de um lançamento/conta empresarial (única empresa vira padrão). */
export async function resolveCompany(
  q: Q,
  ws: string,
  context: RealContext,
  companyId: string | null | undefined,
): Promise<string | null> {
  if (context === "personal") return null;
  if (companyId) {
    const r = await q.query("select 1 from companies where workspace_id = $1 and id = $2", [ws, companyId]);
    if (r.rows.length === 0) throw new DomainError("Empresa não encontrada.");
    return companyId;
  }
  const all = await q.query<{ id: string }>(
    "select id from companies where workspace_id = $1 and archived_at is null order by created_at",
    [ws],
  );
  if (all.rows.length === 1) return all.rows[0].id;
  if (all.rows.length === 0) throw new DomainError("Cadastre uma empresa em Gestão empresarial antes de usar o ambiente empresarial.");
  throw new DomainError("Escolha a empresa.");
}

export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}
