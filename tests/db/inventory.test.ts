import { describe, expect, it } from "vitest";
import { createDb } from "./harness";

describe("inventário do schema", () => {
  it("todas as tabelas de public têm RLS ativa", async () => {
    const db = await createDb();
    const res = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    );
    const withoutRls = res.rows.filter((r) => !r.relrowsecurity).map((r) => r.relname);
    expect(withoutRls).toEqual([]);
    await db.close();
  });
});
