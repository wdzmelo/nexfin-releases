import { getSessionUser, getFinanceContext, requireWorkspace } from "@/lib/auth/dal";
import { getDb } from "@/server/db";
import { buildReport, defaultPeriod, REPORT_TYPES, toCsv, toXlsx, type ReportType } from "@/server/finance/export";
import { isValidISODate, todayISO } from "@/lib/dates";

export const dynamic = "force-dynamic";

/** Exporta um relatório em Excel (.xlsx) ou CSV. Exige sessão; usa o ambiente selecionado. */
export async function GET(req: Request) {
  if (!(await getSessionUser())) return new Response("Não autenticado", { status: 401 });
  const url = new URL(req.url);
  const tipo = url.searchParams.get("tipo") as ReportType;
  if (!REPORT_TYPES.includes(tipo)) return new Response("Relatório inválido", { status: 400 });
  const def = defaultPeriod(todayISO());
  const de = url.searchParams.get("de") ?? def.from, ate = url.searchParams.get("ate") ?? def.to;
  if (!isValidISODate(de) || !isValidISODate(ate)) return new Response("Período inválido", { status: 400 });
  const { workspaceId } = await requireWorkspace();
  const ctx = await getFinanceContext();
  const table = await buildReport(await getDb(), workspaceId, ctx, tipo, de, ate, 6);
  const name = `nexfin-${tipo}-${todayISO()}`;
  if (url.searchParams.get("formato") === "csv") {
    return new Response(toCsv(table), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });
  }
  const xlsx = await toXlsx(table);
  return new Response(new Uint8Array(xlsx), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"`, "Cache-Control": "no-store" } });
}
