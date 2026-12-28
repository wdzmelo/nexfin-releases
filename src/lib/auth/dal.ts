import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db";
import { loadSessionUser } from "@/server/auth/service";
import { readSession } from "@/lib/auth/session";
import { SIDEBAR_COOKIE, type FinanceViewContext } from "@/lib/preferences";

/**
 * Data Access Layer: único ponto de leitura da sessão no servidor.
 * Além da assinatura do cookie, confere no banco que o usuário existe e que a senha
 * não foi trocada desde a emissão da sessão.
 */
export const getSessionUser = cache(async () => {
  const session = await readSession();
  if (!session) return null;
  return loadSessionUser(await getDb(), session.sub, session.v);
});

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export type AppSession = {
  user: { id: string };
  profile: { fullName: string | null; activeWorkspaceId: string | null };
  workspace: { id: string; name: string; role: "owner" | "admin" | "member" | "viewer" } | null;
};

export const getAppSession = cache(async (): Promise<AppSession> => {
  const user = await requireUser();
  const db = await getDb();

  const p = await db.query<{ full_name: string | null; active_workspace_id: string | null }>(
    "select full_name, active_workspace_id from profiles where id = $1",
    [user.id],
  );
  const profile = p.rows[0];
  const workspaceId = profile?.active_workspace_id ?? null;

  let workspace: AppSession["workspace"] = null;
  if (workspaceId) {
    const w = await db.query<{ id: string; name: string; role: NonNullable<AppSession["workspace"]>["role"] }>(
      `select w.id, w.name, m.role from workspace_members m join workspaces w on w.id = m.workspace_id
        where m.workspace_id = $1 and m.user_id = $2`,
      [workspaceId, user.id],
    );
    workspace = w.rows[0] ?? null;
  }

  return {
    user: { id: user.id },
    profile: { fullName: profile?.full_name ?? null, activeWorkspaceId: workspaceId },
    workspace,
  };
});

/** Workspace ativo do usuário; todo acesso a dados financeiros parte daqui. */
export async function requireWorkspace() {
  const session = await getAppSession();
  if (!session.workspace) redirect("/login");
  return { userId: session.user.id, workspaceId: session.workspace.id, role: session.workspace.role };
}

export async function getFinanceContext() {
  return "consolidated" as FinanceViewContext;
}

export async function getSidebarCollapsed() {
  return (await cookies()).get(SIDEBAR_COOKIE)?.value === "1";
}
