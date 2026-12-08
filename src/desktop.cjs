"use strict";
const { app, BrowserWindow, ipcMain, Menu, clipboard } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { service } = require("./server.cjs");
const { randomBytes } = require("node:crypto");
let win, ui, host, opening;
const modRoot = app.isPackaged
  ? path.resolve(
      path.dirname(process.execPath),
      process.platform === "darwin" ? "../../.." : ".",
      "mods",
    )
  : path.resolve(__dirname, "../mods");
app.setName("Life in Arena");
app
  .whenReady()
  .then(async () => {
    Menu.setApplicationMenu(null);
    ui = await service({ port: 0, host: "127.0.0.1", uiOnly: true, modRoot });
    win = new BrowserWindow({
      title: "Жизнь на арене",
      width: 1440,
      height: 900,
      minWidth: 920,
      minHeight: 620,
      backgroundColor: "#091318",
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (ev, url) => {
      if (new URL(url).origin !== `http://127.0.0.1:${ui.port}`)
        ev.preventDefault();
    });
    win.once("ready-to-show", () => win.show());
    await win.loadURL(`http://127.0.0.1:${ui.port}`);
  })
  .catch((e) => {
    console.error(e);
    app.quit();
  });
ipcMain.handle("arena-host", async (_ev, port) => {
  if (host) return { port: host.port, ticket: host.ticket };
  if (!opening) {
    const requested = Number(port);
    if (!Number.isInteger(requested) || requested < 1024 || requested > 65535)
      throw Error("Порт должен быть от 1024 до 65535");
    const ticket = randomBytes(24).toString("hex");
    opening = service({ port: requested, modRoot, hostTicket: ticket })
      .then((s) => (host = { ...s, ticket }))
      .finally(() => {
        opening = null;
      });
  }
  const s = await opening;
  return { port: s.port, ticket: s.ticket };
});
ipcMain.handle("arena-close-host", async () => {
  if (host) {
    const s = host;
    host = null;
    await s.close();
  }
});
// The UI uses a different loopback port on each launch. Keep the last remote
// seat in the desktop profile so a guest can rejoin after restarting the app.
const guestFile = () => path.join(app.getPath("userData"), "last-guest.json");
ipcMain.handle("arena-last-guest", () => {
  try {
    return JSON.parse(fs.readFileSync(guestFile(), "utf8"));
  } catch {
    return null;
  }
});
ipcMain.handle("arena-save-guest", (_ev, record) => {
  if (!record) {
    fs.rmSync(guestFile(), { force: true });
    return;
  }
  let url;
  try {
    url = new URL(record.url);
  } catch {
    return;
  }
  if (
    !["ws:", "wss:"].includes(url.protocol) ||
    url.pathname !== "/arena" ||
    url.username ||
    url.password ||
    !/^[0-9a-f]{48}$/.test(record.token) ||
    typeof record.name !== "string"
  )
    return;
  const file = guestFile();
  fs.writeFileSync(
    file + ".tmp",
    JSON.stringify({
      url: url.href,
      token: record.token,
      name: record.name.slice(0, 24),
    }),
    { mode: 0o600 },
  );
  fs.renameSync(file + ".tmp", file);
});
ipcMain.handle("arena-copy", (_ev, text) =>
  clipboard.writeText(String(text).slice(0, 200)),
);
ipcMain.handle("arena-fullscreen", () => {
  win.setFullScreen(!win.isFullScreen());
});
app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  host?.close();
  ui?.close();
});
