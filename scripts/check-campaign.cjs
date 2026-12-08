"use strict";
const assert = require("node:assert/strict");
const { Match } = require("../src/game/match.cjs");
const { pub, heroView } = require("../src/game/catalog.cjs");
const { loadHeroSkins } = require("../src/game/hero-skins.cjs");
const createPartyController = require("../test/pilots/survival.cjs");

const partyArg = process.argv.find(arg => arg.startsWith("--party="));
const useMainRoster = process.argv.includes("--roster") || Boolean(partyArg);
const difficulties = ["--easy", "--standard", "--extreme", "--nightmare"];
const selected = difficulties.filter(flag => process.argv.includes(flag));
assert(selected.length <= 1, "Укажите одну сложность");
const difficulty = difficulties.indexOf(selected[0] || "--easy") + 1;
const metrics = process.argv.includes("--metrics");
const variant = ["pono", "tanya", "highlander", "cosmetic"].find((v) => process.argv.includes("--" + v)) || "base";
if (variant !== "base") assert(useMainRoster, "Use --roster with a hero variant");
const compareDonor = !partyArg && ["base", "highlander"].includes(variant);
const heroSkins = loadHeroSkins(null, compareDonor || process.env.LIA_DISABLE_SKINS === "1");
if (variant === "cosmetic") {
  for (const skin of Object.values(heroSkins)) skin.abilityOverrides = {};
}
const firstHero = ["tanya", "highlander"].includes(variant) ? "H00M" : "E00C";
const defaultParty = useMainRoster
  ? [firstHero, "H002", "H001", "N0A0", "O001", "N00H"]
  : ["H01Z", "O003", "O000", "H00Z", "H00F", "H02Y"];
const heroes = partyArg ? partyArg.slice("--party=".length).split(",") : defaultParty;
if (partyArg) {
  assert.equal(variant, "base", "Сравнение обликов использует фиксированный состав");
  assert(heroes.length === 6 && new Set(heroes).size === 6, "Нужны шесть разных героев");
  const pool = require("../src/content/roster.json");
  assert(heroes.every(id => pool.includes(id)), "Герой вне основного состава");
}
const seed = 11;
const roster = heroes.map((hero, seat) => ({ name: "P" + (seat + 1), hero }));
const match = new Match(
  roster,
  { difficulty, mode: 1, showAllHeroes: !useMainRoster, heroSkins },
  seed,
);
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

const damageByBracket = [0, 0, 0];
let deaths = 0;
if (metrics) {
  const { e } = match;
  e.onDamage = (source, target, amount) => {
    if (source.owner !== e.players[0] || target.owner !== e.players[11]) return;
    const index = Math.floor((e.g.Vr - 1) / 10);
    if (index >= 0 && index < damageByBracket.length) damageByBracket[index] += amount;
  };
  const dispatch = e.event.bind(e);
  e.event = (kind, unit, context) => {
    if (kind === "DEATH" && unit === match.hero(0)?.id) deaths++;
    return dispatch(kind, unit, context);
  };
}
// Optionally keep representative production packets for the native-client parity test.
const capturePath = process.env.ARENA_CAMPAIGN_REPLAY;
const examples = {};
function capture(state) {
  function keep(key) { if (!examples[key]) examples[key] = state; }
  if (state.phase === "battle") keep("battle");
  if (state.safeZone) keep("safeZone");
  if (state.erebRay?.length) keep("erebRay");
  if (state.portals?.length) keep("portals");
  if (state.pulses) keep("pulses");
  if (state.fighters && state.players.some(p=>p.bet)) keep("bet");
  for (const unit of state.units) {
    if (unit.form) keep(unit.form);
    if (unit.spinning) keep("whirlwind");
    if (unit.locked) keep("lockedIce");
  }
}
const waveStarts = new Map(),
  portals = new Set();
let facedOrn = false;
try {
  for (let frame = 0; frame < 500000 && !match.result; frame++) {
    if (frame % 12 === 0) {
      const state = match.snapshot();
      if (capturePath) capture(state);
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
  if (capturePath) {
    examples.end = end;
    const catalog = {...pub, models:require("../assets/models.json")};
    require("node:fs").writeFileSync(capturePath, JSON.stringify({catalog,examples}));
  }
  if (!useMainRoster || match.result === "victory") {
    assert.deepEqual([...waveStarts.keys()], Array.from({ length: 30 }, (_, i) => i + 1));
    assert.deepEqual([...portals].sort(), [1, 2, 3]);
    assert(facedOrn);
    assert.equal(match.result, "victory", `Last wave ${end.wave}, phase ${end.phase}`);
    assert.deepEqual(roster.map((_, seat) => match.e.results[seat]), [0, 0, 0, 0, 0, 0]);
  }
  assert(inputs.every((n) => n > 0));
  console.log(
    JSON.stringify(
      {
        map: "3.9c",
        mode: "Выживание",
        difficulty: ["Легко", "Стандарт", "Экстрим", "Кошмар"][difficulty - 1],
        seed,
        result: match.result || "time-limit",
        ...(useMainRoster && {
          lastWave: end.wave,
          lastPhase: end.phase,
          altars: end.altars,
          remainingEnemies: end.remaining,
          alive: end.players.filter((p) => !p.dead).length,
        }),
        ...(metrics && { comparison: { variant, damageByBracket: damageByBracket.map(Math.round), deaths } }),
        scenarioTestMode: match.e.g.bi,
        seconds: end.time,
        waves: waveStarts.size,
        portalsClosed: portals.size,
        players: roster.map(({ hero }, seat) => ({
          seat: seat + 1,
          hero,
          name: (variant === "cosmetic" ? pub.heroes.find((h) => h.id === hero) : heroView(hero, heroSkins[hero])).name,
          result: match.e.results[seat] === 0 ? "victory" : match.result || "time-limit",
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
