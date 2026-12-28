/** Preferências leves guardadas em cookie (legíveis no servidor, sem "flash" na tela). */

/** Visão de dados: o app é de orçamento familiar, então sempre mostra tudo (sem ambientes). */
export type FinanceViewContext = "personal" | "business" | "consolidated";

export const SIDEBAR_COOKIE = "nx_sidebar";

export const THEME_COOKIE = "nx_theme";
export type Theme = "dark" | "light";
export const parseTheme = (v: string | undefined): Theme => (v === "light" ? "light" : "dark");
