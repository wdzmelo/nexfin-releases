"use server";

import { z } from "zod";
import { formatBRL, parseMoneyBR } from "@/lib/money";
import { requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { mutate } from "@/features/shared/safe";
import { context, dateOptional, idOptional, positiveMoney, dateInput, textOptional, textRequired, idRequired } from "@/features/shared/zod";
import { createAccount, deleteAccount, listAccounts, setAccountArchived, updateAccount } from "@/server/finance/accounts";
import { createCategory, deleteCategory, setCategoryArchived, updateCategory } from "@/server/finance/categories";
import { createTransfer, deleteTransfer } from "@/server/finance/transfers";

type Values = Record<string, string>;

const accountBase = {
  name: textRequired("o nome da conta", 80),
  type: z.enum(["checking", "savings", "cash", "investment", "digital_wallet", "other"], { error: "Escolha o tipo." }),
  agency: textOptional(20),
  accountNumber: textOptional(30),
  openingBalance: z.string().trim().optional().transform((v, ctx) => {
    if (!v) return 0;
    const negative = v.startsWith("-");
    const cents = parseMoneyBR(negative ? v.slice(1) : v);
    if (cents === null) {
      ctx.addIssue({ code: "custom", message: "Saldo inicial inválido. Exemplo: 1.234,56 (use - para saldo negativo)" });
      return z.NEVER;
    }
    return negative ? -cents : cents;
  }),
  openedOn: dateOptional,
};

export async function saveAccount(id: string | null, values: Values) {
  return mutate(async (tx, { ws }) => {
    if (id) {
      const v = z.object(accountBase).parse(values);
      await updateAccount(tx, ws, id, v);
      return "Conta atualizada.";
    }
    const v = z.object({ ...accountBase, context, companyId: idOptional }).parse(values);
    await createAccount(tx, ws, v);
    return "Conta criada.";
  });
}
export async function archiveAccount(id: string, archived: boolean) {
  return mutate(async (tx, { ws }) => setAccountArchived(tx, ws, id, archived));
}
export async function removeAccount(id: string) {
  return mutate(async (tx, { ws }) => deleteAccount(tx, ws, id));
}

const categoryBase = { name: textRequired("o nome da categoria", 60), appliesTo: z.enum(["personal", "business", "both"]).optional().default("both"), color: z.string().optional().transform((v) => v || null), budgetGroup: z.enum(["", "essential", "free"]).optional().transform((v) => (v === undefined ? undefined : v === "" ? null : v)) };
export async function saveCategory(id: string | null, values: Values) {
  return mutate(async (tx, { ws }) => {
    if (id) {
      await updateCategory(tx, ws, id, z.object(categoryBase).parse(values));
      return "Categoria atualizada.";
    }
    await createCategory(tx, ws, z.object({ ...categoryBase, kind: z.enum(["income", "expense"], { error: "Escolha o tipo." }), parentId: idOptional }).parse(values));
    return "Categoria criada.";
  });
}
export async function archiveCategory(id: string, archived: boolean) {
  return mutate(async (tx, { ws }) => setCategoryArchived(tx, ws, id, archived));
}
export async function removeCategory(id: string) {
  return mutate(async (tx, { ws }) => deleteCategory(tx, ws, id));
}

export async function saveTransfer(values: Values) {
  return mutate(async (tx, { ws, userId }) => {
    const v = z.object({ fromAccountId: idRequired("Escolha a conta de origem."), toAccountId: idRequired("Escolha a conta de destino."), amount: positiveMoney, date: dateInput, description: textOptional(200) }).parse(values);
    await createTransfer(tx, ws, userId, v);
    return "Transferência registrada.";
  });
}
export async function removeTransfer(id: string) {
  return mutate(async (tx, { ws }) => deleteTransfer(tx, ws, id));
}



/** Conciliação: compara o saldo do sistema com o do extrato bancário (não altera nada). */
export async function reconcileAccount(accountId: string, values: Values) {
  const { workspaceId } = await requireWorkspace();
  const v = z.object({ statement: z.string().trim().min(1, "Informe o saldo do extrato.") }).safeParse(values);
  if (!v.success) return { ok: false as const, error: v.error.issues[0].message };
  const neg = v.data.statement.startsWith("-");
  const parsed = parseMoneyBR(neg ? v.data.statement.slice(1) : v.data.statement);
  if (parsed === null) return { ok: false as const, error: "Saldo inválido. Exemplo: 1.234,56" };
  const statement = neg ? -parsed : parsed;
  const acc = (await listAccounts(await getDb(), workspaceId, "consolidated", { includeArchived: true })).find((a) => a.id === accountId);
  if (!acc) return { ok: false as const, error: "Conta não encontrada." };
  const diff = statement - acc.currentBalance;
  const message = diff === 0
    ? `Conciliado: o saldo do NexFin (${formatBRL(acc.currentBalance)}) bate com o extrato.`
    : `Saldo no NexFin: ${formatBRL(acc.currentBalance)} · Extrato: ${formatBRL(statement)} · Diferença: ${formatBRL(diff)}. ${diff > 0 ? "Falta lançar uma entrada (ou há uma saída lançada a mais)." : "Falta lançar uma saída (ou há uma entrada lançada a mais)."}`;
  return { ok: true as const, message };
}
