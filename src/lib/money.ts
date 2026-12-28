/**
 * Aritmética monetária do NexFin.
 *
 * Regra de ouro: dinheiro NUNCA é `float`. Dentro da aplicação todo valor é um
 * inteiro de centavos (`Cents`). No banco é `numeric(14,2)`, trafegado como
 * string decimal ("1234.56") e convertido sem passar por ponto flutuante.
 * Taxas (juros, multas) usam decimal.js e arredondamento "meio para cima".
 */
import Decimal from "decimal.js";

export type Cents = number;

const NBSP = "\u00a0";

function assertSafe(cents: number): Cents {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Valor monetário fora do intervalo seguro: ${cents}`);
  }
  return cents;
}

/** Garante que o valor é um inteiro de centavos válido. */
export function cents(value: number): Cents {
  return assertSafe(value);
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const v of values) total += assertSafe(v);
  return assertSafe(total);
}

/**
 * Lê um valor digitado no padrão brasileiro e devolve centavos.
 * Aceita "1.234,56", "1234,56", "R$ 1.234,56", "1.234", "-50,5".
 * Retorna `null` para entradas inválidas ou com mais de 2 casas decimais.
 */
export function parseMoneyBR(input: string): Cents | null {
  let text = input.replace(/R\$/gi, "").replace(/[\s\u00a0]/g, "");
  if (text === "") return null;

  let negative = false;
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1);
  }

  let intPart: string;
  let fracPart = "";

  if (text.includes(",")) {
    const match = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/.exec(text);
    if (!match) return null;
    intPart = match[1].replace(/\./g, "");
    fracPart = match[2];
  } else {
    if (!/^(\d{1,3}(?:\.\d{3})+|\d+)$/.test(text)) return null;
    intPart = text.replace(/\./g, "");
  }

  const reais = Number(intPart);
  const frac = Number(fracPart.padEnd(2, "0"));
  const total = reais * 100 + frac;
  if (!Number.isSafeInteger(total)) return null;
  return negative && total !== 0 ? -total : total;
}

/** Formata centavos como moeda brasileira: "R$ 1.234,56" / "-R$ 50,00". */
export function formatBRL(value: Cents, options: { symbol?: boolean } = {}): string {
  const { symbol = true } = options;
  assertSafe(value);
  const negative = value < 0;
  const abs = Math.abs(value);
  const reais = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const grouped = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const body = `${grouped},${frac}`;
  const withSymbol = symbol ? `R$${NBSP}${body}` : body;
  return negative ? `-${withSymbol}` : withSymbol;
}

/** Centavos → string decimal para o PostgreSQL `numeric` ("1234.56"). */
export function toDecimalString(value: Cents): string {
  assertSafe(value);
  const negative = value < 0;
  const abs = Math.abs(value);
  const reais = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${reais}.${frac}`;
}

/** String decimal do PostgreSQL ("1234.5", "1234.56", "-10") → centavos, sem float. */
export function fromDecimalString(value: string): Cents {
  const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(value.trim());
  if (!match) {
    throw new RangeError(`Decimal monetário inválido: "${value}"`);
  }
  const [, sign, reais, frac = ""] = match;
  const total = Number(reais) * 100 + Number(frac.padEnd(2, "0"));
  assertSafe(total);
  return sign === "-" && total !== 0 ? -total : total;
}

/**
 * Divide um total em N parcelas que somam EXATAMENTE o total.
 * Regra documentada: o resto de centavos vai para a 1ª parcela.
 * Ex.: 100,00 em 3x → [33,34; 33,33; 33,33].
 */
export function splitInstallments(total: Cents, count: number): Cents[] {
  assertSafe(total);
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError("O número de parcelas deve ser um inteiro maior ou igual a 1");
  }
  if (total < 0) {
    return splitInstallments(-total, count).map((v) => -v);
  }
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  const parts = Array.from({ length: count }, () => base);
  parts[0] += remainder;
  return parts;
}

/**
 * Aplica um percentual (ex.: juros de 2% ou multa de 0,5%) a um valor.
 * `ratePercent` é string para não perder precisão ("2", "0.033").
 * Arredonda para o centavo mais próximo, metades para cima.
 */
export function applyPercent(value: Cents, ratePercent: string): Cents {
  assertSafe(value);
  const result = new Decimal(value)
    .times(new Decimal(ratePercent))
    .div(100)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toNumber();
  return assertSafe(result);
}

/** Percentual de `part` sobre `whole` com 1 casa decimal (para barras de orçamento). */
export function percentage(part: Cents, whole: Cents): number {
  if (whole === 0) return 0;
  return Math.round((part * 1000) / whole) / 10;
}

/** Formata um percentual no padrão brasileiro: 93,8 (sem casas se inteiro). */
export function formatPct(n: number): string {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}
