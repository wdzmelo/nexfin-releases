// NexFin — registro das tentativas de envio de sugestões/relatórios.
// O envio em si sai da janela do app (src/features/settings/components/feedback-card.tsx) para o Web3Forms,
// que entrega por e-mail. Aqui só guardamos uma linha por tentativa em %APPDATA%\NexFin\logs\feedback.log,
// sem o texto da mensagem, para investigar falhas.
const fs = require("node:fs");
const path = require("node:path");

let logDir = null;

function log(line) {
  if (!logDir) return;
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, "feedback.log"), `${new Date().toISOString()} ${String(line).replace(/[\r\n]+/g, " ").slice(0, 300)}\n`);
  } catch {}
}

function setup(logsDirectory) {
  logDir = logsDirectory || null;
  const { ipcMain } = require("electron");
  ipcMain.handle("nexfin:feedback-log", (_e, line) => { if (typeof line === "string") log(line); return true; });
}

module.exports = { setup, log };
