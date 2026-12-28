import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { openDatabase } from "@/server/db/open";
import {
  AccountExistsError,
  changePin,
  hasAccount,
  loadSessionUser,
  setupAccount,
  unlock,
} from "@/server/auth/service";
import { hashSecret, verifySecret } from "@/server/auth/crypto";
import { signSession, verifySession } from "@/server/auth/token";

let db: PGlite;
beforeAll(async () => {
  db = await openDatabase("memory://");
});
afterAll(async () => {
  await db.close();
});

describe("hash do PIN", () => {
  it("nunca guarda o segredo em texto puro e valida corretamente", async () => {
    const h = await hashSecret("senha1234");
    expect(h).not.toContain("senha1234");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifySecret("senha1234", h)).toBe(true);
    expect(await verifySecret("senha12345", h)).toBe(false);
    expect(await hashSecret("senha1234")).not.toBe(h); // sal aleatório
  });
});

describe("token de sessão", () => {
  const secret = "x".repeat(40);
  it("assina, valida e rejeita adulteração, outro segredo e expiração", async () => {
    const t = await signSession({ sub: "u1", v: 1, exp: 2_000_000_000 }, secret);
    expect((await verifySession(t, secret, 1_000))?.sub).toBe("u1");
    expect(await verifySession(t, "y".repeat(40), 1_000)).toBeNull();
    expect(await verifySession(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")), secret, 1_000)).toBeNull();
    const [body, sig] = t.split(".");
    const forged = btoa(JSON.stringify({ sub: "admin", v: 1, exp: 2_000_000_000 })).replace(/=+$/, "");
    expect(await verifySession(`${forged}.${sig}`, secret, 1_000)).toBeNull();
    expect(body).toBeTruthy();
    expect(await verifySession(t, secret, 2_000_000_001)).toBeNull();
    expect(await verifySession(undefined, secret)).toBeNull();
    expect(await verifySession("lixo", secret)).toBeNull();
  });
});

describe("bloqueio por PIN", () => {
  let userId: string;

  it("sem conta ainda: hasAccount é falso e nenhum PIN destrava", async () => {
    expect(await hasAccount(db)).toBe(false);
    expect(await unlock(db, "1234")).toBeNull();
  });

  it("cria o dono com perfil, espaço de trabalho e categorias padrão, sem dados financeiros", async () => {
    const r = await setupAccount(db, { fullName: "Ana", pin: "4821" });
    userId = r.userId;
    expect(await hasAccount(db)).toBe(true);
    const ws = await db.query<{ n: number }>(
      "select count(*)::int as n from workspace_members where user_id = $1 and role = 'owner'",
      [userId],
    );
    expect(ws.rows[0].n).toBe(1);
    for (const t of ["accounts", "transactions", "payments"]) {
      expect((await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n).toBe(0);
    }
    const h = await db.query<{ pin_hash: string }>("select pin_hash from local_credentials where user_id = $1", [userId]);
    expect(h.rows[0].pin_hash).not.toContain("4821");
  });

  it("o PIN só pode ser criado uma vez (ninguém sobrescreve o dono)", async () => {
    await expect(setupAccount(db, { fullName: "Intruso", pin: "0000" })).rejects.toBeInstanceOf(AccountExistsError);
    expect((await db.query<{ n: number }>("select count(*)::int as n from auth.users")).rows[0].n).toBe(1);
  });

  it("destrava com o PIN certo e recusa o errado", async () => {
    expect(await unlock(db, "4821")).toEqual({ userId, version: 1 });
    expect(await unlock(db, "4822")).toBeNull();
    expect(await unlock(db, "")).toBeNull();
  });

  it("a sessão só vale enquanto a versão do PIN não mudar", async () => {
    expect(await loadSessionUser(db, userId, 1)).toEqual({ id: userId });
    expect(await loadSessionUser(db, userId, 2)).toBeNull();
    expect(await loadSessionUser(db, "00000000-0000-0000-0000-000000000000", 1)).toBeNull();
  });

  it("trocar o PIN exige o atual e invalida sessões antigas", async () => {
    expect(await changePin(db, userId, "0000", "7777")).toBeNull();
    expect((await changePin(db, userId, "4821", "7777"))?.version).toBe(2);
    expect(await loadSessionUser(db, userId, 1)).toBeNull();
    expect(await unlock(db, "4821")).toBeNull();
    expect(await unlock(db, "7777")).not.toBeNull();
  });

  it("não existe mais nenhuma forma de recuperação guardada", async () => {
    const cols = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'local_credentials'",
    );
    expect(cols.rows.map((c) => c.column_name)).not.toContain("recovery_hash");
  });
});

describe("formatos vindos do banco", () => {
  it("date e numeric chegam como string e bigint como number", async () => {
    const r = await db.query<{ d: string; n: string; c: number }>(
      "select '2026-12-20'::date as d, 10.50::numeric(14,2) as n, count(*) as c from auth.users",
    );
    expect(r.rows[0].d).toBe("2026-12-20");
    expect(r.rows[0].n).toBe("10.50");
    expect(typeof r.rows[0].c).toBe("number");
  });
});
