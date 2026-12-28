"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db";
import {
  AccountExistsError,
  changePin as changePinService,
  setupAccount,
  unlock,
} from "@/server/auth/service";
import { clearFailures, lockedSeconds, registerFailure } from "@/server/auth/throttle";
import { requireUser } from "@/lib/auth/dal";
import { endSession, startSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/redirect";
import {
  changePinSchema,
  profileSchema,
  setupSchema,
  unlockSchema,
  type ActionResult,
  type ChangePinInput,
  type ProfileInput,
  type SetupInput,
  type UnlockInput,
} from "./schemas";

const GENERIC_ERROR = "Não foi possível concluir a operação. Tente novamente.";
const tooMany = (seconds: number) => `Muitas tentativas. Tente novamente em ${Math.ceil(seconds / 60)} min.`;

/** Desbloqueia o app com o PIN. */
export async function unlockApp(input: UnlockInput): Promise<ActionResult> {
  const parsed = unlockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const wait = lockedSeconds("unlock");
  if (wait > 0) return { ok: false, error: tooMany(wait) };

  const result = await unlock(await getDb(), parsed.data.pin);
  if (!result) {
    registerFailure("unlock");
    return { ok: false, error: "PIN incorreto." };
  }
  clearFailures("unlock");
  await startSession(result.userId, result.version);
  redirect(safeNextPath(parsed.data.next));
}

/** Primeira abertura: cria o PIN, abre a sessão e entra no app. */
export async function setupApp(input: SetupInput): Promise<ActionResult> {
  const parsed = setupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  let session: { userId: string; version: number };
  try {
    session = await setupAccount(await getDb(), { fullName: parsed.data.fullName, pin: parsed.data.pin });
  } catch (e) {
    if (e instanceof AccountExistsError) return { ok: false, error: "O PIN já foi criado. Use a tela de desbloqueio." };
    return { ok: false, error: GENERIC_ERROR };
  }
  await startSession(session.userId, session.version);
  redirect("/dashboard");
}

/** Bloqueia o app (encerra a sessão); será preciso digitar o PIN de novo. */
export async function lockApp(): Promise<void> {
  await endSession();
  redirect("/login");
}

/** Altera o PIN exigindo o PIN atual; mantém esta sessão. */
export async function changePin(input: ChangePinInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = changePinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const wait = lockedSeconds("change");
  if (wait > 0) return { ok: false, error: tooMany(wait) };

  const result = await changePinService(await getDb(), user.id, parsed.data.currentPin, parsed.data.pin);
  if (!result) {
    registerFailure("change");
    return { ok: false, error: "O PIN atual está incorreto." };
  }
  clearFailures("change");
  await startSession(user.id, result.version);
  return { ok: true, message: "PIN alterado com sucesso." };
}

export async function updateProfile(input: ProfileInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const db = await getDb();
  await db.query("update profiles set full_name = $2 where id = $1", [user.id, parsed.data.fullName]);
  revalidatePath("/", "layout");
  return { ok: true, message: "Dados atualizados." };
}
