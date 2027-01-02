import type { FieldDef } from "@/components/form/form-dialog";
import { addDays, todayISO } from "@/lib/dates";
import { toDecimalString, type Cents } from "@/lib/money";
import type { Lookups } from "./options";

const reais = (c: Cents) => toDecimalString(c).replace(".", ",");
export { reais };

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
