import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db";
import { hasAccount } from "@/server/auth/service";
import { UnlockForm } from "@/features/auth/components/unlock-form";
import { safeNextPath } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Desbloquear" };

export default async function UnlockPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Primeira abertura: ainda não existe PIN neste computador.
  if (!(await hasAccount(await getDb()))) redirect("/cadastro");
  return (
    <>
      <h2 className="font-display text-2xl font-bold tracking-wide">Desbloquear</h2>
      <p className="mb-6 mt-2 text-sm text-slate">Digite o seu PIN para abrir o NexFin.</p>
      <UnlockForm next={next ? safeNextPath(next) : undefined} />
    </>
  );
}
