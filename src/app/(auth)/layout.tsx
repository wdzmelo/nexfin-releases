import { Layers, Scale, ShieldCheck } from "lucide-react";
import { NexFinLogo } from "@/components/brand/logo";

const highlights = [
  { icon: Layers, text: "Orçamento familiar, contas, cartões e investimentos em um só lugar." },
  { icon: Scale, text: "Saldos sempre conciliados com cada lançamento." },
  { icon: ShieldCheck, text: "Seus dados ficam só no seu computador, sem depender de internet." },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-surface p-12 lg:flex">
        <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-brand-gradient" />
        <NexFinLogo variant="auto" width={200} priority />
        <div className="max-w-md">
          <h1 className="font-display text-3xl font-bold leading-snug tracking-wide text-snow">
            Todas as suas finanças.
            <br />
            <span className="text-brand-gradient">Um só lugar.</span>
          </h1>
          <ul className="mt-10 space-y-5">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm leading-relaxed text-slate">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-midnight text-cyan">
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-slate">© {new Date().getFullYear()} NexFin</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm animate-rise">
          <NexFinLogo variant="auto" width={170} className="mb-8 lg:hidden" priority />
          {children}
        </div>
      </main>
    </div>
  );
}
