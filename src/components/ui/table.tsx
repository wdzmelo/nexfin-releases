import * as React from "react";
import { cn } from "@/lib/utils";

export function TableWrap({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("overflow-x-auto", className)}>{children}</div>;
}
export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn("w-full min-w-[640px] border-collapse text-sm [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-surface-2/40", className)} {...props} />;
}
export function Th({ className, align, ...props }: React.ThHTMLAttributes<HTMLTableCellElement> & { align?: "right" }) {
  return <th className={cn("whitespace-nowrap border-b border-line/60 px-4 py-3 text-left text-[0.6875rem] font-medium uppercase tracking-wider text-slate", align === "right" && "text-right", className)} {...props} />;
}
export function Td({ className, align, ...props }: React.TdHTMLAttributes<HTMLTableCellElement> & { align?: "right" }) {
  return <td className={cn("border-b border-line/40 px-4 py-3.5 align-middle text-snow", align === "right" && "text-right tabular-nums", className)} {...props} />;
}
