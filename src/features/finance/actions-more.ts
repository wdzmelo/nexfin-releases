"use server";

import { z } from "zod";
import { mutate } from "@/features/shared/safe";
import { context, dateInput, idOptional, idRequired, intInput, nonNegativeMoney, positiveMoney, textOptional, textRequired } from "@/features/shared/zod";
import { createCard, deleteCard, setCardArchived, updateCard } from "@/server/finance/cards";
import { DomainError } from "@/server/finance/common";
import { DEFAULT_RULE, removeBudgetRule, saveBudgetRule } from "@/server/finance/budget-rule";
import { copyBudgetsFromPreviousMonth, deleteBudget, updateBudget, upsertBudget } from "@/server/finance/planning";
import { addLiabilityBalance, addMovement, addValuation, archiveAsset, archiveLiability, cancelPlan, createAsset, createPlan, createLiability, deleteAsset, deleteLiability, deleteMovement, updateAsset, updateLiability } from "@/server/finance/investments";

type Values = Record<string, string>;

export async function saveCard(id: string | null, values: Values) {
  return mutate(async (tx, { ws }) => {
    const base = { name: textRequired("o nome do cartão", 80), brand: textOptional(30), limit: nonNegativeMoney, defaultPaymentAccountId: idOptional };
    if (id) {
      const e = z.object({ ...base, closingDay: intInput(1, 31, "Dia de fechamento: de 1 a 31."), dueDay: intInput(1, 31, "Dia de vencimento: de 1 a 31.") }).parse(values);
      await updateCard(tx, ws, id, e);
      return "Cartão atualizado.";
    }
    const v = z.object({ ...base, context, companyId: idOptional, closingDay: intInput(1, 31, "Dia de fechamento: de 1 a 31."), dueDay: intInput(1, 31, "Dia de vencimento: de 1 a 31.") }).parse(values);
    await createCard(tx, ws, v);
    return "Cartão criado.";
  });
}
export async function eraseCard(id: string) {
  return mutate(async (tx, { ws }) => { await deleteCard(tx, ws, id); return "Cartão excluído."; });
}
export async function archiveCard(id: string, archived: boolean) {
  return mutate(async (tx, { ws }) => setCardArchived(tx, ws, id, archived));
}

export async function saveBudget(values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ context: context.optional().default("personal"), companyId: idOptional.optional().default(null), categoryId: idRequired("Escolha a categoria."), month: dateInput, amount: nonNegativeMoney, threshold: intInput(1, 200, "Alerta: informe de 1 a 200 (%).").optional().default(80) }).parse({ ...values, threshold: values.threshold || "80" });
    await upsertBudget(tx, ws, v);
    return "Orçamento salvo.";
  });
}
export async function editBudget(id: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ categoryId: idRequired("Escolha a categoria."), month: dateInput, amount: nonNegativeMoney, threshold: intInput(1, 200, "Alerta: informe de 1 a 200 (%).").optional().default(80) }).parse({ ...values, threshold: values.threshold || "80" });
    await updateBudget(tx, ws, id, v);
    return "Orçamento atualizado.";
  });
}
export async function removeBudget(id: string) {
  return mutate(async (tx, { ws }) => deleteBudget(tx, ws, id));
}
export async function copyBudgets(month: string) {
  return mutate(async (tx, { ws }) => {
    const n = await copyBudgetsFromPreviousMonth(tx, ws, month);
    return n > 0 ? `${n} orçamento(s) copiado(s) do mês anterior.` : "Nada para copiar: o mês anterior não tem orçamentos novos.";
  });
}

export async function saveAsset(values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({
      name: textRequired("o nome do ativo", 100),
      class: z.enum(["fixed_income", "variable_income", "fund", "crypto", "real_estate", "vehicle", "other"], { error: "Escolha a classe." }),
      context: context.optional().default("personal"),
      companyId: idOptional.optional().default(null),
      acquiredOn: z.string().optional().transform((x) => x || null),
      initialValue: z.string().trim().optional().transform((x) => x || null),
      notes: textOptional(500),
    }).parse(values);
    const initial = v.initialValue ? positiveMoney.parse(v.initialValue) : null;
    await createAsset(tx, ws, { ...v, initialValue: initial });
    return "Ativo cadastrado.";
  });
}
export async function editAsset(id: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({
      name: textRequired("o nome do ativo", 100),
      class: z.enum(["fixed_income", "variable_income", "fund", "crypto", "real_estate", "vehicle", "other"], { error: "Escolha a classe." }),
      acquiredOn: z.string().optional().transform((x) => x || null),
      notes: textOptional(500),
    }).parse(values);
    await updateAsset(tx, ws, id, v);
    return "Investimento atualizado.";
  });
}
export async function eraseAsset(id: string) {
  return mutate(async (tx, { ws }) => {
    await deleteAsset(tx, ws, id);
    return "Investimento excluído.";
  });
}
export async function removeAsset(id: string) {
  return mutate(async (tx, { ws }) => archiveAsset(tx, ws, id));
}
export async function saveValuation(assetId: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ date: dateInput, value: nonNegativeMoney }).parse(values);
    await addValuation(tx, ws, assetId, v.date, v.value);
    return "Avaliação registrada.";
  });
}
export async function saveMovement(assetId: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ kind: z.enum(["contribution", "withdrawal", "yield"], { error: "Escolha o tipo." }), accountId: idOptional, amount: positiveMoney, date: dateInput, notes: textOptional(300) }).parse(values);
    if (v.kind !== "yield" && !v.accountId) throw new DomainError("Escolha a conta: o aporte sai dela e o resgate volta para ela.");
    await addMovement(tx, ws, assetId, { ...v, accountId: v.kind === "yield" ? null : v.accountId });
    return v.kind === "contribution" ? "Aporte registrado: o valor saiu da conta." : v.kind === "withdrawal" ? "Resgate registrado: o valor voltou para a conta." : "Rendimento registrado.";
  });
}
export async function savePlan(assetId: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({
      accountId: idRequired("Escolha a conta de onde sai o aporte."),
      amount: positiveMoney,
      startOn: dateInput,
      months: z.string().trim().optional().transform((x) => (x ? x : null)).refine((x) => x === null || /^\d+$/.test(x), "Quantidade de meses inválida.").transform((x) => (x === null ? null : Number(x))),
    }).parse(values);
    await createPlan(tx, ws, assetId, v);
    return "Aporte mensal automático criado.";
  });
}
export async function removePlan(id: string) {
  return mutate(async (tx, { ws }) => { await cancelPlan(tx, ws, id); return "Aporte mensal cancelado. Os aportes já feitos continuam."; });
}
export async function removeMovement(id: string) {
  return mutate(async (tx, { ws }) => deleteMovement(tx, ws, id));
}

export async function saveLiability(values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ name: textRequired("o nome da dívida", 100), context: context.optional().default("personal"), companyId: idOptional.optional().default(null), original: positiveMoney, contractedOn: z.string().optional().transform((x) => x || null), notes: textOptional(500) }).parse(values);
    await createLiability(tx, ws, v);
    return "Dívida cadastrada.";
  });
}
export async function saveLiabilityBalance(liabilityId: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ date: dateInput, balance: nonNegativeMoney }).parse(values);
    await addLiabilityBalance(tx, ws, liabilityId, v.date, v.balance);
    return "Saldo devedor atualizado.";
  });
}
export async function editLiability(id: string, values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ name: textRequired("o nome da dívida", 100), original: positiveMoney, contractedOn: z.string().optional().transform((x) => x || null), notes: textOptional(500) }).parse(values);
    await updateLiability(tx, ws, id, v);
    return "Dívida atualizada.";
  });
}
export async function eraseLiability(id: string) {
  return mutate(async (tx, { ws }) => { await deleteLiability(tx, ws, id); return "Dívida excluída."; });
}
export async function removeLiability(id: string) {
  return mutate(async (tx, { ws }) => archiveLiability(tx, ws, id));
}

const pctField = (label: string) => intInput(0, 100, `${label}: informe de 0 a 100.`);
export async function saveRule(values: Values) {
  return mutate(async (tx, { ws }) => {
    const v = z.object({ essentialPct: pctField("Despesas"), investPct: pctField("Investir e poupar"), freePct: pctField("Livre") }).parse(values);
    await saveBudgetRule(tx, ws, v);
    return "Regra salva.";
  });
}
export async function enableRule() {
  return mutate(async (tx, { ws }) => { await saveBudgetRule(tx, ws, DEFAULT_RULE); return "Regra 50/30/20 ativada."; });
}
export async function disableRule() {
  return mutate(async (tx, { ws }) => { await removeBudgetRule(tx, ws); return "Regra desativada. Seus orçamentos por categoria não mudaram."; });
}
