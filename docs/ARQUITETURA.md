# NexFin — Arquitetura (v0.2.0, 100% local)

## Visão geral
App desktop Windows (Electron) que sobe um servidor Next.js 16 (standalone) em `127.0.0.1:47831` e abre a janela nele.
Banco: PGlite (Postgres em WASM) gravando em `%APPDATA%\NexFin\data\db`. Sem internet, sem Supabase.
Backup automático a cada abertura em `%APPDATA%\NexFin\backups` (últimos 7). Logs em `%APPDATA%\NexFin\logs`.

## Acesso
Dono único, **PIN de 4–8 dígitos** (scrypt). Sessão em cookie assinado (HMAC) e o Electron limpa cookies ao abrir (PIN a cada abertura).
5 erros bloqueiam por 5 min. **Sem chave de recuperação**: esquecer o PIN = apagar `%APPDATA%\NexFin\data`.
O PIN é trava de tela, não criptografia (recomenda-se BitLocker). O backup contém o hash do PIN.

## Camadas
- `db/migrations/*.sql` → embutidas por `scripts/gen-migrations.mjs` (`npm run gen:migrations`, roda no prebuild).
- `src/server/finance/*`: regras de negócio (aceitam `Q = Pick<PGlite,"query">`, testáveis em memória).
- `src/features/*`: Server Actions (`mutate()` = sessão + transação + tradução de erros) e componentes.
- `src/app/(app)/*`: 16 módulos; `src/app/api/export` (Excel/CSV, exige sessão).
- Dinheiro em centavos (inteiro) / `numeric(14,2)`; datas `YYYY-MM-DD` (fuso Brasília).

## Regras financeiras
- Saldos e situações (pago/parcial/atrasado) derivados por views; nunca contadores gravados.
- Competência × caixa; pagamentos parciais com juros, multa e desconto; pagamento acima do saldo é bloqueado (trigger + código).
- Parcelas: centavos restantes vão para a 1ª parcela. Recorrências geradas de forma idempotente (índice único regra+competência).
- Transferência não é receita/despesa. Compra no cartão vale na compra; pagar a fatura não é nova despesa.
- Fatura: compra até o dia de fechamento entra na fatura que fecha no mês; depois, na seguinte. Dias ajustados ao fim do mês.
- Sem baixa nem estorno (0.6.0): lançamento com data de hoje/passada já conta no saldo; data futura é previsto. Para estornar, exclui-se o lançamento. Só o pagamento de fatura de cartão usa `payments`. (Linhas legadas com `reversal_of`/`canceled_at` ainda são tratadas pelos relatórios.)
- Patrimônio = contas + investimentos (última avaliação) + bens − dívidas − faturas em aberto. Rentabilidade nunca é presumida.
- App focado em orçamento familiar: sem ambiente empresarial (sem seletor, sem módulo de empresas). O banco ainda tem colunas de empresa/ambiente, sem uso na interface (tudo é tratado como pessoal).
- Exportação CSV com BOM, `;` e proteção contra injeção de fórmula.

## Empacotamento
`npm run dist:win` (sem Wine, via `scripts/build-win.cjs`) → `dist-desktop/NexFin-Setup-<versão>.exe` (NSIS, não assinado).
Servidor em `resources/app-server/server`. Atualizar = rodar o novo instalador por cima (dados preservados).
