import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

export type KpiData = { label: string; text: string; hint?: string; color: string };

/** Indicador pequeno do Dashboard: rótulo, valor e uma linha de apoio. */
export function Kpi({ k, className }: { k: KpiData; className?: string }) {
  return (
    <Card className={className}>
      <CardContent className="space-y-1.5">
        <p className="text-sm text-slate">{k.label}</p>
        <p className={`font-display text-2xl font-semibold tabular-nums tracking-tight ${k.color}`}>{k.text}</p>
        {k.hint ? <p className="text-xs text-slate">{k.hint}</p> : null}
      </CardContent>
    </Card>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-3 mt-10 text-xs font-medium uppercase tracking-wider text-slate">{children}</h2>;
}
