"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { WebSocket } = require("ws");
const { service } = require("../src/server.cjs");
async function client(url, name, token, hostTicket, options) {
  const ws = new WebSocket(url, options);
  const { applyStateDelta } = await import("../src/client/state-delta.mjs");
  let state, revision;
  const history = [];
  const wait = (pred, limit = 9000) =>
    new Promise((resolve, reject) => {
      const prev = history.findLast(pred);
      if (prev) return resolve(prev);
      const listener = () => {
        const m = history.at(-1);
        if (pred(m)) {
          clearTimeout(timer);
          ws.off("message", listener);
          resolve(m);
        }
      };
      const timer = setTimeout(() => {
        ws.off("message", listener);
        reject(Error("Timeout for " + name + " " + pred));
      }, limit);
      ws.on("message", listener);
    });
  ws.on("message", (buf) => {
    const packet = JSON.parse(buf);
    if (packet.t === "stateDelta") {
      assert.equal(packet.base, revision);
      state = applyStateDelta(state, packet);
      revision = packet.revision;
      history.push({t: "state", s: state, revision, delta: true});
    } else {
      if (packet.t === "state") { state = packet.s; revision = packet.revision; }
      history.push(packet);
    }
    if (history.length > 90) history.shift();
  });
  await new Promise((ok, no) => {
    ws.once("open", ok);
    ws.once("error", no);
  });
  const send = (m) => ws.send(JSON.stringify(m));
  send({ t: "join", v: 1, name, token, hostTicket, stateDeltas: options?.stateDeltas === true });
  return { ws, send, wait, history };
}
test("the desktop host keeps seat zero when five guests race it; all six can reconnect in the lobby and in battle", async (t) => {
  const ticket = "integration-host-ticket";
  const host = await service({
    port: 0,
    host: "0.0.0.0",
    seed: 42,
    hostTicket: ticket,
  });
  const url =
    "ws://" + (host.addresses[0] || "127.0.0.1") + ":" + host.port + "/arena";
  const peers = [];
  t.after(async () => {
    for (const p of peers) p.ws.terminate();
    await host.close();
  });
  async function join(name, token, hostTicket) {
    const p = await client(url, name, token, hostTicket);
    peers.push(p);
    const welcome = await p.wait((m) => m.t === "welcome");
    return Object.assign(p, { slot: welcome.slot, token: welcome.token });
  }
  const guests = await Promise.all(
    Array.from({ length: 5 }, (_, i) => join("Гость " + i)),
  );
  assert.deepEqual(guests.map((g) => g.slot).sort(), [1, 2, 3, 4, 5]);
  const overflow = await client(url, "Лишний гость");
  peers.push(overflow);
  await overflow.wait((m) => m.t === "error" && m.message.includes("шесть"));
  let leader = await join("Ведущий", null, ticket);
  assert.equal(leader.slot, 0);
  let group = [leader, ...guests];
  const allReady = async () => {
    for (const p of group) p.send({ t: "ready", ready: true });
    return leader.wait(
      (m) => m.t === "lobby" && m.slots.every((s) => s?.ready && s.online),
    );
  };
  await allReady();
  guests[0].send({ t: "start" });
  await guests[0].wait((m) => m.t === "error" && m.message.includes("хозяин"));
  for (const p of group) p.ws.terminate();
  group = await Promise.all(group.map((p) => join("Возврат", p.token)));
  leader = group[0];
  const lobby = await leader.wait(
    (m) => m.t === "lobby" && m.slots.every((s) => s?.online),
  );
  assert.equal(lobby.owner, 0);
  assert.equal(lobby.slots[0].name, "Ведущий");
  assert(lobby.slots.every((s) => !s.ready));
  await allReady();
  leader.send({ t: "start" });
  await Promise.all(
    group.map((p) =>
      p.wait((m) => m.t === "state" && m.s.players.length === 6),
    ),
  );
  for (let cycle = 0; cycle < 4; cycle++) {
    const slots = group.map((p) => p.slot);
    for (const p of group) p.ws.terminate();
    group = await Promise.all(group.map((p) => join("Возврат", p.token)));
    assert.deepEqual(
      group.map((p) => p.slot),
      slots,
    );
    await Promise.all(
      group.map((p) =>
        p.wait((m) => m.t === "state" && m.s.players.length === 6),
      ),
    );
  }
  for (const p of group) p.send({ t: "input", kind: "skip" });
  await Promise.all(
    group.map((p) =>
      p.wait(
        (m) => m.t === "state" && m.s.phase === "battle" && m.s.wave === 1,
      ),
    ),
  );
  await Promise.all(
    group.map(async (p, i) => {
      p.send({ t: "ping", at: i });
      await p.wait((m) => m.t === "pong" && m.at === i);
    }),
  );
});
test("leaving voluntarily frees a lobby seat for a different person", async (t) => {
  const host = await service({ port: 0, host: "127.0.0.1" });
  const url = "ws://127.0.0.1:" + host.port + "/arena",
    peers = [];
  t.after(async () => {
    for (const p of peers) p.ws.terminate();
    await host.close();
  });
  const lead = await client(url, "Ведущий");
  peers.push(lead);
  await lead.wait((m) => m.t === "welcome");
  const guest = await client(url, "Первый");
  peers.push(guest);
  const original = await guest.wait((m) => m.t === "welcome");
  await lead.wait((m) => m.t === "lobby" && m.slots[1]?.online);
  lead.history.length = 0;
  guest.send({ t: "leave" });
  await lead.wait((m) => m.t === "lobby" && m.slots[1] === null);
  const other = await client(url, "Второй");
  peers.push(other);
  const next = await other.wait((m) => m.t === "welcome");
  assert.equal(next.slot, original.slot);
  assert.notEqual(next.token, original.token);
});
test(
  "over a full heartbeat timeout five active clients keep receiving synchronized state and the silent sixth recovers its hero",
  { timeout: 50000 },
  async (t) => {
    const host = await service({ port: 0, host: "0.0.0.0", seed: 71 });
    const url =
        "ws://" +
        (host.addresses[0] || "127.0.0.1") +
        ":" +
        host.port +
        "/arena",
      group = [];
    let pulse;
    t.after(async () => {
      clearInterval(pulse);
      for (const p of group) p.ws.terminate();
      await host.close();
    });
    for (let i = 0; i < 6; i++) {
      const p = await client(
        url,
        "Гладиатор " + i,
        undefined,
        undefined,
        { autoPong: i !== 5, stateDeltas: true },
      );
      group.push(p);
      p.token = (await p.wait((m) => m.t === "welcome")).token;
      p.send({ t: "ready", ready: true });
    }
    await group[0].wait(
      (m) => m.t === "lobby" && m.slots.every((s) => s?.ready),
    );
    group[0].send({ t: "start" });
    const start = (await group[5].wait((m) => m.t === "state")).s;
    const counts = Array(5).fill(0);
    for (const [i, p] of group.slice(0, 5).entries())
      p.ws.on("message", (raw) => {
        if (JSON.parse(raw).t === "stateDelta") counts[i]++;
      });
    let seq = 0;
    pulse = setInterval(() => {
      seq++;
      for (let i = 0; i < 5; i++) {
        group[i].send({ t: "ping", at: seq });
        group[i].send({
          t: "input",
          kind: "move",
          x: (i - 2) * 65 + (seq % 2) * 85,
          y: 850 + i * 40,
        });
      }
    }, 150);
    await group[0].wait(
      (m) => m.t === "lobby" && m.slots[5]?.online === false,
      39000,
    );
    assert(counts.every((n) => n > 80));
    const rejoined = await client(url, "Возврат", group[5].token, undefined, {stateDeltas:true});
    group.push(rejoined);
    assert.equal((await rejoined.wait((m) => m.t === "welcome")).slot, 5);
    const state = (await rejoined.wait((m) => m.t === "state")).s;
    assert.deepEqual(
      state.players.map((p) => p.uid),
      start.players.map((p) => p.uid),
    );
    assert(state.time > start.time + 15);
    await rejoined.wait(m => m.delta && m.s.time >= state.time);
  },
);
test("six independent clients join, ready, buy, cast, survive disconnection, and share the first wave", async (t) => {
  const host = await service({ port: 0, host: "127.0.0.1", seed: 42 });
  const url = `ws://127.0.0.1:${host.port}/arena`,
    clients = [];
  t.after(async () => {
    for (const c of clients) c.ws.terminate();
    await host.close();
  });
  for (let i = 0; i < 6; i++) {
    const c = await client(url, "Игрок " + i);
    clients.push(c);
    const w = await c.wait((m) => m.t === "welcome");
    assert.equal(w.slot, i);
    c.token = w.token;
  }
  const seven = await client(url, "Седьмой");
  await seven.wait((m) => m.t === "error" && m.message.includes("шесть"));
  seven.ws.terminate();
  const leader = clients[0];
  // The continuity fixture exercises the Admiral's transformed Harpoon.
  const admiralHome = clients[3];
  admiralHome.send({ t: "hero", hero: "H002" });
  await leader.wait((m) => m.t === "lobby" && m.slots[3]?.hero === "H002");
  leader.send({ t: "hero", hero: "H01Z" });
  await leader.wait((m) => m.t === "lobby" && m.slots[0]?.hero === "H01Z");
  leader.send({ t: "start" });
  await leader.wait((m) => m.t === "error" && m.message.includes("готовность"));
  for (const c of clients) c.send({ t: "ready", ready: true });
  await leader.wait((m) => m.t === "lobby" && m.slots.every((s) => s?.ready));
  leader.send({ t: "start" });
  await Promise.all(
    clients.map((c) =>
      c.wait((m) => m.t === "state" && m.s.players.length === 6),
    ),
  );
  const source = leader.history.find((m) => m.t === "state").s.players[0];
  leader.send({ t: "input", kind: "buy", id: "I04J" });
  leader.send({ t: "input", kind: "learn", id: "A105" });
  const purchased = await clients[5].wait(
    (m) =>
      m.t === "state" &&
      m.s.players[0].inv.some((s) => s?.id === "I000") &&
      m.s.players[0].skills.some((a) => a.id === "A109"),
  );
  assert.equal(purchased.s.players[0].gold, source.gold - 65);
  clients[3].ws.terminate();
  await leader.wait((m) => m.t === "lobby" && m.slots[3]?.online === false);
  const returned = await client(url, "Возврат", clients[3].token);
  clients[3] = returned;
  await returned.wait((m) => m.t === "welcome" && m.slot === 3);
  await returned.wait(
    (m) => m.t === "state" && m.s.players[0].gold === source.gold - 65,
  );
  const entered = returned.history
    .find((m) => m.t === "state")
    .s.units.find((u) => u.id === source.uid);
  leader.send({ t: "input", kind: "move", x: entered.x + 160, y: entered.y });
  await returned.wait(
    (m) =>
      m.t === "state" &&
      m.s.units.some((u) => u.id === source.uid && u.x > entered.x + 40),
  );
  for (const c of clients) c.send({ t: "input", kind: "skip" });
  const waves = await Promise.all(
    clients.map((c) =>
      c.wait(
        (m) =>
          m.t === "state" &&
          m.s.phase === "battle" &&
          m.s.units.some((u) => u.t === "n008"),
      ),
    ),
  );
  assert(waves.every((m) => m.s.wave === 1));
  const target = waves[0].s.units.find((u) => u.t === "n008");
  leader.send({
    t: "input",
    kind: "cast",
    id: "A109",
    x: entered.x + 50,
    y: entered.y,
  });
  await returned.wait(
    (m) =>
      m.t === "state" &&
      m.s.players[0].skills.some((a) => a.id === "A109" && a.cd > 0),
  );
  assert(target.h > 0);
});
test("model overrides are served for heroes, creeps, bosses and items", async (t) => {
  const fs = require("node:fs/promises"),
    os = require("node:os"),
    path = require("node:path");
  const mods = await fs.mkdtemp(path.join(os.tmpdir(), "arena-mod-test-"));
  await fs.copyFile(
    path.resolve(__dirname, "../assets/models/Knight.glb"),
    path.join(mods, "Модель.glb"),
  );
  const ids = { heroes: "H01Z", creeps: "n008", bosses: "O006", items: "I000" };
  const config = Object.fromEntries(
    Object.entries(ids).map(([group, id]) => [
      group,
      {
        [id]: {
          file: "Модель.glb",
          scale: 1.75,
          yaw: 25,
          animations: { walk: "WalkForward" },
        },
      },
    ]),
  );
  await fs.writeFile(path.join(mods, "models.json"), JSON.stringify(config));
  const serviceHost = await service({
    port: 0,
    host: "127.0.0.1",
    modRoot: mods,
  });
  t.after(async () => {
    await serviceHost.close();
    await fs.rm(mods, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + serviceHost.port,
    catalog = await fetch(base + "/api/catalog").then((r) => r.json());
  for (const [group, id] of Object.entries(ids))
    assert.deepEqual(catalog.models[group][id], {
      ...config[group][id],
      external: true,
    });
  const file = await fetch(base + "/mods/" + encodeURIComponent("Модель.glb"));
  assert.equal(file.status, 200);
  assert.equal(
    Buffer.from(await file.arrayBuffer()).toString("ascii", 0, 4),
    "glTF",
  );
});

test("only the host can enable the full roster and AI seats stay in the approved roster", async (t) => {
  const roster = require("../src/content/roster.json");
  const host = await service({ port: 0, host: "127.0.0.1" });
  const url = `ws://127.0.0.1:${host.port}/arena`;
  const leader = await client(url, "Ведущий");
  const guest = await client(url, "Гость");
  t.after(async () => {
    leader.ws.terminate();
    guest.ws.terminate();
    await host.close();
  });
  const view = (p, check) => p.wait((m) => m.t === "lobby" && check(m));
  assert.deepEqual((await view(guest, (m) => !!m.slots[1])).heroPool, roster);
  guest.send({ t: "settings", showAllHeroes: true });
  guest.send({ t: "hero", hero: "O003" });
  await guest.wait((m) => m.t === "error" && m.message === "Герой недоступен");

  leader.send({ t: "settings", showAllHeroes: true });
  assert.equal((await view(guest, (m) => m.settings.showAllHeroes)).heroPool.length, 96);
  guest.send({ t: "hero", hero: "O003" });
  await view(leader, (m) => m.slots[1]?.hero === "O003");
  leader.send({ t: "bot" });
  assert(roster.includes((await view(guest, (m) => m.slots[2]?.bot)).slots[2].hero));

  leader.send({ t: "settings", showAllHeroes: false });
  const reset = await view(guest, (m) => !m.settings.showAllHeroes && !!m.slots[2]);
  assert.deepEqual(reset.heroPool, roster);
  assert(reset.slots.filter(Boolean).every((p) => roster.includes(p.hero)));
});

test("a reconnecting player retains command over a previously summoned troll", async (t) => {
  const host = await service({ port: 0, host: "127.0.0.1", seed: 32 });
  const url = `ws://127.0.0.1:${host.port}/arena`;
  const leader = await client(url, "Ведущий");
  const guest = await client(url, "Гость");
  let returned;
  t.after(async () => {
    for (const c of [leader, guest, returned]) c?.ws.terminate();
    await host.close();
  });
  const welcome = await guest.wait((m) => m.t === "welcome");
  for (const c of [leader, guest]) c.send({ t: "ready", ready: true });
  await leader.wait((m) => m.t === "lobby" && m.slots[0]?.ready && m.slots[1]?.ready);
  leader.send({ t: "start" });
  await guest.wait((m) => m.t === "state");
  guest.send({ t: "input", kind: "buy", id: "I01C" });
  const receipt = await guest.wait((m) => m.t === "state" &&
    m.s.players[1].inv.some((item) => item?.id === "I01A"));
  guest.send({ t: "input", kind: "use", slot: receipt.s.players[1].inv.findIndex((item) => item?.id === "I01A") });
  const summoned = await guest.wait((m) => m.t === "state" && m.s.units.some((u) => u.p === 1 && u.t === "n01V" && u.control));
  const troll = summoned.s.units.find((u) => u.p === 1 && u.t === "n01V");
  leader.send({ t: "input", kind: "hold", actor: troll.id });
  await leader.wait((m) => m.t === "error" && m.message === "Союзник недоступен");
  guest.ws.terminate();
  await leader.wait((m) => m.t === "lobby" && m.slots[welcome.slot]?.online === false);
  returned = await client(url, "Гость", welcome.token);
  assert.equal((await returned.wait((m) => m.t === "welcome")).slot, welcome.slot);
  await returned.wait((m) => m.t === "state" && m.s.units.some((u) => u.id === troll.id && u.control));
  returned.send({ t: "input", kind: "move", actor: troll.id, x: troll.x + 185, y: troll.y });
  await returned.wait((m) => m.t === "state" && m.s.units.some((u) => u.id === troll.id && u.x > troll.x + 45));
});

test("a delta guest reconstructs the legacy snapshot and can request a full baseline", async (t) => {
  const host = await service({port: 0, host: "127.0.0.1", seed: 11});
  const url = `ws://127.0.0.1:${host.port}/arena`;
  const lead = await client(url, "Full");
  const guest = await client(url, "Delta", undefined, undefined, {stateDeltas: true});
  t.after(async () => { lead.ws.terminate(); guest.ws.terminate(); await host.close(); });
  for (const peer of [lead, guest]) peer.send({t:"ready", ready:true});
  await lead.wait(m => m.t === "lobby" && m.slots[0]?.ready && m.slots[1]?.ready);
  lead.send({t:"start"});
  const patch = await guest.wait(m => m.delta);
  const same = await lead.wait(m => m.t === "state" && m.revision === patch.revision);
  assert.deepEqual(patch.s, same.s);
  guest.send({t:"syncState"});
  const full = await guest.wait(m => m.t === "state" && !m.delta && m.revision >= patch.revision);
  const resumed = await guest.wait(m => m.delta && m.revision > full.revision);
  const authoritative = await lead.wait(m => m.t === "state" && m.revision === resumed.revision);
  assert.deepEqual(resumed.s, authoritative.s);
});
