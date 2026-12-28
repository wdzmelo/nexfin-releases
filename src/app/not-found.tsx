import Link from "next/link";
import { NexFinLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default function RootNotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <NexFinLogo variant="auto" width={180} priority />
      <div>
        <p className="font-display text-5xl font-bold text-brand-gradient">404</p>
        <h1 className="mt-4 font-display text-xl font-semibold">Página não encontrada</h1>
        <p className="mt-2 text-sm text-slate">O endereço acessado não existe no NexFin.</p>
      </div>
      <Button asChild>
        <Link href="/dashboard">Ir para o Dashboard</Link>
      </Button>
    </main>
  );
}
