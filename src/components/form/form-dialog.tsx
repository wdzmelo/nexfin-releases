"use client";

import { useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Copy, Pencil, Plus, X, Wallet, Undo2, Ban, Trash2, Check, Archive, RotateCcw, type LucideIcon } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import type { ActionResult } from "@/features/auth/schemas";

export const ICONS: Record<string, LucideIcon> = { plus: Plus, pencil: Pencil, copy: Copy, wallet: Wallet, undo: Undo2, ban: Ban, trash: Trash2, check: Check, archive: Archive, restore: RotateCcw };

type Cond = { field: string; in?: string[]; empty?: boolean; notEmpty?: boolean };
export type Option = { value: string; label: string; /** filtra opções pelo valor de outro campo */ only?: { field: string; in: string[] } };
export type FieldDef = {
  name: string;
  label: string;
  type: "text" | "money" | "date" | "textarea" | "number" | "select" | "checkbox";
  options?: Option[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
  defaultValue?: string;
  showIf?: Cond[];
  /** ocupa meia largura em telas largas */
  half?: boolean;
};

function visible(def: FieldDef, values: Record<string, string>): boolean {
  return (def.showIf ?? []).every((c) => {
    const v = values[c.field] ?? "";
    if (c.in) return c.in.includes(v);
    if (c.empty) return v === "";
    if (c.notEmpty) return v !== "";
    return true;
  });
}

export function FormDialog({
  title,
  description,
  fields,
  action,
  triggerLabel,
  triggerIcon,
  triggerVariant = "primary",
  triggerSize = "md",
  submitLabel = "Salvar",
  iconOnly = false,
  keepOpenWithResult = false,
}: {
  title: string;
  description?: string;
  fields: FieldDef[];
  action: (values: Record<string, string>) => Promise<ActionResult>;
  triggerLabel: string;
  triggerIcon?: keyof typeof ICONS;
  triggerVariant?: "primary" | "secondary" | "ghost" | "gradient" | "danger";
  triggerSize?: "sm" | "md" | "lg" | "icon";
  submitLabel?: string;
  iconOnly?: boolean;
  /** Mostra a mensagem retornada pela ação dentro do diálogo, sem fechar (ex.: conferência de saldo). */
  keepOpenWithResult?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const [pending, start] = useTransition();
  const router = useRouter();
  const formId = useId();
  const initial = useMemo(
    () => Object.fromEntries(fields.map((f) => [f.name, f.defaultValue ?? (f.type === "select" && f.required ? f.options?.find((o) => !o.only)?.value ?? "" : "")])),
    [fields],
  );
  const [values, setValues] = useState<Record<string, string>>(initial);
  const key = useRef("");
  const Icon = triggerIcon ? ICONS[triggerIcon] : undefined;

  function onOpenChange(next: boolean) {
    if (next) {
      setValues(initial);
      setError(undefined);
      setInfo(undefined);
      key.current = crypto.randomUUID();
    }
    setOpen(next);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setInfo(undefined);
    const clean: Record<string, string> = { _key: key.current };
    for (const f of fields) if (visible(f, values)) clean[f.name] = values[f.name] ?? "";
    start(async () => {
      const result = await action(clean);
      if (result.ok && keepOpenWithResult) setInfo(result.message ?? "Concluído.");
      else if (result.ok) {
        setOpen(false);
        router.refresh();
      } else setError(result.error);
    });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button variant={triggerVariant} size={iconOnly ? "icon" : triggerSize} className={iconOnly ? "size-8" : undefined} aria-label={iconOnly ? triggerLabel : undefined} title={iconOnly ? triggerLabel : undefined}>
          {Icon ? <Icon aria-hidden /> : null}
          {iconOnly ? null : triggerLabel}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-midnight/80" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-card border border-line bg-surface shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-line p-5">
            <div>
              <Dialog.Title className="font-display text-lg font-semibold tracking-wide text-snow">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-sm text-slate">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close className="rounded-control p-1 text-slate hover:bg-surface-2 hover:text-snow" aria-label="Fechar">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <form id={formId} onSubmit={submit} className="grid grow gap-4 overflow-y-auto p-5 sm:grid-cols-2">
            {error ? <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div> : null}
            {info ? <div className="sm:col-span-2"><Alert tone="info">{info}</Alert></div> : null}
            {fields.filter((f) => visible(f, values)).map((f) => {
              const id = `${formId}-${f.name}`;
              const set = (v: string) => setValues((p) => ({ ...p, [f.name]: v }));
              const wide = f.half ? "" : "sm:col-span-2";
              if (f.type === "checkbox") {
                return (
                  <label key={f.name} htmlFor={id} className={`flex cursor-pointer items-center gap-2.5 text-sm text-snow ${wide}`}>
                    <input id={id} type="checkbox" checked={values[f.name] === "1"} onChange={(e) => set(e.target.checked ? "1" : "")} className="size-4 accent-[#1769ff]" />
                    {f.label}
                  </label>
                );
              }
              const options = f.options?.filter((o) => !o.only || o.only.in.includes(values[o.only.field] ?? ""));
              return (
                <div key={f.name} className={wide}>
                  <Field id={id} label={f.label + (f.required ? " *" : "")} hint={f.hint}>
                    {f.type === "select" ? (
                      <Select id={id} value={values[f.name] ?? ""} onChange={(e) => set(e.target.value)} required={f.required}>
                        {f.required ? ((values[f.name] ?? "") === "" ? <option value="" disabled>Selecione…</option> : null) : <option value="">—</option>}
                        {options?.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </Select>
                    ) : f.type === "textarea" ? (
                      <Textarea id={id} value={values[f.name] ?? ""} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />
                    ) : (
                      <Input
                        id={id}
                        type={f.type === "date" ? "date" : f.type === "number" ? "number" : "text"}
                        inputMode={f.type === "money" ? "decimal" : undefined}
                        value={values[f.name] ?? ""}
                        onChange={(e) => set(e.target.value)}
                        placeholder={f.placeholder ?? (f.type === "money" ? "0,00" : undefined)}
                        required={f.required}
                        autoComplete="off"
                        min={f.type === "number" ? 1 : undefined}
                      />
                    )}
                  </Field>
                </div>
              );
            })}
          </form>
          <div className="flex justify-end gap-3 border-t border-line p-4">
            <Dialog.Close asChild>
              <Button type="button" variant="ghost">Cancelar</Button>
            </Dialog.Close>
            <Button type="submit" form={formId} loading={pending}>{submitLabel}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
