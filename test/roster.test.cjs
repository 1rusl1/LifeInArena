"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { data } = require("../src/engine/data.cjs");
const { Match } = require("../src/game/match.cjs");
const roster = require("../src/content/roster.json");
const players = (size, bots = 0) =>
  roster.slice(0, size).map((hero, i) => ({
    hero,
    name: `P${i + 1}`,
    bot: i >= size - bots,
  }));
const outside = data.heroes.find((id) => !roster.includes(id));

test("Р-06: random rules use the approved roster deterministically", (t) => {
  assert.equal(roster.length, 24);
  assert.equal(new Set(roster).size, 24);
  assert.equal(roster.at(-1), "N0A3");
  assert.equal(data.heroes.length, 96);
  for (const pick of [2, 4]) {
    for (const showAllHeroes of [false, true]) {
      const seats = players(6, showAllHeroes ? 2 : 0);
      const settings = { showAllHeroes, options: { pick } };
      const first = new Match(seats, settings, 11);
      const second = new Match(seats, settings, 11);
      t.after(() => first.e.dispose());
      t.after(() => second.e.dispose());
      const chosen = seats.map((_, i) => first.hero(i).type);
      assert.deepEqual(chosen, seats.map((_, i) => second.hero(i).type));
      assert(chosen.every((id) => roster.includes(id)));
      assert.equal(new Set(chosen).size, pick === 2 ? seats.length : 1);
    }
  }
  const same = roster[0];
  const duplicates = new Match([{ hero: same }, { hero: same }], {
    showAllHeroes: false,
    options: { pick: 3 },
  }, 11);
  t.after(() => duplicates.e.dispose());
  assert.equal(duplicates.hero(0).type, same);
  assert.equal(duplicates.hero(1).type, same);
});

for (const size of [4, 6]) {
  test(`Р-06: tournament at ${size} seats bans four approved heroes and drafts the rest`, (t) => {
    const seats = players(size, 1);
    const match = new Match(seats, { mode: 3, showAllHeroes: false }, 43);
    t.after(() => match.e.dispose());
    assert.deepEqual(match.snapshot().draft.available, roster);
    const bans = new Set();
    for (let frame = 0; frame < 6000 && match.drafting; frame++) {
      const { draft } = match.snapshot();
      for (const id of draft.banned) bans.add(id);
      for (const [i, seat] of seats.entries()) {
        if (seat.bot || !match.mayDraft(i)) continue;
        assert.equal(match.command(i, { kind: "draft", id: outside }), "Герой недоступен");
        const id = match.snapshot().draft.available[0];
        assert.equal(match.command(i, { kind: "draft", id }), undefined);
        if (draft.ban) bans.add(id);
      }
      match.tick();
    }
    assert.equal(match.drafting, false);
    assert.equal(bans.size, 4);
    assert([...bans].every((id) => roster.includes(id)));
    const chosen = seats.map((_, i) => match.hero(i).type);
    assert.equal(new Set(chosen).size, size);
    assert(chosen.every((id) => roster.includes(id) && !bans.has(id)));
  });
}

test("Тактик принимает одну из областей карты и расходуется для всего отряда", t => {
  const match = new Match(players(3, 1), {difficulty:1}, 11);
  const e = match.e;
  t.after(() => e.dispose());
  assert.equal(match.tactician(), undefined);
  // xU is the original post-wave trigger which creates the neutral shop when AI is present.
  e.g.Vr = 2;
  e.invoke(e.f.xU);
  const seller = match.snapshot().props.find(p => p.form === "tactician");
  assert.equal(seller.areas.length, 8);
  const choose = (seat, target, id) => match.command(seat, {kind:"tactic", target, id});
  assert.ok(choose(0, seller.id, "H01Z"));
  assert.ok(choose(0, seller.id + 1, "n06Q"));
  assert.equal(choose(0, seller.id, "n06Q"), undefined);
  assert.equal(e.g.UC, 2);
  assert.equal(match.tactician(), undefined);
  assert.ok(choose(1, seller.id, "n06N"));
  assert.equal(e.g.UC, 2);
  assert.equal(match.snapshot().props.some(p => p.id === seller.id), false);
});
