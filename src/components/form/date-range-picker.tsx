"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { rangeLabel } from "@/lib/range-label";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`; // m: 0-11
const toBR = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const isISO = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const todayLocal = () => { const n = new Date(); return iso(n.getFullYear(), n.getMonth(), n.getDate()); };
const shiftDays = (s: string, d: number) => { const t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + d)); return iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()); };

type Preset = { label: string; range: () => [string, string] | null };

function presetsFor(allowAll: boolean): Preset[] {
  const list: Preset[] = [
    { label: "Hoje", range: () => { const t = todayLocal(); return [t, t]; } },
    { label: "Últimos 7 dias", range: () => { const t = todayLocal(); return [shiftDays(t, -6), t]; } },
    { label: "Últimos 30 dias", range: () => { const t = todayLocal(); return [shiftDays(t, -29), t]; } },
    { label: "Este mês", range: () => { const t = todayLocal(), y = +t.slice(0, 4), m = +t.slice(5, 7) - 1; return [iso(y, m, 1), iso(y, m, daysIn(y, m))]; } },
    { label: "Mês passado", range: () => { const t = todayLocal(); let y = +t.slice(0, 4), m = +t.slice(5, 7) - 2; if (m < 0) { m = 11; y -= 1; } return [iso(y, m, 1), iso(y, m, daysIn(y, m))]; } },
    { label: "Próximos 30 dias", range: () => { const t = todayLocal(); return [t, shiftDays(t, 30)]; } },
    { label: "Este ano", range: () => { const y = +todayLocal().slice(0, 4); return [iso(y, 0, 1), iso(y, 11, 31)]; } },
  ];
  if (allowAll) list.push({ label: "Todo o período", range: () => null });
  return list;
}

function MonthGrid({
  year, month, start, end, hover, today, onPick, onHover,
}: {
  year: number; month: number; start: string | null; end: string | null; hover: string | null; today: string;
  onPick: (d: string) => void; onHover: (d: string | null) => void;
}) {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const total = daysIn(year, month);
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  const previewEnd = start && !end && hover && hover >= start ? hover : end;
  return (
    <div className="w-full min-w-[15.5rem]">
      <div className="mb-2 text-center text-sm font-medium capitalize text-snow">{MONTHS[month]} {year}</div>
      <div className="grid grid-cols-7 text-center text-[11px] text-slate">{WEEK.map((w, i) => <span key={i} className="py-1">{w}</span>)}</div>
      <div className="grid grid-cols-7" onMouseLeave={() => onHover(null)}>
        {cells.map((d, i) => {
          if (d === null) return <span key={i} />;
          const day = iso(year, month, d);
          const isStart = day === start, isEnd = day === previewEnd;
          const inside = start && previewEnd && day > start && day < previewEnd;
          const edge = isStart || isEnd;
          return (
            <div key={i} className={cn("relative h-9", inside && "bg-electric/15", isStart && previewEnd && previewEnd !== start && "rounded-l-full bg-electric/15", isEnd && start && previewEnd !== start && "rounded-r-full bg-electric/15")}>
              <button
                type="button"
                onClick={() => onPick(day)}
                onMouseEnter={() => onHover(day)}
                aria-label={toBR(day)}
                aria-pressed={edge}
                className={cn(
                  "mx-auto flex size-9 items-center justify-center rounded-full text-sm tabular-nums transition-colors",
                  edge ? "bg-electric font-semibold text-white" : "text-snow hover:bg-surface-2",
                  day === today && !edge && "ring-1 ring-cyan/70",
                )}
              >{d}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DateRangePicker({
  from, to, allowAll = true, emptyLabel = "Todo o período", fromParam = "de", toParam = "ate", className,
}: {
  from?: string; to?: string; allowAll?: boolean; emptyLabel?: string; fromParam?: string; toParam?: string; className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<{ y: number; m: number }>({ y: 2026, m: 0 });
  const [today, setToday] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const presets = useMemo(() => presetsFor(allowAll), [allowAll]);

  const apply = useCallback((a: string | null, b: string | null) => {
    const p = new URLSearchParams(search.toString());
    p.delete("pagina");
    if (a && b) { p.set(fromParam, a); p.set(toParam, b); } else { p.delete(fromParam); p.delete(toParam); }
    const qs = p.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
    setOpen(false);
  }, [fromParam, toParam, pathname, router, search]);

  const openIt = () => {
    const t = todayLocal();
    setToday(t);
    const a = isISO(from) ? from : null, b = isISO(to) ? to : null;
    setStart(a); setEnd(b); setHover(null);
    const ref = a ?? t;
    setView({ y: +ref.slice(0, 4), m: +ref.slice(5, 7) - 1 });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const pick = (d: string) => {
    if (!start || (start && end)) { setStart(d); setEnd(null); return; }
    if (d < start) { setStart(d); return; }
    setEnd(d);
  };
  const shiftView = (n: number) => setView((v) => { const t = v.m + n; return { y: v.y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });
  const next = view.m === 11 ? { y: view.y + 1, m: 0 } : { y: view.y, m: view.m + 1 };
  const setFromInput = (v: string) => { if (isISO(v)) { setStart(v); if (end && end < v) setEnd(v); setView({ y: +v.slice(0, 4), m: +v.slice(5, 7) - 1 }); } };
  const setToInput = (v: string) => { if (isISO(v)) { setEnd(v); if (!start || start > v) setStart(v); } };
  const active = isISO(from) && isISO(to);

  return (
    <div ref={box} className={cn("sm:relative", className)}>
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openIt())}
        aria-haspopup="dialog"
        data-date-range-trigger
        aria-expanded={open}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-control border bg-surface px-3 text-sm text-snow transition-colors hover:border-slate/60",
          open || active ? "border-cyan/60" : "border-line",
        )}
      >
        <CalendarDays className="size-4 text-cyan" aria-hidden />
        <span className="first-letter:uppercase">{rangeLabel(from, to, emptyLabel)}</span>
      </button>

      {open ? (
        <div role="dialog" aria-label="Selecionar período" className="fixed inset-x-3 top-20 z-40 max-h-[85vh] overflow-y-auto rounded-card border border-line bg-surface p-4 shadow-2xl shadow-black/50 sm:absolute sm:inset-x-auto sm:left-0 sm:top-auto sm:mt-2 sm:w-[40rem] sm:max-w-[94vw] sm:overflow-visible">
          <div className="mb-4 flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button key={p.label} type="button" onClick={() => { const r = p.range(); apply(r ? r[0] : null, r ? r[1] : null); }} className="rounded-full border border-line px-3 py-1 text-xs text-slate transition-colors hover:border-cyan/60 hover:text-snow">{p.label}</button>
            ))}
          </div>

          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => shiftView(-1)} aria-label="Mês anterior" className="rounded-full p-1.5 text-slate hover:bg-surface-2 hover:text-snow"><ChevronLeft className="size-4" /></button>
            <button type="button" onClick={() => shiftView(1)} aria-label="Próximo mês" className="rounded-full p-1.5 text-slate hover:bg-surface-2 hover:text-snow"><ChevronRight className="size-4" /></button>
          </div>
          <div className="flex flex-col gap-6 sm:flex-row sm:gap-8">
            <MonthGrid year={view.y} month={view.m} start={start} end={end} hover={hover} today={today} onPick={pick} onHover={setHover} />
            <div className="hidden w-full sm:block"><MonthGrid year={next.y} month={next.m} start={start} end={end} hover={hover} today={today} onPick={pick} onHover={setHover} /></div>
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <label className="space-y-1 text-xs text-slate">Início
              <input type="date" value={start ?? ""} onChange={(e) => setFromInput(e.target.value)} className="block h-9 rounded-control border border-line bg-midnight px-2 text-sm text-snow focus-visible:border-cyan focus-visible:outline-none [color-scheme:dark]" />
            </label>
            <label className="space-y-1 text-xs text-slate">Fim
              <input type="date" value={end ?? ""} onChange={(e) => setToInput(e.target.value)} className="block h-9 rounded-control border border-line bg-midnight px-2 text-sm text-snow focus-visible:border-cyan focus-visible:outline-none [color-scheme:dark]" />
            </label>
            <div className="ml-auto flex gap-2">
              {allowAll && active ? <button type="button" onClick={() => apply(null, null)} className="h-9 rounded-control px-3 text-sm text-slate hover:text-snow">Limpar</button> : null}
              <button type="button" disabled={!start} onClick={() => apply(start, end ?? start)} className="h-9 rounded-control bg-electric px-4 text-sm font-medium text-white transition-colors hover:bg-electric/90 disabled:cursor-not-allowed disabled:opacity-50">Aplicar</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
