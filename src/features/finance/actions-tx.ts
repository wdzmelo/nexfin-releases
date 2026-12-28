"use server";

import { z } from "zod";
import { mutate } from "@/features/shared/safe";
import { checkbox, context, dateInput, dateOptional, idOptional, idRequired, intInput, moneyOrZero, positiveMoney, textOptional, textRequired } from "@/features/shared/zod";
import {
  createTransaction, deletePayment, deleteTransaction, duplicateTransaction, registerPayment, setTransactionPaid, stopRecurrence, updateTransaction,
} from "@/server/finance/transactions";
import { DomainError } from "@/server/finance/common";

type Values = Record<string, string>;

export async function createTx(values: Values) {
  return mutate(async (tx, { ws, userId }) => {
    const v = z
      .object({
        _key: z.string().optional(),
        kind: z.enum(["income", "expense"], { error: "Escolha receita ou despesa." }),
        description: textRequired("a descrição", 200),
        amount: positiveMoney,
        context: context.optional().default("personal"),
        companyId: idOptional.optional().default(null),
        costCenterId: idOptional.optional().default(null),
        categoryId: idOptional,
        accountId: idOptional.optional().default(null),
        cardId: idOptional.optional().default(null),
        competenceDate: dateInput,
        dueDate: dateOptional.optional().default(null),
        repeat: z.enum(["none", "installments", "recurring"]).optional().default("none"),
        installments: z.string().optional(),
        months: z.string().optional(),
        paid: checkbox,
        notes: textOptional(1000),
      })
      .parse(values);

    const n = v.repeat === "installments" ? intInput(2, 480, "Parcelas: informe de 2 a 480.").parse(v.installments ?? "") : 1;
    // Recorrência mensal com número de meses definido: todas as ocorrências aparecem mês a mês até o fim.
    const recurrence =
      v.repeat === "recurring"
        ? { frequency: "monthly" as const, every: 1, endDate: null, maxOccurrences: intInput(2, 120, "Meses da recorrência: informe de 2 a 120.").parse(v.months ?? "") }
        : null;
    if (!v.cardId && !v.accountId) throw new DomainError("Escolha a conta do lançamento.");
    await createTransaction(tx, ws, userId, {
      kind: v.kind,
      description: v.description,
      amount: v.amount,
      context: v.context,
      companyId: v.companyId,
      costCenterId: v.costCenterId,
      categoryId: v.categoryId,
      accountId: v.accountId,
      cardId: v.cardId,
      competenceDate: v.competenceDate,
      dueDate: v.dueDate,
      installments: n,
      recurrence,
      paid: v.paid && !v.cardId && n === 1 && !recurrence,
      notes: v.notes,
      idempotencyKey: v._key ? `tx:${v._key}` : null,
    });
    return v.kind === "income" ? "Receita lançada." : "Despesa lançada.";
  });
}

export async function editTx(id: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ description: textRequired("a descrição", 200), amount: positiveMoney, categoryId: idOptional, accountId: idOptional.optional().default(null), competenceDate: dateInput, dueDate: dateInput, paid: checkbox.optional(), notes: textOptional(1000) }).parse(values);
    await updateTransaction(tx, ws, id, { ...v, paid: values.paid === undefined ? undefined : v.paid });
    return "Lançamento atualizado.";
  });
}
export async function toggleTxPaid(id: string, paid: boolean) {
  return mutate(async (tx, { ws }) => { await setTransactionPaid(tx, ws, id, paid); return paid ? "Marcado como pago/recebido." : "Marcação removida."; });
}
export async function duplicateTx(id: string) {
  return mutate(async (tx, { ws, userId }) => { await duplicateTransaction(tx, ws, userId, id); return "Lançamento duplicado."; });
}
export async function stopRecurrenceTx(ruleId: string) {
  return mutate(async (tx, { ws }) => { await stopRecurrence(tx, ws, ruleId); return "Recorrência encerrada."; });
}

const paymentShape = {
  accountId: idRequired("Escolha a conta."),
  paidOn: dateInput,
  principal: positiveMoney,
  interest: moneyOrZero,
  penalty: moneyOrZero,
  discount: moneyOrZero,
  notes: textOptional(300),
};
export async function payInvoice(invoiceId: string, values: Values) {
  return mutate(async (tx, { ws, userId }) => {
    const v = z.object(paymentShape).parse(values);
    await registerPayment(tx, ws, { invoiceId, ...v }, userId);
    return "Fatura paga.";
  });
}
export async function removeTx(id: string, scope: "one" | "series" = "one") {
  return mutate(async (tx, { ws }) => {
    const n = await deleteTransaction(tx, ws, id, scope);
    return n > 1 ? `${n} lançamentos excluídos.` : "Lançamento excluído.";
  });
}
export async function removePayment(id: string) {
  return mutate(async (tx, { ws }) => { await deletePayment(tx, ws, id); return "Pagamento excluído."; });
}

/** Compra rápida no cartão (despesa; o ambiente e a empresa vêm do cartão). */
export async function buyOnCard(cardId: string, values: Values) {
  const n = Number(values.installments || "1");
  return createTx({ ...values, kind: "expense", cardId, context: "personal", repeat: n > 1 ? "installments" : "none" });
}
