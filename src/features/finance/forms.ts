import type { FieldDef, Option } from "@/components/form/form-dialog";
import { addDays, todayISO } from "@/lib/dates";
import { toDecimalString, type Cents } from "@/lib/money";
import type { Lookups } from "./options";

const reais = (c: Cents) => toDecimalString(c).replace(".", ",");
export { reais };

type Ctx = "personal" | "business" | "consolidated";

/** Formulário de novo lançamento. `kind` fixo para Receitas/Despesas; livre em Transações. */
export function newTransactionFields(l: Lookups, ctx: Ctx, kind?: "income" | "expense"): FieldDef[] {
  const today = todayISO();
  const fields: FieldDef[] = [];
  if (!kind) {
    fields.push({ name: "kind", label: "Tipo", type: "select", required: true, defaultValue: "expense", options: [{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }], half: true });
  } else {
    fields.push({ name: "kind", label: "Tipo", type: "select", required: true, defaultValue: kind, options: [{ value: kind, label: kind === "income" ? "Receita" : "Despesa" }], half: true });
  }
  fields.push(
    { name: "description", label: "Descrição", type: "text", required: true, placeholder: "Ex.: Supermercado" },
    { name: "amount", label: "Valor (R$)", type: "money", required: true, half: true },
    { name: "categoryId", label: "Categoria", type: "select", options: l.categoryOptions(kind ?? "any"), half: true },
    { name: "competenceDate", label: "Data (competência)", type: "date", required: true, defaultValue: today, half: true },
    { name: "dueDate", label: "Vencimento", type: "date", defaultValue: today, half: true, hint: "Quando vence ou acontece. O saldo só muda quando você marcar como pago/recebido." },
  );
  if (kind !== "income") {
    fields.push({ name: "cardId", label: "Cartão de crédito", type: "select", options: l.cardOptions, hint: "Compra no cartão entra na fatura e é paga com ela.", showIf: [{ field: "kind", in: ["expense"] }] });
  }
  fields.push(
    { name: "accountId", label: "Conta", type: "select", required: true, options: l.accountOptions, showIf: [{ field: "cardId", empty: true }], hint: "Conta onde o valor entra ou de onde sai." },
    { name: "repeat", label: "Repetição", type: "select", required: true, defaultValue: "none", options: [{ value: "none", label: "Não repete" }, { value: "installments", label: "Parcelado" }, { value: "recurring", label: "Recorrente (todo mês)" }], half: true },
    { name: "installments", label: "Número de parcelas", type: "number", defaultValue: "2", showIf: [{ field: "repeat", in: ["installments"] }], half: true, hint: "O valor informado é o TOTAL, dividido entre as parcelas." },
    { name: "months", label: "Por quantos meses?", type: "number", defaultValue: "12", required: true, showIf: [{ field: "repeat", in: ["recurring"] }], half: true, hint: "Ex.: 12 = o lançamento aparece todo mês, durante 12 meses (o primeiro é o da data informada)." },
    { name: "paid", label: kind === "income" ? "Já recebido" : kind === "expense" ? "Já pago" : "Já pago/recebido", type: "checkbox", showIf: [{ field: "cardId", empty: true }, { field: "repeat", in: ["none"] }] },
    { name: "notes", label: "Observações", type: "textarea" },
  );
  return fields;
}

export function editTransactionFields(l: Lookups, t: { kind: "income" | "expense"; description: string; amount: Cents; categoryId: string | null; accountId: string | null; competenceDate: string; dueDate: string; notes: string | null; isCard: boolean; paid?: boolean }): FieldDef[] {
  const cat: Option[] = l.categoryOptions(t.kind);
  return [
    { name: "description", label: "Descrição", type: "text", required: true, defaultValue: t.description },
    { name: "amount", label: "Valor (R$)", type: "money", required: true, defaultValue: reais(t.amount), half: true },
    { name: "categoryId", label: "Categoria", type: "select", options: cat, defaultValue: t.categoryId ?? "", half: true },
    { name: "competenceDate", label: "Data (competência)", type: "date", required: true, defaultValue: t.competenceDate, half: true },
    { name: "dueDate", label: t.isCard ? "Vencimento da fatura" : "Vencimento", type: "date", required: true, defaultValue: t.dueDate, half: true, hint: t.isCard ? "Definido pela fatura." : undefined },
    ...(t.isCard ? [] : [{ name: "accountId", label: "Conta", type: "select" as const, required: true, options: l.accountOptionsAny, defaultValue: t.accountId ?? "" }]),
    ...(t.isCard ? [] : [{ name: "paid", label: t.kind === "income" ? "Já recebido" : "Já pago", type: "checkbox" as const, defaultValue: t.paid ? "1" : "" }]),
    { name: "notes", label: "Observações", type: "textarea", defaultValue: t.notes ?? "" },
  ];
}

export function paymentFields(l: Lookups, p: { open: Cents; accountId: string | null; kind?: "income" | "expense"; defaultAccountId?: string | null }): FieldDef[] {
  return [
    { name: "accountId", label: "Conta", type: "select", required: true, options: l.accountOptionsAny, defaultValue: p.accountId ?? p.defaultAccountId ?? "" },
    { name: "paidOn", label: "Data", type: "date", required: true, defaultValue: todayISO(), half: true },
    { name: "principal", label: "Valor do principal (R$)", type: "money", required: true, defaultValue: reais(p.open), half: true, hint: "Pode ser menor que o saldo: fica pagamento parcial." },
    { name: "interest", label: "Juros (R$)", type: "money", half: true },
    { name: "penalty", label: "Multa (R$)", type: "money", half: true },
    { name: "discount", label: "Desconto (R$)", type: "money", half: true },
    { name: "notes", label: "Observações", type: "textarea" },
  ];
}

export const defaultDueRange = () => ({ from: todayISO(), to: addDays(todayISO(), 60) });
