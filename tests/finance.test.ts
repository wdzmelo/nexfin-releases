import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { openDatabase } from "@/server/db/open";
import { setupAccount } from "@/server/auth/service";
import { addDays, firstDayOfMonth, lastDayOfMonth, todayISO } from "@/lib/dates";
import { accountLinks, accountMovements, createAccount, deleteAccount, listAccounts, setAccountArchived } from "@/server/finance/accounts";
import { createCategory, deleteCategory, listCategories, setCategoryArchived, updateCategory } from "@/server/finance/categories";
import { createCompany } from "@/server/finance/companies";
import { createCard, deleteCard, invoiceDatesFor, listCards, listInvoices, setCardArchived, updateCard } from "@/server/finance/cards";
import {
  createTransaction, deletePayment, duplicateTransaction, ensureRecurrences, listPayments, listTransactions,
  deleteTransaction, registerPayment, setTransactionPaid, stopRecurrence, updateTransaction,
} from "@/server/finance/transactions";
import { createTransfer, listTransfers } from "@/server/finance/transfers";
import { cancelPlan, createPlan, deleteMovement, ensureInvestmentPlans, listMovements, listPlans } from "@/server/finance/investments";
import { addMonthsClamped } from "@/lib/dates";
import { cashflow, dashboard, dre, patrimony } from "@/server/finance/reports";
import { dashboardExtras } from "@/server/finance/dashboard-extras";
import { budgetRuleProgress, getBudgetRule, removeBudgetRule, saveBudgetRule } from "@/server/finance/budget-rule";
import { deleteBudget, listBudgets, updateBudget, upsertBudget } from "@/server/finance/planning";
import { addLiabilityBalance, addMovement, addValuation, createAsset, createLiability, deleteAsset, deleteLiability, listLiabilities, updateLiability, listAssets, updateAsset } from "@/server/finance/investments";

let db: PGlite;
let ws: string;
let user: string;
const today = todayISO();
const month = { from: firstDayOfMonth(today), to: lastDayOfMonth(today) };
let seq = 0;
const key = () => `k${++seq}`;

async function cat(kind: "income" | "expense", name: string) {
  return createCategory(db, ws, { name: `${name} ${++seq}`, kind, appliesTo: "both" });
}
async function acc(name: string, opening = 0, context: "personal" | "business" = "personal", companyId?: string) {
  return createAccount(db, ws, { name: `${name} ${++seq}`, type: "checking", context, companyId, openingBalance: opening });
}
async function balance(id: string) {
  return (await listAccounts(db, ws, "consolidated")).find((a) => a.id === id)!.currentBalance;
}
let defaultAccount: string;
// Todo lançamento sem cartão precisa de conta: sem `accountId`, usa a conta padrão dos testes.
const tx = (p: Partial<Parameters<typeof createTransaction>[3]> & { kind: "income" | "expense"; amount: number }) =>
  createTransaction(db, ws, user, {
    description: "Teste", context: "personal", competenceDate: today,
    ...(p.cardId ? {} : { accountId: defaultAccount }),
    // por padrão, lançamentos simples dos testes já nascem pagos/recebidos (como se o usuário marcasse); passe paid:false para pendente
    ...(!p.cardId && !(p.installments && p.installments > 1) && !p.recurrence ? { paid: true } : {}),
    ...p,
  });

beforeAll(async () => {
  db = await openDatabase("memory://");
  const r = await setupAccount(db, { fullName: "Teste", pin: "1234" });
  user = r.userId;
  ws = (await db.query<{ id: string }>("select active_workspace_id as id from profiles where id=$1", [user])).rows[0].id;
  defaultAccount = await acc("Conta padrão", 0);
}, 60_000);

describe("fatura do cartão", () => {
  it("compra até o fechamento entra na fatura do mês; depois, na seguinte", () => {
    expect(invoiceDatesFor(10, 20, "2026-03-10")).toEqual({ referenceMonth: "2026-03-01", closingDate: "2026-03-10", dueDate: "2026-03-20" });
    expect(invoiceDatesFor(10, 20, "2026-03-11")).toEqual({ referenceMonth: "2026-04-01", closingDate: "2026-04-10", dueDate: "2026-04-20" });
  });
  it("vencimento antes do fechamento cai no mês seguinte", () => {
    expect(invoiceDatesFor(25, 5, "2026-03-20")).toEqual({ referenceMonth: "2026-03-01", closingDate: "2026-03-25", dueDate: "2026-04-05" });
  });
  it("dia 31 vira o último dia de meses curtos", () => {
    expect(invoiceDatesFor(31, 31, "2026-02-28").closingDate).toBe("2026-02-28");
    expect(invoiceDatesFor(31, 10, "2026-12-31")).toEqual({ referenceMonth: "2026-12-01", closingDate: "2026-12-31", dueDate: "2027-01-10" });
  });
});

describe("contas e saldos", () => {
  it("saldo = saldo inicial + recebimentos − pagamentos", async () => {
    const a = await acc("Banco", 100_000);
    const c = await cat("income", "Salário teste");
    const { ids } = await tx({ kind: "income", amount: 500_000, accountId: a, categoryId: c });
    expect(ids).toHaveLength(1);
    expect(await balance(a)).toBe(600_000);
    await tx({ kind: "expense", amount: 120_050, accountId: a });
    expect(await balance(a)).toBe(479_950);
  });

  it("não exclui conta com movimento (orienta arquivar) e exclui conta vazia", async () => {
    const used = await acc("Usada", 0);
    await tx({ kind: "income", amount: 100, accountId: used });
    await expect(deleteAccount(db, ws, used)).rejects.toThrow(/Arquive/);
    const empty = await acc("Vazia", 0);
    await deleteAccount(db, ws, empty);
  });

  it("recusa conta de outro ambiente no lançamento", async () => {
    const co = await createCompany(db, ws, { name: "Empresa A" });
    const biz = await acc("Empresa conta", 0, "business", co);
    await expect(tx({ kind: "expense", amount: 100, accountId: biz })).rejects.toThrow(/outro ambiente/);
  });

  it("ambiente empresarial exige empresa cadastrada", async () => {
    await expect(createAccount(db, ws, { name: "Sem empresa", type: "checking", context: "business", companyId: "00000000-0000-0000-0000-000000000000", openingBalance: 0 })).rejects.toThrow(/Empresa/);
  });
});

describe("pago/recebido (marcar e desmarcar)", () => {
  it("só entra no saldo o que está marcado; pendente não mexe no saldo", async () => {
    const a = await acc("Banco D", 100_000);
    await tx({ kind: "expense", amount: 10_000, accountId: a });
    await tx({ kind: "income", amount: 3_000, accountId: a, dueDate: addDays(today, -5), competenceDate: addDays(today, -5) });
    const pend = await tx({ kind: "expense", amount: 40_000, accountId: a, dueDate: addDays(today, 10), description: "Futuro", paid: false });
    expect(await balance(a)).toBe(100_000 - 10_000 + 3_000);
    const row = (await listTransactions(db, ws, "consolidated", { q: "Futuro" })).rows.find((r) => r.id === pend.ids[0])!;
    expect(row.status).toBe("pending");
    expect(row.open).toBe(40_000);
  });

  it("marcar como pago/recebido muda saldo e situação; desmarcar volta tudo, sem lançamento reverso", async () => {
    const a = await acc("Banco M", 0);
    const { ids } = await tx({ kind: "income", amount: 5_000, accountId: a, paid: false, description: "Salário M" });
    const before = (await db.query<{ n: number }>("select count(*)::int as n from transactions")).rows[0].n;
    expect(await balance(a)).toBe(0);
    await setTransactionPaid(db, ws, ids[0], true);
    expect(await balance(a)).toBe(5_000);
    let row = (await listTransactions(db, ws, "consolidated", { q: "Salário M" })).rows[0];
    expect(row.status).toBe("received");
    expect(row.open).toBe(0);
    expect((await accountMovements(db, ws, [a])).get(a)?.length).toBe(1);
    await setTransactionPaid(db, ws, ids[0], false);
    expect(await balance(a)).toBe(0);
    row = (await listTransactions(db, ws, "consolidated", { q: "Salário M" })).rows[0];
    expect(row.status).toBe("pending");
    expect(row.open).toBe(5_000);
    expect((await accountMovements(db, ws, [a])).get(a) ?? []).toHaveLength(0);
    expect((await db.query<{ n: number }>("select count(*)::int as n from transactions")).rows[0].n).toBe(before);
  });

  it("pendente vencido aparece como atrasado; pago deixa de ser atrasado", async () => {
    const a = await acc("Banco A", 0);
    const { ids } = await tx({ kind: "expense", amount: 2_000, accountId: a, paid: false, dueDate: addDays(today, -3), description: "Conta atrasada" });
    let row = (await listTransactions(db, ws, "consolidated", { q: "Conta atrasada" })).rows[0];
    expect(row.status).toBe("overdue");
    await setTransactionPaid(db, ws, ids[0], true);
    row = (await listTransactions(db, ws, "consolidated", { q: "Conta atrasada" })).rows[0];
    expect(row.status).toBe("paid");
  });

  it("editar pode marcar/desmarcar; compra no cartão não se marca", async () => {
    const a = await acc("Banco E2", 0);
    const { ids } = await tx({ kind: "expense", amount: 1_000, accountId: a, paid: false });
    await updateTransaction(db, ws, ids[0], { description: "X", amount: 1_000, accountId: a, competenceDate: today, dueDate: today, paid: true });
    expect(await balance(a)).toBe(-1_000);
    await updateTransaction(db, ws, ids[0], { description: "X", amount: 1_000, accountId: a, competenceDate: today, dueDate: today, paid: false });
    expect(await balance(a)).toBe(0);
    const card = await createCard(db, ws, { name: `Cartão P ${++seq}`, context: "personal", limit: 100_000, closingDay: 10, dueDay: 20 });
    const c = await tx({ kind: "expense", amount: 5_000, cardId: card });
    await expect(setTransactionPaid(db, ws, c.ids[0], true)).rejects.toThrow(/fatura/i);
    await expect(createTransaction(db, ws, user, { kind: "expense", description: "P", amount: 100, context: "personal", competenceDate: today, accountId: a, installments: 2, paid: true })).rejects.toThrow(/simples/i);
  });

  it("relatório de fluxo de caixa: marcado vira realizado, desmarcado volta a previsto", async () => {
    const a = await acc("Banco F", 0);
    const { ids } = await tx({ kind: "expense", amount: 7_000, accountId: a, paid: false, dueDate: today });
    const m = today.slice(0, 7) + "-01";
    const sum = async () => { const r = (await cashflow(db, ws, "consolidated", m, 1)).rows[0]; return { out: r.outRealized, outP: r.outProjected }; };
    const s0 = await sum();
    await setTransactionPaid(db, ws, ids[0], true);
    const s1 = await sum();
    expect(s1.out - s0.out).toBe(7_000);
    expect(s0.outP - s1.outP).toBe(7_000);
    await setTransactionPaid(db, ws, ids[0], false);
    expect(await sum()).toEqual(s0);
  });

  it("dashboard: A pagar/A receber só somam o que vence dentro do período filtrado", async () => {
    const a = await acc("Banco R", 0);
    await tx({ kind: "income", amount: 12_300, accountId: a, paid: false, dueDate: addDays(today, 60), description: "Receber longe" });
    const mes = { from: today.slice(0, 7) + "-01", to: addDays(today, 5) };
    const base = await dashboard(db, ws, "consolidated", mes);
    const amplo = await dashboard(db, ws, "consolidated", { from: mes.from, to: addDays(today, 90) });
    expect(amplo.toReceive - base.toReceive).toBe(12_300);
  });

  it("dashboard: receita recorrente de 12 meses só soma o mês filtrado em A receber", async () => {
    const a = await acc("Banco Rec", 0);
    await tx({ kind: "income", amount: 350_000, accountId: a, description: "Salário rec12", recurrence: { frequency: "monthly", every: 1, maxOccurrences: 12 } });
    const mes = { from: today.slice(0, 7) + "-01", to: addDays(today.slice(0, 7) + "-01", 27) };
    const before = await dashboard(db, ws, "consolidated", mes);
    const todo = await dashboard(db, ws, "consolidated", { from: mes.from, to: addDays(today, 400) });
    expect(todo.toReceive - before.toReceive).toBeGreaterThanOrEqual(350_000 * 10);
    expect(before.toReceive).toBeLessThan(350_000 * 2 + 1_000_000);
  });

  it("recorrência no cartão: todas as ocorrências ficam no cartão e na fatura do mês; as perdidas são consertadas", async () => {
    const card = await createCard(db, ws, { name: `Cartão Rec ${++seq}`, context: "personal", limit: 500_000, closingDay: 10, dueDay: 20 });
    const { ids } = await tx({ kind: "expense", amount: 19_881, cardId: card, description: "Seguro rec cartão", recurrence: { frequency: "monthly", every: 1, maxOccurrences: 6 } });
    const q = "select count(*)::int as n, count(card_id)::int as com_cartao, count(invoice_id)::int as com_fatura, count(distinct invoice_id)::int as faturas from transactions where recurrence_rule_id = (select recurrence_rule_id from transactions where id=$1)";
    expect((await db.query(q, [ids[0]])).rows[0]).toEqual({ n: 6, com_cartao: 6, com_fatura: 6, faturas: 6 });
    // simula dados de versões antigas: ocorrências sem cartão
    await db.query("update transactions set card_id=null, invoice_id=null, account_id=null where recurrence_rule_id = (select recurrence_rule_id from transactions where id=$1) and id <> $1", [ids[0]]);
    await ensureRecurrences(db, ws, user, addDays(today, 30));
    expect((await db.query(q, [ids[0]])).rows[0]).toEqual({ n: 6, com_cartao: 6, com_fatura: 6, faturas: 6 });
  });

  it("fatura cujo ciclo ainda não começou é 'futura', não 'aberta'", async () => {
    const card = await createCard(db, ws, { name: `Cartão Fut ${++seq}`, context: "personal", limit: 500_000, closingDay: 10, dueDay: 20 });
    await tx({ kind: "expense", amount: 1_000, cardId: card, description: "Hoje" });
    await tx({ kind: "expense", amount: 2_000, cardId: card, description: "Daqui a 4 meses", competenceDate: addDays(today, 120) });
    const inv = await listInvoices(db, ws, card);
    const hoje = inv.find((i) => i.total === 1_000)!;
    const longe = inv.find((i) => i.total === 2_000)!;
    expect(["open", "closed"]).toContain(hoje.status);
    expect(longe.status).toBe("upcoming");
  });

  it("exige conta para lançamento sem cartão", async () => {
    await expect(createTransaction(db, ws, user, { kind: "expense", description: "Sem conta", amount: 100, context: "personal", competenceDate: today })).rejects.toThrow(/conta/i);
    await expect(updateTransaction(db, ws, (await tx({ kind: "expense", amount: 100 })).ids[0], { description: "X", amount: 100, accountId: null, competenceDate: today, dueDate: today })).rejects.toThrow(/conta/i);
  });

  it("excluir é o estorno: o valor sai do saldo e não sobra rastro", async () => {
    const a = await acc("Banco E", 100_000);
    const { ids } = await tx({ kind: "expense", amount: 30_000, accountId: a });
    expect(await balance(a)).toBe(70_000);
    await deleteTransaction(db, ws, ids[0]);
    expect(await balance(a)).toBe(100_000);
    expect((await db.query("select 1 from transactions where id=$1", [ids[0]])).rows).toHaveLength(0);
  });

  it("registerPayment só aceita fatura de cartão", async () => {
    const a = await acc("Banco R", 0);
    const { ids } = await tx({ kind: "expense", amount: 10_000, accountId: a });
    await expect(registerPayment(db, ws, { invoiceId: ids[0], accountId: a, paidOn: today, principal: 100 })).rejects.toThrow(/Fatura não encontrada/);
    const card = await createCard(db, ws, { name: `Cartão R ${++seq}`, context: "personal", limit: 100_000, closingDay: 10, dueDay: 20 });
    await tx({ kind: "expense", amount: 5_000, cardId: card });
    const inv = (await listInvoices(db, ws, card))[0];
    await expect(registerPayment(db, ws, { invoiceId: inv.id, accountId: a, paidOn: addDays(today, 1), principal: 100 })).rejects.toThrow(/futura/);
  });
});

describe("transferências", () => {
  it("movem saldo entre contas e NÃO entram em receita nem despesa", async () => {
    const a = await acc("Origem", 100_000);
    const b = await acc("Destino", 0);
    const before = await dre(db, ws, "consolidated", month.from, month.to);
    await createTransfer(db, ws, user, { fromAccountId: a, toAccountId: b, amount: 40_000, date: today });
    expect(await balance(a)).toBe(60_000);
    expect(await balance(b)).toBe(40_000);
    const after = await dre(db, ws, "consolidated", month.from, month.to);
    expect(after.totalIncome).toBe(before.totalIncome);
    expect(after.totalExpense).toBe(before.totalExpense);
    expect((await listTransfers(db, ws)).some((t) => t.fromId === a && t.toId === b)).toBe(true);
  });
  it("recusa mesma conta e valor inválido", async () => {
    const a = await acc("Mesma", 0);
    await expect(createTransfer(db, ws, user, { fromAccountId: a, toAccountId: a, amount: 100, date: today })).rejects.toThrow();
    const b = await acc("Outra", 0);
    await expect(createTransfer(db, ws, user, { fromAccountId: a, toAccountId: b, amount: 0, date: today })).rejects.toThrow();
  });
});

describe("cartão de crédito", () => {
  it("recorrência no cartão só ocupa o limite do que já foi cobrado; parcelamento reserva o total", async () => {
    const card = await createCard(db, ws, { name: `Cartão rec ${++seq}`, context: "personal", limit: 500_000, closingDay: 28, dueDay: 10 });
    await tx({ kind: "expense", amount: 19_881, cardId: card, description: "Seguro limite", recurrence: { frequency: "monthly", every: 1, maxOccurrences: 6 } });
    const used = async () => (await listCards(db, ws, "personal")).find((c) => c.id === card)!.committed;
    expect(await used()).toBe(19_881); // só a de hoje; as 5 futuras não reservam limite
    await tx({ kind: "expense", amount: 30_000, cardId: card, installments: 3, description: "Parcelado limite" });
    expect(await used()).toBe(19_881 + 30_000); // as 3 parcelas reservam o total
  });
  it("compra e pagamento da fatura contam UMA despesa só; o caixa sai ao pagar a fatura", async () => {
    const a = await acc("Banco C", 1_000_000);
    const card = await createCard(db, ws, { name: `Cartão ${++seq}`, context: "personal", limit: 500_000, closingDay: 28, dueDay: 10 });
    const wide = { from: month.from, to: "2099-12-31" };
    const before = await dre(db, ws, "personal", month.from, month.to);
    const beforeDue = await dre(db, ws, "personal", wide.from, wide.to, { basis: "due" });
    const { ids } = await tx({ kind: "expense", amount: 80_000, cardId: card, description: "Compra cartão" });
    const limits = await listCards(db, ws, "personal");
    expect(limits.find((c) => c.id === card)!.committed).toBe(80_000);
    expect(await balance(a)).toBe(1_000_000); // compra não mexe no caixa

    const inv = (await listInvoices(db, ws, card))[0];
    expect(inv.total).toBe(80_000);
    await expect(registerPayment(db, ws, { invoiceId: inv.id, accountId: a, paidOn: today, principal: 80_001 })).rejects.toThrow(/saldo em aberto/);
    await registerPayment(db, ws, { invoiceId: inv.id, accountId: a, paidOn: today, principal: 80_000 });
    expect(await balance(a)).toBe(920_000);
    expect((await listInvoices(db, ws, card))[0].status).toBe("paid");
    expect(limits.length).toBeGreaterThan(0);
    expect((await listCards(db, ws, "personal")).find((c) => c.id === card)!.committed).toBe(0); // limite liberado

    // por competência (DRE): a compra cai no mês da compra
    const after = await dre(db, ws, "personal", month.from, month.to);
    expect(after.totalExpense - before.totalExpense).toBe(80_000);
    // por vencimento (dashboard): cai no mês em que a fatura vence, uma despesa só
    const afterDue = await dre(db, ws, "personal", wide.from, wide.to, { basis: "due" });
    expect(afterDue.totalExpense - beforeDue.totalExpense).toBe(80_000);
    const inDueMonth = await dre(db, ws, "personal", firstDayOfMonth(inv.dueDate), lastDayOfMonth(inv.dueDate), { basis: "due" });
    expect(inDueMonth.totalExpense).toBeGreaterThanOrEqual(80_000);
    expect(ids).toHaveLength(1);
    // desfazer o pagamento reabre a fatura
    const [p] = await listPayments(db, ws, { invoiceId: inv.id });
    await deletePayment(db, ws, p.id);
    expect((await listInvoices(db, ws, card))[0].open).toBe(80_000);
  });

  it("parcelado no cartão distribui as parcelas em faturas consecutivas", async () => {
    const card = await createCard(db, ws, { name: `Cartão P ${++seq}`, context: "personal", limit: 1_000_000, closingDay: 5, dueDay: 15 });
    await tx({ kind: "expense", amount: 30_000, cardId: card, installments: 3, description: "TV" });
    const invs = await listInvoices(db, ws, card);
    expect(invs).toHaveLength(3);
    expect(invs.reduce((s, i) => s + i.total, 0)).toBe(30_000);
    expect(new Set(invs.map((i) => i.referenceMonth)).size).toBe(3);
  });

  it("só aceita despesa no cartão e sem conta de pagamento", async () => {
    const card = await createCard(db, ws, { name: `Cartão D ${++seq}`, context: "personal", limit: 1000, closingDay: 5, dueDay: 15 });
    await expect(tx({ kind: "income", amount: 100, cardId: card })).rejects.toThrow();
    const a = await acc("Conta D", 0);
    await expect(tx({ kind: "expense", amount: 100, cardId: card, accountId: a })).rejects.toThrow();
  });
});

describe("excluir lançamento e recorrência por meses", () => {
  it("excluir lançamento devolve o valor à conta", async () => {
    const a = await acc("Banco Del", 1_000);
    const { ids } = await tx({ kind: "expense", amount: 400, accountId: a });
    expect(await balance(a)).toBe(600);
    await deleteTransaction(db, ws, ids[0]);
    expect(await balance(a)).toBe(1_000);
    expect((await db.query("select 1 from transactions where id=$1", [ids[0]])).rows).toHaveLength(0);
  });
  it("recorrência de N meses cria as N ocorrências na hora, uma por mês", async () => {
    const { ids } = await tx({ kind: "expense", amount: 1_000, recurrence: { frequency: "monthly", every: 1, maxOccurrences: 18 } });
    const r = await db.query<{ n: string; d: string }>("select count(*)::text as n, count(distinct competence_date)::text as d from transactions where recurrence_rule_id = (select recurrence_rule_id from transactions where id=$1)", [ids[0]]);
    expect(r.rows[0]).toEqual({ n: "18", d: "18" });
    await ensureRecurrences(db, ws, user, addDays(today, 1000));
    const r2 = await db.query<{ n: string }>("select count(*)::text as n from transactions where recurrence_rule_id = (select recurrence_rule_id from transactions where id=$1)", [ids[0]]);
    expect(r2.rows[0].n).toBe("18");
  });
  it("excluir a série apaga todas as ocorrências; excluir uma só mantém as outras", async () => {
    const { ids } = await tx({ kind: "expense", amount: 700, recurrence: { frequency: "monthly", every: 1, maxOccurrences: 6 } });
    const rule = (await db.query<{ r: string }>("select recurrence_rule_id as r from transactions where id=$1", [ids[0]])).rows[0].r;
    const count = async () => Number((await db.query<{ n: string }>("select count(*)::text as n from transactions where recurrence_rule_id=$1", [rule])).rows[0].n);
    await deleteTransaction(db, ws, ids[0], "one");
    expect(await count()).toBe(5);
    const other = (await db.query<{ id: string }>("select id from transactions where recurrence_rule_id=$1 limit 1", [rule])).rows[0].id;
    expect(await deleteTransaction(db, ws, other, "series")).toBe(5);
    expect(await count()).toBe(0);
    expect((await db.query("select 1 from recurrence_rules where id=$1", [rule])).rows).toHaveLength(0);
  });
  it("excluir a série de parcelas apaga todas as parcelas e o plano", async () => {
    const { ids } = await tx({ kind: "expense", amount: 1_000, installments: 3 });
    expect(await deleteTransaction(db, ws, ids[1], "series")).toBe(3);
  });
  it("excluir compra no cartão atualiza a fatura", async () => {
    const card = await createCard(db, ws, { name: `Cartão Del ${++seq}`, context: "personal", limit: 100_000, closingDay: 10, dueDay: 20 });
    const { ids } = await tx({ kind: "expense", amount: 5_000, cardId: card });
    await deleteTransaction(db, ws, ids[0]);
    expect((await listInvoices(db, ws, card)).reduce((x, i) => x + i.total, 0)).toBe(0);
  });
});

describe("parcelas e recorrência", () => {
  it("parcelas somam exatamente o total (resto na 1ª)", async () => {
    const { ids } = await tx({ kind: "expense", amount: 10_000, installments: 3, description: "Sofá" });
    expect(ids).toHaveLength(3);
    const rows = (await listTransactions(db, ws, "consolidated", { q: "Sofá", order: "asc" })).rows;
    expect(rows.map((r) => r.amount)).toEqual([3_334, 3_333, 3_333]);
    expect(rows.map((r) => r.installment)).toEqual(["1/3", "2/3", "3/3"]);
    expect(rows[1].dueDate > rows[0].dueDate).toBe(true);
  });

  it("recorrência gera ocorrências sem duplicar, mesmo rodando várias vezes", async () => {
    const until = addDays(today, 200);
    await tx({ kind: "expense", amount: 150_000, description: "Aluguel rec", recurrence: { frequency: "monthly", every: 1 } });
    const first = (await listTransactions(db, ws, "consolidated", { q: "Aluguel rec" })).total;
    expect(first).toBeGreaterThan(1);
    expect(await ensureRecurrences(db, ws, user, until)).toBeGreaterThan(0);
    const second = (await listTransactions(db, ws, "consolidated", { q: "Aluguel rec" })).total;
    expect(await ensureRecurrences(db, ws, user, until)).toBe(0);
    expect((await listTransactions(db, ws, "consolidated", { q: "Aluguel rec" })).total).toBe(second);
  });

  it("ocorrência excluída à mão não é recriada; respeita limite de ocorrências", async () => {
    await tx({ kind: "income", amount: 1_000, description: "Limitada", recurrence: { frequency: "weekly", every: 1, maxOccurrences: 3 } });
    const rows = (await listTransactions(db, ws, "consolidated", { q: "Limitada", order: "asc" })).rows;
    expect(rows).toHaveLength(3);
    await deleteTransaction(db, ws, rows[2].id, "one");
    await ensureRecurrences(db, ws, user, addDays(today, 365));
    expect((await listTransactions(db, ws, "consolidated", { q: "Limitada" })).total).toBe(2);
  });

  it("encerrar a recorrência exclui as ocorrências futuras e mantém as passadas", async () => {
    await tx({ kind: "expense", amount: 900, description: "Assinatura enc", competenceDate: addDays(today, -40), dueDate: addDays(today, -40), recurrence: { frequency: "monthly", every: 1, maxOccurrences: 6 } });
    const before = (await listTransactions(db, ws, "consolidated", { q: "Assinatura enc" })).rows;
    expect(before).toHaveLength(6);
    await stopRecurrence(db, ws, before[0].recurrenceRuleId!);
    const after = (await listTransactions(db, ws, "consolidated", { q: "Assinatura enc" })).rows;
    expect(after.length).toBeGreaterThan(0);
    expect(after.length).toBeLessThan(6);
    expect(after.every((r) => r.competenceDate <= today)).toBe(true);
  });

  it("parcelado e recorrente ao mesmo tempo é recusado", async () => {
    await expect(tx({ kind: "expense", amount: 1_000, installments: 2, recurrence: { frequency: "monthly", every: 1 } })).rejects.toThrow();
  });
});

describe("duplicidade e exclusão", () => {
  it("a mesma chave de idempotência não duplica o lançamento", async () => {
    const k = key();
    const a = await tx({ kind: "expense", amount: 777, description: "Único", idempotencyKey: k });
    const b = await tx({ kind: "expense", amount: 777, description: "Único", idempotencyKey: k });
    expect(b.ids).toEqual(a.ids);
    expect((await listTransactions(db, ws, "consolidated", { q: "Único" })).total).toBe(1);
  });

  it("excluir uma despesa tira o valor da DRE (é assim que se estorna)", async () => {
    const c = await cat("expense", "Compras estorno");
    const before = await dre(db, ws, "personal", month.from, month.to);
    const { ids } = await tx({ kind: "expense", amount: 20_000, categoryId: c, description: "Para estornar" });
    const mid = await dre(db, ws, "personal", month.from, month.to);
    expect(mid.totalExpense - before.totalExpense).toBe(20_000);
    await deleteTransaction(db, ws, ids[0]);
    const after = await dre(db, ws, "personal", month.from, month.to);
    expect(after.totalExpense).toBe(before.totalExpense);
    expect(after.totalIncome).toBe(before.totalIncome);
  });

  it("duplicar cria cópia datada de hoje", async () => {
    const { ids } = await tx({ kind: "expense", amount: 5_500, description: "Original dup", competenceDate: addDays(today, -40), dueDate: addDays(today, -40) });
    const copy = await duplicateTransaction(db, ws, user, ids[0]);
    const row = (await listTransactions(db, ws, "consolidated", { q: "Original dup" })).rows.find((r) => r.id === copy)!;
    expect(row.competenceDate).toBe(today);
    expect(row.dueDate).toBe(today);
    expect(row.status).toBe("pending"); // a cópia nasce sem marcação de pago
  });

  it("categoria de outro tipo é recusada; categoria em uso não pode ser excluída", async () => {
    const inc = await cat("income", "Tipo errado");
    await expect(tx({ kind: "expense", amount: 100, categoryId: inc })).rejects.toThrow(/mesmo tipo/);
    const e = await cat("expense", "Em uso");
    await tx({ kind: "expense", amount: 100, categoryId: e });
    await expect(deleteCategory(db, ws, e)).rejects.toThrow(/em uso/i);
    expect((await listCategories(db, ws)).some((c) => c.id === e)).toBe(true);
  });
});

describe("planejamento", () => {
  it("compara orçado x realizado e sinaliza alerta/estouro", async () => {
    const c = await cat("expense", "Orçada");
    await upsertBudget(db, ws, { context: "personal", categoryId: c, month: today, amount: 100_000, threshold: 80 });
    let row = (await listBudgets(db, ws, "personal", today)).rows.find((r) => r.categoryId === c)!;
    expect(row.state).toBe("ok");
    await tx({ kind: "expense", amount: 85_000, categoryId: c });
    row = (await listBudgets(db, ws, "personal", today)).rows.find((r) => r.categoryId === c)!;
    expect(row.spent).toBe(85_000);
    expect(row.pct).toBe(85);
    expect(row.state).toBe("alert");
    await tx({ kind: "expense", amount: 20_000, categoryId: c });
    row = (await listBudgets(db, ws, "personal", today)).rows.find((r) => r.categoryId === c)!;
    expect(row.state).toBe("over");
    expect(row.remaining).toBe(-5_000);
  });
  it("atualizar o orçamento do mesmo mês não duplica", async () => {
    const c = await cat("expense", "Orçada 2");
    await upsertBudget(db, ws, { context: "personal", categoryId: c, month: today, amount: 1_000, threshold: 80 });
    await upsertBudget(db, ws, { context: "personal", categoryId: c, month: today, amount: 2_000, threshold: 90 });
    const rows = (await listBudgets(db, ws, "personal", today)).rows.filter((r) => r.categoryId === c);
    expect(rows).toHaveLength(1);
    expect(rows[0].budget).toBe(2_000);
  });
});

describe("patrimônio, dashboard e fluxo de caixa", () => {
  it("patrimônio = contas + investimentos + bens − dívidas − faturas abertas", async () => {
    const co = await createCompany(db, ws, { name: "Empresa Patrimônio" }); // não deve afetar o pessoal
    const before = await patrimony(db, ws, "personal");
    await acc("Pat", 200_000);
    const inv = await createAsset(db, ws, { name: "CDB", class: "fixed_income", context: "personal", initialValue: 300_000 });
    await addMovement(db, ws, inv, { kind: "contribution", amount: 250_000, date: today });
    const house = await createAsset(db, ws, { name: "Carro", class: "vehicle", context: "personal" });
    await addValuation(db, ws, house, today, 400_000);
    const l = await createLiability(db, ws, { name: "Financiamento", context: "personal", original: 100_000 });
    await addLiabilityBalance(db, ws, l, today, 80_000);
    const after = await patrimony(db, ws, "personal");
    expect(after.accounts - before.accounts).toBe(200_000);
    expect(after.investments - before.investments).toBe(300_000);
    expect(after.otherAssets - before.otherAssets).toBe(400_000);
    expect(after.liabilities - before.liabilities).toBe(80_000);
    expect(after.netWorth - before.netWorth).toBe(200_000 + 300_000 + 400_000 - 80_000);
    const asset = (await listAssets(db, ws, "personal", "investments")).find((x) => x.id === inv)!;
    expect(asset.netContributed).toBe(250_000);
    expect(asset.result).toBe(50_000); // só com avaliação informada
    expect(co).toBeTruthy();
  });

  it("dashboard soma só o que existe e separa pessoal de empresarial", async () => {
    const co = await createCompany(db, ws, { name: "Empresa Dash" });
    const ba = await acc("Conta PJ", 0, "business", co);
    const personalBefore = await dashboard(db, ws, "personal");
    const bizBefore = await dashboard(db, ws, "business");
    await createTransaction(db, ws, user, { kind: "income", description: "Venda PJ", amount: 90_000, context: "business", companyId: co, accountId: ba, competenceDate: today, paid: true });
    const personalAfter = await dashboard(db, ws, "personal");
    const bizAfter = await dashboard(db, ws, "business");
    const all = await dashboard(db, ws, "consolidated");
    expect(personalAfter.incomeMonth).toBe(personalBefore.incomeMonth);
    expect(bizAfter.incomeMonth - bizBefore.incomeMonth).toBe(90_000);
    expect(bizAfter.totalBalance - bizBefore.totalBalance).toBe(90_000);
    expect(all.incomeMonth).toBe(personalAfter.incomeMonth + bizAfter.incomeMonth);
    expect(all.totalBalance).toBe(personalAfter.totalBalance + bizAfter.totalBalance);
  });

  it("fluxo de caixa: previsto inclui o aberto e a fatura sem contar a compra duas vezes", async () => {
    const a = await acc("Fluxo", 0);
    const base = await cashflow(db, ws, "consolidated", today, 3);
    await tx({ kind: "expense", amount: 12_000, accountId: a, dueDate: addDays(today, 40), description: "Futura", paid: false });
    const card = await createCard(db, ws, { name: `Cartão F ${++seq}`, context: "personal", limit: 100_000, closingDay: 28, dueDay: 10 });
    await tx({ kind: "expense", amount: 7_000, cardId: card });
    const flow = await cashflow(db, ws, "consolidated", today, 3);
    const sumOut = (r: typeof flow) => r.rows.reduce((s, x) => s + x.outProjected, 0);
    expect(sumOut(flow) - sumOut(base)).toBe(12_000 + 7_000);
    expect(flow.rows[0].balance).toBe(flow.openingBalance + flow.rows[0].net);
  });
});

describe("relatórios e exportação", () => {
  it("o relatório DRE da tabela bate com o DRE calculado", async () => {
    const { buildReport } = await import("@/server/finance/export");
    const d = await dre(db, ws, "consolidated", month.from, month.to);
    const t = await buildReport(db, ws, "consolidated", "dre", month.from, month.to);
    expect(t.rows.find((r) => r.section === "Total de receitas")?.value).toBe(d.totalIncome);
    expect(t.rows.find((r) => r.section === "Total de despesas")?.value).toBe(-d.totalExpense);
    expect(t.rows.find((r) => r.section === "RESULTADO DO PERÍODO")?.value).toBe(d.result);
  });

  it("CSV usa formato brasileiro e não deixa texto virar fórmula", async () => {
    const { toCsv } = await import("@/server/finance/export");
    const csv = toCsv({
      title: "T", subtitle: "S",
      columns: [{ key: "a", header: "Descrição", type: "text" }, { key: "v", header: "Valor", type: "money" }, { key: "d", header: "Data", type: "date" }],
      rows: [{ a: "=HYPERLINK(\"http://x\")", v: 123456, d: "2026-03-05" }, { a: "Normal; com ponto e vírgula", v: -50, d: null }],
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("1234,56");
    expect(csv).toContain("05/03/2026");
    expect(csv).toContain("-0,50");
    expect(csv).not.toMatch(/;"?=HYPERLINK/);
    expect(csv).toContain('"Normal; com ponto e vírgula"');
  });

  it("Excel gera um arquivo .xlsx válido", async () => {
    const { toXlsx } = await import("@/server/finance/export");
    const buf = await toXlsx({ title: "T", subtitle: "S", columns: [{ key: "a", header: "A", type: "text" }, { key: "v", header: "V", type: "money" }], rows: [{ a: "=1+1", v: 1000 }] });
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet(1)!;
    expect(sheet.getRow(5).getCell(2).value).toBe(10); // centavos → reais
    expect(String(sheet.getRow(5).getCell(1).value).startsWith("'=")).toBe(true); // texto, nunca fórmula
  });

  it("relatório de lançamentos lista no período e sai com o sinal correto", async () => {
    const { buildReport } = await import("@/server/finance/export");
    const t = await buildReport(db, ws, "consolidated", "lancamentos", month.from, month.to);
    expect(t.rows.length).toBeGreaterThan(0);
    for (const r of t.rows) {
      if (r.kind === "Despesa") expect(Number(r.amount)).toBeLessThan(0);
      else expect(Number(r.amount)).toBeGreaterThan(0);
    }
  });
});

describe("movimentações da conta e edição/exclusão de investimento", () => {
  it("lista receita, despesa, transferência e fatura com data e valor, da mais recente para a mais antiga", async () => {
    const a = await acc("Mov", 100_000), b = await acc("Mov2", 0);
    await tx({ kind: "income", amount: 50_000, accountId: a, categoryId: await cat("income", "Sal") });
    await tx({ kind: "expense", amount: 20_000, accountId: a, categoryId: await cat("expense", "Mer") });
    await createTransfer(db, ws, user, { fromAccountId: a, toAccountId: b, amount: 10_000, date: today });
    const m = (await accountMovements(db, ws, [a, b])).get(a)!;
    const kinds = m.map((x) => x.kind).sort();
    expect(kinds).toEqual(["expense", "income", "transfer_out"]);
    expect(m.every((x) => x.date === today && x.amount > 0)).toBe(true);
    expect((await accountMovements(db, ws, [b])).get(b)![0].kind).toBe("transfer_in");
    expect((await accountMovements(db, ws, [])).size).toBe(0);
  });
  it("edita e exclui investimento com avaliações e movimentos", async () => {
    const id = await createAsset(db, ws, { name: "CDB velho", class: "fixed_income", context: "personal", initialValue: 100_000 });
    await addMovement(db, ws, id, { kind: "contribution", amount: 50_000, date: today });
    await updateAsset(db, ws, id, { name: "CDB novo", class: "fund", notes: "ok" });
    const a = (await listAssets(db, ws, "consolidated", "investments")).find((x) => x.id === id)!;
    expect(a.name).toBe("CDB novo"); expect(a.class).toBe("fund"); expect(a.currentValue).toBe(100_000);
    await deleteAsset(db, ws, id);
    expect((await listAssets(db, ws, "consolidated", "investments")).some((x) => x.id === id)).toBe(false);
    const left = await db.query("select 1 from asset_valuations where asset_id=$1 union all select 1 from investment_movements where asset_id=$1", [id]);
    expect(left.rows.length).toBe(0);
    await expect(deleteAsset(db, ws, id)).rejects.toThrow(/não encontrado/);
  });
  it("explica o bloqueio de excluir conta com lançamento (mesmo previsto) e mostra o vínculo do cartão", async () => {
    const a = await acc("Prev", 0);
    await tx({ kind: "expense", amount: 12_000, accountId: a, dueDate: addDays(today, 5), description: "Internet", paid: false });
    expect((await accountMovements(db, ws, [a])).get(a) ?? []).toHaveLength(0);
    await expect(deleteAccount(db, ws, a)).rejects.toThrow(/tem lançamentos/);
    const b = await acc("Pagadora", 0);
    await createCard(db, ws, { name: `Cartão V ${++seq}`, context: "personal", limit: 10_000, closingDay: 10, dueDay: 20, defaultPaymentAccountId: b });
    expect((await accountLinks(db, ws, [b])).get(b)!.cards).toHaveLength(1);
    await expect(deleteAccount(db, ws, b)).rejects.toThrow(/conta de pagamento/);
  });
  it("edita fechamento/vencimento do cartão, ajusta fatura aberta e só exclui cartão sem compras", async () => {
    const id = await createCard(db, ws, { name: `Cartão E ${++seq}`, context: "personal", limit: 500_000, closingDay: 10, dueDay: 17 });
    await tx({ kind: "expense", amount: 30_000, cardId: id, competenceDate: today } as never);
    const before = (await listInvoices(db, ws, id))[0];
    await updateCard(db, ws, id, { name: "Cartão E2", limit: 600_000, closingDay: 20, dueDay: 28 });
    const c = (await listCards(db, ws, "consolidated")).find((x) => x.id === id)!;
    expect([c.name, c.closingDay, c.dueDay, c.limit]).toEqual(["Cartão E2", 20, 28, 600_000]);
    const after = (await listInvoices(db, ws, id))[0];
    expect(after.closingDate.slice(8)).toBe("20");
    expect(after.dueDate.slice(8)).toBe("28");
    expect(after.closingDate.slice(0, 7)).toBe(before.closingDate.slice(0, 7));
    await expect(deleteCard(db, ws, id)).rejects.toThrow(/compra\(s\)/);
    const vazio = await createCard(db, ws, { name: `Cartão V ${++seq}`, context: "personal", limit: 100_000, closingDay: 5, dueDay: 12 });
    await deleteCard(db, ws, vazio);
    expect((await listCards(db, ws, "consolidated")).some((x) => x.id === vazio)).toBe(false);
  });
  it("edita e exclui dívida com histórico de saldos", async () => {
    const id = await createLiability(db, ws, { name: "Financ. velho", context: "personal", original: 1_200_000 });
    await addLiabilityBalance(db, ws, id, today, 1_000_000);
    await updateLiability(db, ws, id, { name: "Financ. novo", original: 1_300_000, contractedOn: "2025-01-10", notes: "x" });
    const l = (await listLiabilities(db, ws, "consolidated")).find((x) => x.id === id)!;
    expect([l.name, l.original, l.current, l.contractedOn]).toEqual(["Financ. novo", 1_300_000, 1_000_000, "2025-01-10"]);
    await deleteLiability(db, ws, id);
    expect((await listLiabilities(db, ws, "consolidated")).some((x) => x.id === id)).toBe(false);
    expect((await db.query("select 1 from liability_balances where liability_id=$1", [id])).rows).toHaveLength(0);
    await expect(deleteLiability(db, ws, id)).rejects.toThrow(/não encontrada/);
  });
  it("edita item do planejamento (categoria, mês, valor), recusa colisão e exclui", async () => {
    const c1 = await cat("expense", "OrcA"), c2 = await cat("expense", "OrcB");
    const m = firstDayOfMonth(today);
    await upsertBudget(db, ws, { context: "personal", categoryId: c1, month: m, amount: 10_000, threshold: 80 });
    await upsertBudget(db, ws, { context: "personal", categoryId: c2, month: m, amount: 20_000, threshold: 80 });
    const rows = (await listBudgets(db, ws, "consolidated", m)).rows;
    const a = rows.find((r) => r.categoryId === c1)!, b = rows.find((r) => r.categoryId === c2)!;
    await expect(updateBudget(db, ws, a.id, { categoryId: c2, month: m, amount: 1, threshold: 80 })).rejects.toThrow(/já tem orçamento/);
    const next = addDays(lastDayOfMonth(m), 1);
    await updateBudget(db, ws, a.id, { categoryId: c1, month: next, amount: 15_000, threshold: 90 });
    expect((await listBudgets(db, ws, "consolidated", next)).rows.find((r) => r.categoryId === c1)!.budget).toBe(15_000);
    expect((await listBudgets(db, ws, "consolidated", m)).rows.some((r) => r.categoryId === c1)).toBe(false);
    await deleteBudget(db, ws, b.id);
    expect((await listBudgets(db, ws, "consolidated", m)).rows.some((r) => r.categoryId === c2)).toBe(false);
  });
});

describe("arquivar e desarquivar", () => {
  it("conta arquivada sai da lista padrão, mas o saldo continua no patrimônio e no saldo por data", async () => {
    const a = await acc("Banco Arq", 77_000);
    const before = await patrimony(db, ws, "personal");
    await setAccountArchived(db, ws, a, true);
    expect((await listAccounts(db, ws, "consolidated")).some((x) => x.id === a)).toBe(false);
    expect((await listAccounts(db, ws, "consolidated", { includeArchived: true })).find((x) => x.id === a)?.archived).toBe(true);
    const after = await patrimony(db, ws, "personal");
    expect(after.accounts).toBe(before.accounts);
    await setAccountArchived(db, ws, a, false);
    expect((await listAccounts(db, ws, "consolidated")).some((x) => x.id === a)).toBe(true);
  });

  it("cartão arquivado some da lista padrão, aparece com includeArchived e volta ao desarquivar", async () => {
    const card = await createCard(db, ws, { name: `Cartão Arq ${++seq}`, context: "personal", limit: 100_000, closingDay: 10, dueDay: 20 });
    await setCardArchived(db, ws, card, true);
    expect((await listCards(db, ws, "consolidated")).some((c) => c.id === card)).toBe(false);
    const arq = (await listCards(db, ws, "consolidated", true)).find((c) => c.id === card);
    expect(arq?.archived).toBe(true);
    await setCardArchived(db, ws, card, false);
    expect((await listCards(db, ws, "consolidated")).find((c) => c.id === card)?.archived).toBe(false);
  });

  it("cartão arquivado mantém a fatura em aberto no patrimônio e não aceita novas compras", async () => {
    const card = await createCard(db, ws, { name: `Cartão Cancelado ${++seq}`, context: "personal", limit: 100_000, closingDay: 10, dueDay: 20 });
    const before = await patrimony(db, ws, "personal");
    await tx({ kind: "expense", amount: 30_000, cardId: card });
    await setCardArchived(db, ws, card, true);
    const after = await patrimony(db, ws, "personal");
    expect(before.netWorth - after.netWorth).toBe(30_000);
    await expect(tx({ kind: "expense", amount: 1_000, cardId: card })).rejects.toThrow(/arquivado/i);
    expect((await listCards(db, ws, "consolidated", true)).find((c) => c.id === card)?.committed).toBe(30_000);
  });

  it("categoria arquivada fica fora da lista padrão, volta ao desarquivar e o histórico continua no DRE", async () => {
    const c = await cat("expense", "Arq");
    await tx({ kind: "expense", amount: 12_300, categoryId: c });
    await setCategoryArchived(db, ws, c, true);
    expect((await listCategories(db, ws)).some((x) => x.id === c)).toBe(false);
    expect((await listCategories(db, ws, { includeArchived: true })).find((x) => x.id === c)?.archived).toBe(true);
    const d = await dre(db, ws, "consolidated", month.from, month.to);
    expect(JSON.stringify(d)).toContain("12300");
    await setCategoryArchived(db, ws, c, false);
    expect((await listCategories(db, ws)).some((x) => x.id === c)).toBe(true);
  });
});


describe("aporte e resgate como transferência (conta ↔ investimento)", () => {
  it("aporte tira o valor da conta, resgate devolve, e nada disso vira despesa ou muda o patrimônio", async () => {
    const a = await acc("Aporte", 100_000);
    const inv = await createAsset(db, ws, { name: "Caixinha A", class: "fixed_income", context: "personal" });
    const before = await patrimony(db, ws, "personal");
    const dashBefore = await dashboard(db, ws, "personal", month);
    await addMovement(db, ws, inv, { kind: "contribution", amount: 30_000, date: today, accountId: a });
    expect(await balance(a)).toBe(70_000);
    const mid = await patrimony(db, ws, "personal");
    expect(mid.netWorth).toBe(before.netWorth); // o dinheiro só mudou de lugar
    expect(mid.accounts - before.accounts).toBe(-30_000);
    expect(mid.investments - before.investments).toBe(30_000);
    await addMovement(db, ws, inv, { kind: "withdrawal", amount: 10_000, date: today, accountId: a });
    expect(await balance(a)).toBe(80_000);
    const dashAfter = await dashboard(db, ws, "personal", month);
    expect(dashAfter.expenseMonth).toBe(dashBefore.expenseMonth);
    expect(dashAfter.incomeMonth).toBe(dashBefore.incomeMonth);
    const moves = (await accountMovements(db, ws, [a])).get(a)!;
    expect(moves.map((m) => m.description)).toEqual(expect.arrayContaining(["Aporte em Caixinha A", "Resgate de Caixinha A"]));
  });

  it("movimento sem conta (registro antigo) não mexe em nenhum saldo", async () => {
    const a = await acc("Antigo", 50_000);
    const inv = await createAsset(db, ws, { name: "Caixinha B", class: "fixed_income", context: "personal" });
    await addMovement(db, ws, inv, { kind: "contribution", amount: 20_000, date: today });
    expect(await balance(a)).toBe(50_000);
  });

  it("recusa data futura com conta, conta arquivada e rendimento com conta", async () => {
    const a = await acc("Regras", 10_000);
    const inv = await createAsset(db, ws, { name: "Caixinha C", class: "fixed_income", context: "personal" });
    await expect(addMovement(db, ws, inv, { kind: "contribution", amount: 100, date: addDays(today, 3), accountId: a })).rejects.toThrow(/data futura/);
    await expect(addMovement(db, ws, inv, { kind: "yield", amount: 100, date: today, accountId: a })).rejects.toThrow(/Rendimento/);
    await setAccountArchived(db, ws, a, true);
    await expect(addMovement(db, ws, inv, { kind: "contribution", amount: 100, date: today, accountId: a })).rejects.toThrow(/arquivada/);
  });

  it("com avaliação informada, aportes feitos depois dela somam ao valor atual", async () => {
    const a = await acc("Avaliada", 100_000);
    const inv = await createAsset(db, ws, { name: "Caixinha D", class: "fixed_income", context: "personal" });
    await addValuation(db, ws, inv, addDays(today, -5), 50_000);
    await addMovement(db, ws, inv, { kind: "contribution", amount: 10_000, date: today, accountId: a });
    const row = (await listAssets(db, ws, "personal", "investments")).find((x) => x.id === inv)!;
    expect(row.currentValue).toBe(60_000);
    const p = await patrimony(db, ws, "personal");
    const pBefore = await patrimony(db, ws, "personal", addDays(today, -1));
    expect(p.investments - pBefore.investments).toBeGreaterThanOrEqual(10_000);
  });

  it("aporte mensal automático: gera os meses vencidos, não duplica, respeita exclusão e cancelamento", async () => {
    const a = await acc("Mensal", 1_000_000);
    const inv = await createAsset(db, ws, { name: "Caixinha E", class: "fixed_income", context: "personal" });
    const start = addMonthsClamped(today, -3);
    await createPlan(db, ws, inv, { accountId: a, amount: 20_000, startOn: start, months: 5 });
    // createPlan já gera o que venceu: 4 aportes (hoje − 3 meses, −2, −1 e hoje)
    expect((await listMovements(db, ws, inv)).length).toBe(4);
    expect(await balance(a)).toBe(1_000_000 - 4 * 20_000);
    expect(await ensureInvestmentPlans(db, ws, today)).toBe(0); // abrir o app de novo não duplica

    const first = (await listMovements(db, ws, inv)).find((m) => m.date === start)!;
    expect(first.automatic).toBe(true);
    await deleteMovement(db, ws, first.id); // excluir à mão: não volta
    expect(await ensureInvestmentPlans(db, ws, today)).toBe(0);
    expect((await listMovements(db, ws, inv)).length).toBe(3);
    expect(await balance(a)).toBe(1_000_000 - 3 * 20_000);

    // no futuro (daqui a 2 meses) o plano de 5 meses tem só mais 1 aporte (o 5º), nunca passa de 5
    const later = addMonthsClamped(today, 2);
    expect(await ensureInvestmentPlans(db, ws, later)).toBe(1);
    const plan = (await listPlans(db, ws, [inv])).get(inv)![0];
    expect(plan.months).toBe(5);
    await cancelPlan(db, ws, plan.id);
    expect(await ensureInvestmentPlans(db, ws, addMonthsClamped(today, 12))).toBe(0);
    expect((await listPlans(db, ws, [inv])).get(inv) ?? []).toEqual([]);
  });

  it("aporte mensal do dia 31 cai no último dia dos meses curtos sem derivar", async () => {
    const a = await acc("Dia31", 500_000);
    const inv = await createAsset(db, ws, { name: "Caixinha F", class: "fixed_income", context: "personal" });
    await createPlan(db, ws, inv, { accountId: a, amount: 1_000, startOn: "2024-01-31", months: 4 });
    const dates = (await listMovements(db, ws, inv)).map((m) => m.date).sort();
    expect(dates).toEqual(["2024-01-31", "2024-02-29", "2024-03-31", "2024-04-30"]);
  });
});

describe("indicadores extras do dashboard", () => {
  const range = { from: month.from, to: month.to };
  const extras = async () => dashboardExtras(db, ws, "personal", range, await dashboard(db, ws, "personal", range));

  it("gasto fixo (recorrente) e saldo projetado respondem ao que foi lançado", async () => {
    const before = await extras();
    await tx({ kind: "expense", amount: 10_000, description: "Fixo extra", dueDate: today, paid: false, recurrence: { frequency: "monthly", every: 1, maxOccurrences: 3 } });
    const after = await extras();
    expect(after.fixed.fixed - before.fixed.fixed).toBe(10_000);
    expect(before.projectedBalance.value - after.projectedBalance.value).toBe(10_000); // as próximas ocorrências ficam fora do mês
    expect(after.dueSoon.next7 - before.dueSoon.next7).toBe(10_000);
  });

  it("limite por cartão, ritmo do mês e taxa de poupança são coerentes", async () => {
    const card = await createCard(db, ws, { name: `Cartão ind ${++seq}`, context: "personal", limit: 100_000, closingDay: 28, dueDay: 10 });
    await tx({ kind: "expense", amount: 25_000, cardId: card, description: "Compra indicador" });
    const x = await extras();
    const c = x.cards.find((k) => k.id === card)!;
    expect(c.used).toBe(25_000);
    expect(c.available).toBe(75_000);
    expect(Math.round(c.pct)).toBe(25);
    expect(x.invoices.length).toBeLessThanOrEqual(6);
    expect(x.invoices.every((i, k) => i.open > 0 && (k === 0 || x.invoices[k - 1].dueDate <= i.dueDate))).toBe(true);
    expect(x.pace.projected).toBe(x.pace.daily * x.pace.daysInMonth);
    const d = await dashboard(db, ws, "personal", range);
    if (d.incomeMonth > 0) expect(x.savingsRate).toBeCloseTo(d.resultMonth / d.incomeMonth, 10);
    else expect(x.savingsRate).toBeNull();
  });
});

describe("regra 50/30/20", () => {
  it("meta = percentual da receita prevista (recebida + a receber); Livre e Investir são medidos à parte", async () => {
    expect(await budgetRuleProgress(db, ws, "personal", today)).toBeNull();
    await expect(saveBudgetRule(db, ws, { essentialPct: 50, investPct: 30, freePct: 30 })).rejects.toThrow(/somar 100/);
    await saveBudgetRule(db, ws, { essentialPct: 50, investPct: 30, freePct: 20 });
    expect(await getBudgetRule(db, ws)).toEqual({ essentialPct: 50, investPct: 30, freePct: 20 });

    const before = (await budgetRuleProgress(db, ws, "personal", today))!;
    const catEss = await cat("expense", "Mercado regra");
    const catFree = await cat("expense", "Lazer regra");
    await updateCategory(db, ws, catFree, { name: `Lazer regra livre ${++seq}`, appliesTo: "both", budgetGroup: "free" });
    await tx({ kind: "income", amount: 1_000_000, description: "Salário regra", paid: false }); // a receber
    await tx({ kind: "expense", amount: 40_000, categoryId: catEss, description: "Mercado" });
    await tx({ kind: "expense", amount: 15_000, categoryId: catFree, description: "Cinema" });
    const asset = await createAsset(db, ws, { name: `Caixinha regra ${++seq}`, class: "fixed_income", context: "personal" });
    await addMovement(db, ws, asset, { kind: "contribution", amount: 20_000, date: today, accountId: defaultAccount });
    const after = (await budgetRuleProgress(db, ws, "personal", today))!;
    const g = (r: typeof after, k: string) => r.groups.find((x) => x.key === k)!;

    expect(after.income - before.income).toBe(1_000_000);
    expect(g(after, "essential").target).toBe(Math.round((after.income * 50) / 100));
    expect(g(after, "invest").target).toBe(Math.round((after.income * 30) / 100));
    expect(g(after, "free").target).toBe(Math.round((after.income * 20) / 100));
    expect(g(after, "essential").actual - g(before, "essential").actual).toBe(40_000);
    expect(g(after, "free").actual - g(before, "free").actual).toBe(15_000);
    expect(g(after, "invest").actual - g(before, "invest").actual).toBe(20_000);
    expect(after.freeCategories.some((n) => n.startsWith("Lazer regra livre"))).toBe(true);
    // a lista de lançamentos de cada grupo fecha com o valor realizado
    for (const grp of after.groups) expect(grp.entries.reduce((s, e) => s + e.amount, 0)).toBe(grp.actual);
    expect(g(after, "free").entries.some((e) => e.description === "Cinema" && e.amount === 15_000)).toBe(true);
    expect(g(after, "invest").entries.some((e) => e.tag === "Aporte" && e.amount === 20_000)).toBe(true);

    // subcategoria segue a principal; se tiver grupo próprio, vale o dela
    const sub = await createCategory(db, ws, { name: `Cinema sub ${++seq}`, kind: "expense", parentId: catFree, appliesTo: "both" });
    await tx({ kind: "expense", amount: 5_000, categoryId: sub, description: "Sub livre" });
    const afterSub = (await budgetRuleProgress(db, ws, "personal", today))!;
    expect(g(afterSub, "free").actual - g(after, "free").actual).toBe(5_000); // herdou Livre
    await updateCategory(db, ws, sub, { name: `Cinema sub x${++seq}`, appliesTo: "both", budgetGroup: "essential" });
    const own = (await budgetRuleProgress(db, ws, "personal", today))!;
    expect(g(own, "free").actual - g(after, "free").actual).toBe(0);
    expect(g(own, "essential").actual - g(afterSub, "essential").actual).toBe(5_000);
    await updateCategory(db, ws, sub, { name: `Cinema sub y${++seq}`, appliesTo: "both", budgetGroup: null }); // volta a herdar
    expect(g((await budgetRuleProgress(db, ws, "personal", today))!, "free").actual - g(after, "free").actual).toBe(5_000);

    await removeBudgetRule(db, ws);
    expect(await budgetRuleProgress(db, ws, "personal", today)).toBeNull();
  });
});
