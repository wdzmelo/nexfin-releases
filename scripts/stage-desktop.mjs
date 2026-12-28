// Monta desktop-stage/server: o servidor Next.js autônomo, pronto para ir dentro do instalador.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const standalone = join(root, ".next", "standalone");
const out = join(root, "desktop-stage", "server");

if (!existsSync(join(standalone, "server.js"))) {
  console.error("Rode `npm run build` antes (não existe .next/standalone/server.js).");
  process.exit(1);
}

rmSync(join(root, "desktop-stage"), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(standalone, out, { recursive: true });
cpSync(join(root, ".next", "static"), join(out, ".next", "static"), { recursive: true });
if (existsSync(join(root, "public"))) cpSync(join(root, "public"), join(out, "public"), { recursive: true });

// Itens inúteis no app instalado:
//  • sharp/@img: binários nativos do Linux (o app não otimiza imagens)
//  • db, src, tests, .nexfin-data: pastas do projeto arrastadas pelo rastreamento de arquivos
for (const p of ["node_modules/sharp", "node_modules/@img", "db", "src", "tests", ".nexfin-data", ".next/cache"]) {
  rmSync(join(out, p), { recursive: true, force: true });
}
console.log("desktop-stage/server pronto");
