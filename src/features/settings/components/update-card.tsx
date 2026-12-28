"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type CheckResult =
  | { ok: false; error: string }
  | { ok: true; current: string; available: false }
  | { ok: true; current: string; available: true; version: string; notes: string; size: number; exeUrl: string; sumUrl: string; name: string };

type Updater = {
  version: () => Promise<string>;
  check: () => Promise<CheckResult>;
  download: (info: unknown) => Promise<{ ok: boolean; error?: string }>;
  install: () => Promise<{ ok: boolean; error?: string }>;
  onProgress: (cb: (p: { phase: string; percent: number }) => void) => () => void;
};

declare global {
  interface Window {
    nexfinUpdater?: Updater;
  }
}

type State =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "uptodate" }
  | { kind: "available"; info: Extract<CheckResult, { available: true }> }
  | { kind: "downloading"; percent: number; verifying: boolean }
  | { kind: "ready"; version: string }
  | { kind: "error"; text: string };

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(0)} MB`;

export function UpdateCard() {
  // undefined no servidor/hidratação; depois, a ponte do app (ou null no navegador comum)
  const updater = useSyncExternalStore<Updater | null | undefined>(() => () => {}, () => window.nexfinUpdater ?? null, () => undefined);
  const [version, setVersion] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });

  useEffect(() => {
    if (updater) updater.version().then(setVersion).catch(() => {});
  }, [updater]);

  useEffect(() => {
    if (!updater) return;
    return updater.onProgress((p) => setState((s) => (s.kind === "downloading" || s.kind === "available" ? { kind: "downloading", percent: p.percent, verifying: p.phase === "verifying" } : s)));
  }, [updater]);

  if (updater === undefined) return null;
  if (updater === null) {
    return <p className="text-sm text-slate">A busca de atualização funciona no aplicativo instalado no Windows. Aqui, no navegador, ela não está disponível.</p>;
  }

  async function check() {
    setState({ kind: "checking" });
    const r = await updater!.check();
    if (!r.ok) return setState({ kind: "error", text: r.error });
    setState(r.available ? { kind: "available", info: r } : { kind: "uptodate" });
  }

  async function download(info: Extract<CheckResult, { available: true }>) {
    setState({ kind: "downloading", percent: 0, verifying: false });
    const r = await updater!.download({ exeUrl: info.exeUrl, sumUrl: info.sumUrl, name: info.name, version: info.version });
    if (!r.ok) return setState({ kind: "error", text: r.error ?? "Falha ao baixar a atualização." });
    setState({ kind: "ready", version: info.version });
  }

  async function install() {
    const r = await updater!.install();
    if (!r.ok) setState({ kind: "error", text: r.error ?? "Não foi possível abrir o instalador." });
  }

  const busy = state.kind === "checking" || state.kind === "downloading";

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate">Versão instalada: <span className="font-medium text-snow">{version || "…"}</span></p>
      {state.kind === "uptodate" ? <Alert tone="success">Você já está na versão mais recente.</Alert> : null}
      {state.kind === "error" ? <Alert tone="error">{state.text}</Alert> : null}
      {state.kind === "available" ? (
        <Alert tone="info">
          <p className="font-medium">Nova versão disponível: {state.info.version} ({mb(state.info.size)})</p>
          {state.info.notes ? <p className="mt-1 whitespace-pre-line text-xs">{state.info.notes}</p> : null}
        </Alert>
      ) : null}
      {state.kind === "downloading" ? (
        <div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={state.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-electric transition-all" style={{ width: `${state.percent}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate">{state.verifying ? "Conferindo o arquivo…" : `Baixando… ${state.percent}%`}</p>
        </div>
      ) : null}
      {state.kind === "ready" ? (
        <Alert tone="success">Versão {state.version} baixada e conferida. Ao instalar, o NexFin fecha e o instalador abre; siga os passos e depois abra o NexFin de novo. Seus dados são mantidos.</Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {state.kind === "available" ? <Button onClick={() => download(state.info)}>Baixar atualização</Button> : null}
        {state.kind === "ready" ? <Button onClick={install}>Instalar e reiniciar</Button> : null}
        <Button variant="secondary" onClick={check} disabled={busy} loading={state.kind === "checking"}>
          Buscar atualização
        </Button>
      </div>
    </div>
  );
}
