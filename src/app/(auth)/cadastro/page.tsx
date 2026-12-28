import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db";
import { hasAccount } from "@/server/auth/service";
import { SetupForm } from "@/features/auth/components/setup-form";

export const metadata: Metadata = { title: "Bem-vindo" };

export default async function SetupPage() {
  // O PIN só é criado uma vez; depois disso esta tela some.
  if (await hasAccount(await getDb())) redirect("/login");
  return (
    <>
      <h2 className="font-display text-2xl font-bold tracking-wide">Bem-vindo ao NexFin</h2>
      <p className="mb-6 mt-2 text-sm text-slate">
        Crie um PIN para proteger o app. Seus dados ficam guardados apenas neste computador.
      </p>
      <SetupForm />
    </>
  );
}
