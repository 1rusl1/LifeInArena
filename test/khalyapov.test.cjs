"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Ajv = require("ajv");
const { Match } = require("../src/game/match.cjs");
const { data, four, list } = require("../src/engine/data.cjs");
const { loadHeroSkins } = require("../src/game/hero-skins.cjs");
const schema = require("../docs/protocol/arena-v1.json");

const ajv = new Ajv({ strict: false }).addSchema(schema, "arena");
const validateState = ajv.compile({ $ref: "arena#/definitions/matchState" });

test("Captain Khalyapov skin attaches to H018 (Agility Melee Carry) and reverts when disabled", () => {
  const skins = loadHeroSkins(null, false);
  assert.equal(skins.H018.name, "Капитан Халяпов");
  assert.equal(skins.H018.role, "Керри");
  assert.equal(data.units.H018.Primary, "AGI");
  assert(data.units.H018.rangeN1 <= 150);
  assert.ok(fs.existsSync(path.join(__dirname, "..", skins.H018.portrait)));
  assert.equal(data.units.H018.heroAbilList, "A143,A144,A0PQ,A145,A001");
  assert.deepEqual(loadHeroSkins(null, true), {});
});

test("Captain Khalyapov Q (Дай газу), W (Прокатимся?), E (Моя остановка), and R (Последний рейс) work as described", (t) => {
  const match = new Match(
    [{ hero: "H018", name: "Халяпов" }, { hero: "N0A0", name: "Лучница" }],
    { heroSkins: loadHeroSkins(null, false) },
    11,
  );
  const { e } = match;
  t.after(() => e.dispose());
  const cap = match.hero(0);
  const ally = match.hero(1);

  assert.deepEqual(list(cap.def.heroAbilList), ["KH01", "KH02", "KH03", "KH04", "A001"]);
  e.api.SetHeroLevel(cap.id, 15, false);
  for (const id of ["KH01", "KH02", "KH03", "KH04"]) {
    assert.equal(match.command(0, { kind: "learn", id }), undefined);
  }

  // Place Captain Khalyapov, Ally, and test enemies in open center of arena
  e.api.SetUnitPosition(cap.id, 0, -400);
  e.api.SetUnitPosition(ally.id, 0, -250);
  const enemy1 = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 300, -400, 180));
  const enemy2 = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 520, -400, 180));
  enemy1.hp = 4000; enemy1.def = { ...enemy1.def, HP: 4000 }; e.api.invalidate(enemy1); enemy1.hp = 4000;
  enemy2.hp = 4000; enemy2.def = { ...enemy2.def, HP: 4000 }; e.api.invalidate(enemy2); enemy2.hp = 4000;

  // --- 1. W: Прокатимся? ---
  cap.mp = 500;
  assert.equal(match.command(0, { kind: "cast", id: "KH02", target: ally.id, x: ally.x, y: ally.y }), undefined);
  assert.equal(cap.busPassengerId, ally.id);
  assert.ok(ally.buffs.busPassenger);
  assert.equal(ally.fly, 105);
  assert.equal(ally.x, cap.x);
  assert.equal(ally.y, cap.y);
  assert.equal(match.snapshot().units.find((u) => u.id === ally.id).busPassenger, true);

  // Passenger takes ZERO damage while riding on the bus
  const allyHpBefore = ally.hp;
  const hitResult = e.api.UnitDamageTarget(enemy1.id, ally.id, 350, true, false, 1, 4, 0);
  assert.equal(hitResult, false);
  assert.equal(ally.hp, allyHpBefore);

  // Passenger can freely attack enemies while riding on the bus!
  const enemy1HpBefore = enemy1.hp;
  ally.target = enemy1.id;
  for (let i = 0; i < 30; i++) match.tick();
  assert(enemy1.hp < enemy1HpBefore, "Passenger should damage enemy while riding on the bus");
  assert.equal(ally.hp, allyHpBefore, "Passenger should still take zero damage");

  // --- 2. Q: Дай газу ---
  const capStartX = cap.x;
  const e1HpPreQ = enemy1.hp;
  const e2HpPreQ = enemy2.hp;
  cap.mp = 500;
  assert.equal(match.command(0, { kind: "cast", id: "KH01", x: 900, y: -400 }), undefined);
  for (let i = 0; i < 30; i++) match.tick();
  assert(cap.x > capStartX + 350, "Bus should accelerate forward");
  assert.equal(ally.x, cap.x, "Passenger moves together with the bus during Q charge");
  assert(enemy1.hp < e1HpPreQ, "Enemy 1 in path should be hit by Дай газу");
  assert(enemy2.hp < e2HpPreQ, "Enemy 2 in path should be hit by Дай газу");
  assert.ok(enemy1.buffs.stun || enemy2.buffs.stun, "Hit enemies should be stunned");

  // --- 3. E: Моя остановка ---
  e.api.SetUnitPosition(cap.id, 0, -400);
  e.api.SetUnitPosition(enemy1.id, 180, -400);
  delete enemy1.buffs.stun;
  const e1HpPreE = enemy1.hp;
  cap.mp = 500;
  assert.equal(match.command(0, { kind: "cast", id: "KH03" }), undefined);
  assert(enemy1.hp < e1HpPreE, "Моя остановка should damage nearby enemies");
  assert.ok(enemy1.buffs.stun && enemy1.buffs.stun.until > e.time + 1.0, "Моя остановка should stun nearby enemies");

  // --- 4. R: Последний рейс ---
  e.api.SetUnitPosition(cap.id, -200, -400);
  e.api.SetUnitPosition(enemy2.id, 220, -400);
  delete enemy2.buffs.stun;
  const e2HpPreR = enemy2.hp;
  cap.mp = 500;
  assert.equal(match.command(0, { kind: "cast", id: "KH04", x: 650, y: -400 }), undefined);
  // Passenger is safely dismounted when Khalyapov jumps off the bus
  assert.equal(cap.busPassengerId, 0);
  assert.equal(ally.fly, 0);
  // Khalyapov is off the bus (busAway: true) and standalone liaz_bus prop is active
  const snapMid = match.snapshot();
  assert.ok(validateState(snapMid), JSON.stringify(validateState.errors));
  assert.equal(snapMid.units.find((u) => u.id === cap.id).busAway, true);
  assert.ok(snapMid.props.some((p) => p.form === "liaz_bus"), "Standalone LIAZ bus prop should appear");

  // Wait for outbound sweep
  for (let i = 0; i < 20; i++) match.tick();
  const e2HpMidR = enemy2.hp;
  assert(e2HpMidR < e2HpPreR, "Outbound LIAZ should sweep and damage enemy");
  assert.ok(enemy2.buffs.stun, "Outbound LIAZ should stun enemy");

  // Place enemy2 directly on the return path so we verify return sweep too!
  e.api.SetUnitPosition(enemy2.id, 100, -400);
  // Wait for bus to reach target, turn around, and return to Khalyapov
  for (let i = 0; i < 70; i++) match.tick();
  assert(enemy2.hp < e2HpMidR, "Returning LIAZ should sweep enemies on the way back too");
  assert.equal(cap.busMission, null, "LIAZ should return to Captain Khalyapov");
  const snapEnd = match.snapshot();
  assert.ok(validateState(snapEnd), JSON.stringify(validateState.errors));
  assert.equal(snapEnd.units.find((u) => u.id === cap.id).busAway, undefined);
  assert.equal(snapEnd.props.some((p) => p.form === "liaz_bus"), false);
});
