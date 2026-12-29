"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, Textarea } from "@/components/ui/select";
import { LAST_PAGE_KEY } from "@/components/layout/last-page-tracker";
import { NAV_ITEMS } from "@/components/layout/nav";
import { WEB3FORMS_ACCESS_KEY, WEB3FORMS_URL } from "@/lib/support";

declare global {
  interface Window {
    nexfinFeedback?: { log: (line: string) => Promise<boolean> };
  }
}

const SEND_TIMEOUT_MS = 30000;

function logLine(line: string) {
  try { void window.nexfinFeedback?.log(line); } catch {}
}

/** Envia o relatório ao Web3Forms (que entrega por e-mail). Sai da própria janela, como um navegador faria. */
async function sendReport(p: { kind: "bug" | "sugestao"; title: string; body: string; tech: string }): Promise<{ ok: boolean; error?: string }> {
  const label = p.kind === "bug" ? "Problema" : "Sugestão";
  const ctl = new AbortController();
  const t0 = Date.now();
  const timer = setTimeout(() => ctl.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(WEB3FORMS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        access_key: WEB3FORMS_ACCESS_KEY,
        subject: `[NexFin] ${label}: ${p.title}`,
        from_name: "NexFin",
        tipo: label,
        titulo: p.title,
        descricao: p.body,
        informacoes_tecnicas: p.tech || "não incluídas",
        botcheck: "",
      }),
      signal: ctl.signal,
    });
    let data: { success?: boolean | string; message?: string } = {};
    try { data = await res.json(); } catch {}
    logLine(`web3forms status=${res.status} ms=${Date.now() - t0} success=${String(data.success)} msg=${JSON.stringify(data.message ?? "")}`);
    if (res.ok && (data.success === true || data.success === "true")) return { ok: true };
    if (res.status === 429) return { ok: false, error: "Muitos envios em pouco tempo. Tente de novo daqui a alguns minutos." };
    return { ok: false, error: `${data.message || "O serviço de e-mail recusou o envio"} (código ${res.status}).` };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === "AbortError";
    logLine(`web3forms ERRO ms=${Date.now() - t0} ${aborted ? "timeout" : String((err as Error)?.message ?? err).slice(0, 80)}`);
    return { ok: false, error: aborted ? `O serviço de e-mail não respondeu em ${SEND_TIMEOUT_MS / 1000} segundos. Tente de novo em instantes.` : "Não consegui falar com o serviço de e-mail. Verifique a internet e tente de novo." };
  } finally {
    clearTimeout(timer);
  }
}

const BUG_TEMPLATE = "O que eu estava fazendo:\n\nO que eu esperava que acontecesse:\n\nO que aconteceu de fato:\n";

type Kind = "bug" | "sugestao";

async function techInfo(): Promise<string> {
  let version = "não informada (navegador)";
  try { const v = await window.nexfinUpdater?.version(); if (v) version = v; } catch {}
  const ua = navigator.userAgent;
  const win = /Windows NT [\d.]+/.exec(ua)?.[0] ?? navigator.platform;
  let page = "";
  try { page = sessionStorage.getItem(LAST_PAGE_KEY) ?? ""; } catch {}
  const item = NAV_ITEMS.find((i) => page === i.href || page.startsWith(`${i.href}/`));
  const where = page ? `${item?.label ?? "outra tela"} (${page})` : "não registrada";
  const now = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return `NexFin ${version} · ${win} · tela anterior: ${where} · ${now}`;
}

export function FeedbackCard() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("bug");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(BUG_TEMPLATE);
  const [tech, setTech] = useState(true);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const ready = title.trim().length > 0 && body.trim().length > 0 && body.trim() !== BUG_TEMPLATE.trim();

  function changeKind(k: Kind) {
    if (k === kind) return;
    // só troca o modelo se o usuário ainda não escreveu nada por cima dele
    if (k === "sugestao" && body === BUG_TEMPLATE) setBody("");
    if (k === "bug" && body.trim() === "") setBody(BUG_TEMPLATE);
    setKind(k);
    setMsg(null);
  }

  async function email() {
    setMsg(null);
    setSending(true);
    try {
      const r = await sendReport({ kind, title: title.trim(), body: body.trim(), tech: tech ? await techInfo() : "" });
      if (r.ok) {
        setMsg({ tone: "success", text: `${kind === "bug" ? "Problema enviado" : "Sugestão enviada"}, obrigado!` });
        setTitle(""); setBody(kind === "bug" ? BUG_TEMPLATE : "");
      } else {
        setMsg({ tone: "error", text: r.error ?? "Não consegui enviar. Tente de novo." });
      }
    } finally {
      setSending(false);
    }
  }

  if (!open) {
    return <Button variant="secondary" onClick={() => setOpen(true)}>Enviar sugestão ou relatar problema</Button>;
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="fb-kind" label="Tipo">
          <Select id="fb-kind" value={kind} onChange={(e) => changeKind(e.target.value as Kind)}>
            <option value="bug">Problema (algo não funciona)</option>
            <option value="sugestao">Sugestão de melhoria</option>
          </Select>
        </Field>
        <Field id="fb-title" label="Título">
          <Input id="fb-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "bug" ? "Ex.: erro ao salvar uma receita" : "Ex.: gráfico de gastos por mês"} />
        </Field>
      </div>
      <Field id="fb-body" label="Descrição">
        <Textarea id="fb-body" rows={kind === "bug" ? 8 : 5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Explique com suas palavras." />
      </Field>
      <label className="flex items-start gap-2 text-sm text-slate">
        <input type="checkbox" className="mt-0.5" checked={tech} onChange={(e) => setTech(e.target.checked)} />
        <span>Incluir informações técnicas: versão do NexFin, versão do Windows, tela onde você estava e data e hora. Nenhum valor, conta ou lançamento seu vai junto.</span>
      </label>
      <Alert tone="info">Não escreva valores, nomes de contas, senhas ou dados pessoais. O envio vai por e-mail, passa por um serviço de formulários de terceiros (Web3Forms) e precisa de internet. Pode levar alguns segundos.</Alert>
      <div className="flex flex-wrap gap-2">
        <Button onClick={email} disabled={!ready || sending}>{sending ? "Enviando…" : "Enviar"}</Button>
        <Button variant="ghost" onClick={() => { setOpen(false); setMsg(null); }} disabled={sending}>Fechar</Button>
      </div>
      {!ready ? <p className="text-xs text-slate">Preencha o título e a descrição para enviar.</p> : null}
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
    </div>
  );
}
