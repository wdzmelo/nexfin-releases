import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonthsClamped,
  formatDateBR,
  isOverdue,
  isValidISODate,
  lastDayOfMonth,
  parseDateBR,
  todayISO,
} from "@/lib/dates";

describe("formato brasileiro", () => {
  it("converte nos dois sentidos", () => {
    expect(formatDateBR("2026-03-09")).toBe("09/03/2026");
    expect(parseDateBR("09/03/2026")).toBe("2026-03-09");
  });
  it("rejeita datas impossíveis", () => {
    expect(parseDateBR("31/02/2026")).toBeNull();
    expect(parseDateBR("29/02/2025")).toBeNull();
    expect(parseDateBR("2026-03-09")).toBeNull();
    expect(isValidISODate("2026-13-01")).toBe(false);
    expect(isValidISODate("2024-02-29")).toBe(true);
  });
});

describe("aritmética de datas", () => {
  it("soma dias atravessando mês e ano", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("soma meses limitando ao fim do mês e sem acumular erro", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsClamped("2026-01-31", 2)).toBe("2026-03-31"); // a partir da âncora
    expect(addMonthsClamped("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonthsClamped("2026-03-15", -3)).toBe("2025-12-15");
  });
  it("acha o último dia do mês", () => {
    expect(lastDayOfMonth("2026-02-10")).toBe("2026-02-28");
    expect(lastDayOfMonth("2026-12-01")).toBe("2026-12-31");
  });
});

describe("hoje e atraso", () => {
  it("usa o fuso de Brasília (UTC-3), não o UTC", () => {
    // 01:00 UTC de 19/12 ainda é 22:00 de 18/12 em Brasília
    expect(todayISO("America/Sao_Paulo", new Date("2026-12-19T01:00:00Z"))).toBe("2026-12-18");
    expect(todayISO("UTC", new Date("2026-12-19T01:00:00Z"))).toBe("2026-12-19");
  });
  it("só está atrasado se venceu antes de hoje e há saldo em aberto", () => {
    expect(isOverdue("2026-12-17", "2026-12-18", 100)).toBe(true);
    expect(isOverdue("2026-12-18", "2026-12-18", 100)).toBe(false);
    expect(isOverdue("2026-12-17", "2026-12-18", 0)).toBe(false);
  });
});
