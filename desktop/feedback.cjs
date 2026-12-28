// NexFin — envio de sugestão/relatório de problema por e-mail, direto de dentro do app.
// O texto vai para um serviço intermediário de formulários (FormSubmit), que entrega no e-mail abaixo.
// Nenhuma senha fica no app. Só vai o que o usuário escreveu e (se marcado) as informações técnicas.
// Para trocar o destino sem recompilar: NEXFIN_FEEDBACK_URL (usado nos testes).

const SUPPORT_EMAIL = "nexfinsuporte@outlook.com";
const ENDPOINT = process.env.NEXFIN_FEEDBACK_URL || `https://formsubmit.co/ajax/${SUPPORT_EMAIL}`;

function validate(p) {
  if (!p || typeof p !== "object") return "Mensagem inválida.";
  if (p.kind !== "bug" && p.kind !== "sugestao") return "Tipo inválido.";
  if (typeof p.title !== "string" || !p.title.trim() || p.title.length > 120) return "Título inválido (até 120 caracteres).";
  if (typeof p.body !== "string" || !p.body.trim() || p.body.length > 5000) return "Descrição inválida (até 5.000 caracteres).";
  if (p.tech != null && (typeof p.tech !== "string" || p.tech.length > 600)) return "Informações técnicas inválidas.";
  return null;
}

/** Envia o relatório. Nunca lança: devolve { ok } ou { ok:false, error }. */
async function send(p) {
  const bad = validate(p);
  if (bad) return { ok: false, error: bad };
  const label = p.kind === "bug" ? "Problema" : "Sugestão";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        _subject: `[NexFin] ${label}: ${p.title.trim()}`,
        _captcha: "false",
        _template: "box",
        tipo: label,
        titulo: p.title.trim(),
        descricao: p.body.trim(),
        informacoes_tecnicas: p.tech || "não incluídas",
      }),
      signal: ctl.signal,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    const msg = typeof data.message === "string" ? data.message : "";
    if (/activat/i.test(msg)) {
      return { ok: false, activation: true, error: `Primeiro envio: o serviço mandou um e-mail de ativação para ${SUPPORT_EMAIL}. Abra esse e-mail (olhe também o lixo eletrônico), clique em “Activate Form” e envie de novo.` };
    }
    if (!res.ok || data.success === false || data.success === "false") {
      return { ok: false, error: msg || `O serviço de e-mail recusou o envio (código ${res.status}).` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.name === "AbortError" ? "O envio demorou demais. Verifique a internet e tente de novo." : "Não consegui falar com o serviço de e-mail. Verifique a internet e tente de novo." };
  } finally {
    clearTimeout(timer);
  }
}

function setup() {
  const { ipcMain } = require("electron");
  ipcMain.handle("nexfin:feedback-send", (_e, p) => send(p));
}

module.exports = { setup, send, SUPPORT_EMAIL };
