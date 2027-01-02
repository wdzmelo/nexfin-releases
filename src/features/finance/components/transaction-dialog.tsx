"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { CreditCard, Landmark, Pencil, Plus, StickyNote, TrendingDown, TrendingUp, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, Textarea } from "@/components/ui/select";
import { CategoryPicker, type CategoryLite } from "@/components/form/category-picker";
import type { ActionResult } from "@/features/auth/schemas";
import { todayISO } from "@/lib/dates";
import { formatBRL, parseMoneyBR, splitInstallments } from "@/lib/money";
import { cn } from "@/lib/utils";

type Opt = { value: string; label: string };
type Kind = "income" | "expense";
type Repeat = "none" | "installments" | "recurring";

export type TxInitial = {
  kind: Kind;
  description: string;
  amount: string;
  categoryId: string;
  accountId: string;
  competenceDate: string;
  dueDate: string;
  notes: string;
  paid: boolean;
  isCard: boolean;
};

type S = {
  kind: Kind;
  amount: string;
  description: string;
  categoryId: string;
  competenceDate: string;
  dueDate: string;
  method: "account" | "card";
  accountId: string;
  cardId: string;
  repeat: Repeat;
  installments: string;
  months: string;
  paid: boolean;
  notes: string;
  showNotes: boolean;
};

const TONE = {
  expense: { bubble: "bg-danger/15 text-danger", Icon: TrendingDown },
  income: { bubble: "bg-success/15 text-success", Icon: TrendingUp },
} as const;

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: ReactNode; tone?: "danger" | "success" }[];
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-1 rounded-xl border border-line bg-midnight p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/40",
              on ? (o.tone === "danger" ? "bg-danger/15 text-danger" : o.tone === "success" ? "bg-success/15 text-success" : "bg-electric/20 text-snow") : "text-slate hover:text-snow",
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Box({ id, label, error, hint, children }: { id: string; label: ReactNode; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="block">{label}</Label>
      {children}
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-slate">{hint}</p> : null}
    </div>
  );
}

function Switch({ checked, onChange, title, subtitle }: { checked: boolean; onChange: (v: boolean) => void; title: string; subtitle: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-line bg-midnight px-4 py-3 text-left transition-colors hover:border-slate/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/40"
    >
      <span>
        <span className="block text-sm font-medium text-snow">{title}</span>
        <span className="block text-xs text-slate">{subtitle}</span>
      </span>
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-electric" : "bg-line")} aria-hidden>
        <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", checked ? "left-[1.375rem]" : "left-0.5")} />
      </span>
    </button>
  );
}

/**
 * Formulário de receita/despesa.
 * - new: novo lançamento (tipo fixo em Receitas/Despesas; escolhível em Transações)
 * - edit: edição de um lançamento existente
 * - card: compra direto em um cartão (tela do cartão)
 */
export function TransactionDialog({
  mode,
  kind: fixedKind,
  title,
  description,
  triggerLabel,
  triggerIcon = "plus",
  triggerVariant = "primary",
  iconOnly = false,
  submitLabel = "Lançar",
  categories,
  accounts,
  cards,
  cardName,
  initial,
  action,
}: {
  mode: "new" | "edit" | "card";
  kind?: Kind;
  title: string;
  description?: string;
  triggerLabel: string;
  triggerIcon?: "plus" | "pencil";
  triggerVariant?: "primary" | "secondary" | "ghost";
  iconOnly?: boolean;
  submitLabel?: string;
  categories: CategoryLite[];
  accounts: Opt[];
  cards: Opt[];
  cardName?: string;
  initial?: TxInitial;
  action: (values: Record<string, string>) => Promise<ActionResult>;
}) {
  const uid = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const idemKey = useRef("");
  const dueTouched = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const build = (): S => {
    const today = todayISO();
    if (initial) {
      return {
        kind: initial.kind, amount: initial.amount, description: initial.description, categoryId: initial.categoryId,
        competenceDate: initial.competenceDate, dueDate: initial.dueDate, method: "account", accountId: initial.accountId, cardId: "",
        repeat: "none", installments: "2", months: "12", paid: initial.paid, notes: initial.notes, showNotes: initial.notes !== "",
      };
    }
    return {
      kind: mode === "card" ? "expense" : (fixedKind ?? "expense"), amount: "", description: "", categoryId: "",
      competenceDate: today, dueDate: today, method: "account", accountId: "", cardId: "",
      repeat: "none", installments: mode === "card" ? "1" : "2", months: "12", paid: false, notes: "", showNotes: false,
    };
  };
  const [s, setS] = useState<S>(build);
  const patch = (p: Partial<S>) => setS((prev) => ({ ...prev, ...p }));

  function onOpenChange(next: boolean) {
    if (next) {
      setS(build());
      setError(undefined);
      setErrors({});
      dueTouched.current = false;
      idemKey.current = crypto.randomUUID();
    }
    setOpen(next);
  }

  const isEdit = mode === "edit";
  const isCardMode = mode === "card";
  const editingCard = isEdit && initial?.isCard;
  const viaCard = mode === "new" && s.method === "card";
  const kindTone = TONE[s.kind];
  const canPaid = mode === "new" ? !viaCard && s.repeat === "none" : isEdit ? !editingCard : false;
  const totalCents = parseMoneyBR(s.amount);
  const nParcelas = Number(s.installments);

  let preview: string | null = null;
  if ((s.repeat === "installments" || isCardMode) && totalCents && totalCents > 0 && Number.isInteger(nParcelas) && nParcelas >= 2 && nParcelas <= 480) {
    const parts = splitInstallments(totalCents, nParcelas);
    preview = parts[0] === parts[nParcelas - 1] ? `${nParcelas}× de ${formatBRL(parts[0])}` : `1ª de ${formatBRL(parts[0])} + ${nParcelas - 1}× de ${formatBRL(parts[1])}`;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    const errs: Record<string, string> = {};
    if (totalCents === null || totalCents <= 0) errs.amount = "Informe um valor maior que zero.";
    if (!s.description.trim()) errs.description = "Informe a descrição.";
    if (!s.competenceDate) errs.competenceDate = "Informe a data.";
    if (!isCardMode && !viaCard && !s.dueDate) errs.dueDate = "Informe o vencimento.";
    if ((mode === "new" && s.method === "account") || (isEdit && !editingCard)) {
      if (!s.accountId) errs.accountId = "Selecione a conta.";
    }
    if (mode === "new" && s.method === "card" && !s.cardId) errs.cardId = "Selecione o cartão.";
    if ((mode === "new" && s.repeat === "installments") || isCardMode) {
      if (!Number.isInteger(nParcelas) || nParcelas < (isCardMode ? 1 : 2) || nParcelas > 480) errs.installments = isCardMode ? "Informe de 1 a 480 parcelas." : "Informe de 2 a 480 parcelas.";
    }
    if (mode === "new" && s.repeat === "recurring") {
      const m = Number(s.months);
      if (!Number.isInteger(m) || m < 2 || m > 120) errs.months = "Informe de 2 a 120 meses.";
    }
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }

    const out: Record<string, string> = {
      _key: idemKey.current,
      description: s.description,
      amount: s.amount,
      categoryId: s.categoryId,
      competenceDate: s.competenceDate,
      dueDate: s.dueDate,
      notes: s.notes,
    };
    if (mode === "new") {
      out.kind = s.kind;
      if (s.method === "card") out.cardId = s.cardId;
      else out.accountId = s.accountId;
      out.repeat = s.repeat;
      if (s.repeat === "installments") out.installments = s.installments;
      if (s.repeat === "recurring") out.months = s.months;
      if (canPaid) out.paid = s.paid ? "1" : "";
    } else if (isCardMode) {
      out.installments = s.installments;
    } else {
      if (!editingCard) {
        out.accountId = s.accountId;
        out.paid = s.paid ? "1" : "";
      }
    }
    start(async () => {
      const r = await action(out);
      if (r.ok) {
        setOpen(false);
        router.refresh();
      } else setError(r.error);
    });
  }

  const I = triggerIcon === "pencil" ? Pencil : Plus;
  const invalid = (k: string) => (errors[k] ? true : undefined);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button variant={triggerVariant} size={iconOnly ? "icon" : "md"} className={iconOnly ? "size-8" : undefined} aria-label={iconOnly ? triggerLabel : undefined} title={iconOnly ? triggerLabel : undefined}>
          <I aria-hidden />
          {iconOnly ? null : triggerLabel}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-midnight/80 backdrop-blur-sm" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            amountRef.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-[34rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl focus:outline-none"
        >
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-start justify-between gap-4 px-6 pb-4 pt-5">
              <div className="flex items-center gap-3">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", kindTone.bubble)} aria-hidden>
                  <kindTone.Icon className="size-5" />
                </span>
                <div>
                  <Dialog.Title className="text-lg font-semibold leading-tight text-snow">{title}</Dialog.Title>
                  {description ? (
                    <Dialog.Description className="mt-0.5 text-sm text-slate">{description}</Dialog.Description>
                  ) : (
                    <Dialog.Description className="sr-only">{title}</Dialog.Description>
                  )}
                </div>
              </div>
              <Dialog.Close className="rounded-control p-1.5 text-slate transition-colors hover:bg-surface-2 hover:text-snow" aria-label="Fechar">
                <X className="size-5" />
              </Dialog.Close>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-5">
              {error ? <Alert tone="error">{error}</Alert> : null}

              {mode === "new" && !fixedKind ? (
                <Segmented<Kind>
                  label="Tipo de lançamento"
                  value={s.kind}
                  onChange={(k) => patch({ kind: k, categoryId: "", method: k === "income" ? "account" : s.method, paid: false })}
                  options={[
                    { value: "expense", label: "Despesa", tone: "danger", icon: <TrendingDown className="size-4" aria-hidden /> },
                    { value: "income", label: "Receita", tone: "success", icon: <TrendingUp className="size-4" aria-hidden /> },
                  ]}
                />
              ) : null}

              <div>
                <Label htmlFor={`${uid}-amount`} className="block">{(mode === "new" && s.repeat === "installments") || isCardMode ? "Valor total" : "Valor"}</Label>
                <div
                  className={cn(
                    "mt-1.5 flex items-baseline gap-2 rounded-xl border bg-midnight px-4 py-3 transition-colors focus-within:border-cyan focus-within:ring-2 focus-within:ring-cyan/30",
                    errors.amount ? "border-danger" : "border-line",
                  )}
                >
                  <span className="text-lg font-medium text-slate">R$</span>
                  <input
                    ref={amountRef}
                    id={`${uid}-amount`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0,00"
                    value={s.amount}
                    aria-invalid={invalid("amount")}
                    onChange={(e) => patch({ amount: e.target.value.replace(/[^\d.,]/g, "") })}
                    className="w-full bg-transparent text-3xl font-semibold tabular-nums text-snow outline-none focus-visible:!outline-none placeholder:text-slate/40"
                  />
                </div>
                {errors.amount ? <p role="alert" className="mt-1.5 text-xs text-danger">{errors.amount}</p> : null}
              </div>

              <Box id={`${uid}-description`} label="Descrição" error={errors.description}>
                <Input id={`${uid}-description`} value={s.description} onChange={(e) => patch({ description: e.target.value })} placeholder="Ex.: Supermercado" autoComplete="off" aria-invalid={invalid("description")} />
              </Box>

              <CategoryPicker idPrefix={uid} categories={categories} kind={s.kind} value={s.categoryId} onChange={(id) => patch({ categoryId: id })} />

              <div className="grid gap-3 sm:grid-cols-2">
                <Box id={`${uid}-competenceDate`} label={isCardMode ? "Data da compra" : "Data"} error={errors.competenceDate}>
                  <Input
                    id={`${uid}-competenceDate`}
                    type="date"
                    required
                    value={s.competenceDate}
                    onChange={(e) => patch({ competenceDate: e.target.value, ...(dueTouched.current || isEdit ? {} : { dueDate: e.target.value }) })}
                  />
                </Box>
                {isCardMode || viaCard ? (
                  <div className="space-y-1.5">
                    <Label className="block">Vencimento</Label>
                    <p className="flex h-10 items-center rounded-control border border-dashed border-line px-3 text-sm text-slate">Segue a fatura do cartão</p>
                  </div>
                ) : (
                  <Box id={`${uid}-dueDate`} label={editingCard ? "Vencimento da fatura" : "Vencimento"} error={errors.dueDate}>
                    <Input
                      id={`${uid}-dueDate`}
                      type="date"
                      required
                      value={s.dueDate}
                      onChange={(e) => {
                        dueTouched.current = true;
                        patch({ dueDate: e.target.value });
                      }}
                    />
                  </Box>
                )}
              </div>

              {isCardMode ? (
                <div className="flex items-center gap-3 rounded-xl border border-line bg-midnight px-4 py-3 text-sm text-slate">
                  <CreditCard className="size-5 shrink-0 text-cyan" aria-hidden />
                  <span>
                    Compra no cartão <strong className="text-snow">{cardName}</strong>. Entra na fatura conforme o dia de fechamento.
                  </span>
                </div>
              ) : null}

              {mode === "new" || (isEdit && !editingCard) ? (
                <div className="space-y-3">
                  {mode === "new" && s.kind === "expense" && cards.length > 0 ? (
                    <div className="space-y-1.5">
                      <Label className="block">Forma de pagamento</Label>
                      <Segmented<"account" | "card">
                        label="Forma de pagamento"
                        value={s.method}
                        onChange={(m) => patch({ method: m, paid: false })}
                        options={[
                          { value: "account", label: "Conta", icon: <Landmark className="size-4" aria-hidden /> },
                          { value: "card", label: "Cartão de crédito", icon: <CreditCard className="size-4" aria-hidden /> },
                        ]}
                      />
                    </div>
                  ) : null}
                  {viaCard ? (
                    <Box id={`${uid}-cardId`} label="Cartão" error={errors.cardId} hint="A compra entra na fatura e é paga junto com ela.">
                      <Select id={`${uid}-cardId`} value={s.cardId} onChange={(e) => patch({ cardId: e.target.value })} aria-invalid={invalid("cardId")} className={cn(s.cardId === "" && "text-slate")}>
                        <option value="">Selecione o cartão</option>
                        {cards.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </Select>
                    </Box>
                  ) : (
                    <Box id={`${uid}-accountId`} label="Conta" error={errors.accountId} hint={accounts.length === 0 ? "Nenhuma conta cadastrada. Cadastre uma em Contas bancárias." : undefined}>
                      <Select id={`${uid}-accountId`} value={s.accountId} onChange={(e) => patch({ accountId: e.target.value })} aria-invalid={invalid("accountId")} className={cn(s.accountId === "" && "text-slate")}>
                        <option value="">Selecione a conta</option>
                        {accounts.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </Select>
                    </Box>
                  )}
                </div>
              ) : null}

              {mode === "new" ? (
                <div className="space-y-2">
                  <Label className="block">Repetição</Label>
                  <Segmented<Repeat>
                    label="Repetição"
                    value={s.repeat}
                    onChange={(r) => patch({ repeat: r, paid: false })}
                    options={[
                      { value: "none", label: "Não repete" },
                      { value: "installments", label: "Parcelado" },
                      { value: "recurring", label: "Todo mês" },
                    ]}
                  />
                  {s.repeat === "installments" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <Input id={`${uid}-installments`} type="number" min={2} max={480} value={s.installments} onChange={(e) => patch({ installments: e.target.value })} aria-label="Número de parcelas" aria-invalid={invalid("installments")} className="w-24" />
                      <span className="text-sm text-slate">{errors.installments ?? preview ?? "parcelas. O valor acima é o total, dividido entre elas."}</span>
                    </div>
                  ) : null}
                  {s.repeat === "recurring" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <Input id={`${uid}-months`} type="number" min={2} max={120} value={s.months} onChange={(e) => patch({ months: e.target.value })} aria-label="Por quantos meses" aria-invalid={invalid("months")} className="w-24" />
                      <span className="text-sm text-slate">{errors.months ?? "meses. O primeiro é o da data informada."}</span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {isCardMode ? (
                <Box id={`${uid}-installments`} label="Parcelas" error={errors.installments} hint={preview ?? "1 = à vista"}>
                  <Input id={`${uid}-installments`} type="number" min={1} max={480} value={s.installments} onChange={(e) => patch({ installments: e.target.value })} aria-invalid={invalid("installments")} className="w-28" />
                </Box>
              ) : null}

              {canPaid ? (
                <Switch
                  checked={s.paid}
                  onChange={(v) => patch({ paid: v })}
                  title={s.kind === "income" ? "Já foi recebido" : "Já foi pago"}
                  subtitle={s.kind === "income" ? "Soma ao saldo da conta agora" : "Desconta do saldo da conta agora"}
                />
              ) : null}

              {s.showNotes ? (
                <Box id={`${uid}-notes`} label="Observações">
                  <Textarea id={`${uid}-notes`} value={s.notes} onChange={(e) => patch({ notes: e.target.value })} />
                </Box>
              ) : (
                <button type="button" onClick={() => patch({ showNotes: true })} className="inline-flex items-center gap-2 text-sm text-slate transition-colors hover:text-snow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/40">
                  <StickyNote className="size-4" aria-hidden /> Adicionar observação
                </button>
              )}
            </div>

            <div className="flex justify-end gap-3 border-t border-line bg-surface px-6 py-4">
              <Dialog.Close asChild>
                <Button type="button" variant="ghost">Cancelar</Button>
              </Dialog.Close>
              <Button type="submit" loading={pending} className="min-w-28">{submitLabel}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
