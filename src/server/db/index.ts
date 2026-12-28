import "server-only";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { openDatabase } from "./open";

/**
 * Banco único do processo. Guardado em `globalThis` porque o Next pode carregar este
 * módulo em mais de um bundle — duas instâncias sobre o mesmo diretório corromperiam os dados.
 */
type Holder = typeof globalThis & { __nexfinDb?: Promise<PGlite> };

export function dataDirectory(): string {
  return process.env.NEXFIN_DATA_DIR ?? join(process.cwd(), ".nexfin-data");
}

export function getDb(): Promise<PGlite> {
  const g = globalThis as Holder;
  g.__nexfinDb ??= (async () => {
    const dir = dataDirectory();
    mkdirSync(dir, { recursive: true });
    return openDatabase(join(dir, "db"));
  })();
  return g.__nexfinDb;
}

/** Executa `fn` em transação, identificando o usuário para a auditoria (auth.uid()). */
export async function inTransaction<T>(
  userId: string | null,
  fn: (tx: Parameters<Parameters<PGlite["transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    return fn(tx);
  });
}
