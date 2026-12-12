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

const HERO_SPECS = [
  { id: "E00S", name: "Джонни Наркоман", role: "Убийца", primary: "AGI", ranged: false, glb: "johnny_narkoman.glb", skills: ["JN01", "JN02", "JN03", "JN04"] },
  { id: "H00R", name: "Сибагат", role: "Керри", primary: "INT", ranged: true, glb: "sibagat.glb", skills: ["SB01", "SB02", "SB03", "SB04"] },
  { id: "H00F", name: "Трактор Закиров", role: "Поддержка", primary: "STR", ranged: false, glb: "traktor_zakirov.glb", skills: ["ZK01", "ZK02", "ZK03", "ZK04"] },
  { id: "H01I", name: "Сунь Хуй Ляо", role: "Керри", primary: "AGI", ranged: false, glb: "sun_hui_liao.glb", skills: ["SL01", "SL02", "SL03", "SL04"] },
  { id: "H024", name: "Латфуллин Нечистый", role: "Маг", primary: "INT", ranged: true, glb: "latfullin_nechisty.glb", skills: ["LN01", "LN02", "LN03", "LN04"] },
  { id: "H017", name: "Сержант Аглиев", role: "Танк", primary: "STR", ranged: false, glb: "serzhant_agliev.glb", skills: ["SA01", "SA02", "SA03", "SA04"] },
  { id: "N0A3", name: "Антоха Васильевский", role: "Керри", primary: "STR", ranged: false, glb: "antokha_vasilevsky.glb", skills: ["AV01", "AV02", "AV03", "AV04"] },
];

function spawnDummyEnemy(e, x, y, hp = 5000) {
  const foe = e.obj(e.api.CreateUnit(e.players[11], four("n008"), x, y, 180));
  foe.def = { ...foe.def, HP: hp };
  e.api.invalidate(foe);
  foe.hp = hp;
  return foe;
}

test("All 7 new hero skins, portraits, GLBs, attributes and ability overrides are properly registered", () => {
  const skins = loadHeroSkins(null, false);
  for (const spec of HERO_SPECS) {
    const skin = skins[spec.id];
    assert.ok(skin, `Missing skin for ${spec.id}`);
    assert.equal(skin.name, spec.name);
    assert.equal(skin.role, spec.role);
    assert.equal(data.units[spec.id].Primary, spec.primary);
    if (spec.ranged) assert(Number(data.units[spec.id].rangeN1) > 200, `${spec.name} should be ranged`);
    else assert(Number(data.units[spec.id].rangeN1) <= 150, `${spec.name} should be melee`);
    assert.ok(fs.existsSync(path.join(__dirname, "..", skin.portrait)), `Missing portrait ${skin.portrait}`);
    assert.ok(fs.existsSync(path.join(__dirname, "../client-godot/art/heroes", spec.glb)), `Missing GLB ${spec.glb}`);
    assert.deepEqual(Object.values(skin.abilityOverrides), spec.skills);
  }
  for (const extra of ["bio_pigeon.glb", "sanitar.glb", "zhiguli.glb"]) {
    assert.ok(fs.existsSync(path.join(__dirname, "../client-godot/art/heroes", extra)), `Missing extra GLB ${extra}`);
  }
});

test("Джонни Наркоман (E00S) Q/W/E/R mechanics", (t) => {
  const match = new Match([{ hero: "E00S", name: "Джонни" }], { heroSkins: loadHeroSkins(null, false) }, 11);
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  e.api.SetHeroLevel(hero.id, 15, false);
  for (const id of ["JN01", "JN02", "JN03", "JN04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  e.api.SetUnitPosition(hero.id, 0, -400);
  const foe = spawnDummyEnemy(e, 300, -400);

  // Q: Фак из-за угла
  hero.mp = 500;
  const foeHp0 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "JN01", target: foe.id, x: foe.x, y: foe.y }), undefined);
  assert(foe.hp < foeHp0, "JN01 should damage target");
  assert.ok(hero.buffs.movePercent, "JN01 should grant move speed boost");

  // W: Меня здесь нет (invis + regen)
  hero.hp = hero.hp * 0.5;
  const hpBeforeInvis = hero.hp;
  assert.equal(match.command(0, { kind: "cast", id: "JN02" }), undefined);
  assert.ok(hero.buffs.windwalk, "JN02 should grant invisibility");
  const snapInvis = match.snapshot();
  assert.ok(validateState(snapInvis), JSON.stringify(validateState.errors));
  assert.equal(snapInvis.units.find((u) => u.id === hero.id).invis, true);
  for (let i = 0; i < 15; i++) match.tick();
  assert(hero.hp > hpBeforeInvis + 10, "JN02 should accelerate HP regen while invisible");

  // E: Закинуться экстази (AS + MS)
  assert.equal(match.command(0, { kind: "cast", id: "JN03" }), undefined);
  assert.ok(hero.buffs.haste && hero.buffs.movePercent, "JN03 should grant AS and MS");

  // R: ХИХИХИХИХИ (high evasion)
  assert.equal(match.command(0, { kind: "cast", id: "JN04" }), undefined);
  assert(e.api.calc(hero).evasion >= 0.65, "JN04 should grant high evasion");
});

test("Сибагат (H00R) Q/W/E/R mechanics (summons + cone + mass frenzy)", (t) => {
  const match = new Match([{ hero: "H00R", name: "Сибагат" }], { heroSkins: loadHeroSkins(null, false) }, 11);
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  e.api.SetHeroLevel(hero.id, 15, false);
  for (const id of ["SB01", "SB02", "SB03", "SB04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  e.api.SetUnitPosition(hero.id, 0, -400);
  const foe = spawnDummyEnemy(e, 200, -400);
  hero.mp = 800;

  // Q: Био-голуби (2 summons)
  assert.equal(match.command(0, { kind: "cast", id: "SB01" }), undefined);
  const pigeons = [...e.units.values()].filter((u) => u.sibagatKind === "pigeon" && !u.dead);
  assert.equal(pigeons.length, 2);

  // E: Санитары (2 summons)
  assert.equal(match.command(0, { kind: "cast", id: "SB03" }), undefined);
  const orderlies = [...e.units.values()].filter((u) => u.sibagatKind === "sanitar" && !u.dead);
  assert.equal(orderlies.length, 2);

  // W: Трудовая книжка
  const hp0 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "SB02", x: foe.x, y: foe.y }), undefined);
  assert(foe.hp < hp0, "SB02 should damage enemies in front");

  // R: Массовое обострение
  assert.equal(match.command(0, { kind: "cast", id: "SB04" }), undefined);
  assert.ok(hero.buffs.haste && hero.buffs.attackPercent);
  assert.ok(pigeons.every((p) => p.buffs.haste && p.buffs.attackPercent));
  assert.ok(orderlies.every((o) => o.buffs.haste && o.buffs.attackPercent));
  assert.ok(validateState(match.snapshot()), JSON.stringify(validateState.errors));
});

test("Трактор Закиров (H00F) Q/W/E/R mechanics", (t) => {
  const match = new Match(
    [{ hero: "H00F", name: "Закиров" }, { hero: "N0A0", name: "Союзник" }],
    { heroSkins: loadHeroSkins(null, false) },
    11,
  );
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  const ally = match.hero(1);
  e.api.SetHeroLevel(hero.id, 15, false);
  for (const id of ["ZK01", "ZK02", "ZK03", "ZK04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  e.api.SetUnitPosition(hero.id, 0, -400);
  e.api.SetUnitPosition(ally.id, 350, -400);
  const foe = spawnDummyEnemy(e, 180, -400);
  for (let i = 0; i < 12; i++) match.tick();

  // Q: Ушные колеса (aura armor + evasion)
  assert(e.api.calc(ally).evasion >= 0.10, "ZK01 aura should grant evasion to ally");

  // W: Взять на буксир (pull + dispel + STR shield)
  ally.buffs.stun = { until: e.time + 5, power: 0 };
  hero.mp = 800;
  assert.equal(match.command(0, { kind: "cast", id: "ZK02", target: ally.id, x: ally.x, y: ally.y }), undefined);
  assert(Math.hypot(ally.x - hero.x, ally.y - hero.y) <= 100, "ZK02 should pull ally close");
  assert.equal(ally.buffs.stun, undefined, "ZK02 should dispel stun");
  assert.ok(ally.buffs.hpShield && ally.buffs.hpShield.power > 100, "ZK02 should grant STR-scaling shield");
  const allyHp = ally.hp;
  e.api.UnitDamageTarget(foe.id, ally.id, 80, true, false, 1, 4, 0);
  assert.equal(ally.hp, allyHp, "Shield should absorb damage");

  // E: Дизельный выхлоп (slow + blind + DoT)
  const foeHp0 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "ZK03" }), undefined);
  for (let i = 0; i < 15; i++) match.tick();
  assert(foe.hp < foeHp0, "ZK03 should deal DoT");
  assert.ok(foe.buffs.slow && foe.buffs.blind, "ZK03 should slow and blind");

  // R: Все на Сабантуй (global AS + MS)
  assert.equal(match.command(0, { kind: "cast", id: "ZK04" }), undefined);
  assert.ok(hero.buffs.haste && ally.buffs.haste && ally.buffs.movePercent);
  assert.ok(validateState(match.snapshot()), JSON.stringify(validateState.errors));
});

test("Сунь Хуй Ляо (H01I) Q/W/E/R mechanics", (t) => {
  const match = new Match([{ hero: "H01I", name: "Сунь" }], { heroSkins: loadHeroSkins(null, false) }, 11);
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  e.api.SetHeroLevel(hero.id, 15, false);
  e.api.SetUnitPosition(hero.id, 0, -400);
  const foe = spawnDummyEnemy(e, 180, -400);
  const armorBefore = e.api.calc(foe).armor;
  for (const id of ["SL01", "SL02", "SL03", "SL04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  for (let i = 0; i < 12; i++) match.tick();

  // E: Ущербная аура (-armor on nearby enemy)
  assert(e.api.calc(foe).armor < armorBefore, "SL03 should reduce enemy armor");

  // Q: Закинуться спиртом (+HP +attack)
  hero.mp = 800;
  const maxHp0 = e.api.calc(hero).hp;
  const atk0 = e.api.calc(hero).atk;
  assert.equal(match.command(0, { kind: "cast", id: "SL01" }), undefined);
  assert(e.api.calc(hero).hp > maxHp0 + 150);
  assert(e.api.calc(hero).atk > atk0 + 20);

  // W: Пьяный кулак (damage + knockback + stun)
  const fx0 = foe.x, fhp0 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "SL02", x: foe.x, y: foe.y }), undefined);
  assert(foe.hp < fhp0 && foe.x > fx0 && foe.buffs.stun);

  // R: Проверка аккордов (pulsing magic waves + stun)
  e.api.SetUnitPosition(foe.id, 200, -400);
  delete foe.buffs.stun;
  const fhp1 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "SL04" }), undefined);
  for (let i = 0; i < 20; i++) match.tick();
  assert(foe.hp < fhp1 && foe.buffs.stun, "SL04 should pulse damage and stun");
});

test("Латфуллин Нечистый (H024) Q/W/E/R mechanics (including Запасной пакет & Старший брат)", (t) => {
  const match = new Match([{ hero: "H024", name: "Латфуллин" }], { heroSkins: loadHeroSkins(null, false) }, 11);
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  e.api.SetHeroLevel(hero.id, 15, false);
  for (const id of ["LN01", "LN02", "LN03", "LN04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  e.api.SetUnitPosition(hero.id, 0, -400);
  const foe = spawnDummyEnemy(e, 260, -400);
  hero.mp = 800;

  // Q: Чёрный пакет (AoE magic + slow)
  const hp0 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "LN01", x: foe.x, y: foe.y }), undefined);
  assert(foe.hp < hp0 && foe.buffs.slow);

  // W: Грязевой плевок (cone magic + blind)
  const hp1 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "LN02", x: foe.x, y: foe.y }), undefined);
  assert(foe.hp < hp1 && foe.buffs.blind);

  // E: Запасной пакет (cheat-death passive)
  hero.hp = 50;
  e.api.UnitDamageTarget(foe.id, hero.id, 5000, false, false, 0, 26, 0);
  assert.equal(hero.dead, false, "LN03 should prevent fatal damage");
  assert(hero.hp >= e.api.calc(hero).hp * 0.30, "LN03 should restore HP");
  assert(hero.cooldowns.LN03 > e.time, "LN03 should go on cooldown");

  // R: Старший брат (Zhiguli prop + banner stun & damage)
  const hp2 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "LN04", x: foe.x, y: foe.y }), undefined);
  const snap = match.snapshot();
  assert.ok(validateState(snap), JSON.stringify(validateState.errors));
  assert.ok(snap.props.some((p) => p.form === "zhiguli"), "Zhiguli prop should spawn");
  for (let i = 0; i < 35; i++) match.tick();
  assert(foe.hp < hp2 && foe.buffs.stun, "LN04 banners should stun and damage");
});

test("Сержант Аглиев (H017) Q/W/E/R mechanics", (t) => {
  const match = new Match(
    [{ hero: "H017", name: "Аглиев" }, { hero: "N0A0", name: "Союзник" }],
    { heroSkins: loadHeroSkins(null, false) },
    11,
  );
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  const ally = match.hero(1);
  e.api.SetHeroLevel(hero.id, 15, false);
  const baseRegen = e.api.calc(hero).regen;
  const baseManaRegen = e.api.calc(hero).manaRegen;
  for (const id of ["SA01", "SA02", "SA03", "SA04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  e.api.SetUnitPosition(hero.id, 0, -400);
  e.api.SetUnitPosition(ally.id, 150, -400);
  const foe = spawnDummyEnemy(e, 240, -400);
  hero.mp = 800;

  // E: Деревенская закалка (2x HP & MP regen)
  assert(e.api.calc(hero).regen >= baseRegen * 2, "SA03 should at least double HP regen");
  assert(e.api.calc(hero).manaRegen >= baseManaRegen * 2, "SA03 should at least double MP regen");

  // Q: Медовый залп (root + magic DoT)
  const hp0 = foe.hp;
  assert.equal(match.command(0, { kind: "cast", id: "SA01", x: foe.x, y: foe.y }), undefined);
  assert.ok(foe.buffs.root, "SA01 should root enemy");
  for (let i = 0; i < 20; i++) match.tick();
  assert(foe.hp < hp0, "SA01 should deal honey DoT");

  // W: Прыжок трезвости (leap + AoE stun)
  e.api.SetUnitPosition(foe.id, 420, -400);
  assert.equal(match.command(0, { kind: "cast", id: "SA02", x: 400, y: -400 }), undefined);
  assert(Math.hypot(hero.x - 400, hero.y - -400) < 40, "SA02 should leap to target area");
  assert.ok(foe.buffs.stun, "SA02 should stun nearby enemies");

  // R: Медовая Заправка (huge heal on self or ally)
  hero.hp = 100;
  assert.equal(match.command(0, { kind: "cast", id: "SA04", target: hero.id, x: hero.x, y: hero.y }), undefined);
  assert(hero.hp > 500, "SA04 should massively heal target");
});

test("Антоха Васильевский (N0A3) Q/W/E/R mechanics", (t) => {
  const match = new Match(
    [{ hero: "N0A3", name: "Антоха" }, { hero: "N0A0", name: "Союзник" }],
    { heroSkins: loadHeroSkins(null, false) },
    11,
  );
  const { e } = match;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  const ally = match.hero(1);
  e.api.SetHeroLevel(hero.id, 15, false);
  for (const id of ["AV01", "AV02", "AV03", "AV04"]) assert.equal(match.command(0, { kind: "learn", id }), undefined);
  e.api.SetUnitPosition(hero.id, 0, -400);
  e.api.SetUnitPosition(ally.id, 150, -400);
  const foe1 = spawnDummyEnemy(e, 260, -400);
  const foe2 = spawnDummyEnemy(e, 320, -400);
  hero.mp = 800;

  // W: Размах грифом (cleave passive)
  assert(e.api.calc(hero).cleave >= 0.35, "AV02 should grant cleave");

  // Q: Бросок гири (AoE physical damage + stun)
  const hp1 = foe1.hp, hp2 = foe2.hp;
  assert.equal(match.command(0, { kind: "cast", id: "AV01", target: foe1.id, x: foe1.x, y: foe1.y }), undefined);
  assert(foe1.hp < hp1 && foe2.hp < hp2, "AV01 should damage target and nearby enemy");
  assert.ok(foe1.buffs.stun && foe2.buffs.stun, "AV01 should stun enemies in radius");

  // E: Дворовая закалка (+armor +MS to self and allies)
  const allyArmor0 = e.api.calc(ally).armor;
  assert.equal(match.command(0, { kind: "cast", id: "AV03" }), undefined);
  assert(e.api.calc(ally).armor >= allyArmor0 + 5);
  assert.ok(hero.buffs.movePercent && ally.buffs.movePercent);

  // R: На массе (massive damage up, slight AS down)
  const atk0 = e.api.calc(hero).atk;
  const haste0 = e.api.calc(hero).haste;
  assert.equal(match.command(0, { kind: "cast", id: "AV04" }), undefined);
  assert(e.api.calc(hero).atk > atk0 * 1.8, "AV04 should greatly increase attack damage");
  assert(e.api.calc(hero).haste < haste0, "AV04 should slightly reduce attack speed");
  assert.ok(validateState(match.snapshot()), JSON.stringify(validateState.errors));
});
