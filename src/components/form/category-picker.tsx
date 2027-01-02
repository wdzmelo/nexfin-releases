"use client";

import { useMemo } from "react";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type CategoryLite = { id: string; name: string; kind: "income" | "expense"; parentId: string | null };

/**
 * Escolha em dois passos: primeiro a categoria, depois a subcategoria (opcional).
 * O valor guardado é um só: o id da subcategoria, se houver, ou o da própria categoria.
 */
export function CategoryPicker({
  idPrefix,
  categories,
  kind,
  value,
  onChange,
}: {
  idPrefix: string;
  categories: CategoryLite[];
  kind: "income" | "expense";
  value: string;
  onChange: (id: string) => void;
}) {
  const { roots, childrenOf, byId } = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const roots = categories.filter((c) => c.kind === kind && !c.parentId);
    const childrenOf = new Map<string, CategoryLite[]>();
    for (const c of categories) if (c.parentId) childrenOf.set(c.parentId, [...(childrenOf.get(c.parentId) ?? []), c]);
    return { roots, childrenOf, byId };
  }, [categories, kind]);

  const selected = byId.get(value);
  const rootId = selected ? (selected.parentId ?? selected.id) : "";
  const subId = selected?.parentId ? selected.id : "";
  const subs = rootId ? (childrenOf.get(rootId) ?? []) : [];
  const catId = `${idPrefix}-categoryId`;
  const subIdAttr = `${idPrefix}-subcategoryId`;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={catId} className="block">Categoria</Label>
        <Select id={catId} value={rootId} onChange={(e) => onChange(e.target.value)} className={cn(rootId === "" && "text-slate")}>
          <option value="">Selecione a categoria</option>
          {roots.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={subIdAttr} className="block">
          Subcategoria <span className="font-normal text-slate">(opcional)</span>
        </Label>
        <Select
          id={subIdAttr}
          value={subId}
          onChange={(e) => onChange(e.target.value || rootId)}
          disabled={subs.length === 0}
          className={cn(subId === "" && "text-slate")}
        >
          <option value="">
            {!rootId ? "Escolha a categoria antes" : subs.length === 0 ? "Esta categoria não tem subcategorias" : "Selecione a subcategoria"}
          </option>
          {subs.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
      </div>
    </div>
  );
}
