"use strict";
const assert = require("node:assert/strict");
const { Match } = require("../src/game/match.cjs");
const { pub } = require("../src/game/catalog.cjs");
const createPartyController = require("../test/pilots/survival.cjs");

const heroes = ["H01Z", "O003", "O000", "H00Z", "H00F", "H02Y"];
const seed = 11;
const roster = heroes.map((hero, seat) => ({ name: "P" + (seat + 1), hero }));
const match = new Match(roster, { difficulty: 1, mode: 1 }, seed);
const commands = new Set([
  "dialog",
  "learn",
  "buy",
  "use",
  "research",
  "transfer",
  "sell",
  "move",
  "attack",
  "skip",
  "cast",
]);
const inputs = Array(6).fill(0);
const play = createPartyController((seat, order) => {
  assert(commands.has(order.kind));
  inputs[seat]++;
  return match.command(seat, order);
});

const waveStarts = new Map(),
  portals = new Set();
let facedOrn = false;
try {
  for (let frame = 0; frame < 500000 && !match.result; frame++) {
    if (frame % 12 === 0) {
      const state = match.snapshot();
      assert.equal(state.players.length, 6);
      assert.equal(
        match.e.g.bi,
        false,
        "The original map's test-mode flag must stay off",
      );
      const enemies = state.units.filter(
        (u) => u.p === 11 && !u.dead && !u.form,
      );
      if (
        state.phase === "battle" &&
        enemies.length &&
        !waveStarts.has(state.wave)
      )
        waveStarts.set(state.wave, state.time);
      if (state.wave === 30 && enemies.some((u) => u.t === "O006"))
        facedOrn = true;
      state.portals?.forEach((portal, index) => {
        if (portal.closed) portals.add(index + 1);
      });
      play(state);
    }
    // Same fixed step as the production server. Only the wall-clock delay is omitted.
    match.tick();
  }
  const end = match.snapshot();
  assert.deepEqual(
    [...waveStarts.keys()],
    Array.from({ length: 30 }, (_, i) => i + 1),
  );
  assert.deepEqual([...portals].sort(), [1, 2, 3]);
  assert(facedOrn);
  assert.equal(
    match.result,
    "victory",
    `Last wave ${end.wave}, phase ${end.phase}`,
  );
  assert.deepEqual(
    roster.map((_, seat) => match.e.results[seat]),
    [0, 0, 0, 0, 0, 0],
  );
  assert(inputs.every((n) => n > 0));
  console.log(
    JSON.stringify(
      {
        map: "3.9c",
        mode: "Выживание",
        difficulty: "Легко",
        seed,
        result: match.result,
        scenarioTestMode: match.e.g.bi,
        seconds: end.time,
        waves: waveStarts.size,
        portalsClosed: portals.size,
        players: roster.map(({ hero }, seat) => ({
          seat: seat + 1,
          hero,
          name: pub.heroes.find((h) => h.id === hero).name,
          result: "victory",
          commands: inputs[seat],
        })),
        battleStartSeconds: Object.fromEntries(waveStarts),
      },
      null,
      2,
    ),
  );
} finally {
  match.e.dispose();
}
