export function ProgressBar({ pct, tone }: { pct: number; tone?: string }) {
  const color = tone ?? (pct >= 100 ? "bg-danger" : pct >= 80 ? "bg-amber-400" : "bg-cyan");
  const v = Math.max(0, Math.min(pct, 100));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-line/60" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${color}`} style={{ width: `${v}%` }} />
    </div>
  );
}
