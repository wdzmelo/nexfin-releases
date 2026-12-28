/**
 * Limite de tentativas de login (em memória): 5 erros seguidos bloqueiam o e-mail por 5 minutos.
 * Protege contra adivinhação por força bruta mesmo no app local.
 */
const MAX_FAILURES = 5;
const LOCK_MS = 5 * 60 * 1000;

type Entry = { failures: number; lockedUntil: number };
type Holder = typeof globalThis & { __nexfinThrottle?: Map<string, Entry> };

function store() {
  const g = globalThis as Holder;
  return (g.__nexfinThrottle ??= new Map<string, Entry>());
}

/** Segundos restantes de bloqueio (0 = liberado). */
export function lockedSeconds(key: string, now = Date.now()): number {
  const e = store().get(key.toLowerCase());
  if (!e || e.lockedUntil <= now) return 0;
  return Math.ceil((e.lockedUntil - now) / 1000);
}

export function registerFailure(key: string, now = Date.now()) {
  const k = key.toLowerCase();
  const prev = store().get(k);
  const current = prev && prev.lockedUntil <= now && prev.lockedUntil !== 0 ? { failures: 0, lockedUntil: 0 } : (prev ?? { failures: 0, lockedUntil: 0 });
  current.failures += 1;
  if (current.failures >= MAX_FAILURES) current.lockedUntil = now + LOCK_MS;
  store().set(k, current);
}

export function clearFailures(key: string) {
  store().delete(key.toLowerCase());
}
