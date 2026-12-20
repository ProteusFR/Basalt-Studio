const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studio", {
  run: (name, arg) => ipcRenderer.invoke("studio", name, arg),
  listen: (fn) => {
    const handler = (_, event) => fn(event);
    ipcRenderer.on("update", handler);
    return () => ipcRenderer.removeListener("update", handler);
  },
});
