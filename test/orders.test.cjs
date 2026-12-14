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

test("moveOnly walks to the destination without attacking barrels or enemies", (t) => {
  const { match, e, hero } = fixture(t);
  const barrelId = e.api.CreateDestructable(four("LTbs"), 224, -480, 0, 1);
  const barrel = e.obj(barrelId);
  const enemy = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 260, -500, 0));
  enemy.paused = true;
  const barrelHp = barrel.hp;
  const enemyHp = enemy.hp;

  // Walk past both barrel and enemy to x=800 (out of acquire range once arrived)
  match.command(0, { kind: "moveOnly", x: 800, y: -500, target: barrelId });
  for (let i = 0; i < 120; i++) match.tick();
  assert.equal(barrel.dead, false);
  assert.equal(barrel.hp, barrelHp);
  assert.equal(enemy.hp, enemyHp);
  assert(Math.abs(hero.x - 800) < 15);

  // Regular move with a barrel target still breaks the barrel when intended
  match.command(0, { kind: "move", x: barrel.x, y: barrel.y, target: barrelId });
  for (let i = 0; i < 300; i++) match.tick();
  assert.equal(barrel.dead, true);
});

test("barrels block mob pathing until broken and keep mobs out of a barrel enclosure", (t) => {
  const match = new Match([{ hero: "H00Z" }], { difficulty: 2 }, 32);
  t.after(() => match.e.dispose());
  const { e } = match;
  const hero = match.hero(0);
  // Open arena center area around (0, -512): build a closed ring of 2x2 barrels (64x64 each)
  // Interior is 2x2 cells: x in [-32, 32], y in [-544, -480], centered at (0, -512)
  const ring = [
    [-64, -576], [0, -576], [64, -576],
    [-64, -512],            [64, -512],
    [-64, -448], [0, -448], [64, -448],
  ];
  const barrelIds = ring.map(([x, y]) => e.api.CreateDestructable(four("LTbs"), x, y, 0, 1));
  e.api.SetUnitPosition(hero.id, 0, -512);
  hero.paused = true;

  const mob = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 256, -512, 180));
  e.api.IssuePointOrder(mob.id, "move", 0, -512);
  for (let i = 0; i < 180; i++) match.tick();

  // Mob must stay outside the eastern barrel at x=64 (right edge x=96) plus its collision radius (24)
  assert(mob.x >= 96 + 20, `mob passed through barrel wall: mob.x=${mob.x}`);

  // Break the eastern barrel at (64, -512): now the 2-cell entrance opens and mob can walk inside
  e.api.KillDestructable(barrelIds[4]);
  e.api.IssuePointOrder(mob.id, "move", 0, -512);
  for (let i = 0; i < 180; i++) match.tick();
  assert(mob.x < 70, `mob failed to enter after barrel was broken: mob.x=${mob.x}`);
});

test("large bosses cannot squeeze through a 2-cell gap between barrels while heroes can", (t) => {
  const match = new Match([{ hero: "H00Z" }], { difficulty: 2 }, 32);
  t.after(() => match.e.dispose());
  const { e } = match;
  const hero = match.hero(0);
  // Two vertical walls of 2x2 barrels at x = 64 with a 2-cell (64-unit) gap at y in [-544, -480]
  // Top barrel at (64, -448) occupies y in [-480, -416], bottom at (64, -576) occupies y in [-608, -544]
  // Extend wall far enough so boss can't route around quickly during test
  for (const y of [-768, -704, -640, -576, -448, -384, -320, -256]) {
    e.api.CreateDestructable(four("LTbs"), 64, y, 0, 1);
  }
  // Hero (collision 24) walks cleanly through the 64-unit gap
  e.api.SetUnitPosition(hero.id, -32, -512);
  match.command(0, { kind: "moveOnly", x: 160, y: -512 });
  for (let i = 0; i < 120; i++) match.tick();
  assert(hero.x > 130, `hero should fit through 2-cell barrel gap: hero.x=${hero.x}`);

  // Mega-boss (n00K, collision 48 -> obstacleRadius 36, diameter 72 > 64) cannot squeeze through the gap
  const boss = e.obj(e.api.CreateUnit(e.players[11], four("n00K"), -32, -512, 0));
  e.api.IssuePointOrder(boss.id, "move", 160, -512);
  for (let i = 0; i < 60; i++) match.tick();
  assert(boss.x < 32, `mega-boss squeezed through 2-cell barrel gap: boss.x=${boss.x}`);
});

test("idle hero auto-attacks nearby enemies by default without auto-attacking barrels", (t) => {
  const { match, e, hero } = fixture(t);
  const barrel = e.obj(e.api.CreateDestructable(four("LTbs"), 180, -500, 0, 1));
  const barrelHp = barrel.hp;
  const enemy = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 350, -500, 0));
  enemy.paused = true;
  const enemyHp = enemy.hp;
  for (let i = 0; i < 120; i++) match.tick();
  assert.equal(barrel.dead, false);
  assert.equal(barrel.hp, barrelHp);
  assert(enemy.hp < enemyHp, "idle hero should auto-attack enemy");
});

test("blocked move order clears when stuck and hero resumes auto-attacking", (t) => {
  const match = new Match([{ hero: "H00Z" }], { difficulty: 2 }, 32);
  t.after(() => match.e.dispose());
  const { e } = match;
  const hero = match.hero(0);
  e.api.SetUnitPosition(hero.id, 100, -500);
  e.api.CreateDestructable(four("LTbs"), 200, -500, 0, 1);
  const enemy = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 350, -500, 0));
  enemy.paused = true;
  const enemyHp = enemy.hp;
  match.command(0, { kind: "move", x: 200, y: -500 });
  for (let i = 0; i < 180; i++) match.tick();
  assert(enemy.hp < enemyHp, "hero should clear unreachable move goal and auto-attack enemy");
});

test("casting a spell while moving cancels the old move order so hero auto-attacks", (t) => {
  const { match, e, hero } = fixture(t);
  const enemy = e.obj(e.api.CreateUnit(e.players[11], four("n008"), 260, -500, 0));
  enemy.paused = true;
  match.command(0, { kind: "learn", id: "A0FU" });
  const skill = match.abilityInfo(hero).find((a) => !a.passive);
  assert(skill, "learned ability should be active");
  match.command(0, { kind: "move", x: 800, y: -500 });
  for (let i = 0; i < 5; i++) match.tick();
  match.command(0, { kind: "cast", id: skill.id, target: enemy.id, x: enemy.x, y: enemy.y });
  const hpAfterCast = enemy.hp;
  for (let i = 0; i < 120; i++) match.tick();
  assert(enemy.hp < hpAfterCast, "hero should auto-attack after casting a spell instead of walking away");
});

test("standing hero in a 1-barrel choke is not pushed out by spiders and spiders stay separated", (t) => {
  const match = new Match([{ hero: "H00Z" }], { difficulty: 2 }, 32);
  t.after(() => match.e.dispose());
  const { e } = match;
  const hero = match.hero(0);
  // 1-barrel alcove open only on the +x side at (64, -512)
  const wall = [
    [-64, -576], [0, -576], [64, -576],
    [-64, -512],
    [-64, -448], [0, -448], [64, -448],
  ];
  wall.forEach(([x, y]) => e.api.CreateDestructable(four("LTbs"), x, y, 0, 1));
  e.api.SetUnitPosition(hero.id, 0, -512);
  hero.invul = true;

  const spiders = [
    e.obj(e.api.CreateUnit(e.players[11], four("n008"), 140, -512, 180)),
    e.obj(e.api.CreateUnit(e.players[11], four("n008"), 190, -520, 180)),
    e.obj(e.api.CreateUnit(e.players[11], four("n008"), 230, -504, 180)),
    e.obj(e.api.CreateUnit(e.players[11], four("n008"), 270, -512, 180)),
  ];
  for (const sp of spiders) sp.hp = 50000;
  for (let i = 0; i < 150; i++) {
    for (const sp of spiders) {
      if (!sp.dead && !sp.target) e.api.IssuePointOrder(sp.id, "attack", hero.x, hero.y);
    }
    match.tick();
  }
  assert(Math.hypot(hero.x - 0, hero.y - -512) < 12, `hero should stay anchored in alcove, moved to (${hero.x}, ${hero.y})`);
  // Check spiders did not stack onto the exact same point
  for (let i = 0; i < spiders.length; i++) {
    for (let j = i + 1; j < spiders.length; j++) {
      const d = Math.hypot(spiders[i].x - spiders[j].x, spiders[i].y - spiders[j].y);
      assert(d >= 28, `spiders ${i} and ${j} stacked too closely: dist=${d}`);
    }
  }
});

test("face order and close click turn hero in place without walking away", (t) => {
  const { match, hero } = fixture(t);
  match.command(0, { kind: "face", x: 100, y: -300 });
  match.tick();
  assert.deepEqual([hero.x, hero.y], [100, -500]);
  assert(Math.abs(hero.facing - 90) < 1, `expected facing ~90, got ${hero.facing}`);
  match.command(0, { kind: "move", x: 120, y: -500 });
  for (let i = 0; i < 15; i++) match.tick();
  assert.deepEqual([hero.x, hero.y], [100, -500]);
  assert(Math.abs(hero.facing - 0) < 1, `expected facing ~0, got ${hero.facing}`);
});

test("breaking barrels emits wood/powder FX and barrels stay finite like WC3 3.9c / Dota 2 LiA", (t) => {
  const match = new Match([{ hero: "H00Z" }], { difficulty: 2 }, 32);
  t.after(() => match.e.dispose());
  const { e } = match;
  const wood = [...e.destructibles.values()].find((d) => d.type === "LTbs" && !d.dead);
  const powder = [...e.destructibles.values()].find((d) => d.type === "LTex" && !d.dead);
  assert(wood && powder, "map should have both wood and powder barrels");
  e.events.length = 0;
  e.api.KillDestructable(wood.id);
  e.api.KillDestructable(powder.id);
  assert(wood.dead && powder.dead);
  assert(e.events.some((ev) => ev.kind === "barrelBreak" && ev.color === "wood" && ev.target === wood.id));
  assert(e.events.some((ev) => ev.kind === "barrelBreak" && ev.color === "powder" && ev.target === powder.id));
});
