"use strict";
const { Match } = require("../src/game/match.cjs");
const { loadHeroSkins } = require("../src/game/hero-skins.cjs");
const mainRoster = require("../src/content/roster.json");
const createPartyController = require("../test/pilots/survival.cjs");

const SEEDS = [11, 32, 93, 7, 19, 27, 42, 58, 71, 84];
const HERO_STARTERS = {
  H00M: ["I04W", "I06F"],
  H018: ["I04W", "I06F"],
  E00C: ["I04W", "I06F"],
  E00S: ["I04J", "I04Q", "I06F"],
  H00R: ["I04N", "I04V", "I06F"],
  H00F: ["I04W", "I06F"],
  H01I: ["I04W", "I06F"],
  H024: ["I04U", "I06F"],
  H017: ["I04W", "I06F"],
  N0A3: ["I04W", "I06F"],
};

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
}

function chooseSkillToLearn(heroId, p, preferZakirovE) {
  if (!p.points || !p.learn?.length) return null;
  const avail = p.learn.filter((l) => l.level < l.max && p.level >= l.req);
  if (!avail.length) return null;
  if (heroId === "H00F" && preferZakirovE) {
    const e = avail.find((l) => l.id === "ZK03" && l.level === 0);
    if (e) return e.id;
  }
  if (heroId === "H024") {
    const ln03 = avail.find((l) => l.id === "LN03" && l.level === 0);
    if (ln03) return ln03.id;
  }
  const active = avail.find((l) => !l.passive && l.level === 0);
  if (active) return active.id;
  return avail[0].id;
}

function runSoloWave1(heroId, difficulty, seed, opts = {}) {
  const heroSkins = loadHeroSkins(null, false);
  const match = new Match(
    [{ name: "Bench", hero: heroId }],
    {
      difficulty,
      mode: 1,
      showAllHeroes: false,
      heroSkins,
      soloExperiments: opts.soloExperiments || {},
    },
    seed,
  );
  const { e } = match;
  let incomingDamage = 0;
  let mageDamage = 0;
  let battleStartTime = null;
  let timeToFirstHit = null;
  let itemsUsed = 0;
  let prepared = false;
  const learnedSkills = [];

  e.onDamage = (source, target, amount) => {
    const hero = match.hero(0);
    if (!hero || target.id !== hero.id || amount <= 0) return;
    incomingDamage += amount;
    if (source?.type === "n05J" || (source?.def?.weapTp1 && source.def.weapTp1 !== "normal")) {
      mageDamage += amount;
    }
    if (battleStartTime !== null && timeToFirstHit === null) {
      timeToFirstHit = Math.round((e.time - battleStartTime) * 100) / 100;
    }
  };

  let outcome = "timeout";
  let fightDuration = 0;
  let remainingEnemies = 0;
  let hpRemaining = 0;
  const CHOKE = { x: 864, y: 2464 };

  for (let frame = 0; frame < 6000; frame++) {
    if (frame % 6 === 0) {
      const s = match.snapshot();
      const p = s.players[0];
      const u = s.units.find((x) => x.id === p.uid);

      if (match.result === "defeat" || p.dead) {
        outcome = "loss";
        fightDuration = battleStartTime !== null ? Math.round((s.time - battleStartTime) * 100) / 100 : 0;
        remainingEnemies = s.remaining;
        hpRemaining = 0;
        break;
      }
      if (s.wave >= 2 || (battleStartTime !== null && s.phase === "prep")) {
        outcome = "win";
        fightDuration = Math.round((s.time - battleStartTime) * 100) / 100;
        remainingEnemies = 0;
        hpRemaining = Math.round(p.hp);
        break;
      }

      // Learn skills
      const learnId = chooseSkillToLearn(heroId, p, !!opts.preferZakirovE);
      if (learnId) {
        const err = match.command(0, { kind: "learn", id: learnId });
        if (!err) learnedSkills.push(learnId);
      }

      if (s.phase === "prep") {
        if (!prepared && s.shops?.length && u) {
          // Carve standard barrel choke lane & position inside it (same as check-arena.cjs)
          for (const d of [...e.destructibles.values()]) {
            if (d.x === 864 && d.y >= 2208 && d.y <= 2464) e.api.KillDestructable(d.id);
          }
          e.api.SetUnitPosition(p.uid, CHOKE.x, CHOKE.y);
          // Spend 4 starting souls on HP (+80) + Armor (+1)
          match.command(0, { kind: "research", id: "R002" });
          match.command(0, { kind: "research", id: "R000" });
          // Buy recommended starter items + spend leftover gold on extra health potions
          for (const itemId of HERO_STARTERS[heroId] || ["I04W", "I06F"]) {
            match.command(0, { kind: "buy", id: itemId });
          }
          while (!match.command(0, { kind: "buy", id: "I06F" })) {
            // fill spare gold with potions up to stock/slots
            if (match.snapshot().players[0].gold < 6) break;
          }
          match.command(0, { kind: "hold" });
          match.command(0, { kind: "skip" });
          prepared = true;
        }
      } else if (s.phase === "battle" && u) {
        if (battleStartTime === null) battleStartTime = s.time;
        const enemies = s.units.filter((x) => x.p === 11 && !x.dead && !x.form);
        remainingEnemies = enemies.length;

        // Use health potion when HP < 60%
        if (p.hp < p.hpMax * 0.6) {
          const potSlot = p.inv.findIndex((it) => it && it.id === "I03L" && !(it.cd > 0.1));
          if (potSlot >= 0) {
            const err = match.command(0, { kind: "use", slot: potSlot, target: p.uid });
            if (!err) itemsUsed++;
          }
        }

        // If displaced out of choke (e.g. after KH01/SA02/JN01), return to choke when safe or hold
        const distFromChoke = dist(u, CHOKE);
        if (distFromChoke > 90 && enemies.length > 4) {
          match.command(0, { kind: "moveOnly", x: CHOKE.x, y: CHOKE.y });
          continue;
        } else if (distFromChoke <= 90 && !p.hold && enemies.length > 4) {
          match.command(0, { kind: "hold" });
        }

        if (enemies.length) {
          const mages = enemies.filter((x) => x.ranged).sort((a, b) => dist(u, a) - dist(u, b));
          const sorted = enemies.slice().sort((a, b) => dist(u, a) - dist(u, b));
          const inReach = sorted[0];

          // Cast best ready active skill without leaving choke unless few enemies left
          let acted = false;
          for (const sk of p.skills) {
            if (sk.passive || sk.cd > 0.1 || sk.mp > p.mp) continue;
            if (sk.targetFilter === "ally") continue;
            if (sk.id === "A06I" && p.hp < p.hpMax * 0.35) continue;
            // Don't dash out into 20 spiders mid-wave unless targeting mages or finishing wave
            const isDisp = ["KH01", "SA02", "JN01"].includes(sk.id);
            if (isDisp && enemies.length > 8 && !(mages.length && dist(u, mages[0]) <= (sk.range || 600))) continue;
            // Pick target within range (prefer mages if in range!)
            const effRange = sk.range > 0 ? sk.range + 40 : (sk.area || 320);
            const target =
              mages.length && dist(u, mages[0]) <= effRange
                ? mages[0]
                : dist(u, inReach) <= effRange
                  ? inReach
                  : null;
            if (!target && sk.range > 0) continue;
            const tObj = target || inReach;
            const castTarget =
              sk.range <= 0
                ? {}
                : sk.direction || sk.shape === "cone" || sk.shape === "dash"
                  ? { x: tObj.x, y: tObj.y }
                  : { target: tObj.id, x: tObj.x, y: tObj.y };
            const err = match.command(0, { kind: "cast", id: sk.id, ...castTarget });
            if (!err) {
              acted = true;
              break;
            }
          }

          // When <= 4 enemies remain (e.g. stray mages outside choke), chase them down!
          if (!acted && enemies.length <= 4 && dist(u, inReach) > (p.range || 128) + 20) {
            match.command(0, { kind: "attack", target: (mages[0] || inReach).id });
          }
        }
      }
    }
    match.tick();
  }

  match.e.dispose();
  return {
    hero: heroId,
    difficulty,
    seed,
    outcome,
    timeToFirstHit,
    fightDuration,
    remainingEnemies,
    incomingDamage: Math.round(incomingDamage),
    mageDamagePct: incomingDamage > 0 ? Math.round((100 * mageDamage) / incomingDamage) : 0,
    itemsUsed,
    learnedSkills,
    hpRemaining,
  };
}

function runDuoWave1(heroes, difficulty, seed) {
  const heroSkins = loadHeroSkins(null, false);
  const match = new Match(
    heroes.map((h, i) => ({ name: "Duo" + (i + 1), hero: h })),
    { difficulty, mode: 1, showAllHeroes: false, heroSkins },
    seed,
  );
  const play = createPartyController((seat, order) => match.command(seat, order));
  let battleStart = null;
  let outcome = "timeout";
  let fightDuration = 0;
  for (let frame = 0; frame < 6000 && !match.result; frame++) {
    if (frame % 12 === 0) {
      const s = match.snapshot();
      if (s.phase === "battle" && battleStart === null) battleStart = s.time;
      if (s.wave >= 2 || (battleStart !== null && s.phase === "prep")) {
        outcome = "win";
        fightDuration = Math.round((s.time - battleStart) * 100) / 100;
        break;
      }
      play(s);
    }
    match.tick();
  }
  if (match.result === "defeat") {
    outcome = "loss";
    fightDuration = battleStart !== null ? Math.round((match.e.time - battleStart) * 100) / 100 : 0;
  }
  match.e.dispose();
  return { heroes, difficulty, seed, outcome, fightDuration };
}

function runPartyToWave5(heroes, difficulty, seed) {
  const heroSkins = loadHeroSkins(null, false);
  const match = new Match(
    heroes.map((h, i) => ({ name: "P" + (i + 1), hero: h })),
    { difficulty, mode: 1, showAllHeroes: false, heroSkins },
    seed,
  );
  const play = createPartyController((seat, order) => match.command(seat, order));
  let reachedWave2 = false;
  let reachedWave5 = false;
  let clearedWave5 = false;
  let lastWave = 1;
  for (let frame = 0; frame < 60000 && !match.result; frame++) {
    if (frame % 12 === 0) {
      const s = match.snapshot();
      lastWave = s.wave;
      if (s.wave >= 2) reachedWave2 = true;
      if (s.wave >= 5 && s.phase === "battle") reachedWave5 = true;
      if (s.wave >= 6 || (reachedWave5 && s.phase === "prep")) {
        clearedWave5 = true;
        break;
      }
      play(s);
    }
    match.tick();
  }
  const endTime = Math.round(match.e.time * 10) / 10;
  const result = clearedWave5 ? "cleared-wave5" : (match.result || "timeout");
  match.e.dispose();
  return { heroes, difficulty, seed, reachedWave2, reachedWave5, clearedWave5, lastWave, result, seconds: endTime };
}

function summarize(runs) {
  const byHero = {};
  for (const r of runs) {
    byHero[r.hero] ||= [];
    byHero[r.hero].push(r);
  }
  const summary = {};
  let totalWins = 0;
  for (const [hero, list] of Object.entries(byHero)) {
    const wins = list.filter((x) => x.outcome === "win").length;
    totalWins += wins;
    const avg = (fn) => Math.round((list.reduce((a, x) => a + fn(x), 0) / list.length) * 10) / 10;
    summary[hero] = {
      wins: `${wins}/${list.length}`,
      winRate: Math.round((100 * wins) / list.length),
      avgDuration: avg((x) => x.fightDuration),
      avgFirstHit: avg((x) => x.timeToFirstHit || 0),
      avgIncomingDmg: avg((x) => x.incomingDamage),
      avgMagePct: avg((x) => x.mageDamagePct),
      avgRemainingOnLoss:
        list.some((x) => x.outcome !== "win")
          ? Math.round(
              (list.filter((x) => x.outcome !== "win").reduce((a, x) => a + x.remainingEnemies, 0) /
                list.filter((x) => x.outcome !== "win").length) *
                10,
            ) / 10
          : 0,
    };
  }
  return { totalWins, totalRuns: runs.length, winRate: Math.round((100 * totalWins) / runs.length), byHero: summary };
}

function runSuite(label, opts = {}) {
  const easyRuns = [];
  const stdRuns = [];
  const heroes = opts.heroes || mainRoster;
  for (const hero of heroes) {
    for (const seed of SEEDS) {
      if (!opts.stdOnly) easyRuns.push(runSoloWave1(hero, 1, seed, opts));
      stdRuns.push(runSoloWave1(hero, 2, seed, opts));
    }
  }
  return {
    label,
    ...(easyRuns.length ? { easy: summarize(easyRuns) } : {}),
    standard: summarize(stdRuns),
  };
}

const args = new Set(process.argv.slice(2));
if (args.has("--compare")) {
  const baseline = runSuite("baseline", {
    soloExperiments: { wave1MageTelegraph: false, zakirovSoloLevel1E: false },
  });
  const expA = runSuite("expA-wave1-mage-telegraph-0.7s", {
    stdOnly: true,
    soloExperiments: { wave1MageTelegraph: true, zakirovSoloLevel1E: false },
  });
  const expB = runSuite("expB-zakirov-lv1-E", {
    heroes: ["H00F"],
    soloExperiments: { wave1MageTelegraph: false, zakirovSoloLevel1E: true },
    preferZakirovE: true,
  });
  const duo = [1, 2].flatMap((d) => [11, 32, 93].map((seed) => runDuoWave1(["H00M", "H018"], d, seed)));
  const party6 = [1, 2].map((d) => runPartyToWave5(["H00M", "H018", "E00C", "E00S", "H00R", "H00F"], d, 11));
  console.log(JSON.stringify({ seeds: SEEDS, baseline, expA, expB, duo, party6 }, null, 2));
} else {
  const soloExperiments = {
    wave1MageTelegraph: args.has("--exp-a"),
    zakirovSoloLevel1E: args.has("--exp-b"),
  };
  const out = runSuite("single", { soloExperiments, preferZakirovE: args.has("--exp-b") });
  console.log(JSON.stringify(out, null, 2));
}
