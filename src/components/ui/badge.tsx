import { cn } from "@/lib/utils";

const tones = {
  neutral: "border-line text-slate",
  success: "border-success text-success",
  danger: "border-danger text-danger",
  info: "border-cyan text-cyan",
  warning: "border-warning text-warning",
} as const;

export function Badge({ tone = "neutral", className, children }: { tone?: keyof typeof tones; className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border bg-midnight px-2.5 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}
