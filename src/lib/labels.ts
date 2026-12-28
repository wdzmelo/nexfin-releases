import type { Cents } from "@/lib/money";

export const STATUS_LABELS: Record<string, { label: string; tone: "neutral" | "success" | "danger" | "info" | "warning" }> = {
  pending: { label: "A pagar/receber", tone: "neutral" },
  paid: { label: "Pago", tone: "success" },
  received: { label: "Recebido", tone: "success" },
  overdue: { label: "Atrasado", tone: "danger" },
  canceled: { label: "Cancelado", tone: "neutral" },
  upcoming: { label: "Futura", tone: "neutral" },
  open: { label: "Aberta", tone: "info" },
  closed: { label: "Fechada", tone: "warning" },
};


/** Cor do valor: receita/positivo em verde, despesa/negativo em vermelho. */
export function amountTone(value: Cents): string {
  return value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-snow";
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** "2026-03-01" → "março de 2026". */
export function monthLabel(date: string): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1]} de ${date.slice(0, 4)}`;
}
export function monthShort(date: string): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3)}/${date.slice(2, 4)}`;
}
