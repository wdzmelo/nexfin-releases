import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-14 text-center", className)}>
      <div className="mb-4 flex size-12 items-center justify-center rounded-card border border-line bg-midnight text-cyan">
        <Icon className="size-6" strokeWidth={1.5} aria-hidden />
      </div>
      <h2 className="font-display text-base font-semibold tracking-wide text-snow">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-slate">{description}</p>
      {children ? <div className="mt-5">{children}</div> : null}
    </div>
  );
}
