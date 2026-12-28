import { describe, expect, it } from "vitest";
import {
  applyPercent,
  formatBRL,
  fromDecimalString,
  parseMoneyBR,
  percentage,
  splitInstallments,
  sumCents,
  toDecimalString,
} from "@/lib/money";

describe("parseMoneyBR", () => {
  it.each([
    ["1.234,56", 123456],
    ["1234,56", 123456],
    ["R$ 1.234,56", 123456],
    ["0,5", 50],
    ["0,05", 5],
    ["10", 1000],
    ["1.234", 123400],
    ["-50,5", -5050],
    ["  99,99 ", 9999],
  ])("lê %s como %i centavos", (input, expected) => {
    expect(parseMoneyBR(input)).toBe(expected);
  });

  it.each(["", "abc", "1,234,56", "1.23,4", "10,999", "1,", ",50", "12.34.5", "--1"])(
    "rejeita entrada inválida %j",
    (input) => {
      expect(parseMoneyBR(input)).toBeNull();
    },
  );

  it("não gera -0", () => {
    expect(Object.is(parseMoneyBR("-0,00"), 0)).toBe(true);
  });
});

describe("formatBRL", () => {
  it("usa ponto de milhar e vírgula decimal", () => {
    expect(formatBRL(123456)).toBe("R$\u00a01.234,56");
    expect(formatBRL(100000000)).toBe("R$\u00a01.000.000,00");
    expect(formatBRL(5)).toBe("R$\u00a00,05");
    expect(formatBRL(0)).toBe("R$\u00a00,00");
  });
  it("formata negativos e permite omitir o símbolo", () => {
    expect(formatBRL(-5050)).toBe("-R$\u00a050,50");
    expect(formatBRL(123456, { symbol: false })).toBe("1.234,56");
  });
  it("faz ida e volta com parseMoneyBR", () => {
    for (const v of [0, 1, 99, 100, 123456, -987654, 99999999999]) {
      expect(parseMoneyBR(formatBRL(v))).toBe(v);
    }
  });
});

describe("decimal do banco", () => {
  it("converte sem ponto flutuante", () => {
    expect(toDecimalString(123456)).toBe("1234.56");
    expect(toDecimalString(5)).toBe("0.05");
    expect(toDecimalString(-5)).toBe("-0.05");
    expect(fromDecimalString("1234.56")).toBe(123456);
    expect(fromDecimalString("1234.5")).toBe(123450);
    expect(fromDecimalString("-10")).toBe(-1000);
    expect(fromDecimalString("0.10")).toBe(10);
  });
  it("rejeita lixo", () => {
    expect(() => fromDecimalString("12,34")).toThrow();
    expect(() => fromDecimalString("1.234")).toThrow();
  });
});

describe("somas sem erro de ponto flutuante", () => {
  it("0,10 + 0,20 é exatamente 0,30", () => {
    expect(sumCents([10, 20])).toBe(30);
    expect(0.1 + 0.2).not.toBe(0.3); // o problema que o tipo Cents evita
  });
});

describe("splitInstallments", () => {
  it("soma sempre o total exato e põe o resto na 1ª parcela", () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitInstallments(10000, 4)).toEqual([2500, 2500, 2500, 2500]);
    expect(splitInstallments(1, 3)).toEqual([1, 0, 0]);
  });
  it("vale para qualquer total/quantidade", () => {
    for (let total = 1; total < 2000; total += 37) {
      for (let n = 1; n <= 24; n++) {
        const parts = splitInstallments(total, n);
        expect(parts).toHaveLength(n);
        expect(sumCents(parts)).toBe(total);
      }
    }
  });
  it("valida a quantidade", () => {
    expect(() => splitInstallments(100, 0)).toThrow();
    expect(() => splitInstallments(100, 1.5)).toThrow();
  });
});

describe("applyPercent e percentage", () => {
  it("arredonda meio para cima ao centavo", () => {
    expect(applyPercent(10000, "2")).toBe(200);
    expect(applyPercent(1005, "10")).toBe(101); // 100,5 → 101
    expect(applyPercent(10000, "0.033")).toBe(3);
  });
  it("calcula percentual com 1 casa", () => {
    expect(percentage(50, 200)).toBe(25);
    expect(percentage(1, 3)).toBe(33.3);
    expect(percentage(10, 0)).toBe(0);
  });
});
