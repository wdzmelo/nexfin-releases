import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createDb, createUser, workspaceOf } from "./harness";

let db: PGlite;
let alice: string;
let bob: string;
let wsA: string;
let wsB: string;

beforeAll(async () => {
  db = await createDb();
  alice = await createUser(db, "alice@example.com", "Alice");
  bob = await createUser(db, "bob@example.com");
  wsA = await workspaceOf(db, alice);
  wsB = await workspaceOf(db, bob);
});

afterAll(async () => {
  await db.close();
});

describe("cadastro de usuário", () => {
  it("cria perfil, workspace, vínculo owner e categorias padrão", async () => {
    const profile = await db.query<{ full_name: string | null; active_workspace_id: string }>(
      "select full_name, active_workspace_id from profiles where id = $1",
      [alice],
    );
    expect(profile.rows[0].full_name).toBe("Alice");
    expect(profile.rows[0].active_workspace_id).toBe(wsA);

    const role = await db.query<{ role: string }>(
      "select role from workspace_members where user_id = $1",
      [alice],
    );
    expect(role.rows[0].role).toBe("owner");

    const cats = await db.query<{ n: number }>(
      "select count(*)::int as n from categories where workspace_id = $1",
      [wsA],
    );
    expect(cats.rows[0].n).toBeGreaterThanOrEqual(10);
  });

  it("não cria contas, lançamentos nem saldos fictícios", async () => {
    for (const table of ["accounts", "transactions", "payments", "transfers", "credit_cards"]) {
      const res = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
      expect(res.rows[0].n, table).toBe(0);
    }
  });
});

describe("isolamento entre usuários (RLS)", () => {
  let accountA: string;

  it("cada usuário só enxerga o próprio workspace e as próprias categorias", async () => {
    const ws = await asUser(db, alice, () => db.query<{ id: string }>("select id from workspaces"));
    expect(ws.rows.map((r) => r.id)).toEqual([wsA]);

    const cats = await asUser(db, bob, () =>
      db.query<{ workspace_id: string }>("select distinct workspace_id from categories"),
    );
    expect(cats.rows.map((r) => r.workspace_id)).toEqual([wsB]);
  });

  it("permite ao dono criar uma conta no próprio workspace", async () => {
    const res = await asUser(db, alice, () =>
      db.query<{ id: string }>(
        "insert into accounts (workspace_id, name, opening_balance) values ($1, 'Banco A', 1000.00) returning id",
        [wsA],
      ),
    );
    accountA = res.rows[0].id;
    expect(accountA).toBeTruthy();
  });

  it("outro usuário não vê a conta", async () => {
    const res = await asUser(db, bob, () => db.query("select * from accounts"));
    expect(res.rows).toHaveLength(0);
  });

  it("bloqueia inserir dados em workspace alheio", async () => {
    await expect(
      asUser(db, bob, () =>
        db.query("insert into accounts (workspace_id, name) values ($1, 'Invasão')", [wsA]),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("bloqueia atualizar e excluir dados de workspace alheio (0 linhas afetadas)", async () => {
    const upd = await asUser(db, bob, () =>
      db.query("update accounts set name = 'Hackeada' where id = $1", [accountA]),
    );
    expect(upd.affectedRows).toBe(0);
    const del = await asUser(db, bob, () => db.query("delete from accounts where id = $1", [accountA]));
    expect(del.affectedRows).toBe(0);
    const still = await db.query<{ name: string }>("select name from accounts where id = $1", [accountA]);
    expect(still.rows[0].name).toBe("Banco A");
  });

  it("bloqueia referenciar dados de outro workspace (FK composta)", async () => {
    // Bob tenta criar um lançamento no workspace dele apontando para a conta da Alice.
    await expect(
      asUser(db, bob, () =>
        db.query(
          `insert into transactions (workspace_id, kind, description, amount, account_id, competence_date, due_date)
           values ($1, 'expense', 'Vazamento', 10, $2, '2026-12-01', '2026-12-01')`,
          [wsB, accountA],
        ),
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it("anônimo não acessa nada", async () => {
    await db.exec("set role anon");
    try {
      await expect(db.query("select * from accounts")).rejects.toThrow(/permission denied/i);
    } finally {
      await db.exec("reset role");
    }
  });

  it("usuário não pode se tornar membro de workspace alheio nem criar workspace", async () => {
    await expect(
      asUser(db, bob, () =>
        db.query("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')", [wsA, bob]),
      ),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      asUser(db, bob, () => db.query("insert into workspaces (name, created_by) values ('x', $1)", [bob])),
    ).rejects.toThrow(/permission denied/i);
  });

  it("não deixa apontar o workspace ativo do perfil para um workspace alheio", async () => {
    await expect(
      asUser(db, bob, () => db.query("update profiles set active_workspace_id = $1 where id = $2", [wsA, bob])),
    ).rejects.toThrow(/row-level security/i);
  });

  it("membro 'viewer' lê mas não escreve", async () => {
    const carol = await createUser(db, "carol@example.com");
    await db.query("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'viewer')", [wsA, carol]);
    const read = await asUser(db, carol, () => db.query("select id from accounts where workspace_id = $1", [wsA]));
    expect(read.rows).toHaveLength(1);
    await expect(
      asUser(db, carol, () => db.query("insert into accounts (workspace_id, name) values ($1, 'Nova')", [wsA])),
    ).rejects.toThrow(/row-level security/i);
  });

  it("apenas owner/admin leem o log de auditoria", async () => {
    const asOwner = await asUser(db, alice, () => db.query("select * from audit_log where table_name = 'accounts'"));
    expect(asOwner.rows.length).toBeGreaterThan(0);
    const asOther = await asUser(db, bob, () => db.query("select * from audit_log where workspace_id = $1", [wsA]));
    expect(asOther.rows).toHaveLength(0);
  });
});

describe("regras financeiras", () => {
  let acc1: string;
  let acc2: string;
  let expenseId: string;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Row = Record<string, any>;
  const sql = (q: string, p: unknown[] = []) => asUser(db, alice, () => db.query<Row>(q, p));

  beforeAll(async () => {
    acc1 = (await sql("insert into accounts (workspace_id, name, opening_balance) values ($1, 'Conta 1', 1000) returning id", [wsA])).rows[0].id as string;
    acc2 = (await sql("insert into accounts (workspace_id, name, opening_balance) values ($1, 'Conta 2', 0) returning id", [wsA])).rows[0].id as string;
  });

  it("rejeita valor zero ou negativo e contexto empresarial sem empresa", async () => {
    await expect(
      sql(`insert into transactions (workspace_id, kind, description, amount, competence_date, due_date)
           values ($1, 'expense', 'x', 0, '2026-12-01', '2026-12-01')`, [wsA]),
    ).rejects.toThrow(/check/i);
    await expect(
      sql(`insert into transactions (workspace_id, context, kind, description, amount, competence_date, due_date)
           values ($1, 'business', 'expense', 'x', 10, '2026-12-01', '2026-12-01')`, [wsA]),
    ).rejects.toThrow(/check/i);
  });

  it("transferência não altera receitas/despesas, só move saldo entre contas", async () => {
    await sql("insert into transfers (workspace_id, from_account_id, to_account_id, amount, transferred_on) values ($1,$2,$3,250.50,'2026-12-05')", [wsA, acc1, acc2]);
    const bal = await sql("select account_id, current_balance::text as b from v_account_balances where account_id in ($1,$2)", [acc1, acc2]);
    const byId = Object.fromEntries(bal.rows.map((r) => [r.account_id as string, r.b as string]));
    expect(byId[acc1]).toBe("749.50");
    expect(byId[acc2]).toBe("250.50");
    const tx = await sql("select count(*)::int as n from transactions");
    expect(tx.rows[0].n).toBe(0);
  });

  it("rejeita transferência para a mesma conta", async () => {
    await expect(
      sql("insert into transfers (workspace_id, from_account_id, to_account_id, amount, transferred_on) values ($1,$2,$2,10,'2026-12-05')", [wsA, acc1]),
    ).rejects.toThrow(/check/i);
  });

  it("só o lançamento marcado (paid_on) entra no saldo; sem marca fica pendente e não mexe no saldo", async () => {
    expenseId = (await sql(
      `insert into transactions (workspace_id, kind, description, amount, account_id, competence_date, due_date, paid_on)
       values ($1,'expense','Aluguel',1000.00,$2,'2026-12-01','2026-12-10','2026-12-10') returning id`, [wsA, acc1])).rows[0].id as string;
    let v = (await sql("select status, open_amount::text as open, paid_principal::text as paid from v_transactions where id = $1", [expenseId])).rows[0];
    expect(v.status).toBe("paid");
    expect(v.open).toBe("0.00");
    expect(v.paid).toBe("1000.00");
    // saldo = 749.50 − 1000 = −250.50
    let bal = (await sql("select current_balance::text as b from v_account_balances where account_id = $1", [acc1])).rows[0];
    expect(bal.b).toBe("-250.50");

    const futureId = (await sql(
      `insert into transactions (workspace_id, kind, description, amount, account_id, competence_date, due_date)
       values ($1,'expense','Futura',300,$2,'2999-01-01','2999-01-10') returning id`, [wsA, acc1])).rows[0].id as string;
    v = (await sql("select status, open_amount::text as open from v_transactions where id = $1", [futureId])).rows[0];
    expect(v.status).toBe("pending");
    expect(v.open).toBe("300.00");
    bal = (await sql("select current_balance::text as b from v_account_balances where account_id = $1", [acc1])).rows[0];
    expect(bal.b).toBe("-250.50");
    // marcar entra no saldo; desmarcar tira
    await sql("update transactions set paid_on = '2026-12-11' where id = $1", [futureId]);
    expect((await sql("select current_balance::text as b from v_account_balances where account_id = $1", [acc1])).rows[0].b).toBe("-550.50");
    await sql("update transactions set paid_on = null where id = $1", [futureId]);
    expect((await sql("select current_balance::text as b from v_account_balances where account_id = $1", [acc1])).rows[0].b).toBe("-250.50");
    await sql("delete from transactions where id = $1", [futureId]);
  });

  it("receita marcada fica 'received'; sem marca fica pendente", async () => {
    const id = (await sql(
      `insert into transactions (workspace_id, kind, description, amount, account_id, competence_date, due_date, paid_on)
       values ($1,'income','Serviço',300,$2,'2026-12-01','2026-12-20','2026-12-20') returning id`, [wsA, acc2])).rows[0].id as string;
    expect((await sql("select status from v_transactions where id = $1", [id])).rows[0].status).toBe("received");
    await sql("update transactions set paid_on = null where id = $1", [id]);
    expect((await sql("select status from v_transactions where id = $1", [id])).rows[0].status).not.toBe("received");
  });

  it("vencido e sem marca é atrasado; marcado deixa de ser", async () => {
    const id = (await sql(
      `insert into transactions (workspace_id, kind, description, amount, account_id, competence_date, due_date)
       values ($1,'expense','Conta antiga',80,$2,'2020-01-01','2020-01-10') returning id`, [wsA, acc1])).rows[0].id as string;
    let v = (await sql("select status, is_overdue from v_transactions where id = $1", [id])).rows[0];
    expect(v.status).toBe("overdue");
    expect(v.is_overdue).toBe(true);
    await sql("update transactions set paid_on = '2020-01-10' where id = $1", [id]);
    v = (await sql("select status, is_overdue from v_transactions where id = $1", [id])).rows[0];
    expect(v.status).toBe("paid");
    expect(v.is_overdue).toBe(false);
    await sql("delete from transactions where id = $1", [id]);
  });

  it("evita duplicidade por chave de idempotência e por recorrência", async () => {
    await sql(`insert into transactions (workspace_id, kind, description, amount, competence_date, due_date, idempotency_key)
               values ($1,'expense','Cliqueduplo',10,'2026-12-01','2026-12-01','k-1')`, [wsA]);
    await expect(
      sql(`insert into transactions (workspace_id, kind, description, amount, competence_date, due_date, idempotency_key)
           values ($1,'expense','Cliqueduplo',10,'2026-12-01','2026-12-01','k-1')`, [wsA]),
    ).rejects.toThrow(/duplicate key|unique/i);

    const rule = (await sql("insert into recurrence_rules (workspace_id, frequency, anchor_date) values ($1,'monthly','2026-12-05') returning id", [wsA])).rows[0].id as string;
    const ins = () => sql(`insert into transactions (workspace_id, kind, description, amount, competence_date, due_date, recurrence_rule_id)
                           values ($1,'expense','Assinatura',29.90,'2026-12-05','2026-12-05',$2)`, [wsA, rule]);
    await ins();
    await expect(ins()).rejects.toThrow(/duplicate key|unique/i);
  });

  it("parcelas: número único por plano e plano exige número", async () => {
    const plan = (await sql("insert into installment_plans (workspace_id, description, total_amount, installments) values ($1,'Notebook',100,3) returning id", [wsA])).rows[0].id as string;
    const ins = (n: number | null, amt: string) =>
      sql(`insert into transactions (workspace_id, kind, description, amount, competence_date, due_date, installment_plan_id, installment_number)
           values ($1,'expense','Notebook',$2,'2026-12-01','2026-12-01',$3,$4)`, [wsA, amt, plan, n]);
    await ins(1, "33.34");
    await ins(2, "33.33");
    await expect(ins(2, "33.33")).rejects.toThrow(/duplicate key|unique/i);
    await expect(ins(null, "33.33")).rejects.toThrow(/check/i);
  });

  it("cartão: compra não é paga como despesa separada; fatura paga zera o comprometimento", async () => {
    const card = (await sql("insert into credit_cards (workspace_id, name, credit_limit, closing_day, due_day) values ($1,'Cartão',2000,5,12) returning id", [wsA])).rows[0].id as string;
    const inv = (await sql("insert into invoices (workspace_id, card_id, reference_month, closing_date, due_date) values ($1,$2,'2026-12-01','2026-12-05','2026-12-12') returning id", [wsA, card])).rows[0].id as string;
    await sql(`insert into transactions (workspace_id, kind, description, amount, card_id, invoice_id, competence_date, due_date)
               values ($1,'expense','Mercado',300,$2,$3,'2026-11-28','2026-12-12')`, [wsA, card, inv]);

    let lim = (await sql("select committed::text as c, available::text as a from v_card_limits where card_id = $1", [card])).rows[0];
    expect(lim.c).toBe("300.00");
    expect(lim.a).toBe("1700.00");

    // compra não pode ter conta direta
    await expect(
      sql(`insert into transactions (workspace_id, kind, description, amount, card_id, account_id, competence_date, due_date)
           values ($1,'expense','x',1,$2,$3,'2026-12-01','2026-12-01')`, [wsA, card, acc1]),
    ).rejects.toThrow(/check/i);

    await sql("insert into payments (workspace_id, invoice_id, account_id, paid_on, principal_applied) values ($1,$2,$3,'2026-12-12',300)", [wsA, inv, acc2]);
    await sql("update invoices set status = 'paid' where id = $1", [inv]);

    lim = (await sql("select committed::text as c, available::text as a from v_card_limits where card_id = $1", [card])).rows[0];
    expect(lim.c).toBe("0.00");
    expect(lim.a).toBe("2000.00");

    // pagamento da fatura sai do caixa, mas nenhuma despesa nova foi criada
    const exp = (await sql("select count(*)::int as n from transactions where description = 'Mercado'")).rows[0];
    expect(exp.n).toBe(1);
  });

  it("registra auditoria das operações financeiras", async () => {
    const res = await db.query<{ n: number }>(
      "select count(*)::int as n from audit_log where table_name = 'payments' and action = 'INSERT' and user_id = $1",
      [alice],
    );
    expect(res.rows[0].n).toBeGreaterThan(0);
  });
});

describe("regra 50/30/20 (budget_rules)", () => {
  it("só aceita percentuais que somam 100", async () => {
    await expect(db.query("insert into budget_rules (workspace_id, essential_pct, invest_pct, free_pct) values ($1, 50, 30, 30)", [wsA])).rejects.toThrow();
    await db.query("insert into budget_rules (workspace_id, essential_pct, invest_pct, free_pct) values ($1, 50, 30, 20)", [wsA]);
  });
  it("RLS: outro usuário não vê nem altera a regra", async () => {
    const seen = await asUser(db, bob, () => db.query("select * from budget_rules"));
    expect(seen.rows).toHaveLength(0);
    const upd = await asUser(db, bob, () => db.query("update budget_rules set free_pct = 10, invest_pct = 40 where workspace_id = $1", [wsA]));
    expect(upd.affectedRows ?? 0).toBe(0);
    const mine = await asUser(db, alice, () => db.query("select * from budget_rules"));
    expect(mine.rows).toHaveLength(1);
  });
});
