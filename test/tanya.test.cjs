"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Match } = require("../src/game/match.cjs");
const { data, four, list } = require("../src/engine/data.cjs");
const { loadHeroSkins } = require("../src/game/hero-skins.cjs");
const { refresh } = require("../src/engine/auras.cjs");

test("bundled hero profiles accept partial local overrides and a global off switch", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "arena-skins-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "heroes.json"), JSON.stringify({
    H00M: { name: "Таня", abilities: { A0JI: { icon: "icons/book.png" } } }
  }));
  const skins = loadHeroSkins(dir, false);
  assert.equal(skins.H00M.name, "Таня");
  assert.equal(skins.H00M.abilities.A0JI.name, "Академический долг");
  assert.equal(skins.H00M.abilities.A0JI.modIcon, "icons/book.png");
  assert.equal(skins.E00C.name, "Pono Sina");
  for (const hero of Object.values(skins))
    assert.ok(fs.existsSync(path.join(__dirname, "..", hero.portrait)));
  assert.deepEqual(loadHeroSkins(dir, true), {});
});

test("Tanya's aura, level scaling and six-second guard apply all three ranks", (t) => {
  const match = new Match([{ hero: "H00M" }], { heroSkins: loadHeroSkins(null, false) }, 11);
  const { e } = match, hero = match.hero(0);
  t.after(() => e.dispose());
  assert.deepEqual(list(hero.def.heroAbilList), ["A0JI","TZ01","TZ02","TZ03","A001"]);
  assert.equal(data.units.H00M.heroAbilList, "A0JI,A0Y8,A0AL,A0AT,A001");
  e.api.SetHeroLevel(hero.id, 50, false);
  const base = e.api.calc(hero);
  e.api.SetUnitPosition(hero.id, 100, -500);
  const enemy = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 750, -500, 0));
  const armor = e.api.calc(enemy).armor;
  for (let rank = 1; rank <= 3; rank++) {
    for (const id of ["TZ01","TZ02","TZ03"])
      assert.equal(match.command(0, { kind:"learn", id }), undefined);
    refresh(e);
    assert.equal(e.api.calc(enemy).armor, armor - 3 * rank);
    assert.equal(e.api.calc(hero).hp, base.hp + (10 + 5 * rank) * 50);
    assert.equal(e.api.calc(hero).speed, base.speed * 0.9);
    assert.equal(match.snapshot().units.find(u => u.id === hero.id).belly, 1.4);
    hero.mp = 500;
    hero.cooldowns.TZ03 = 0;
    assert.equal(match.command(0, {kind:"cast",id:"TZ03"}), undefined);
    assert.equal(hero.mp, 500 - [130,150,170][rank-1]);
    assert.equal(hero.cooldowns.TZ03 - e.time, [100,90,80][rank-1]);
    hero.hp = 1000;
    e.api.UnitDamageTarget(enemy.id, hero.id, 100, true, false, 1, 26, 0);
    assert.equal(hero.hp, 900 + [40,55,70][rank-1] + [20,35,50][rank-1]);
    e.time += 6;
    hero.hp = 1000;
    e.api.UnitDamageTarget(enemy.id, hero.id, 100, false, false, 0, 26, 0);
    assert.equal(hero.hp, 900);
  }
  e.api.SetUnitPosition(enemy.id, 900, -500);
  refresh(e);
  assert.equal(e.api.calc(enemy).armor, armor);
});
