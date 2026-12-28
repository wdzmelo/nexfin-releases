const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`; // m: 0-11
const toBR = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const isISO = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Texto do botão: "dezembro de 2026" quando é um mês inteiro, "2026" quando é o ano inteiro, senão "01/12/2026 – 15/12/2026". */
export function rangeLabel(from?: string, to?: string, emptyLabel = "Todo o período"): string {
  if (!isISO(from) || !isISO(to)) return emptyLabel;
  const y = +from.slice(0, 4), m = +from.slice(5, 7) - 1;
  if (from === iso(y, 0, 1) && to === iso(y, 11, 31)) return String(y);
  if (from === iso(y, m, 1) && to === iso(y, m, daysIn(y, m))) return `${MONTHS[m]} de ${y}`;
  return from === to ? toBR(from) : `${toBR(from)} – ${toBR(to)}`;
}

