// Ponte mínima e segura entre a tela de Configurações e o processo principal (atualização do app).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nexfinUpdater", {
  version: () => ipcRenderer.invoke("nexfin:version"),
  check: () => ipcRenderer.invoke("nexfin:update-check"),
  download: (info) => ipcRenderer.invoke("nexfin:update-download", info),
  install: () => ipcRenderer.invoke("nexfin:update-install"),
  onProgress: (cb) => {
    const fn = (_e, p) => cb(p);
    ipcRenderer.on("nexfin:update-progress", fn);
    return () => ipcRenderer.removeListener("nexfin:update-progress", fn);
  },
});

// Envio de sugestões/relatórios por e-mail (o destino é fixo no processo principal).
contextBridge.exposeInMainWorld("nexfinFeedback", {
  send: (payload) => ipcRenderer.invoke("nexfin:feedback-send", payload),
});
