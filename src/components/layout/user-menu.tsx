"use client";

import Link from "next/link";
import { useTransition } from "react";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Lock, Settings } from "lucide-react";
import { lockApp } from "@/features/auth/actions";

export function UserMenu({ name }: { name: string | null }) {
  const display = name ?? "NexFin";
  const initial = (display.trim()[0] ?? "?").toUpperCase();
  const [, startTransition] = useTransition();

  return (
    <Dropdown.Root>
      <Dropdown.Trigger
        aria-label="Menu do usuário"
        className="flex size-9 items-center justify-center rounded-full bg-brand-gradient text-sm font-semibold text-on-brand transition-[filter] hover:brightness-110"
      >
        {initial}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          align="end"
          sideOffset={8}
          className="z-50 w-64 animate-fade-in rounded-card border border-line bg-surface p-1.5 text-sm"
        >
          <div className="border-b border-line px-3 py-2.5">
            <p className="truncate font-medium text-snow">{display}</p>
            <p className="truncate text-xs text-slate">Dados guardados neste computador</p>
          </div>
          <Dropdown.Item asChild>
            <Link
              href="/configuracoes"
              className="mt-1.5 flex cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-slate outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-snow"
            >
              <Settings className="size-4" aria-hidden /> Configurações
            </Link>
          </Dropdown.Item>
          {/* Chamada direta: um <form> dentro do menu seria desmontado antes do envio. */}
          <Dropdown.Item
            onSelect={() => startTransition(() => lockApp())}
            className="flex cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-slate outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-danger"
          >
            <Lock className="size-4" aria-hidden /> Bloquear
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
