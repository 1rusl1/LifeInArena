"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Match } = require("../src/game/match.cjs");
const { loadHeroSkins } = require("../src/game/hero-skins.cjs");
const pilot = require("../test/pilots/survival.cjs");
const preferred = ["H01Z","H00Z","O000","H001","N0A0","E00C"];

function playClans(mode, seats) {
  const roster = preferred.slice(0,seats).map((hero,i) => ({hero,name:"P"+(i+1)}));
  const game = new Match(roster,{mode,difficulty:1,showAllHeroes:false,heroSkins:loadHeroSkins()},11);
  const draft = [];
  const waves = new Set();
  const control = pilot((seat,order) => game.command(seat,order));
  try {
    for (let frame=0; frame<500000 && !game.result; frame++) {
      if (frame%12===0) {
        const state = game.snapshot();
        if (state.phase==="draft") {
          const seat = state.players.findIndex(p=>p.turn);
          if (seat>=0) {
            const available = state.draft.available;
            const hero = state.draft.ban
              ? available.find(id=>!preferred.includes(id))
              : preferred.find(id=>available.includes(id)) || available[0];
            assert(hero);
            assert.equal(game.command(seat,{kind:"draft",id:hero}),undefined);
            draft.push({seat,hero,ban:state.draft.ban});
          }
        } else {
          if (state.phase==="battle") waves.add(state.wave);
          control(state);
        }
      }
      game.tick();
    }
    const end = game.snapshot();
    assert(game.result && waves.size>0,"Матч не завершён");
    assert.equal(game.e.g.bi,false);
    assert(end.clans.every(Number.isFinite));
    const [light,dark] = end.clans;
    assert.equal(end.winningClan,light===dark?0:light>dark?1:2);
    assert(roster.every((_,i)=>game.e.results[i]!==undefined));
    if (mode===3) {
      assert.equal(draft.filter(turn=>turn.ban).length,4);
      assert.equal(draft.filter(turn=>!turn.ban).length,seats);
    }
    return {mode,seats,draft,heroes:end.players.map(p=>p.hero),battleWaves:[...waves],
      finalWave:end.wave,seconds:end.time,mapResult:game.result,clans:end.clans,winningClan:end.winningClan};
  } finally { game.e.dispose(); }
}
const matches = [[2,6],[3,4],[3,6]].map(([mode,seats])=>playClans(mode,seats));
const file = path.resolve(__dirname,"../test/evidence/clans-seed11.json");
fs.writeFileSync(file,JSON.stringify({seed:11,difficulty:1,matches},null,2)+"\n");
for (const m of matches) console.log(m.mode,m.seats,m.finalWave,m.clans,m.winningClan);
