"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Match } = require("../src/game/match.cjs");
const { data, four, field } = require("../src/engine/data.cjs");

const roster = [
  { hero: "H01Z", name: "Первый" },
  { hero: "O003", name: "Второй" },
];

test("the 3.9c Spell Shield blocks one hostile unit spell and starts its own cooldown", (t) => {
  const match = new Match(roster, { difficulty: 2 }, 39),
    e = match.e,
    api = e.api;
  t.after(() => e.dispose());
  const hero = match.hero(0);
  api.UnitAddItem(hero.id, api.CreateItem(four("I01W"), hero.x, hero.y));
  const castBolt = () => {
    const caster = api.CreateUnit(
      e.players[11],
      four("H01Z"),
      hero.x + 100,
      hero.y,
      0,
    );
    api.UnitAddAbility(caster, four("AHtb"));
    api.SetUnitState(caster, 2, 200);
    return api.cast(caster, "AHtb", hero.id);
  };
  const hp = hero.hp;
  assert.equal(castBolt(), true);
  assert.equal(hero.hp, hp);
  assert.equal(hero.buffs.stun, undefined);
  assert.equal(hero.cooldowns.A083, e.time + data.abilities.A083.Cool1);
  assert.equal(castBolt(), true);
  assert(hero.hp < hp && hero.buffs.stun);
});

test("3.9c silence flags distinguish disarming melee weapons from suppressing spells", (t) => {
  const match = new Match(roster, { difficulty: 2 }, 40),
    e = match.e,
    api = e.api;
  t.after(() => e.dispose());
  const target = match.hero(0);
  const caster = api.CreateUnit(
    e.players[11],
    four("E00Q"),
    target.x + 70,
    target.y,
    0,
  );
  for (const id of ["A0UR", "A0AY"]) {
    api.UnitAddAbility(caster, four(id));
    api.SetUnitState(caster, 2, 200);
    assert.equal(api.cast(caster, id, target.id, target.x, target.y), true);
    if (id === "A0UR") {
      assert.equal(target.buffs.disabledWeapons.power, 1);
      assert.equal(target.buffs.silence, undefined);
    } else assert(target.buffs.silence);
  }
});
test("the neutral shop restores a shared item for the next buyer at its map-defined interval", (t) => {
  const m = new Match(roster, { difficulty: 2 }, 32),
    e = m.e;
  t.after(() => e.dispose());
  const gold = () => m.snapshot().players.map((p) => p.gold);
  const before = gold(),
    id = "I04J",
    price = data.items[id].goldcost;
  assert.equal(m.command(0, { kind: "buy", id }), undefined);
  assert.equal(m.command(1, { kind: "buy", id }), "Товар пополняется");
  assert.deepEqual(gold(), [before[0] - price, before[1]]);
  const shop = m.snapshot().shops.find((s) => s.items.includes(id));
  assert.ok(shop);
  for (let n = 0; n < Math.ceil(data.items[id].stockRegen * 30) + 1; n++)
    m.tick();
  assert.equal(m.command(1, { kind: "buy", id }), undefined);
  assert.deepEqual(
    gold(),
    before.map((n) => n - price),
  );
  assert(
    m.snapshot().players.every((p) => p.inv.some((it) => it?.id === "I000")),
  );
});

test("short repeating timers run in map time and may pause, restart or destroy themselves", (t) => {
  const m = new Match(roster, { difficulty: 2 }, 33),
    e = m.e,
    api = e.api;
  t.after(() => e.dispose());
  const a = api.CreateTimer(),
    b = api.CreateTimer(),
    start = e.time,
    events = [];
  api.TimerStart(a, 0.01, true, () => {
    events.push(["a", Math.round((e.time - start) * 1000)]);
    if (events.filter((v) => v[0] === "a").length === 3) api.PauseTimer(a);
  });
  api.TimerStart(b, 0.025, false, () => {
    events.push(["b", Math.round((e.time - start) * 1000)]);
    api.DestroyTimer(b);
  });
  m.tick();
  assert.deepEqual(events, [
    ["a", 10],
    ["a", 20],
    ["b", 25],
    ["a", 30],
  ]);
  assert(api.TimerGetRemaining(a) > 0);
  api.TimerStart(a, 0.01, false, () =>
    events.push(["c", Math.round((e.time - start) * 1000)]),
  );
  m.tick();
  assert.equal(events.at(-1)[0], "c");
  assert.equal(api.TimerGetRemaining(a), 0);
});

test("Book of the Dead summons both types and its cooldown protects the second charge", (t) => {
  const m = new Match(roster, { difficulty: 2 }, 34),
    e = m.e,
    hero = m.hero(0),
    api = e.api;
  t.after(() => e.dispose());
  const book = api.CreateItem(four("I01J"), hero.x, hero.y);
  api.UnitAddItem(hero.id, book);
  api.SetItemCharges(book, 2);
  assert.equal(m.command(0, { kind: "use", slot: 0 }), undefined);
  const ability = data.abilities.AIfs;
  const summoned = (type) =>
    [...e.units.values()].filter(
      (o) => o.owner === hero.owner && o.summoned && o.type === type,
    );
  assert.equal(summoned(ability.DataC1).length, ability.DataA1);
  assert.equal(summoned(ability.DataD1).length, ability.DataB1);
  assert(m.command(0, { kind: "use", slot: 0 }));
  assert.equal(api.GetItemCharges(book), 1);
});

test("magic-immunity aliases, extended level fields and dead-unit healing use Warcraft rules", (t) => {
  const m = new Match(roster, { difficulty: 2 }, 35),
    e = m.e,
    api = e.api;
  t.after(() => e.dispose());
  const u = api.CreateUnit(e.players[0], four("n01V"), 0, 800, 0);
  assert.equal(data.abilities.ACmi.code, "Amim");
  assert(api.IsUnitType(u, e.g.UNIT_TYPE_MAGIC_IMMUNE));
  api.KillUnit(u);
  api.SetWidgetLife(u, 500);
  assert(api.GetWidgetLife(u) <= 0.405);
  assert.equal(field(data.abilities.A001, "DataA", 7), 14);
  assert.equal(
    field(data.abilities.A001, "DataA", 6),
    field(data.abilities.A001, "DataA", 4),
  );
});
