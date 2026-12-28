// Gera src/server/db/migrations.generated.ts a partir de db/migrations/*.sql.
// As migrations viajam dentro do código compilado (nada de ler arquivos em runtime,
// o que quebraria no app empacotado).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "db", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

const items = files.map((f) => ({ name: f.replace(/\.sql$/, ""), sql: readFileSync(join(dir, f), "utf8") }));
const out =
  "// ARQUIVO GERADO por scripts/gen-migrations.mjs — não edite.\n" +
  "export const MIGRATIONS: { name: string; sql: string }[] = " +
  JSON.stringify(items, null, 2) +
  ";\n";

writeFileSync(join(root, "src", "server", "db", "migrations.generated.ts"), out);
console.log(`gen-migrations: ${items.length} migrations`);
