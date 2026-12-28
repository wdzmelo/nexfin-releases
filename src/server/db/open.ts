import { PGlite } from "@electric-sql/pglite";
import { BASE_SQL } from "./stubs";
import { MIGRATIONS } from "./migrations.generated";

/**
 * Abre (e migra) o banco. `location` é um diretório em disco ou "memory://" (testes).
 *
 * Parsers: o PGlite converteria `date` em Date (risco de deslocar um dia por fuso) e
 * `bigint` em BigInt (não serializa em JSON). Aqui `date` e `numeric` chegam como
 * string e `bigint` como number — o dinheiro é convertido por src/lib/money.ts.
 */
export async function openDatabase(location: string): Promise<PGlite> {
  const db = new PGlite(location, {
    parsers: {
      20: (v: string) => Number(v), // int8
      1082: (v: string) => v, // date
      1700: (v: string) => v, // numeric
    },
  });
  await db.waitReady;
  await db.exec(BASE_SQL);
  await migrate(db);
  return db;
}

async function migrate(db: PGlite) {
  const applied = new Set(
    (await db.query<{ name: string }>("select name from public._migrations")).rows.map((r) => r.name),
  );
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("insert into public._migrations (name) values ($1)", [m.name]);
    });
  }
}
