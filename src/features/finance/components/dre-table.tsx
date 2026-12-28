"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Table, TableWrap, Td, Th } from "@/components/ui/table";
import { formatBRL } from "@/lib/money";

type Row = { section: string; category: string; value: number | null };
type GroupKey = "RECEITAS" | "DESPESAS";

const TOTAL_OF: Record<GroupKey, string> = { RECEITAS: "Total de receitas", DESPESAS: "Total de despesas" };

/**
 * DRE com RECEITAS e DESPESAS recolhíveis. Recolhido, o título do grupo mostra o total
 * e esconde as categorias; expandido, mostra cada categoria e a linha de total.
 */
export function DreTable({ rows }: { rows: Row[] }) {
  const [closed, setClosed] = useState<Record<GroupKey, boolean>>({ RECEITAS: false, DESPESAS: false });
  const toggle = (g: GroupKey) => setClosed((c) => ({ ...c, [g]: !c[g] }));
  const totalOf = (g: GroupKey) => rows.find((r) => r.section === TOTAL_OF[g])?.value ?? 0;
  const setAll = (v: boolean) => setClosed({ RECEITAS: v, DESPESAS: v });
  const allClosed = closed.RECEITAS && closed.DESPESAS;

  // Grupo de cada linha, calculado antes de renderizar: cabeçalho, categorias e total pertencem ao mesmo grupo.
  const groupOf: (GroupKey | null)[] = [];
  let cur: GroupKey | null = null;
  for (const r of rows) {
    if (r.section === "RECEITAS" || r.section === "DESPESAS") cur = r.section;
    groupOf.push(cur);
    if (r.section === TOTAL_OF.RECEITAS || r.section === TOTAL_OF.DESPESAS) cur = null;
  }

  const body = rows.flatMap((r, i) => {
    const g = groupOf[i];
    if (r.section === "RECEITAS" || r.section === "DESPESAS") {
      const Icon = closed[r.section] ? ChevronRight : ChevronDown;
      return [
        <tr key={i} className="bg-midnight/40 font-semibold">
          <Td colSpan={2}>
            <button type="button" onClick={() => toggle(r.section as GroupKey)} aria-expanded={!closed[r.section]} className="flex items-center gap-2 rounded-control text-left hover:text-cyan focus-visible:outline-2 focus-visible:outline-cyan">
              <Icon className="size-4 shrink-0" aria-hidden />
              {r.section}
              {closed[r.section] ? <span className="text-xs font-normal text-slate">(mostrar categorias)</span> : null}
            </button>
          </Td>
          <Td align="right" className={closed[r.section] && totalOf(r.section) < 0 ? "text-danger" : undefined}>{closed[r.section] ? formatBRL(totalOf(r.section)) : ""}</Td>
        </tr>,
      ];
    }
    if (g && closed[g]) return [];
    const bold = r.section !== "";
    return [
      <tr key={i} className={bold ? "bg-midnight/40 font-semibold" : undefined}>
        <Td>{r.section}</Td>
        <Td className={r.category ? "pl-8" : undefined}>{r.category}</Td>
        <Td align="right" className={Number(r.value) < 0 ? "text-danger" : undefined}>{r.value === null ? "" : formatBRL(Number(r.value))}</Td>
      </tr>,
    ];
  });

  return (
    <>
      <div className="no-print mb-3 flex justify-end">
        <button type="button" onClick={() => setAll(!allClosed)} className="text-sm text-cyan underline-offset-2 hover:underline">
          {allClosed ? "Expandir tudo" : "Recolher tudo"}
        </button>
      </div>
      <TableWrap>
        <Table>
          <thead><tr><Th>Grupo</Th><Th>Categoria</Th><Th align="right">Valor</Th></tr></thead>
          <tbody>{body}</tbody>
        </Table>
      </TableWrap>
    </>
  );
}
