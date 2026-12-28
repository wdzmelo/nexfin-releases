"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Linha de categoria com subcategorias recolhidas por padrão. O cabeçalho vem pronto do servidor. */
export function CollapsibleGroup({ header, count, name, children }: { header: ReactNode; count: number; name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <div className="flex flex-wrap items-center gap-2 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={id}
          aria-label={`${open ? "Ocultar" : "Mostrar"} ${count === 1 ? "a subcategoria" : "as subcategorias"} de ${name}`}
          title={open ? "Ocultar subcategorias" : "Mostrar subcategorias"}
          className="flex size-6 shrink-0 items-center justify-center rounded text-slate transition-colors hover:bg-surface-2 hover:text-snow"
        >
          <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} aria-hidden />
        </button>
        {header}
      </div>
      <ul id={id} hidden={!open} className="mb-1 ml-3 border-l border-line/60 pl-3">
        {children}
      </ul>
    </li>
  );
}
