import "server-only";
import { cookies } from "next/headers";
import {
  getSessionSecret,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signSession,
  verifySession,
  type SessionPayload,
} from "@/server/auth/token";

export async function startSession(userId: string, version: number) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const token = await signSession({ sub: userId, v: version, exp }, getSessionSecret());
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    // O app roda em http://127.0.0.1 (máquina do usuário); cookie "secure" seria descartado.
    secure: false,
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function readSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySession(token, getSessionSecret());
}
