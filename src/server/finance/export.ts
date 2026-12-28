import { addMonthsClamped, firstDayOfMonth, formatDateBR, lastDayOfMonth } from "@/lib/dates";
import { listAccounts, ACCOUNT_TYPE_LABELS } from "./accounts";
import type { Q, ViewContext } from "./common";
import { cashflow, dre } from "./reports";
import { listTransactions } from "./transactions";
import { monthLabel } from "@/lib/labels";

export type Col = { key: string; header: string; type: "text" | "money" | "date"; width?: number };
export type ReportTable = { title: string; subtitle: string; columns: Col[]; rows: Record<string, string | number | null>[] };
export const REPORT_TYPES = ["dre", "fluxo", "lancamentos", "contas"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

/** Monta qualquer relatório como tabela (usada na tela, no Excel e no CSV: os números são os mesmos). */
export async function buildReport(q: Q, ws: string, ctx: ViewContext, tipo: ReportType, from: string, to: string, months = 6): Promise<ReportTable> {
  const period = `${formatDateBR(from)} a ${formatDateBR(to)}`;
  const sub = (extra: string) => extra;

  if (tipo === "dre") {
    const d = await dre(q, ws, ctx, from, to);
    const rows: ReportTable["rows"] = [
      { section: "RECEITAS", category: "", value: null },
      ...d.income.map((c) => ({ section: "", category: c.name, value: c.total })),
      { section: "Total de receitas", category: "", value: d.totalIncome },
      { section: "DESPESAS", category: "", value: null },
      ...d.expense.map((c) => ({ section: "", category: c.name, value: -c.total })),
      { section: "Total de despesas", category: "", value: -d.totalExpense },
      { section: "RESULTADO DO PERÍODO", category: "", value: d.result },
    ];
    return { title: "DRE gerencial", subtitle: sub(`${period} · por competência`), columns: [{ key: "section", header: "Grupo", type: "text", width: 28 }, { key: "category", header: "Categoria", type: "text", width: 34 }, { key: "value", header: "Valor", type: "money", width: 18 }], rows };
  }

  if (tipo === "fluxo") {
    const start = firstDayOfMonth(from);
    const f = await cashflow(q, ws, ctx, start, months);
    const rows: ReportTable["rows"] = [
      { month: "Saldo inicial", inR: null, outR: null, inP: null, outP: null, net: null, balance: f.openingBalance },
      ...f.rows.map((r) => ({ month: monthLabel(r.month), inR: r.inRealized, outR: -r.outRealized, inP: r.inProjected, outP: -r.outProjected, net: r.net, balance: r.balance })),
    ];
    return {
      title: "Fluxo de caixa", subtitle: sub(`${months} meses a partir de ${monthLabel(start)} · realizado = lançamentos marcados como pagos/recebidos e pagamentos de fatura; previsto = lançamentos não marcados e faturas em aberto`),
      columns: [{ key: "month", header: "Mês", type: "text", width: 22 }, { key: "inR", header: "Entradas realizadas", type: "money", width: 20 }, { key: "outR", header: "Saídas realizadas", type: "money", width: 20 }, { key: "inP", header: "Entradas previstas", type: "money", width: 20 }, { key: "outP", header: "Saídas previstas", type: "money", width: 20 }, { key: "net", header: "Variação", type: "money", width: 18 }, { key: "balance", header: "Saldo acumulado", type: "money", width: 20 }],
      rows,
    };
  }

  if (tipo === "lancamentos") {
    const { rows } = await listTransactions(q, ws, ctx, { from, to, order: "asc", limit: 1000 });
    return {
      title: "Lançamentos", subtitle: sub(`${period} · por competência`),
      columns: [{ key: "date", header: "Data", type: "date", width: 12 }, { key: "due", header: "Vencimento", type: "date", width: 12 }, { key: "kind", header: "Tipo", type: "text", width: 10 }, { key: "description", header: "Descrição", type: "text", width: 38 }, { key: "category", header: "Categoria", type: "text", width: 22 }, { key: "where", header: "Conta / cartão", type: "text", width: 22 }, { key: "amount", header: "Valor", type: "money", width: 16 }, { key: "open", header: "Em aberto", type: "money", width: 16 }, { key: "status", header: "Situação", type: "text", width: 12 }],
      rows: rows.map((r) => ({ date: r.competenceDate, due: r.dueDate, kind: r.kind === "income" ? "Receita" : "Despesa", description: r.description, category: r.categoryName ?? "", where: r.cardName ?? r.accountName ?? "", amount: r.kind === "income" ? r.amount : -r.amount, open: r.open, status: r.status })),
    };
  }

  const accounts = await listAccounts(q, ws, ctx, { includeArchived: true });
  return {
    title: "Saldos por conta", subtitle: sub(`posição em ${formatDateBR(to)}`),
    columns: [{ key: "name", header: "Conta", type: "text", width: 30 }, { key: "type", header: "Tipo", type: "text", width: 22 }, { key: "ctx", header: "Ambiente", type: "text", width: 14 }, { key: "opening", header: "Saldo inicial", type: "money", width: 18 }, { key: "balance", header: "Saldo atual", type: "money", width: 18 }],
    rows: [...accounts.map((a) => ({ name: a.name, type: ACCOUNT_TYPE_LABELS[a.type], ctx: a.context === "business" ? "Empresarial" : "Pessoal", opening: a.openingBalance, balance: a.currentBalance })), { name: "TOTAL", type: "", ctx: "", opening: accounts.reduce((s, a) => s + a.openingBalance, 0), balance: accounts.reduce((s, a) => s + a.currentBalance, 0) }],
  };
}

export const defaultPeriod = (today: string) => ({ from: firstDayOfMonth(today), to: lastDayOfMonth(today) });
export const previousMonthStart = (d: string) => addMonthsClamped(firstDayOfMonth(d), -1);

const csvCell = (v: string | number | null, type: Col["type"]) => {
  if (v === null || v === "") return "";
  if (type === "money") return (Number(v) / 100).toFixed(2).replace(".", ",");
  if (type === "date") return formatDateBR(String(v));
  // evita que o Excel interprete texto como fórmula
  const s = String(v).replace(/"/g, '""');
  return /^[=+\-@\t\r]/.test(s) ? `"'${s}"` : /[;"\n]/.test(s) ? `"${s}"` : s;
};

/** CSV para Excel brasileiro: separador ";", vírgula decimal, com BOM UTF-8. */
export function toCsv(t: ReportTable): string {
  const lines = [t.columns.map((c) => c.header).join(";"), ...t.rows.map((r) => t.columns.map((c) => csvCell(r[c.key] ?? null, c.type)).join(";"))];
  return `\uFEFF${t.title}\r\n${t.subtitle}\r\n\r\n${lines.join("\r\n")}\r\n`;
}

export async function toXlsx(t: ReportTable): Promise<Buffer> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "NexFin";
  const ws = wb.addWorksheet(t.title.slice(0, 31));
  ws.addRow([t.title]).font = { bold: true, size: 14 };
  ws.addRow([t.subtitle]).font = { color: { argb: "FF64748B" } };
  ws.addRow([]);
  const head = ws.addRow(t.columns.map((c) => c.header));
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1769FF" } }; });
  t.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width ?? 16; });
  for (const r of t.rows) {
    const row = ws.addRow(t.columns.map((c) => {
      const v = r[c.key] ?? null;
      if (v === null || v === "") return null;
      if (c.type === "money") return Number(v) / 100; // reais, com 2 casas
      if (c.type === "date") return formatDateBR(String(v));
      const s = String(v);
      return /^[=+\-@]/.test(s) ? `'${s}` : s; // texto nunca vira fórmula
    }));
    t.columns.forEach((c, i) => { if (c.type === "money") row.getCell(i + 1).numFmt = '"R$" #,##0.00;[Red]-"R$" #,##0.00'; });
  }
  ws.views = [{ state: "frozen", ySplit: 4 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
