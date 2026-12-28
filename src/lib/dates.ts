/**
 * Datas do NexFin.
 *
 * Datas de negócio (competência, vencimento, pagamento) são "datas de calendário"
 * sem horário: trafegam como string ISO `YYYY-MM-DD` e nunca passam por `Date`
 * local, evitando o clássico deslocamento de um dia por fuso horário.
 */

export type ISODate = string;

export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BR_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, "0");
}

function build(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function isValidISODate(value: string): value is ISODate {
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

function parts(value: ISODate): [number, number, number] {
  if (!isValidISODate(value)) throw new RangeError(`Data ISO inválida: "${value}"`);
  const m = ISO_RE.exec(value)!;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** "2026-03-09" → "09/03/2026" */
export function formatDateBR(value: ISODate): string {
  const [y, m, d] = parts(value);
  return `${pad(d)}/${pad(m)}/${pad(y, 4)}`;
}

/** "09/03/2026" → "2026-03-09"; `null` se o formato ou a data forem inválidos. */
export function parseDateBR(value: string): ISODate | null {
  const m = BR_RE.exec(value.trim());
  if (!m) return null;
  const iso = build(Number(m[3]), Number(m[2]), Number(m[1]));
  return isValidISODate(iso) ? iso : null;
}

/** Data de hoje no fuso informado (padrão: Brasília), como ISO. */
export function todayISO(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): ISODate {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(value: ISODate, days: number): ISODate {
  const [y, m, d] = parts(value);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return build(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/**
 * Soma meses preservando o dia quando possível e limitando ao último dia do mês
 * de destino (31/01 + 1 mês = 28/02 ou 29/02).
 *
 * Para recorrências e parcelas, SEMPRE calcule a partir da data âncora original
 * (`addMonthsClamped(anchor, k)`), nunca encadeando a partir da ocorrência
 * anterior. Assim 31/01 → 28/02 → 31/03, e não 28/03.
 */
export function addMonthsClamped(value: ISODate, months: number): ISODate {
  const [y, m, d] = parts(value);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12 + 1;
  return build(year, month, Math.min(d, daysInMonth(year, month)));
}

export function firstDayOfMonth(value: ISODate): ISODate {
  const [y, m] = parts(value);
  return build(y, m, 1);
}

export function lastDayOfMonth(value: ISODate): ISODate {
  const [y, m] = parts(value);
  return build(y, m, daysInMonth(y, m));
}

/** Comparação segura de datas ISO (ordem lexicográfica == ordem cronológica). */
export function compareISO(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Em atraso: vencimento anterior a hoje E ainda há saldo em aberto. */
export function isOverdue(due: ISODate, today: ISODate, openCents: number): boolean {
  return openCents > 0 && compareISO(due, today) < 0;
}
