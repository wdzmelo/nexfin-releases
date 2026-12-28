"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export const LAST_PAGE_KEY = "nx_last_page";

/** Guarda a última tela visitada (fora de Configurações) para o relatório de problema dizer onde você estava. */
export function LastPageTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname && !pathname.startsWith("/configuracoes")) {
      try { sessionStorage.setItem(LAST_PAGE_KEY, pathname); } catch {}
    }
  }, [pathname]);
  return null;
}
