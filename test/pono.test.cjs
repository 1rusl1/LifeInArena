"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { Match } = require("../src/game/match.cjs");
const { data, four, list } = require("../src/engine/data.cjs");
const { heroView } = require("../src/game/catalog.cjs");
const { parseHeroSkins } = require("../src/game/hero-skins.cjs");
const profile = require("./fixtures/pono-sina.json").E00C;

function fixture(t, manifest) {
  const match = new Match([{ hero: "E00C" }], { heroSkins: parseHeroSkins(manifest) }, 11);
  t.after(() => match.e.dispose());
  return { match, e: match.e, hero: match.hero(0) };
}

test("a cosmetic skin changes presentation and keeps the original ability slots", (t) => {
  const skin = { ...profile, abilityOverrides: {}, portrait: "portraits/pono.png", voice: "voice/pono/" };
  const { e, hero } = fixture(t, { E00C: skin });
  const original = data.units.E00C.heroAbilList;
  assert.equal(hero.def.heroAbilList, original);
  const view = heroView("E00C", e.heroSkins.E00C);
  assert.equal(view.name, "Pono Sina");
  assert.equal(view.person, "Pono Sina");
  assert.equal(view.portrait, "portraits/pono.png");
  assert.equal(view.voice, "voice/pono");
  assert.equal(view.skills[0].name, "Плевок дресни");
  assert.deepEqual(view.skills.map((skill) => skill.id), list(original));
  assert.equal(e.api.calc(hero).hp, 651);
  assert.equal(parseHeroSkins({ E00C: { portrait: "../secrets.png", voice: "https://example.com" } }).E00C.portrait, null);
});

test("the opt-in Pono skills learn in the donor slots and apply aura, blind and delayed magic damage", (t) => {
  const { match, e, hero } = fixture(t, { E00C: profile });
  assert.deepEqual(list(hero.def.heroAbilList), ["A06I", "PS01", "PS02", "PS03", "A001"]);
  assert(!list(data.units.E00C.heroAbilList).includes("PS01"));
  assert.equal(e.api.learn(hero.id, four("PS01")), false);
  e.api.SetHeroLevel(hero.id, 13, false);
  const maxBefore = e.api.calc(hero).hp;
  for (const id of ["PS01", "PS02", "PS03"])
    assert.equal(match.command(0, { kind: "learn", id }), undefined);
  assert.equal(e.api.calc(hero).hp, maxBefore + 100);
  e.api.SetUnitPosition(hero.id, 100, -500);
  const enemy = (x, y) => {
    const u = e.obj(e.api.CreateUnit(e.players[11], four("n008"), x, y, 0));
    u.paused = true;
    u.hp = 1500;
    u.permanentHp = 1500;
    e.api.invalidate(u);
    return u;
  };
  const front = enemy(220, -500);
  const back = enemy(-25, -500);
  const edge = enemy(480, -500);
  const outside = enemy(720, -500);
  hero.mp = 300;
  assert.equal(match.command(0, { kind: "cast", id: "PS02", x: 900, y: -500 }), undefined);
  const cone = match.e.events.findLast(event => event.skill === "PS02");
  assert.equal(cone.x,hero.x);
  assert.equal(cone.y,hero.y);
  assert.equal(cone.heading,Math.atan2(-500-hero.y,900-hero.x));
  assert.equal(front.buffs.blind.power, 0.6);
  assert.equal(back.buffs.blind, undefined);
  assert.equal(edge.buffs.blind, undefined);
  assert.equal(match.command(0, { kind: "cast", id: "PS03" }), undefined);
  assert.equal(hero.mp, 170);
  assert.equal(match.snapshot().units.find((u) => u.id === edge.id).mark, 5);
  assert(!match.snapshot().units.find((u) => u.id === outside.id).mark);
  const hp = [front, back, edge, outside].map((u) => u.hp);
  for (let i = 0; i < 45; i++) match.tick();
  assert(front.hp < hp[0]);
  assert(back.hp < hp[1]);
  assert.equal(edge.hp, hp[2]);
  for (let i = 0; i < 115; i++) match.tick();
  assert(edge.hp < hp[2]);
  assert.equal(outside.hp, hp[3]);
  assert(!match.snapshot().units.find((u) => u.id === edge.id).mark);
});

test("the cosmetic manifest leaves the full seed 11 campaign report unchanged", { timeout: 180000 }, async () => {
  const { execFile } = require("node:child_process");
  const { promisify } = require("node:util");
  const path = require("node:path");
  const campaign = path.resolve(__dirname, "../scripts/check-campaign.cjs");
  const { stdout } = await promisify(execFile)(process.execPath, [campaign, "--roster", "--cosmetic"]);
  assert.deepEqual(JSON.parse(stdout), require("./evidence/roster-seed11-easy.json"));
});

test("disabling the bundled skins reproduces the stage 1 reports", {timeout: 180000}, async () => {
  const run = require("node:util").promisify(require("node:child_process").execFile);
  for (const level of ["easy", "standard"]) {
    const flags = ["--roster", "--pono"];
    if (level === "standard") flags.push("--standard");
    const {stdout} = await run(process.execPath, [require.resolve("../scripts/check-campaign.cjs"), ...flags],
      {env: {...process.env, LIA_DISABLE_SKINS: "1"}});
    assert.deepEqual(JSON.parse(stdout), require("./evidence/roster-seed11-" + level + ".json"));
  }
});
