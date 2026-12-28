import "server-only";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { inTransaction } from "@/server/db";
import { requireWorkspace } from "@/lib/auth/dal";
import { DomainError } from "@/server/finance/common";
import type { ActionResult } from "@/features/auth/schemas";

export type Tx = Parameters<Parameters<typeof inTransaction>[1]>[0];

/** Traduz erros do banco/validação para mensagens úteis; nada de stack trace para o usuário. */
export function describeError(e: unknown): string {
  if (e instanceof DomainError) return e.message;
  if (e instanceof ZodError) return e.issues[0]?.message ?? "Dados inválidos.";
  const err = e as { code?: string; message?: string };
  if (err.code === "23505") return "Já existe um registro igual a este.";
  if (err.code === "23503") return "Este registro está ligado a outros dados e não pode ser removido ou alterado assim.";
  if (err.code === "23514" && err.message && /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(err.message) && !/violates check constraint/.test(err.message)) return err.message;
  if (err.code === "23514") return "Os dados informados não são válidos.";
  console.error("[nexfin] erro inesperado:", e);
  return "Não foi possível concluir a operação. Tente novamente.";
}

/**
 * Executa uma alteração: exige sessão, roda em transação (auditoria registra o usuário),
 * traduz erros e atualiza as telas. Devolve ActionResult para os formulários.
 */
export async function mutate(fn: (tx: Tx, ctx: { ws: string; userId: string }) => Promise<string | void>): Promise<ActionResult> {
  const { userId, workspaceId, role } = await requireWorkspace();
  if (role === "viewer") return { ok: false, error: "Seu acesso é somente leitura." };
  try {
    const message = await inTransaction(userId, (tx) => fn(tx, { ws: workspaceId, userId }));
    revalidatePath("/", "layout");
    return { ok: true, message: message || undefined };
  } catch (e) {
    return { ok: false, error: describeError(e) };
  }
}
