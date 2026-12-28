import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/redirect";
import { changePinSchema, pinSchema, setupSchema } from "@/features/auth/schemas";
import { clearFailures, lockedSeconds, registerFailure } from "@/server/auth/throttle";

describe("safeNextPath (anti open-redirect)", () => {
  it("aceita caminhos internos", () => {
    expect(safeNextPath("/transacoes?mes=12")).toBe("/transacoes?mes=12");
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
  });
  it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "evil", "", "/a\nb", undefined, 42])(
    "rejeita %j",
    (value) => {
      expect(safeNextPath(value)).toBe("/dashboard");
    },
  );
});

describe("schemas do PIN", () => {
  it.each(["1234", "12345678", "0000"])("aceita PIN %s", (pin) => {
    expect(pinSchema.safeParse(pin).success).toBe(true);
  });
  it.each(["123", "123456789", "12a4", "12 34", "", "١٢٣٤"])("rejeita PIN %j", (pin) => {
    expect(pinSchema.safeParse(pin).success).toBe(false);
  });
  it("exige confirmação igual na criação", () => {
    expect(setupSchema.safeParse({ fullName: "Ana", pin: "1234", confirmPin: "1234" }).success).toBe(true);
    expect(setupSchema.safeParse({ fullName: "Ana", pin: "1234", confirmPin: "1235" }).success).toBe(false);
    expect(setupSchema.safeParse({ fullName: "A", pin: "1234", confirmPin: "1234" }).success).toBe(false);
  });
  it("troca de PIN: novo diferente do atual e confirmado", () => {
    expect(changePinSchema.safeParse({ currentPin: "1234", pin: "1234", confirmPin: "1234" }).success).toBe(false);
    expect(changePinSchema.safeParse({ currentPin: "1234", pin: "5678", confirmPin: "5679" }).success).toBe(false);
    expect(changePinSchema.safeParse({ currentPin: "1234", pin: "5678", confirmPin: "5678" }).success).toBe(true);
  });
});

describe("limite de tentativas", () => {
  it("bloqueia após 5 erros, libera depois de 5 minutos e zera ao acertar", () => {
    const k = "teste-throttle";
    clearFailures(k);
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) registerFailure(k, t0);
    expect(lockedSeconds(k, t0)).toBe(0);
    registerFailure(k, t0);
    expect(lockedSeconds(k, t0)).toBe(300);
    expect(lockedSeconds(k, t0 + 299_000)).toBe(1);
    expect(lockedSeconds(k, t0 + 300_001)).toBe(0);
    clearFailures(k);
    expect(lockedSeconds(k, t0)).toBe(0);
  });
});
