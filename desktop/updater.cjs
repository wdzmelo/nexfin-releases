// NexFin — atualização pelo próprio app.
// Busca a última versão publicada em GitHub Releases (repositório público só com instaladores),
// baixa o instalador, confere o SHA-256 e abre o instalador por cima da versão atual.
// Os dados ficam em %APPDATA%\NexFin\data e não são tocados.
const { app, ipcMain, shell } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");

const REPO = process.env.NEXFIN_UPDATE_REPO || "wdzmelo/nexfin-releases";
const UA = "NexFin-Updater";

let downloaded = null; // { file, version }
let busy = false;

function getJson(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": UA, Accept: "application/vnd.github+json" }, timeout: 15000 }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        return resolve(getJson(new URL(res.headers.location, url).toString(), redirects + 1));
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        if (res.statusCode === 404) return reject(new Error("Ainda não há versões publicadas."));
        if (res.statusCode !== 200) return reject(new Error(`O GitHub respondeu ${res.statusCode}.`));
        try { resolve(JSON.parse(body)); } catch { reject(new Error("Resposta inesperada do GitHub.")); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("Tempo esgotado ao falar com o GitHub.")));
    req.on("error", (e) => reject(new Error(e.message || "Sem conexão com a internet.")));
  });
}

function getText(url) {
  return new Promise((resolve, reject) => {
    const get = (u, n) => https.get(u, { headers: { "User-Agent": UA }, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && n < 5) { res.resume(); return get(new URL(res.headers.location, u).toString(), n + 1); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Falha ao baixar a verificação (${res.statusCode}).`)); }
      let b = ""; res.setEncoding("utf8"); res.on("data", (c) => (b += c)); res.on("end", () => resolve(b));
    }).on("error", reject);
    get(url, 0);
  });
}

function download(url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": UA }, timeout: 30000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        return resolve(download(new URL(res.headers.location, url).toString(), dest, onProgress, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Falha no download (${res.statusCode}).`)); }
      const total = Number(res.headers["content-length"] || 0);
      let got = 0;
      const out = fs.createWriteStream(dest);
      res.on("data", (c) => { got += c.length; if (total) onProgress(Math.min(99, Math.floor((got / total) * 100))); });
      res.pipe(out);
      out.on("finish", () => out.close(() => resolve()));
      out.on("error", reject);
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("O download parou de responder.")));
    req.on("error", (e) => reject(new Error(e.message || "Sem conexão com a internet.")));
  });
}

function cmp(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  return 0;
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file).on("data", (c) => h.update(c)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
  });
}

function setup(getWindow) {
  const send = (payload) => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send("nexfin:update-progress", payload);
  };

  ipcMain.handle("nexfin:version", () => app.getVersion());

  ipcMain.handle("nexfin:update-check", async () => {
    try {
      const rel = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`);
      const version = String(rel.tag_name || "").replace(/^v/, "");
      const current = app.getVersion();
      if (!version || cmp(version, current) <= 0) return { ok: true, current, available: false };
      const exe = (rel.assets || []).find((a) => /^NexFin-Setup-.*\.exe$/.test(a.name));
      const sum = (rel.assets || []).find((a) => a.name === (exe && exe.name + ".sha256"));
      if (!exe || !sum) return { ok: false, error: "A versão publicada está incompleta (falta o instalador ou a verificação)." };
      return { ok: true, current, available: true, version, notes: String(rel.body || "").slice(0, 2000), size: exe.size, exeUrl: exe.browser_download_url, sumUrl: sum.browser_download_url, name: exe.name };
    } catch (e) {
      return { ok: false, error: e.message || "Não foi possível verificar agora." };
    }
  });

  ipcMain.handle("nexfin:update-download", async (_e, info) => {
    if (busy) return { ok: false, error: "Já existe um download em andamento." };
    busy = true;
    try {
      const allowed = new RegExp(`^https://github\\.com/${REPO.replace("/", "\\/")}/releases/download/`);
      if (!info || !allowed.test(info.exeUrl) || !allowed.test(info.sumUrl) || !/^NexFin-Setup-[\w.-]+\.exe$/.test(info.name)) throw new Error("Endereço de atualização inválido.");
      const dir = path.join(app.getPath("temp"), "NexFin-update");
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, info.name);
      send({ phase: "downloading", percent: 0 });
      const expected = (await getText(info.sumUrl)).trim().split(/\s+/)[0].toLowerCase();
      await download(info.exeUrl, file, (percent) => send({ phase: "downloading", percent }));
      send({ phase: "verifying", percent: 99 });
      const actual = await sha256(file);
      if (!/^[0-9a-f]{64}$/.test(expected) || actual !== expected) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw new Error("O arquivo baixado não confere com a verificação (SHA-256). Nada foi instalado.");
      }
      downloaded = { file, version: info.version };
      send({ phase: "ready", percent: 100 });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message || "Falha ao baixar a atualização." };
    } finally {
      busy = false;
    }
  });

  ipcMain.handle("nexfin:update-install", async () => {
    if (!downloaded || !fs.existsSync(downloaded.file)) return { ok: false, error: "Baixe a atualização primeiro." };
    const err = await shell.openPath(downloaded.file); // abre o instalador (assistente em português)
    if (err) return { ok: false, error: err };
    setTimeout(() => app.quit(), 800); // o instalador precisa do app fechado para trocar os arquivos
    return { ok: true };
  });
}

module.exports = { setup };
