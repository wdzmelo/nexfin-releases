/**
 * Token de sessão assinado (HMAC-SHA256, Web Crypto — roda no proxy e no servidor).
 * Formato: base64url(payload).base64url(assinatura). Não é um JWT de terceiros:
 * só este app emite e valida.
 */
export type SessionPayload = {
  /** id do usuário */
  sub: string;
  /** credential_version: trocar a senha invalida sessões antigas */
  v: number;
  /** expiração (segundos desde epoch) */
  exp: number;
};

export const SESSION_COOKIE = "nx_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (text.length % 4)) % 4);
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function key(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signSession(payload: SessionPayload, secret: string): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

export async function verifySession(
  token: string | undefined,
  secret: string,
  now: number = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await key(secret), fromB64url(sig), enc.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(body))) as SessionPayload;
    if (typeof payload.sub !== "string" || typeof payload.v !== "number" || typeof payload.exp !== "number") return null;
    if (payload.exp <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Segredo de assinatura. Em produção é obrigatório (o Electron gera um por instalação). */
export function getSessionSecret(): string {
  const secret = process.env.NEXFIN_SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV !== "production") return "dev-only-secret-dev-only-secret-0000";
  throw new Error("NEXFIN_SESSION_SECRET ausente ou curto demais (mínimo 32 caracteres).");
}
