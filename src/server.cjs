"use strict";
const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { randomBytes, createHash } = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");
const { stateDelta } = require("./game/state-delta.cjs");
const { Match, DT } = require("./game/match.cjs");
const { loadHeroSkins } = require("./game/hero-skins.cjs");
const { pub, heroView } = require("./game/catalog.cjs");
const { encodeInvite, prioritizeAddresses, openPortMapping } = require("./net/invite.cjs");
const mainRoster = require("./content/roster.json");
const { validOptions } = require("./game/rules.cjs");
const ROOT = path.resolve(__dirname, "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};
const version = 1,
  cap = 6;
const adrs = () =>
  prioritizeAddresses(
    Object.values(os.networkInterfaces())
      .flat()
      .filter((i) => i && i.family === "IPv4" && !i.internal)
      .map((i) => i.address),
  );
const own = (ws, value) => {
  if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 1024 * 1024)
    ws.send(JSON.stringify(value));
};
function service({
  port = 47630,
  host = "0.0.0.0",
  uiOnly = false,
  hostTicket = "",
  seed,
  matchClass = Match,
  modRoot = path.join(ROOT, "mods"),
} = {}) {
  const models = Object.fromEntries(
    Object.entries(pub.models).map(([k, v]) => [k, { ...v }]),
  );
  try {
    const changes = JSON.parse(
      fs.readFileSync(path.join(modRoot, "models.json"), "utf8"),
    );
    for (const group of Object.keys(models))
      for (const [id, d] of Object.entries(changes[group] || {})) {
        if (
          typeof d?.file === "string" &&
          !d.file.includes("..") &&
          /^(?!\/)[\p{L}\p{N}_. /-]+\.(glb|gltf)$/iu.test(d.file)
        ) {
          models[group][id] = {
            file: d.file,
            external: true,
            scale: Number(d.scale) > 0 ? Math.min(16, Number(d.scale)) : 1,
            yaw: Number.isFinite(d.yaw) ? d.yaw : 0,
            animations: Object.fromEntries(
              ["idle", "walk", "attack", "cast", "death"]
                .filter((k) => typeof d.animations?.[k] === "string")
                .map((k) => [k, d.animations[k].slice(0, 120)]),
            ),
          };
        }
      }
  } catch (err) {
    if (err.code !== "ENOENT") console.warn("models.json", err.message);
  }
  const heroSkins = loadHeroSkins(modRoot);
  const heroes = pub.heroes.map((hero) => heroSkins[hero.id] ? heroView(hero.id, heroSkins[hero.id]) : hero);
  const heroCatalogHash = createHash("sha256").update(JSON.stringify(heroes)).digest("hex");
  const catalog = Buffer.from(JSON.stringify({ ...pub, heroes, models, heroCatalogHash }));
  const compressedCatalog = require("node:zlib").gzipSync(catalog);
  const slots = Array(cap).fill(null),
    sockets = new Set();
  let match = null,
    ownerId = null,
    settings = { difficulty: 2, mode: 1, showAllHeroes: false },
    timer,
    heartbeat,
    abandonTimer,
    stopped = false,
    rosterSlots = [],
    externalIp = "",
    natStatus = "local",
    natCleanup = async () => {};
  const sessionId = randomBytes(8).toString("hex");
  const allHeroes = pub.heroes.map((h) => h.id);
  const heroPool = (bot = false) =>
    settings.showAllHeroes && !bot ? allHeroes : mainRoster;
  const resolveStatic = (url) => {
    const prefix = [
      ["/mods/", modRoot],
      ["/client/", path.join(ROOT, "src/client")],
      ["/assets/", path.join(ROOT, "assets")],
      ["/vendor/", path.join(ROOT, "node_modules/three")],
    ].find(([p]) => url.startsWith(p));
    if (!prefix) return null;
    const loc = path.resolve(prefix[1], "." + url.slice(prefix[0].length - 1));
    return loc.startsWith(prefix[1] + path.sep) ? loc : null;
  };
  const srv = http.createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end();
      return;
    }
    let url;
    try {
      url = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss: blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'",
    );
    if (url === "/api/catalog") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      if (/\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
        res.setHeader("Content-Encoding", "gzip");
        res.end(compressedCatalog);
      } else res.end(catalog);
      return;
    }
    if (url === "/api/info") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ version, uiOnly }));
      return;
    }
    const file = resolveStatic(url === "/" ? "/client/index.html" : url);
    if (!file || !MIME[path.extname(file)]) {
      res.writeHead(404);
      res.end();
      return;
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.setHeader("Content-Type", MIME[path.extname(file)]);
      res.setHeader("Content-Length", st.size);
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const stream = fs.createReadStream(file);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    });
  });
  const wsServer = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
    perMessageDeflate: {
      threshold: 1200,
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
    },
  });
  srv.on("upgrade", (req, socket, head) => {
    if (uiOnly || req.url !== "/arena") {
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (!["http:", "https:", "file:"].includes(new URL(origin).protocol)) {
          socket.destroy();
          return;
        }
      } catch {
        socket.destroy();
        return;
      }
    }
    wsServer.handleUpgrade(req, socket, head, (ws) =>
      wsServer.emit("connection", ws),
    );
  });
  const slotsView = () =>
    slots.map((p) =>
      p
        ? {
            id: p.id,
            name: p.name,
            hero: p.hero,
            ready: p.ready,
            bot: p.bot,
            online: !!p.ws || p.bot,
          }
        : null,
    );
  const lobbyAddresses = () => {
    const boundPort = srv.address().port;
    const local = adrs();
    const list = externalIp && !local.includes(externalIp) ? [externalIp, ...local] : local;
    return list.map((a) => a + ":" + boundPort);
  };
  const lobby = () => {
    const boundPort = srv.address().port;
    const rawIps = externalIp ? [externalIp, ...adrs()] : adrs();
    return {
      t: "lobby",
      id: sessionId,
      owner: ownerId,
      slots: slotsView(),
      settings,
      heroPool: heroPool(),
      started: !!match,
      addresses: lobbyAddresses(),
      inviteCode: encodeInvite(rawIps, boundPort),
      natStatus,
      externalIp,
    };
  };
  const broadcast = (v) => slots.forEach((p) => own(p?.ws, v));
  let revision = 0, lastState, fullState;
  function sendFull(ws) {
    if (!fullState || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= 1024 * 1024) return;
    ws.send(fullState);
    ws.stateRevision = revision;
  }
  function publishState() {
    const previous = lastState;
    const base = revision++;
    fullState = JSON.stringify({ t: "state", revision, s: match.snapshot() });
    // Normalization freezes the values which actually crossed the wire (including omitted fields).
    lastState = JSON.parse(fullState).s;
    let delta;
    for (const p of slots) {
      const ws = p?.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= 1024 * 1024) continue;
      if (!previous || !ws.stateDeltas || ws.stateRevision !== base) {
        sendFull(ws);
        continue;
      }
      delta ??= JSON.stringify({ t: "stateDelta", base, revision, ...stateDelta(previous, lastState) });
      ws.send(delta.length < fullState.length ? delta : fullState);
      ws.stateRevision = revision;
    }
  }
  const update = () => {
    if (!stopped) broadcast(lobby());
  };
  const choose = (bot) => {
    const pool = heroPool(bot);
    return pool.find((id) => !slots.some((p) => p?.hero === id)) || pool[0];
  };
  const add = (id, name, bot = false) => ({
    id,
    name,
    bot,
    hero: choose(bot),
    ready: bot,
    token: randomBytes(24).toString("hex"),
    ws: null,
  });
  const reset = () => {
    clearTimeout(abandonTimer);
    match?.e.dispose();
    match = null;
    lastState = fullState = null;
    for (const s of sockets) s.stateRevision = -1;
    rosterSlots = [];
    for (let i = 0; i < cap; i++) {
      const p = slots[i];
      if (p && !p.ws && !p.bot) {
        slots[i] = null;
        continue;
      }
      if (p) p.ready = p.bot;
    }
    ownerId = hostTicket
      ? slots[0]?.ws
        ? 0
        : null
      : (slots.find((p) => p?.ws)?.id ?? null);
    update();
  };
  function rematch(ws, p) {
    if (p.id !== ownerId) return error(ws, "Перезапустить матч может ведущий");
    if (!match?.result) return;
    clearTimeout(abandonTimer);
    match.e.dispose();
    match = null;
    lastState = fullState = null;
    for (const s of sockets) s.stateRevision = -1;
    for (let i = 0; i < cap; i++) {
      const seat = slots[i];
      if (seat && !seat.ws && !seat.bot) slots[i] = null;
    }
    rosterSlots = slots.filter(Boolean).map((s) => s.id);
    if (!rosterSlots.length) return reset();
    if (settings.mode === 2 && rosterSlots.length < 2) {
      reset();
      return error(ws, "Для битвы кланов нужны хотя бы два участника");
    }
    if (settings.mode === 3 && ![4, 6].includes(rosterSlots.length)) {
      reset();
      return error(ws, "Для турнира кланов нужны четыре или шесть участников");
    }
    try {
      match = new matchClass(
        rosterSlots.map((i) => slots[i]),
        { ...settings, heroSkins },
        seed,
      );
    } catch (err) {
      console.error(err);
      reset();
      error(ws, "Не удалось перезапустить сценарий карты");
      return;
    }
    update();
    broadcast({ t: "start", roster: rosterSlots });
    publishState();
  }
  const error = (ws, message) => own(ws, { t: "error", message });
  function start(ws, p) {
    if (p.id !== ownerId) return error(ws, "Начать может хозяин лобби");
    if (!slots.filter(Boolean).every((s) => s.ready && (s.ws || s.bot)))
      return error(
        ws,
        "Все участники должны выбрать героя и подтвердить готовность",
      );
    rosterSlots = slots.filter(Boolean).map((s) => s.id);
    if (settings.mode === 2 && rosterSlots.length < 2)
      return error(ws, "Для битвы кланов нужны хотя бы два участника");
    if (settings.mode === 3 && ![4, 6].includes(rosterSlots.length))
      return error(ws, "Для турнира кланов нужны четыре или шесть участников");
    try {
      match = new matchClass(
        rosterSlots.map((i) => slots[i]),
        { ...settings, heroSkins },
        seed,
      );
    } catch (err) {
      console.error(err);
      match = null;
      error(ws, "Не удалось запустить сценарий карты");
      return;
    }
    update();
    broadcast({ t: "start", roster: rosterSlots });
    publishState();
  }
  wsServer.on("connection", (ws) => {
    sockets.add(ws);
    ws.alive = true;
    ws.on("pong", () => {
      ws.alive = true;
    });
    let player = null,
      leaving = false,
      rate = 0,
      window = Date.now();
    const helloDeadline = setTimeout(() => {
      if (!player) ws.close(1008, "join timeout");
    }, 10000);
    helloDeadline.unref();
    ws.on("message", (buf) => {
      try {
        if (Date.now() - window > 1000) {
          rate = 0;
          window = Date.now();
        }
        if (++rate > 100) return;
        const m = JSON.parse(buf);
        if (!m || typeof m !== "object") return;
        if (!player) {
          if (m.t !== "join" || m.v !== version) {
            error(ws, "Несовместимая версия игры");
            ws.close(1008);
            return;
          }
          let p =
            typeof m.token === "string"
              ? slots.find((s) => s && !s.bot && s.token === m.token)
              : null;
          if (!p) {
            const creator = hostTicket && m.hostTicket === hostTicket;
            const i =
              creator && !slots[0]
                ? 0
                : slots.findIndex((s, j) => !s && (!hostTicket || j !== 0));
            if (match || i < 0) {
              error(ws, match ? "Матч уже идёт" : "В лобби уже шесть игроков");
              ws.close(1008);
              return;
            }
            p = add(
              i,
              String(m.name || "Гладиатор")
                .trim()
                .slice(0, 24) || "Гладиатор",
            );
            slots[i] = p;
          }
          if (p.ws && p.ws !== ws) p.ws.close(1000, "reconnected");
          clearTimeout(abandonTimer);
          clearTimeout(p.reservation);
          p.ws = ws;
          ws.stateDeltas = m.stateDeltas === true;
          player = p;
          if (hostTicket ? p.id === 0 : ownerId === null) ownerId = p.id;
          clearTimeout(helloDeadline);
          own(ws, {
            t: "welcome",
            ...(typeof m.heroCatalogHash === "string" && m.heroCatalogHash !== heroCatalogHash && { heroes }),
            slot: p.id,
            token: p.token,
            session: sessionId,
          });
          update();
          if (match) {
            own(ws, { t: "start", roster: rosterSlots });
            sendFull(ws);
          }
          return;
        }
        if (player.ws !== ws) return;
        if (m.t === "syncState") {
          if (match && ws.stateDeltas) sendFull(ws);
          return;
        }
        if (m.t === "ping") {
          own(ws, { t: "pong", at: m.at });
          return;
        }
        if (m.t === "leave") {
          leaving = true;
          ws.close(1000);
          return;
        }
        if (m.t === "reset" && match?.result && player.id === ownerId) {
          reset();
          return;
        }
        if (m.t === "rematch") {
          rematch(ws, player);
          return;
        }
        if (match) {
          if (m.t === "input") {
            const msg = match.command(rosterSlots.indexOf(player.id), m);
            if (msg) error(ws, msg);
          }
          return;
        }
        if (m.t === "hero" && !player.ready) {
          if (!heroPool().includes(m.hero)) return error(ws, "Герой недоступен");
          if (
            settings.options?.pick !== 3 &&
            slots.some((p) => p && p.id !== player.id && p.hero === m.hero)
          ) {
            error(ws, "Этот герой уже выбран");
            return;
          }
          player.hero = m.hero;
        } else if (m.t === "ready") {
          player.ready = !!m.ready;
        } else if (m.t === "settings" && player.id === ownerId) {
          if (
            Number.isInteger(m.difficulty) &&
            m.difficulty >= 1 &&
            m.difficulty <= 4
          ) {
            settings.difficulty = m.difficulty;
            settings.options = {};
          }
          if ([1, 2, 3].includes(m.mode)) settings.mode = m.mode;
          if (m.options && typeof m.options === "object")
            settings.options = validOptions(m.options);
          if (typeof m.showAllHeroes === "boolean")
            settings.showAllHeroes = m.showAllHeroes;
          const taken = new Set();
          for (const s of slots.filter(Boolean)) {
            if (
              !heroPool(s.bot).includes(s.hero) ||
              (settings.options?.pick !== 3 && taken.has(s.hero))
            )
              s.hero = choose(s.bot);
            taken.add(s.hero);
            s.ready = s.bot;
          }
        } else if (m.t === "bot" && player.id === ownerId) {
          const id = slots.findIndex((s) => !s);
          if (id >= 0) slots[id] = add(id, "Союзник " + (id + 1), true);
        } else if (
          m.t === "removeBot" &&
          player.id === ownerId &&
          slots[m.slot]?.bot
        )
          slots[m.slot] = null;
        else if (m.t === "start") {
          start(ws, player);
          return;
        } else return;
        update();
      } catch (err) {
        if (err instanceof SyntaxError) return;
        console.error("Arena input", err);
        error(ws, "Не удалось выполнить действие");
      }
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      clearTimeout(helloDeadline);
      sockets.delete(ws);
      if (stopped) return;
      if (!player || player.ws !== ws) return;
      player.ws = null;
      if (!match) {
        player.ready = false;
        const release = () => {
          if (stopped || match || player.ws || slots[player.id] !== player)
            return;
          slots[player.id] = null;
          if (ownerId === player.id)
            ownerId = hostTicket
              ? null
              : (slots.find((p) => p?.ws)?.id ?? null);
          if (!slots.some((p) => p && !p.bot)) {
            slots.fill(null);
            ownerId = null;
          }
          update();
        };
        if (leaving) release();
        else player.reservation = setTimeout(release, 30000).unref();
      } else {
        if (!hostTicket && ownerId === player.id)
          ownerId = slots.find((p) => p?.ws)?.id ?? null;
        if (!slots.some((p) => p?.ws)) {
          clearTimeout(abandonTimer);
          abandonTimer = setTimeout(() => {
            if (!stopped && !slots.some((p) => p?.ws)) {
              slots.fill(null);
              reset();
            }
          }, 120000).unref();
        }
      }
      update();
    });
  });
  return new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(port, host, () => {
      if (!uiOnly)
        heartbeat = setInterval(() => {
          for (const ws of sockets) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            if (!ws.alive) {
              ws.terminate();
              continue;
            }
            ws.alive = false;
            ws.ping();
          }
        }, 15000).unref();
      let last = performance.now(),
        acc = 0,
        frames = 0;
      timer = setInterval(() => {
        const now = performance.now();
        acc = Math.min(0.3, acc + (now - last) / 1000);
        last = now;
        if (!match) {
          acc = 0;
          return;
        }
        try {
          while (acc >= DT) {
            match.tick();
            acc -= DT;
            frames++;
          }
          if (frames >= 3) {
            frames = 0;
            publishState();
          }
        } catch (err) {
          console.error("Arena simulation", err);
          broadcast({
            t: "error",
            message: "Сценарий прерван. Лобби восстановлено.",
          });
          reset();
        }
      }, 16);
      timer.unref();
      const boundPort = srv.address().port;
      if (!uiOnly && host === "0.0.0.0" && port > 0 && process.env.LIA_NO_UPNP !== "1") {
        natStatus = "checking";
        openPortMapping(boundPort, adrs())
          .then((res) => {
            if (stopped) {
              res.cleanup().catch(() => {});
              return;
            }
            natCleanup = res.cleanup;
            externalIp = res.externalIp || "";
            natStatus = res.ok ? "upnp" : "local";
            update();
          })
          .catch(() => {
            if (!stopped) {
              natStatus = "local";
              update();
            }
          });
      }
      resolve({
        port: boundPort,
        addresses: adrs(),
        close: async () => {
          stopped = true;
          clearInterval(timer);
          clearInterval(heartbeat);
          clearTimeout(abandonTimer);
          await natCleanup().catch(() => {});
          for (const p of slots) clearTimeout(p?.reservation);
          for (const ws of sockets) ws.terminate();
          match?.e.dispose();
          wsServer.close();
          srv.closeAllConnections();
          await new Promise((r) => srv.close(r));
        },
      });
    });
  });
}
module.exports = { service, adrs };
if (require.main === module) {
  service({ port: Number(process.env.ARENA_PORT || 47630) })
    .then((v) =>
      console.log(
        "Life in Arena",
        v.addresses.map((a) => a + ":" + v.port).join(" · "),
      ),
    )
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
