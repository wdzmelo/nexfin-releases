import { getDb } from "@/server/db";
import { getSessionUser } from "@/lib/auth/dal";
import { todayISO } from "@/lib/dates";

export const dynamic = "force-dynamic";

/** Baixa uma cópia completa dos dados (arquivo .tar.gz do banco). Exige sessão válida. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return new Response("Não autenticado", { status: 401 });

  const db = await getDb();
  await db.exec("checkpoint");
  const file = await db.dumpDataDir("gzip");
  return new Response(file, {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="nexfin-backup-${todayISO()}.tar.gz"`,
      "Cache-Control": "no-store",
    },
  });
}
