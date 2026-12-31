"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { NexFinLogo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./nav";

/** Agrupamento visual do menu (a ordem e as rotas continuam as de NAV_ITEMS). */
const NAV_GROUPS: { label: string | null; slugs: string[] }[] = [
  { label: null, slugs: ["dashboard"] },
  { label: "Dinheiro", slugs: ["transacoes", "receitas", "despesas", "contas", "cartoes", "transferencias"] },
  { label: "Planejar", slugs: ["categorias", "planejamento"] },
  { label: "Patrimônio", slugs: ["investimentos", "patrimonio", "relatorios"] },
  { label: null, slugs: ["configuracoes"] },
];

export function Sidebar({
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  // Grupos recolhidos pelo usuário (lembrados neste computador). Ao navegar para uma página de um grupo recolhido, ele abre.
  const [closed, setClosed] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("nx_nav_closed") ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lê a preferência salva só no cliente
      if (Array.isArray(saved)) setClosed(saved.filter((x) => typeof x === "string"));
    } catch { /* sem armazenamento: tudo aberto */ }
  }, []);
  useEffect(() => {
    const g = NAV_GROUPS.find((x) => x.label && x.slugs.some((s) => { const it = NAV_ITEMS.find((n) => n.slug === s); return it && (pathname === it.href || pathname.startsWith(`${it.href}/`)); }));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- abre o grupo da página atual
    if (g?.label) setClosed((prev) => (prev.includes(g.label as string) ? prev.filter((x) => x !== g.label) : prev));
  }, [pathname]);
  function toggleGroup(label: string) {
    setClosed((prev) => {
      const next = prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label];
      try { localStorage.setItem("nx_nav_closed", JSON.stringify(next)); } catch { /* ignora */ }
      return next;
    });
  }
  // No drawer mobile o menu sempre aparece expandido.
  const compact = collapsed;
  const isClosed = (label: string) => closed.includes(label);

  return (
    <aside
      id="sidebar"
      aria-label="Menu principal"
      className={cn(
        "fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-line bg-surface transition-[transform,width] duration-200 ease-out",
        "lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0",
        mobileOpen ? "translate-x-0" : "-translate-x-full",
        compact ? "lg:w-[4.75rem]" : "lg:w-64",
      )}
    >
      <div className={cn("flex h-16 shrink-0 items-center justify-between border-b border-line px-4", compact && "lg:justify-center lg:px-0")}>
        <Link href="/dashboard" aria-label="NexFin — ir para o Dashboard" className="outline-offset-4">
          {/* Logotipo completo e símbolo ficam empilhados e trocam por opacidade: sem pulo de layout. */}
          <span className={cn("relative block h-10 w-40 transition-[width] duration-200 ease-out", compact && "lg:w-9")}>
            <span className={cn("absolute inset-y-0 left-0 flex items-center transition-opacity duration-200", compact && "lg:pointer-events-none lg:opacity-0")}>
              <NexFinLogo variant="auto" width={156} priority />
            </span>
            <span aria-hidden className={cn("absolute inset-y-0 left-0 hidden w-9 items-center justify-center opacity-0 transition-opacity duration-200 lg:flex", compact && "lg:opacity-100")}>
              <NexFinLogo variant="icon" width={32} decorative priority />
            </span>
          </span>
        </Link>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="flex size-9 items-center justify-center rounded-control text-slate hover:bg-surface-2 hover:text-snow lg:hidden"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group, gi) => (
          <div key={gi} className={cn(gi > 0 && "mt-5", gi === NAV_GROUPS.length - 1 && "mt-5 border-t border-line/60 pt-4")}>
            {group.label ? (
              <button
                type="button"
                onClick={() => toggleGroup(group.label as string)}
                aria-expanded={!isClosed(group.label)}
                aria-controls={`nav-group-${gi}`}
                className={cn("mb-1 flex w-full items-center justify-between rounded-control px-3 py-1.5 text-[0.6875rem] font-medium uppercase tracking-wider text-slate/80 transition-colors hover:bg-surface-2/70 hover:text-snow", compact && "lg:sr-only")}
              >
                <span>{group.label}</span>
                <ChevronDown className={cn("size-4 transition-transform duration-200", isClosed(group.label) && "-rotate-90")} aria-hidden />
              </button>
            ) : null}
            {group.label && compact ? <div aria-hidden className="mx-3 mb-2 hidden border-t border-line/60 lg:block" /> : null}
            <div id={`nav-group-${gi}`} className={cn("grid transition-[grid-template-rows] duration-200 ease-out", group.label && isClosed(group.label) && !compact ? "grid-rows-[0fr]" : "grid-rows-[1fr]")}>
            <ul inert={group.label !== null && isClosed(group.label) && !compact} className={cn("min-h-0 space-y-0.5 overflow-hidden transition-[visibility] duration-0", group.label !== null && isClosed(group.label) && !compact ? "invisible delay-200" : "visible delay-0")}>
              {group.slugs.map((slug) => {
                const item = NAV_ITEMS.find((n) => n.slug === slug);
                if (!item) return null;
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <li key={item.slug}>
                    <Link
                      href={item.href}
                      title={compact ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      onClick={onCloseMobile}
                      className={cn(
                        "group relative flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors",
                        compact && "lg:justify-center lg:px-0",
                        active ? "bg-surface-2 text-snow" : "text-slate hover:bg-surface-2/70 hover:text-snow",
                      )}
                    >
                      {active ? <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-brand-gradient" /> : null}
                      <Icon className={cn("size-[1.125rem] shrink-0", active && "text-cyan")} strokeWidth={1.75} aria-hidden />
                      <span className={cn("truncate", compact && "lg:sr-only")}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            </div>
          </div>
        ))}
      </nav>

      <div className="hidden border-t border-line p-3 lg:block">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          aria-expanded={!collapsed}
          aria-controls="sidebar"
          className={cn(
            "flex h-10 w-full items-center gap-3 rounded-control px-3 text-sm text-slate transition-colors hover:bg-surface-2 hover:text-snow",
            collapsed && "justify-center px-0",
          )}
        >
          {collapsed ? <PanelLeftOpen className="size-[1.125rem]" aria-hidden /> : <PanelLeftClose className="size-[1.125rem]" aria-hidden />}
          <span className={cn(collapsed && "sr-only")}>Recolher menu</span>
        </button>
      </div>
    </aside>
  );
}
