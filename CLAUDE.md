@AGENTS.md

# NexFin — convenções do projeto

Plataforma de orçamento familiar (contas, cartões, investimentos, planejamento). Sem ambiente empresarial: não reintroduzir. Idioma da UI e dos textos: **português do Brasil**.
Leia `docs/ARQUITETURA.md` (modelo de dados, regras financeiras) e `docs/FASE-1.md` (estado atual) antes de mexer.

## Comandos
- `npm run dev` · `npm run build` · `npm run lint` · `npm run typecheck` · `npm test`
- Após cada fase: lint + typecheck + testes + build + teste no navegador; documentar e listar pendências.

## Regras que não se quebram
- **Dinheiro nunca é `float`**: `Cents` (inteiro) no código, `numeric(14,2)` no banco; use `src/lib/money.ts`.
- **Datas de negócio** são strings `YYYY-MM-DD`; formatação DD/MM/AAAA em `src/lib/dates.ts`.
- **Toda tabela de negócio tem `workspace_id` + RLS** (mantidos no schema e testados em `tests/db`); referências entre tabelas usam FK composta `(workspace_id, id)`.
- Saldo e situação (pago/parcial/atrasado) são **derivados por views**, nunca contadores gravados.
- Transferências e pagamento de fatura **não** entram em receita/despesa.
- Arquitetura **100% local**: app desktop (Electron) + Next.js standalone + PGlite (Postgres em WASM) gravando em `%APPDATA%\NexFin\data`. Sem Supabase, sem internet. Consultas via `getDb()`/`inTransaction()` em `src/server/db`.
- Acesso por **PIN** (4–8 dígitos, scrypt), sem chave de recuperação (esqueceu o PIN = apagar os dados locais); sessão em cookie assinado. O PIN é trava de tela, não criptografia. Não reintroduzir contas e senhas.
- Validar com Zod no servidor (Server Actions) além do cliente.
- Sem dados fictícios exibidos como reais; sem botões sem função; telas vazias com orientação.
- Next.js 16: `proxy.ts` (não middleware), `params`/`cookies()` assíncronos. Consulte `node_modules/next/dist/docs/`.
- Sem seletor de ambiente nem módulo de empresas; o código de empresa/ambiente que sobrou no servidor e no banco não tem uso na UI.
- Visual: só a paleta oficial (tokens em `globals.css`), fonte única Inter em todo o app (títulos e texto); sem neon.
- Migrations novas: `db/migrations/AAAAMMDDHHMMSS_nome.sql` (rode `npm run gen:migrations`), sempre com RLS e testes em `tests/db`.
- Instalador Windows: `npm run dist:win` (usa `scripts/build-win.cjs`, sem Wine). Saída em `dist-desktop/`.
