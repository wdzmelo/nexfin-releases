"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ICONS } from "./form-dialog";
import type { ActionResult } from "@/features/auth/schemas";

/** Botão que pede confirmação antes de executar uma ação (excluir, cancelar, estornar...). */
export function ConfirmAction({
  label,
  title,
  description,
  action,
  icon,
  variant = "ghost",
  danger = false,
  confirmLabel,
  iconOnly = true,
}: {
  label: string;
  title: string;
  description: string;
  action: () => Promise<ActionResult>;
  icon?: keyof typeof ICONS;
  variant?: "ghost" | "secondary" | "danger";
  danger?: boolean;
  confirmLabel?: string;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const router = useRouter();
  const Icon = icon ? ICONS[icon] : undefined;

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); setError(undefined); }}>
      <Dialog.Trigger asChild>
        <Button variant={variant} size={iconOnly && Icon ? "icon" : "sm"} className={iconOnly && Icon ? "size-8" : undefined} aria-label={label} title={label}>
          {Icon ? <Icon aria-hidden /> : null}
          {iconOnly && Icon ? null : label}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-midnight/80" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card border border-line bg-surface p-5 shadow-2xl focus:outline-none">
          <Dialog.Title className="font-display text-lg font-semibold tracking-wide text-snow">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-relaxed text-slate">{description}</Dialog.Description>
          {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}
          <div className="mt-5 flex justify-end gap-3">
            <Dialog.Close asChild>
              <Button variant="ghost">Voltar</Button>
            </Dialog.Close>
            <Button
              variant={danger ? "danger" : "primary"}
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await action();
                  if (r.ok) {
                    setOpen(false);
                    router.refresh();
                  } else setError(r.error);
                })
              }
            >
              {confirmLabel ?? "Confirmar"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
