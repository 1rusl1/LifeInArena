"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { Match } = require("../src/game/match.cjs");
const { loadHeroSkins } = require("../src/game/hero-skins.cjs");
const { pub } = require("../src/game/catalog.cjs");
const { service } = require("../src/server.cjs");
const { data, four } = require("../src/engine/data.cjs");

function createWsClient(url, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const w = waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.on("error", reject);
    ws.on("open", () => {
      ws.send(JSON.stringify({ t: "join", v: 1, name }));
      resolve({
        ws,
        send: (m) => ws.send(JSON.stringify(m)),
        clear: () => { queue.length = 0; },
        wait: (pred, label = "packet", timeoutMs = 8000) => {
          const idx = queue.findIndex(pred);
          if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error("Timed out waiting for " + label)), timeoutMs);
            waiters.push({ pred, resolve: res, timer });
          });
        },
      });
    });
  });
}

test("Stage 1.1: confirmed solo defeat completes in < 1s instead of 60s and populates deathRecap", () => {
  const match = new Match([{ name: "Solo", hero: "H00M" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 32);
  const hero = match.hero(0);
  match.command(0, { kind: "skip" });
  for (let i = 0; i < 600 && match.snapshot().phase !== "battle"; i++) match.tick();
  assert.equal(match.snapshot().phase, "battle");

  let deathTime = null;
  let resultTime = null;
  for (let i = 0; i < 6000; i++) {
    match.tick();
    if (hero.dead && deathTime === null) deathTime = match.e.time;
    if (match.result) {
      resultTime = match.e.time;
      break;
    }
  }
  assert.equal(match.result, "defeat");
  assert(deathTime !== null && resultTime !== null);
  const delay = resultTime - deathTime;
  assert(delay < 1.0, `Expected confirmed defeat < 1s, got ${delay.toFixed(2)}s`);

  const snap = match.snapshot();
  const recap = snap.players[0].deathRecap;
  assert(recap && recap.total > 0 && Array.isArray(recap.sources) && recap.sources.length > 0);
  assert(recap.killer && recap.killer.type);
  match.e.dispose();
});

test("Stage 1.1: defeat does NOT fire early when ally is alive or LN03 rescue triggers", () => {
  // 2-hero co-op: killing seat 0 while seat 1 is alive must NOT trigger defeat
  const coop = new Match(
    [{ name: "A", hero: "H00M" }, { name: "B", hero: "H018" }],
    { difficulty: 2, heroSkins: loadHeroSkins() },
    11,
  );
  const h0 = coop.hero(0);
  const h1 = coop.hero(1);
  coop.e.api.kill(h0.id, h0.id);
  for (let i = 0; i < 90; i++) coop.tick();
  assert.equal(coop.result, null, "Co-op must not end while ally hero is alive");
  assert(!h1.dead);
  coop.e.dispose();

  // Latfullin LN03 rescue saves from lethal hit once, then lethal during CD kills cleanly in battle
  const ln = new Match([{ name: "LN", hero: "H024" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const hero = ln.hero(0);
  hero.level = 2;
  hero.skillPoints = 2;
  assert(!ln.command(0, { kind: "learn", id: "LN03" }));
  ln.command(0, { kind: "skip" });
  for (let i = 0; i < 600 && ln.snapshot().phase !== "battle"; i++) ln.tick();
  assert.equal(ln.snapshot().phase, "battle");
  const maxHp = ln.e.api.calc(hero).hp;
  ln.e.api.UnitDamageTarget(hero.id, hero.id, maxHp * 2, true, false, 0, 0, 0);
  assert(!hero.dead, "LN03 should rescue from first lethal hit");
  assert(hero.hp > 1, "Hero should have positive HP after LN03 rescue");
  assert.equal(ln.result, null);
  // Second lethal during cooldown should kill and end solo match quickly
  ln.e.api.UnitDamageTarget(hero.id, hero.id, maxHp * 2, true, false, 0, 0, 0);
  assert(hero.dead, "Second lethal hit during LN03 cooldown should kill");
  for (let i = 0; i < 60 && !ln.result; i++) ln.tick();
  assert.equal(ln.result, "defeat");
  ln.e.dispose();
});

test("Stage 1.2: server rematch creates clean match in-place, guards double-click, and restricts to host", async (t) => {
  const host = await service({ port: 0, host: "127.0.0.1", seed: 11 });
  const url = `ws://127.0.0.1:${host.port}/arena`;
  const clients = [];
  t.after(async () => {
    for (const c of clients) c.ws.terminate();
    await host.close();
  });

  const c0 = await createWsClient(url, "Host");
  clients.push(c0);
  await c0.wait((m) => m.t === "welcome");
  const c1 = await createWsClient(url, "Guest");
  clients.push(c1);
  await c1.wait((m) => m.t === "welcome");

  c0.send({ t: "hero", hero: "H00M" });
  c1.send({ t: "hero", hero: "H018" });
  c0.send({ t: "ready", ready: true });
  c1.send({ t: "ready", ready: true });
  await c0.wait((m) => m.t === "lobby" && m.slots.filter(Boolean).length === 2 && m.slots.filter(Boolean).every((s) => s.ready && s.hero), "coop ready lobby");
  c0.send({ t: "start" });
  const s1 = await c0.wait((m) => m.t === "state", "coop s1");
  await c1.wait((m) => m.t === "state", "coop c1 s1");

  // Spend gold & skip in first match
  c0.send({ t: "input", kind: "buy", id: "I06F" });
  c0.send({ t: "input", kind: "skip" });
  c1.send({ t: "input", kind: "skip" });
  await new Promise((r) => setTimeout(r, 150));

  // Non-host rematch must be rejected
  c1.clear();
  c1.send({ t: "rematch" });
  const errMsg = await c1.wait((m) => m.t === "error", "guest rematch error");
  assert(errMsg.message.includes("ведущий"));

  // Test solo rematch cleanly with fast battle defeat
  const soloHost = await service({ port: 0, host: "127.0.0.1", seed: 32 });
  t.after(async () => soloHost.close());
  const solo = await createWsClient(`ws://127.0.0.1:${soloHost.port}/arena`, "SoloHost");
  clients.push(solo);
  await solo.wait((m) => m.t === "welcome", "solo welcome");
  solo.send({ t: "hero", hero: "H00M" });
  solo.send({ t: "ready", ready: true });
  solo.send({ t: "start" });
  const ss1 = await solo.wait((m) => m.t === "state", "solo s1");
  solo.send({ t: "input", kind: "buy", id: "I06F" });
  solo.send({ t: "input", kind: "skip" });
  const endState = await solo.wait((m) => m.t === "state" && m.s?.result === "defeat", "solo defeat", 35000);
  assert.equal(endState.s.result, "defeat");

  // Host double-clicks rematch -> must create exactly one clean fresh match without crashing
  solo.clear();
  solo.send({ t: "rematch" });
  solo.send({ t: "rematch" });
  await solo.wait((m) => m.t === "start", "rematch start");
  const ss2 = await solo.wait((m) => m.t === "state" && !m.delta && m.s?.phase === "prep" && !m.s?.result, "rematch clean state");
  assert.equal(ss2.s.wave, 1);
  assert.equal(ss2.s.phase, "prep");
  assert.equal(ss2.s.result, null);
  assert.equal(ss2.s.players[0].gold, ss1.s.players[0].gold);
  assert(ss2.s.players[0].inv.every((slot) => slot === null), "Inventory must be clean after rematch");
  assert.equal(ss2.s.players[0].ready, false, "Ready flag must reset after rematch");
});

test("Stage 1.3: Hold Position persists across 10 non-displacement casts, blocks out-of-range without spending mana/CD, clears on displacement/move", () => {
  const match = new Match([{ name: "LN", hero: "H024" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const hero = match.hero(0);
  match.command(0, { kind: "learn", id: "LN01" });
  hero.mp = 2000;
  const startX = hero.x;
  const startY = hero.y;

  // Activate Hold
  assert(!match.command(0, { kind: "hold" }));
  assert.equal(hero.manualHold, true);

  // 10 consecutive in-range non-displacement casts must keep hold and <= 1 unit drift
  for (let i = 0; i < 10; i++) {
    hero.cooldowns.LN01 = 0;
    hero.mp = 2000;
    const err = match.command(0, { kind: "cast", id: "LN01", x: startX + 300, y: startY });
    assert.equal(err, undefined);
    for (let k = 0; k < 5; k++) match.tick();
    assert.equal(hero.manualHold, true, `Hold lost on cast ${i + 1}`);
    assert(Math.hypot(hero.x - startX, hero.y - startY) <= 1.0, "Hero drifted while holding");
  }

  // Out-of-range non-directional spell under H returns warning without spending mana/CD/moving
  const mpBefore = hero.mp;
  hero.cooldowns.LN01 = 0;
  const oorErr = match.command(0, { kind: "cast", id: "LN01", x: startX + 1800, y: startY });
  assert(oorErr && oorErr.includes("H удерживает позицию"), `Expected H warning, got ${oorErr}`);
  assert.equal(hero.mp, mpBefore, "Out-of-range under H must not spend mana");
  assert(!(hero.cooldowns.LN01 > match.e.time), "Out-of-range under H must not trigger CD");
  assert.equal(hero.manualHold, true);
  assert.equal(hero.pendingCast, null);

  // Explicit move clears H; Shift+Move queued after H advances
  match.command(0, { kind: "moveOnly", x: startX + 100, y: startY, queue: true });
  for (let k = 0; k < 20; k++) match.tick();
  assert(Math.hypot(hero.x - startX, hero.y - startY) > 10, "Shift+Move queued after H should advance");
  assert.equal(hero.manualHold, false);
  match.e.dispose();

  // Displacement spell (KH01) clears H
  const kh = new Match([{ name: "KH", hero: "H018" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const khh = kh.hero(0);
  kh.command(0, { kind: "learn", id: "KH01" });
  kh.command(0, { kind: "hold" });
  assert.equal(khh.manualHold, true);
  assert(!kh.command(0, { kind: "cast", id: "KH01", x: khh.x + 500, y: khh.y }));
  assert.equal(khh.manualHold, false, "Displacement KH01 must clear hold");
  kh.e.dispose();
});

test("Stage 1.4: per-rank geometry for KH01/KH04/cones and exact auto-attack reach (144 vs 145)", () => {
  // KH01 ranks 1/2/3 travel = 600/700/800
  const kh = new Match([{ name: "KH", hero: "H018" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const khh = kh.hero(0);
  khh.level = 10;
  khh.skillPoints = 10;
  for (const [rank, expected] of [[1, 600], [2, 700], [3, 800]]) {
    kh.command(0, { kind: "learn", id: "KH01" });
    const info = kh.abilityInfo(khh).find((a) => a.id === "KH01");
    assert.equal(info.range, expected, `KH01 rank ${rank} range`);
    assert.equal(info.travel, expected, `KH01 rank ${rank} travel`);
    assert.equal(info.area, 165);
    assert.equal(info.shape, "dash");
  }
  kh.command(0, { kind: "learn", id: "KH04" });
  const kh04 = kh.abilityInfo(khh).find((a) => a.id === "KH04");
  assert.equal(kh04.shape, "boomerang");
  assert.equal(kh04.travel, 850);
  assert.equal(kh04.minTravel, 520);
  assert.equal(kh04.area, 220);
  kh.e.dispose();

  // Cones expose shape="cone", angle, area, closeRadius
  for (const [heroId, skillId] of [
    ["H00R", "SB02"],
    ["H01I", "SL02"],
    ["H024", "LN02"],
    ["H017", "SA01"],
    ["E00C", "PS02"],
  ]) {
    const m = new Match([{ name: "T", hero: heroId }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
    const u = m.hero(0);
    u.level = 10;
    u.skillPoints = 10;
    assert(!m.command(0, { kind: "learn", id: skillId }), `Failed to learn ${skillId}`);
    const info = m.abilityInfo(u).find((a) => a.id === skillId);
    assert.equal(info.shape, "cone", `${skillId} shape`);
    assert(info.area >= 280 && info.angle > 0 && info.closeRadius >= 0, `${skillId} cone geometry: ${JSON.stringify(info)}`);
    m.e.dispose();
  }

  // Exact auto-attack reach: Tanya (range 128) vs n008 (collision 16) => 144 hits, 145 doesn't under H
  const m = new Match([{ name: "Tanya", hero: "H00M" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const hero = m.hero(0);
  m.e.move(hero.id, 0, 0);
  m.command(0, { kind: "hold" });
  const enemyId = m.e.api.CreateUnit(m.e.players[11], four("n008"), 145, 0, 180);
  const enemy = m.e.units.get(enemyId);
  enemy.paused = true;
  const hpStart = enemy.hp;
  for (let i = 0; i < 45; i++) m.tick();
  assert.equal(enemy.hp, hpStart, "Enemy at distance 145 must NOT be hit by 128+16=144 reach under H");
  m.e.move(enemyId, 144, 0);
  for (let i = 0; i < 60; i++) m.tick();
  assert(enemy.hp < hpStart, "Enemy at distance 144 MUST be hit by 128+16=144 reach under H");
  m.e.dispose();
});

test("Stage 2 & 3: Russian names in logs, Antokha W circular 220 cleave, I032 recipe split, rules snapshot", () => {
  // Catalog I032 split
  const i032 = pub.items.I032;
  assert.equal(i032.recipePrice, 100);
  assert.equal(i032.totalPrice, 220);
  assert.equal(i032.components.length, 2);
  assert.equal(i032.components[0].gold + i032.components[1].gold, 120);

  // Russian hero names via GetUnitName (no donor names)
  const m = new Match([{ name: "Tanya", hero: "H00M" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const h = m.hero(0);
  const unitName = m.e.api.GetUnitName(h.id);
  assert.equal(unitName, "Таня Забраева");
  assert(!unitName.includes("Горец"));
  const snap = m.snapshot();
  assert(snap.rules && typeof snap.rules.mages === "boolean" && typeof snap.rules.barrels === "number");
  m.e.dispose();

  // Antokha AV02 circular 220 cleave hits enemy directly behind the hero
  const av = new Match([{ name: "Antokha", hero: "N0A3" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const avh = av.hero(0);
  avh.level = 5;
  avh.skillPoints = 5;
  assert(!av.command(0, { kind: "learn", id: "AV02" }));
  av.e.move(avh.id, 0, 0);
  const frontId = av.e.api.CreateUnit(av.e.players[11], four("n008"), 90, 0, 180);
  const behindId = av.e.api.CreateUnit(av.e.players[11], four("n008"), -160, 0, 0);
  const behind = av.e.units.get(behindId);
  const hpBehind = behind.hp;
  av.command(0, { kind: "attack", target: frontId });
  for (let i = 0; i < 60; i++) av.tick();
  assert(behind.hp < hpBehind, `Antokha AV02 should cleave enemy behind hero within 220 radius (hp=${behind.hp}/${hpBehind})`);
  av.e.dispose();
});

test("Stage 4: Solo Experiments A (mage 0.7s first-shot telegraph interrupted by stun) and B (Zakirov lv1 E) work strictly in solo", () => {
  // Experiment A: solo Standard Wave 1 mage delays first shot by 0.7s and stun resets it
  const mA = new Match(
    [{ name: "KH", hero: "H018" }],
    { difficulty: 2, heroSkins: loadHeroSkins(), soloExperiments: { wave1MageTelegraph: true } },
    11,
  );
  const hero = mA.hero(0);
  mA.e.g.Vr = 1;
  mA.e.move(hero.id, 0, 1000);
  const mageId = mA.e.api.CreateUnit(mA.e.players[11], four("n05J"), 350, 1000, 180);
  const mage = mA.e.units.get(mageId);
  const hp0 = hero.hp;
  // Advance 0.5s (15 ticks) — mage should still be telegraphing, hero untouched
  for (let i = 0; i < 15; i++) mA.tick();
  assert(mage.firstShotTelegraphUntil > mA.e.time, "Mage should be telegraphing first shot");
  assert.equal(hero.hp, hp0, "Hero should not take first mage shot during 0.7s telegraph");
  // Stun the mage -> telegraph resets
  mage.buffs.stun = { until: mA.e.time + 0.3 };
  mA.tick();
  assert.equal(mage.firstShotTelegraphUntil, 0, "Stun must interrupt mage telegraph");
  // After stun expires + > 0.7s, mage fires normally
  for (let i = 0; i < 45; i++) mA.tick();
  assert.equal(mage.firstShotDone, true, "Mage should fire after telegraph completes");
  mA.e.dispose();

  // Experiment B: Zakirov lv1 E allowed in solo when enabled, blocked in co-op
  const mB = new Match(
    [{ name: "ZK", hero: "H00F" }],
    { difficulty: 2, heroSkins: loadHeroSkins(), soloExperiments: { zakirovSoloLevel1E: true } },
    11,
  );
  assert.equal(mB.command(0, { kind: "learn", id: "ZK03" }), undefined, "Zakirov should learn ZK03 at lv1 in solo exp B");
  mB.e.dispose();

  const mBCoop = new Match(
    [{ name: "ZK", hero: "H00F" }, { name: "Tanya", hero: "H00M" }],
    { difficulty: 2, heroSkins: loadHeroSkins(), soloExperiments: { zakirovSoloLevel1E: true } },
    11,
  );
  assert(mBCoop.command(0, { kind: "learn", id: "ZK03" }), "Co-op must NOT allow Zakirov ZK03 at lv1");
  mBCoop.e.dispose();
});

test("Arena perimeter stone walls block hero movement while all 4 gates remain open; wave creeps move at 0.85x", () => {
  const m = new Match([{ name: "Tanya", hero: "H00M" }], { difficulty: 2, heroSkins: loadHeroSkins() }, 11);
  const { nav } = m.e;
  // All 4 stone wall segments must be non-walkable
  assert.equal(nav.walkable(800, 2816, 0), false, "North stone wall must block");
  assert.equal(nav.walkable(800, -896, 0), false, "South stone wall must block");
  assert.equal(nav.walkable(-2176, 2000, 0), false, "West stone wall must block");
  assert.equal(nav.walkable(2032, 2000, 0), false, "East stone wall must block");
  // All 4 arena gates must stay open
  assert.equal(nav.walkable(0, 2816, 0), true, "North gate must remain open");
  assert.equal(nav.walkable(0, -896, 0), true, "South gate must remain open");
  assert.equal(nav.walkable(-2176, 960, 0), true, "West gate must remain open");
  assert.equal(nav.walkable(2032, 960, 0), true, "East gate must remain open");

  // All 3 wave creep spawn boxes must be completely clear of perimeter walls
  for (const [name, x1, x2, y1, y2] of [
    ["North spawn", -186, 314, 2499, 2749],
    ["West spawn", -2109, -1859, 324, 824],
    ["East spawn", 1609, 1859, 974, 1474],
  ]) {
    for (let x = x1; x <= x2; x += 32) {
      for (let y = y1; y <= y2; y += 32) {
        assert.equal(nav.walkable(x, y, 0), true, `${name} must not overlap walls at (${x},${y})`);
      }
    }
  }

  // CreateUnit pushes ground combat units out of blocked wall cells
  const pushedId = m.e.api.CreateUnit(m.e.players[11], four("n008"), 800, 2816, 0);
  const pushed = m.e.units.get(pushedId);
  assert.equal(nav.walkable(pushed.x, pushed.y, 0), true, "Spawned creep must be nudged to a walkable cell");

  // Hero cannot walk through the east stone wall
  const h = m.hero(0);
  m.e.move(h.id, 1880, 2000);
  m.command(0, { kind: "moveOnly", x: 2200, y: 2000 });
  for (let i = 0; i < 60; i++) m.tick();
  assert(h.x < 1984, `Hero should stop before east stone wall, got x=${h.x}`);

  // Wave creep speed is 0.85x (300 -> 255), hero speed stays 250
  assert.equal(m.e.api.calc(h).speed, 250);
  const spiderId = m.e.api.CreateUnit(m.e.players[11], four("n008"), 0, 960, 0);
  assert.equal(m.e.api.calc(m.e.units.get(spiderId)).speed, 255);
  m.e.dispose();
});
