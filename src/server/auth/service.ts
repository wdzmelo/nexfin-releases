import type { PGlite } from "@electric-sql/pglite";
import { hashSecret, verifySecret } from "./crypto";

/**
 * Bloqueio local por PIN. O NexFin desktop tem um único dono: o PIN só pode ser criado
 * uma vez (primeira abertura). Recebe o banco por parâmetro para ser testável em memória.
 *
 * Importante: o PIN é uma trava de tela, não criptografia — os arquivos de dados no disco
 * não são cifrados. Para proteção contra quem tem acesso ao disco, use criptografia do Windows (BitLocker).
 */

/** Identificador interno do dono; não é exibido nem usado para login. */
const OWNER_EMAIL = "dono@nexfin.local";

export class AccountExistsError extends Error {
  constructor() {
    super("O PIN já foi criado neste computador");
  }
}

let dummyHash: Promise<string> | undefined;
const burn = async (secret: string) => {
  dummyHash ??= hashSecret("nexfin-dummy");
  await verifySecret(secret, await dummyHash);
};

type Row = { id: string; pin_hash: string; credential_version: number };

async function owner(db: PGlite): Promise<Row | null> {
  const res = await db.query<Row>(
    `select u.id, c.pin_hash, c.credential_version
       from auth.users u join local_credentials c on c.user_id = u.id
      order by u.created_at limit 1`,
  );
  return res.rows[0] ?? null;
}

export async function hasAccount(db: PGlite): Promise<boolean> {
  return (await owner(db)) !== null;
}

/** Primeira abertura: cria o dono, o espaço de trabalho e o PIN. */
export async function setupAccount(
  db: PGlite,
  input: { fullName: string; pin: string },
): Promise<{ userId: string; version: number }> {
  if (await hasAccount(db)) throw new AccountExistsError();

  const pinHash = await hashSecret(input.pin);

  const userId = await db.transaction(async (tx) => {
    // O gatilho handle_new_user cria perfil, espaço de trabalho e categorias padrão.
    const u = await tx.query<{ id: string }>(
      "insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id",
      [OWNER_EMAIL, JSON.stringify({ full_name: input.fullName })],
    );
    const id = u.rows[0].id;
    await tx.query("insert into local_credentials (user_id, pin_hash) values ($1, $2)", [id, pinHash]);
    return id;
  });
  return { userId, version: 1 };
}

/** Confere o PIN digitado. */
export async function unlock(db: PGlite, pin: string): Promise<{ userId: string; version: number } | null> {
  const row = await owner(db);
  if (!row) {
    await burn(pin);
    return null;
  }
  if (!(await verifySecret(pin, row.pin_hash))) return null;
  return { userId: row.id, version: row.credential_version };
}

/** A sessão só vale enquanto o usuário existe e o PIN não foi trocado desde que ela foi emitida. */
export async function loadSessionUser(
  db: PGlite,
  userId: string,
  version: number,
): Promise<{ id: string } | null> {
  const res = await db.query<{ id: string }>(
    `select u.id from auth.users u join local_credentials c on c.user_id = u.id
      where u.id = $1 and c.credential_version = $2`,
    [userId, version],
  );
  return res.rows[0] ?? null;
}

async function byId(db: PGlite, userId: string): Promise<Row | null> {
  const res = await db.query<Row>(
    `select u.id, c.pin_hash, c.credential_version
       from auth.users u join local_credentials c on c.user_id = u.id where u.id = $1`,
    [userId],
  );
  return res.rows[0] ?? null;
}

/** Troca de PIN com o app aberto. Devolve a nova versão (invalida as demais sessões). */
export async function changePin(
  db: PGlite,
  userId: string,
  currentPin: string,
  newPin: string,
): Promise<{ version: number } | null> {
  const row = await byId(db, userId);
  if (!row || !(await verifySecret(currentPin, row.pin_hash))) return null;
  const res = await db.query<{ credential_version: number }>(
    `update local_credentials
        set pin_hash = $2, credential_version = credential_version + 1, updated_at = now()
      where user_id = $1 returning credential_version`,
    [userId, await hashSecret(newPin)],
  );
  return { version: res.rows[0].credential_version };
}
