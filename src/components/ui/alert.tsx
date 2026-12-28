import * as React from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";

const styles = {
  error: { box: "border-danger text-danger", Icon: AlertCircle },
  success: { box: "border-success text-success", Icon: CheckCircle2 },
  info: { box: "border-cyan text-cyan", Icon: Info },
} as const;

export function Alert({
  tone = "info",
  className,
  children,
}: {
  tone?: keyof typeof styles;
  className?: string;
  children: React.ReactNode;
}) {
  const { box, Icon } = styles[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-control border bg-midnight px-3.5 py-3 text-sm", box, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="text-snow">{children}</div>
    </div>
  );
}
