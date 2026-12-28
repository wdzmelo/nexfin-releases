import "server-only";
import { getDb } from "@/server/db";
import { listAccounts, ACCOUNT_TYPE_LABELS } from "@/server/finance/accounts";
import { listCategories } from "@/server/finance/categories";
import { listCards } from "@/server/finance/cards";
import type { Option } from "@/components/form/form-dialog";

export type Lookups = Awaited<ReturnType<typeof loadLookups>>;

/** Listas usadas nos formulários (sempre do banco local; nada fixo). */
export async function loadLookups(ws: string) {
  const db = await getDb();
  const [accounts, categories, cards] = await Promise.all([
    listAccounts(db, ws, "consolidated"),
    listCategories(db, ws),
    listCards(db, ws, "consolidated"),
  ]);
  const accountOptions: Option[] = accounts.map((a) => ({ value: a.id, label: `${a.name}`  }));
  const accountOptionsAny: Option[] = accounts.map((a) => ({ value: a.id, label: `${a.name} · ${ACCOUNT_TYPE_LABELS[a.type]}` }));
  const cardOptions: Option[] = cards.map((c) => ({ value: c.id, label: `${c.name}` }));
  const categoryOptions = (kind: "income" | "expense" | "any"): Option[] =>
    categories
      .filter((c) => kind === "any" || c.kind === kind)
      .map((c) => ({ value: c.id, label: c.parentName ? `${c.parentName} › ${c.name}` : c.name, ...(kind === "any" ? { only: { field: "kind", in: [c.kind] } } : {}) }));
  const parentCategoryOptions: Option[] = categories.filter((c) => !c.parentId).map((c) => ({ value: c.id, label: `${c.name} (${c.kind === "income" ? "receita" : "despesa"})`, only: { field: "kind", in: [c.kind] } }));
  return { accounts, categories, cards, accountOptions, accountOptionsAny, cardOptions, categoryOptions, parentCategoryOptions };
}

