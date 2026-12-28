"use client";

import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { THEME_COOKIE, type Theme } from "@/lib/preferences";

/** Alterna claro/escuro: grava o cookie (lido no servidor) e troca o atributo no <html> na hora. */
export function ThemeToggle({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const next: Theme = theme === "dark" ? "light" : "dark";
  function toggle() {
    document.documentElement.dataset.theme = next;
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    setTheme(next);
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={next === "light" ? "Mudar para o tema claro" : "Mudar para o tema escuro"}
      title={next === "light" ? "Tema claro" : "Tema escuro"}
      className="flex size-9 items-center justify-center rounded-control text-slate transition-colors hover:bg-surface-2 hover:text-snow"
    >
      {theme === "dark" ? <Sun className="size-[1.125rem]" strokeWidth={1.75} aria-hidden /> : <Moon className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />}
    </button>
  );
}
