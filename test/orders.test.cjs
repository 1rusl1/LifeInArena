"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { Match } = require("../src/game/match.cjs");
const { four } = require("../src/engine/data.cjs");

function fixture(t) {
  const match = new Match([{ hero: "H00Z" }], { difficulty: 2 }, 32);
  t.after(() => match.e.dispose());
  const { e } = match;
  const hero = match.hero(0);
  e.api.SetUnitPosition(hero.id, 100, -500);
  hero.pathing = false;
  return { match, e, hero };
}

test("attack move defeats an encountered enemy and then reaches the destination", (t) => {
  const { match, e, hero } = fixture(t);
  const enemy = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 350, -500, 0));
  enemy.hp = 1;
  enemy.paused = true;
  match.command(0, { kind: "attackMove", x: 810, y: -500 });
  for (let i = 0; i < 450; i++) match.tick();
  assert(enemy.dead);
  assert(Math.abs(hero.x - 810) < 10);
});

test("hold position attacks in reach without moving towards a distant enemy", (t) => {
  const { match, e, hero } = fixture(t);
  const far = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 420, -500, 0));
  far.paused = true;
  match.command(0, { kind: "hold" });
  for (let i = 0; i < 28; i++) match.tick();
  const near = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 201, -500, 0));
  near.paused = true;
  near.hp = 1;
  for (let i = 0; i < 100; i++) match.tick();
  assert(near.dead);
  assert(!far.dead);
  assert.deepEqual([hero.x, hero.y], [100, -500]);
});

test("three queued move points execute in order and patrol returns to its start", (t) => {
  const { match, hero } = fixture(t);
  const points = [280, 540, 770];
  for (const [i, x] of points.entries())
    match.command(0, { kind: "move", x, y: -500, queue: i > 0 });
  const visited = [];
  for (let i = 0; i < 400; i++) {
    match.tick();
    if (Math.abs(hero.x - points[visited.length]) < 3) visited.push(points[visited.length]);
  }
  assert.deepEqual(visited, points);
  match.command(0, { kind: "patrol", x: 470, y: -500 });
  let reached = false;
  let returned = false;
  for (let i = 0; i < 330; i++) {
    match.tick();
    reached ||= Math.abs(hero.x - 470) < 3;
    returned ||= reached && Math.abs(hero.x - 770) < 7;
  }
  assert(reached && returned);
});

test("Shift-stop waits for the current move; plain stop cancels the queue", (t) => {
  const { match, hero } = fixture(t);
  const move = () => match.command(0, { kind: "move", x: 750, y: -500 });
  move();
  match.command(0, { kind: "stop", queue: true });
  assert.equal(match.orders.get(hero.id).queue[0].kind, "stop");
  for (let i = 0; i < 150; i++) match.tick();
  assert(Math.abs(hero.x - 750) < 10);
  match.command(0, { kind: "move", x: 100, y: -500 });
  match.command(0, { kind: "stop" });
  for (let i = 0; i < 100; i++) match.tick();
  assert(Math.abs(hero.x - 750) < 10);
});
