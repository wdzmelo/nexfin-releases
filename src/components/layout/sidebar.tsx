"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { NexFinLogo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./nav";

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
  // No drawer mobile o menu sempre aparece expandido.
  const compact = collapsed;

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
        <ul className="space-y-1">
          {NAV_ITEMS.map((item, index) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            const isLast = index === NAV_ITEMS.length - 1;
            return (
              <li key={item.slug} className={cn(isLast && "mt-3 border-t border-line pt-3")}>
                <Link
                  href={item.href}
                  title={compact ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  onClick={onCloseMobile}
                  className={cn(
                    "group relative flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors",
                    compact && "lg:justify-center lg:px-0",
                    active ? "bg-surface-2 text-snow" : "text-slate hover:bg-surface-2 hover:text-snow",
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
