"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { SIDEBAR_COOKIE, type Theme } from "@/lib/preferences";
import { NexFinLogo } from "@/components/brand/logo";
import { ThemeToggle } from "./theme-toggle";
import { Sidebar } from "./sidebar";
import { UserMenu } from "./user-menu";

export function AppShell({
  children,
  initialCollapsed,
  user,
  theme,
}: {
  children: React.ReactNode;
  initialCollapsed: boolean;
  user: { name: string | null };
  theme: Theme;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const pathname = usePathname();
  // O drawer guarda a rota em que foi aberto: ao navegar, a rota muda e ele fecha sozinho.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const mobileOpen = openedAt === pathname;
  const setMobileOpen = (open: boolean) => setOpenedAt(open ? pathname : null);

  // Esc fecha o drawer; rolagem do fundo travada enquanto aberto.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenedAt(null);
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      document.cookie = `${SIDEBAR_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }

  return (
    <div className="flex min-h-dvh">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      {mobileOpen ? (
        <div
          aria-hidden
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-30 animate-fade-in bg-midnight/80 lg:hidden"
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-midnight px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menu"
            aria-expanded={mobileOpen}
            aria-controls="sidebar"
            className="flex size-9 items-center justify-center rounded-control text-slate hover:bg-surface-2 hover:text-snow lg:hidden"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          {/* Celular/tablet: o menu fica oculto, então a marca aparece no cabeçalho. */}
          <NexFinLogo variant="auto" width={112} className="lg:hidden" priority />
          <div className="ml-auto flex items-center gap-1.5">
            <ThemeToggle initial={theme} />
            <UserMenu name={user.name} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
