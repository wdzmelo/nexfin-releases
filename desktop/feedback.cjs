// NexFin — envio de sugestão/relatório de problema por e-mail, direto de dentro do app.
// O texto vai para um serviço intermediário de formulários (FormSubmit), que entrega no e-mail abaixo.
// Nenhuma senha fica no app. Só vai o que o usuário escreveu e (se marcado) as informações técnicas.
// Usa a rede do Electron (Chromium): respeita proxy e certificados do Windows, ao contrário do fetch do Node.
// Cada tentativa deixa uma linha em %APPDATA%\NexFin\logs\feedback.log (sem o texto da mensagem).
// Para os testes: NEXFIN_FEEDBACK_URL (destino) e NEXFIN_FEEDBACK_TIMEOUT_MS (tempo máximo).
const fs = require("node:fs");
const path = require("node:path");

const SUPPORT_EMAIL = "nexfinsuporte@outlook.com";
const ENDPOINT = process.env.NEXFIN_FEEDBACK_URL || `https://formsubmit.co/ajax/${SUPPORT_EMAIL}`;
const TIMEOUT_MS = Number(process.env.NEXFIN_FEEDBACK_TIMEOUT_MS) || 60000;
const PAGE_URL = "https://github.com/wdzmelo/nexfin-releases"; // campo _url: o serviço exige uma "página de origem"

let logDir = null;

function log(line) {
  if (!logDir) return;
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, "feedback.log"), `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

/** fetch do Chromium (dentro do Electron, com o app pronto); fora dele (testes em Node), o fetch comum. */
function getFetch() {
  try {
    const { net, app } = require("electron");
    if (net && typeof net.fetch === "function" && app && app.isReady()) return { fn: net.fetch.bind(net), engine: "electron" };
  } catch {}
  return { fn: fetch, engine: "node" };
}

function validate(p) {
  if (!p || typeof p !== "object") return "Mensagem inválida.";
  if (p.kind !== "bug" && p.kind !== "sugestao") return "Tipo inválido.";
  if (typeof p.title !== "string" || !p.title.trim() || p.title.length > 120) return "Título inválido (até 120 caracteres).";
  if (typeof p.body !== "string" || !p.body.trim() || p.body.length > 5000) return "Descrição inválida (até 5.000 caracteres).";
  if (p.tech != null && (typeof p.tech !== "string" || p.tech.length > 600)) return "Informações técnicas inválidas.";
  return null;
}

function reason(err) {
  const c = (err && (err.cause && err.cause.code)) || (err && err.code) || (err && err.message) || "";
  return String(c).slice(0, 80);
}

/** Envia o relatório. Nunca lança: devolve { ok } ou { ok:false, error }. */
async function send(p) {
  const bad = validate(p);
  if (bad) return { ok: false, error: bad };
  const label = p.kind === "bug" ? "Problema" : "Sugestão";
  const { fn, engine } = getFetch();
  const ctl = new AbortController();
  const t0 = Date.now();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fn(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        _subject: `[NexFin] ${label}: ${p.title.trim()}`,
        _captcha: "false",
        _template: "box",
        _url: PAGE_URL,
        tipo: label,
        titulo: p.title.trim(),
        descricao: p.body.trim(),
        informacoes_tecnicas: p.tech || "não incluídas",
      }),
      signal: ctl.signal,
    });
    let data = {};
    let raw = "";
    try { raw = await res.text(); data = JSON.parse(raw); } catch {}
    const msg = typeof data.message === "string" ? data.message : "";
    log(`engine=${engine} status=${res.status} ms=${Date.now() - t0} success=${String(data.success)} msg=${JSON.stringify(msg || raw.slice(0, 120))}`);
    if (/activat/i.test(msg)) {
      // A mensagem fica guardada no serviço e é entregue depois que o formulário for ativado.
      return { ok: false, activation: true, error: `Primeiro envio: o serviço mandou um e-mail de ativação para ${SUPPORT_EMAIL}. Abra esse e-mail (olhe também o lixo eletrônico) e clique em “Activate Form”. Sua mensagem fica guardada e chega depois da ativação; se não chegar, envie de novo.` };
    }
    // Só vale como enviado se o serviço confirmar (success: true ou "true"); qualquer outra resposta é falha.
    if (!res.ok || (data.success !== true && data.success !== "true")) {
      return { ok: false, error: `${msg || "Resposta inesperada do serviço de e-mail"} (código ${res.status}).` };
    }
    return { ok: true };
  } catch (err) {
    const aborted = err && err.name === "AbortError";
    log(`engine=${engine} ERRO ms=${Date.now() - t0} ${aborted ? "timeout" : reason(err)}`);
    return { ok: false, error: aborted ? `O serviço de e-mail não respondeu em ${Math.round(TIMEOUT_MS / 1000)} segundos. Tente de novo em instantes.` : `Não consegui falar com o serviço de e-mail (${reason(err) || "sem detalhe"}). Verifique a internet e tente de novo.` };
  } finally {
    clearTimeout(timer);
  }
}

function setup(logsDirectory) {
  logDir = logsDirectory || null;
  const { ipcMain } = require("electron");
  ipcMain.handle("nexfin:feedback-send", (_e, p) => send(p));
}

module.exports = { setup, send, SUPPORT_EMAIL };
