"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  host: (port) => ipcRenderer.invoke("arena-host", port),
  closeHost: () => ipcRenderer.invoke("arena-close-host"),
  lastGuest: () => ipcRenderer.invoke("arena-last-guest"),
  saveGuest: (record) => ipcRenderer.invoke("arena-save-guest", record),
  copy: (text) => ipcRenderer.invoke("arena-copy", text),
  fullscreen: () => ipcRenderer.invoke("arena-fullscreen"),
});
