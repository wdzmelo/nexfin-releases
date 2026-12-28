import { z } from "zod";

/** PIN numérico de 4 a 8 dígitos. */
export const pinSchema = z.string().regex(/^\d{4,8}$/, "O PIN deve ter de 4 a 8 números.");

const confirmed = <T extends z.ZodRawShape>(shape: T) =>
  z.object(shape).refine((v) => (v as { pin: string }).pin === (v as { confirmPin: string }).confirmPin, {
    path: ["confirmPin"],
    message: "Os PINs não coincidem.",
  });

export const unlockSchema = z.object({
  pin: z.string().min(1, "Digite o PIN.").max(8, "O PIN tem no máximo 8 números."),
  next: z.string().optional(),
});

export const setupSchema = confirmed({
  fullName: z.string().trim().min(2, "Informe seu nome.").max(80, "Nome muito longo."),
  pin: pinSchema,
  confirmPin: z.string(),
});

export const changePinSchema = z
  .object({
    currentPin: z.string().min(1, "Digite o PIN atual.").max(8),
    pin: pinSchema,
    confirmPin: z.string(),
  })
  .refine((v) => v.pin === v.confirmPin, { path: ["confirmPin"], message: "Os PINs não coincidem." })
  .refine((v) => v.pin !== v.currentPin, { path: ["pin"], message: "O novo PIN deve ser diferente do atual." });

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Informe seu nome.").max(80, "Nome muito longo."),
});

export type UnlockInput = z.input<typeof unlockSchema>;
export type SetupInput = z.input<typeof setupSchema>;
export type ChangePinInput = z.input<typeof changePinSchema>;
export type ProfileInput = z.input<typeof profileSchema>;

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };
