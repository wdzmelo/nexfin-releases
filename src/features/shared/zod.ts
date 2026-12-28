import { z } from "zod";
import { isValidISODate } from "@/lib/dates";
import { parseMoneyBR } from "@/lib/money";

/** Valor digitado em reais ("1.234,56") → centavos. */
export const moneyInput = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const c = parseMoneyBR(v);
    if (c === null) {
      ctx.addIssue({ code: "custom", message: "Valor inválido. Exemplo: 1.234,56" });
      return z.NEVER;
    }
    return c;
  });
export const positiveMoney = moneyInput.refine((v) => v > 0, "O valor deve ser maior que zero.");
export const nonNegativeMoney = moneyInput.refine((v) => v >= 0, "O valor não pode ser negativo.");
/** Opcional: vazio vira 0. */
export const moneyOrZero = z.string().trim().optional().transform((v, ctx) => {
  if (!v) return 0;
  const c = parseMoneyBR(v);
  if (c === null || c < 0) {
    ctx.addIssue({ code: "custom", message: "Valor inválido. Exemplo: 1.234,56" });
    return z.NEVER;
  }
  return c;
});

export const dateInput = z.string().trim().refine(isValidISODate, "Data inválida.");
export const dateOptional = z.string().trim().optional().transform((v) => v || null).refine((v) => v === null || isValidISODate(v), "Data inválida.");

export const textRequired = (label: string, max = 200) => z.string().trim().min(1, `Informe ${label}.`).max(max, `${label[0].toUpperCase()}${label.slice(1)} muito longo.`);
export const textOptional = (max = 500) => z.string().trim().max(max, "Texto muito longo.").optional().transform((v) => v || null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const idRequired = (msg = "Escolha uma opção.") => z.string().regex(UUID, msg);
export const idOptional = z.string().optional().transform((v) => v || null).refine((v) => v === null || UUID.test(v), "Opção inválida.");
export const intInput = (min: number, max: number, msg: string) =>
  z.string().trim().regex(/^\d+$/, msg).transform(Number).refine((n) => n >= min && n <= max, msg);
export const checkbox = z.string().optional().transform((v) => v === "1");
/** O app é de orçamento familiar: tudo é "pessoal". O campo existe só por compatibilidade com o banco. */
export const context = z.enum(["personal", "business"]).optional().default("personal");
