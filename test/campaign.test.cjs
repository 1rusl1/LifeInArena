"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Match } = require("../src/game/match.cjs");
const { data, four, list } = require("../src/engine/data.cjs");

const roster = (ids) =>
  ids.map((hero, i) => ({ name: "Гладиатор " + (i + 1), hero }));
const portals = [
  [64, 2624],
  [-1984, 576],
  [1734, 1224],
];
function pushIce(match) {
  const e = match.e,
    next = portals.findIndex((p, i) => !e.g.Ad[i + 1]);
  if (next < 0) return;
  // Every movable ice block owns a running timer. The map releases that timer when a portal closes.
  const table = e.obj(e.g.Ki).values;
  const rocks = Array.from(e.schedules.keys(), (h) =>
    e.obj(table.get(h)?.get(0)),
  ).filter((u) => u.type === "n02S" && !u.dead);
  if (!rocks.length) return;
  const [x, y] = portals[next];
  const distance = (u) => Math.hypot(x - u.x, y - u.y);
  const rock = rocks.reduce((best, u) =>
    distance(u) < distance(best) ? u : best,
  );
  const length = Math.max(1, distance(rock));
  for (let i = 1; i < match.roster.length; i++)
    e.api.SetUnitPosition(match.hero(i).id, -750, -2500);
  e.api.SetUnitPosition(
    match.hero(0).id,
    rock.x - (55 * (x - rock.x)) / length,
    rock.y - (55 * (y - rock.y)) / length,
  );
}
test("accelerated trigger regression for 30 waves, the ice portals and Orn's victory", () => {
  const m = new Match(roster(data.heroes.slice(0, 6)), { difficulty: 1 }, 42),
    e = m.e,
    waves = new Set();
  let portalsClosed = 0;
  try {
    for (let i = 0; i < 6; i++)
      m.command(i, { kind: "learn", id: list(m.hero(i).def.heroAbilList)[0] });
    for (let tick = 0; tick < 200000 && !m.result; tick++) {
      const wave = e.g.Vr;
      if (wave > 0 && wave <= 30) waves.add(wave);
      if (m.prep()) for (let i = 0; i < 6; i++) m.command(i, { kind: "skip" });
      // Accelerate combat in this regression fixture only. Wave counts, transitions,
      // duels, the altar, portals, bosses and victory all run through map triggers.
      for (let i = 0; i < 6; i++) {
        const hero = m.hero(i);
        if (!hero.dead && !e.g.vi) {
          hero.hp = e.api.calc(hero).hp;
          hero.invul = true;
        } else hero.invul = false;
      }
      const released =
        wave % 5 !== 0 || e.obj(e.g.GA).enabled || e.obj(e.g.hA).enabled;
      if (released && tick % 4 === 0)
        for (const enemy of [...e.units.values()]) {
          if (
            !enemy.paused &&
            enemy.owner === e.players[11] &&
            !enemy.dead &&
            !enemy.hidden &&
            !enemy.invul &&
            !enemy.abilities.Aloc &&
            enemy.def.weapsOn
          )
            e.api.UnitDamageTarget(
              m.hero(0).id,
              enemy.id,
              Math.max(500, enemy.hp * 0.35),
              true,
              false,
              6,
              26,
            );
        }
      if (wave === 26) {
        pushIce(m);
        portalsClosed = Math.max(portalsClosed, e.g.Nd);
      }
      m.tick();
    }
    assert.equal(waves.size, 30);
    assert.equal(portalsClosed, 3);
    assert.equal(m.result, "victory");
    assert.deepEqual(Object.values(e.results), [0, 0, 0, 0, 0, 0]);
  } finally {
    e.dispose();
  }
});
test("all 96 selected heroes learn skills and execute available orders without interrupting the match", () => {
  for (let start = 0; start < data.heroes.length; start += 6) {
    const team = roster(data.heroes.slice(start, start + 6)),
      m = new Match(team, { difficulty: 1 }, 326),
      e = m.e;
    try {
      for (const [i, p] of team.entries()) {
        const hero = m.hero(i);
        assert.equal(hero.type, p.hero);
        e.api.SetHeroLevel(hero.id, 50, false);
        for (const id of list(hero.def.heroAbilList))
          while (e.api.learn(hero.id, four(id))) {}
        const target = e.api.CreateUnit(
          e.players[11],
          four("n008"),
          hero.x + 100,
          hero.y + 10,
          0,
        );
        for (const skill of m.abilityInfo(hero)) {
          if (skill.passive || hero.dead) continue;
          hero.mp = e.api.calc(hero).mp;
          e.api.cast(hero.id, skill.id, target, hero.x + 100, hero.y + 10);
          for (let frame = 0; frame < 3; frame++) m.tick();
        }
      }
    } finally {
      e.dispose();
    }
  }
});
test("tournament captains ban four heroes and six players draft a unique roster", () => {
  const m = new Match(
    roster(data.heroes.slice(0, 6)),
    { difficulty: 2, mode: 3 },
    43,
  );
  const bans = new Set();
  try {
    for (let n = 0; n < 6000 && m.drafting; n++) {
      if (n % 15 === 0)
        for (let i = 0; i < 6; i++)
          if (m.mayDraft(i)) {
            const before = m.snapshot(),
              id = before.draft.available[0];
            assert.equal(m.command(i, { kind: "draft", id }), undefined);
            if (before.draft.ban) bans.add(id);
          }
      m.tick();
    }
    assert.equal(bans.size, 4);
    assert(!m.drafting);
    assert.equal(m.snapshot().phase, "prep");
    const heroes = m.snapshot().players.map((p) => p.hero);
    assert.equal(new Set(heroes).size, 6);
    assert(heroes.every((h) => !bans.has(h)));
  } finally {
    m.e.dispose();
  }
});
test("recipe buys missing components, adds statistics, transfers to storage and returns to the hero", () => {
  const m = new Match(roster(["H01Z"]), { difficulty: 2 }, 32),
    e = m.e,
    hero = m.hero(0),
    player = e.obj(e.players[0]);
  try {
    player.state[1] = 1000;
    const before = e.api.calc(hero).atk;
    m.command(0, { kind: "buy", id: "I032" });
    m.command(0, { kind: "buy", id: "I04J" });
    m.command(0, { kind: "use", slot: 0 });
    assert.equal(player.state[1], 780);
    assert.equal(e.obj(hero.inventory[0]).type, "I001");
    assert.equal(e.api.calc(hero).atk, before + 20);
    assert.equal(m.command(0, { kind: "transfer", slot: 0 }), undefined);
    assert.equal(m.snapshot().players[0].bag[0].id, "I001");
    m.command(0, { kind: "transfer", slot: 0, bag: true });
    assert.equal(m.snapshot().players[0].inv[0].id, "I001");
    const { hp, mp } = e.api.calc(hero);
    e.invoke(e.f.zl, hero.id, "life", 350);
    e.invoke(e.f.zl, hero.id, "mana", 120);
    assert.equal(e.api.calc(hero).hp, hp + 350);
    assert.equal(e.api.calc(hero).mp, mp + 120);
    e.invoke(e.f.zl, hero.id, "life", -350);
    assert.equal(e.api.calc(hero).hp, hp);
  } finally {
    e.dispose();
  }
});
