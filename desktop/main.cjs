// NexFin — processo principal do Electron.
// Sobe o servidor Next.js empacotado em localhost, mostra a janela e cuida dos dados:
//   • dados em %APPDATA%\NexFin\data (PGlite, um diretório de banco PostgreSQL)
//   • cópia de segurança automática a cada abertura (últimas 7)
//   • segredo de sessão gerado uma vez por instalação
const { app, BrowserWindow, Menu, shell, dialog, session } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const updater = require("./updater.cjs");
const feedback = require("./feedback.cjs");
const path = require("node:path");

if (process.env.NEXFIN_USER_DATA) app.setPath("userData", process.env.NEXFIN_USER_DATA);

const PREFERRED_PORT = 47831;
const BACKUPS_TO_KEEP = 7;
const APP_NAME = "NexFin";

let mainWindow = null;
let serverProcess = null;
let baseUrl = null;
let quitting = false;
const restartTimes = [];

// ───────────────────────────── utilitários ─────────────────────────────
const userData = () => app.getPath("userData");
const dataDir = () => process.env.NEXFIN_DATA_DIR || path.join(userData(), "data");
const backupsDir = () => path.join(userData(), "backups");
const logsDir = () => path.join(userData(), "logs");
const serverDir = () =>
  app.isPackaged ? path.join(process.resourcesPath, "app-server", "server") : path.join(__dirname, "..", "desktop-stage", "server");
const iconPath = () => path.join(__dirname, "..", "build", "icon.png");

function ensureSecret() {
  const file = path.join(userData(), "session.secret");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {}
  fs.mkdirSync(userData(), { recursive: true });
  const secret = crypto.randomBytes(48).toString("base64url");
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
}

async function pickPort() {
  if (await isPortFree(PREFERRED_PORT)) return PREFERRED_PORT; // origem estável entre aberturas
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 90_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(url, { timeout: 2000 }, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", retry);
      req.on("timeout", () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - started > timeoutMs) return reject(new Error("O servidor local não respondeu a tempo."));
      setTimeout(tick, 250);
    };
    tick();
  });
}

function backupData() {
  try {
    const source = path.join(dataDir(), "db");
    if (!fs.existsSync(source)) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const target = path.join(backupsDir(), stamp);
    fs.mkdirSync(target, { recursive: true });
    fs.cpSync(source, path.join(target, "db"), { recursive: true });
    const all = fs.readdirSync(backupsDir()).sort();
    for (const old of all.slice(0, Math.max(0, all.length - BACKUPS_TO_KEEP))) {
      fs.rmSync(path.join(backupsDir(), old), { recursive: true, force: true });
    }
  } catch (err) {
    // Backup é uma proteção extra: falhar aqui nunca impede o app de abrir.
    console.error("Falha no backup automático:", err);
  }
}

// ───────────────────────────── servidor ─────────────────────────────
function startServer(port, secret) {
  fs.mkdirSync(logsDir(), { recursive: true });
  const logFile = path.join(logsDir(), "server.log");
  try {
    if (fs.statSync(logFile).size > 2_000_000) fs.renameSync(logFile, logFile + ".old");
  } catch {}
  const log = fs.createWriteStream(logFile, { flags: "a" });
  log.write(`\n--- ${new Date().toISOString()} iniciando na porta ${port} ---\n`);

  const child = spawn(process.execPath, [path.join(serverDir(), "server.js")], {
    cwd: serverDir(),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXFIN_DATA_DIR: dataDir(),
      NEXFIN_SESSION_SECRET: secret,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.on("exit", (code, signal) => {
    log.write(`--- servidor encerrou (code=${code} signal=${signal}) ---\n`);
    log.end();
    if (quitting) return;
    superviseRestart(port, secret);
  });
  return child;
}

/** Se o servidor cair, sobe de novo (até 5 vezes por minuto) e recarrega a janela. */
async function superviseRestart(port, secret) {
  const now = Date.now();
  restartTimes.push(now);
  while (restartTimes.length && now - restartTimes[0] > 60_000) restartTimes.shift();
  if (restartTimes.length > 5) {
    dialog.showErrorBox(APP_NAME, "O servidor local parou repetidamente. Feche e abra o NexFin novamente.\nSeus dados não foram alterados.");
    app.quit();
    return;
  }
  serverProcess = startServer(port, secret);
  try {
    await waitForServer(baseUrl + "/login");
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(baseUrl);
  } catch {
    /* a próxima queda tenta de novo */
  }
}

// ───────────────────────────── janela ─────────────────────────────
function buildMenu() {
  const template = [
    {
      label: "Arquivo",
      submenu: [
        { label: "Abrir pasta dos dados", click: () => shell.openPath(dataDir()) },
        { label: "Abrir pasta de backups automáticos", click: () => shell.openPath(backupsDir()) },
        { type: "separator" },
        { label: "Sair", role: "quit" },
      ],
    },
    {
      label: "Editar",
      submenu: [
        { label: "Desfazer", role: "undo" },
        { label: "Refazer", role: "redo" },
        { type: "separator" },
        { label: "Recortar", role: "cut" },
        { label: "Copiar", role: "copy" },
        { label: "Colar", role: "paste" },
        { label: "Selecionar tudo", role: "selectAll" },
      ],
    },
    {
      label: "Exibir",
      submenu: [
        { label: "Recarregar", role: "reload" },
        { label: "Tamanho normal", role: "resetZoom" },
        { label: "Aumentar", role: "zoomIn" },
        { label: "Diminuir", role: "zoomOut" },
        { label: "Tela cheia", role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ type: "separator" }, { label: "Ferramentas do desenvolvedor", role: "toggleDevTools" }]),
      ],
    },
    {
      label: "Ajuda",
      submenu: [
        {
          label: "Sobre o NexFin",
          click: () =>
            dialog.showMessageBox({
              type: "info",
              title: "Sobre o NexFin",
              message: `NexFin ${app.getVersion()}`,
              detail: `Todas as suas finanças. Um só lugar.\n\nSeus dados ficam apenas neste computador:\n${dataDir()}`,
            }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 360,
    minHeight: 560,
    show: false,
    backgroundColor: "#0B1020",
    title: APP_NAME,
    icon: iconPath(),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, preload: path.join(__dirname, "preload.cjs") },
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("page-title-updated", (e) => e.preventDefault());
  mainWindow.on("closed", () => (mainWindow = null));
  mainWindow.loadFile(path.join(__dirname, "splash.html"));
}

/** Só o próprio servidor local pode ser navegado dentro do app; links externos abrem no navegador. */
function lockNavigation() {
  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-navigate", (event, url) => {
      if (url.startsWith("file:") && url.endsWith("splash.html")) return;
      if (baseUrl && url.startsWith(baseUrl)) return;
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url) && !(baseUrl && url.startsWith(baseUrl))) shell.openExternal(url);
      return { action: "deny" };
    });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "clipboard-sanitized-write"); // só "copiar" (chave de recuperação)
  });
}

// ───────────────────────────── ciclo de vida ─────────────────────────────
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setName(APP_NAME);
    if (process.platform === "win32") app.setAppUserModelId("br.nexfin.app");
    buildMenu();
    lockNavigation();
    updater.setup(() => mainWindow);
    feedback.setup(logsDir());
    // O PIN é pedido a cada abertura do app: a sessão não sobrevive ao fechamento.
    try {
      await session.defaultSession.clearStorageData({ storages: ["cookies"] });
    } catch {}
    createWindow();

    try {
      const secret = ensureSecret();
      backupData();
      const port = await pickPort();
      baseUrl = `http://127.0.0.1:${port}`;
      serverProcess = startServer(port, secret);
      await waitForServer(baseUrl + "/login");
      if (mainWindow) await mainWindow.loadURL(baseUrl);
    } catch (err) {
      dialog.showErrorBox(APP_NAME, `Não foi possível iniciar o NexFin.\n\n${err.message}\n\nLogs: ${logsDir()}`);
      app.quit();
    }
  });

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    quitting = true;
    if (serverProcess && !serverProcess.killed) serverProcess.kill();
  });
}
