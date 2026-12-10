"use strict";
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { Match } = require("../../src/game/match.cjs");
const { service } = require("../../src/server.cjs");
const { findGodot } = require("./find-godot.cjs");
const root = path.resolve(__dirname,"../..");
const engine = findGodot();
// Reach the first real duel through the same orders used by the campaign pilot.
function verifyWager() {
  const heroes = ["H01Z","O003","O000","H00Z","H00F","H02Y"];
  const roster = heroes.map((hero,i) => ({hero, name:"P"+(i+1)}));
  const match = new Match(roster, {difficulty:1, mode:1, showAllHeroes:true}, 11);
  const play = require("../../test/pilots/survival.cjs")((seat, order) => match.command(seat,order));
  for (let frame=0; frame<25000; frame++) {
    if (frame % 12 === 0) {
      const state = match.snapshot();
      const seat = state.players.findIndex(player => player.bet && player.gold>=10);
      if (state.fighters && seat>=0) {
        const wager = {initial:state.players[seat].bet};
        for (const key of ["LEFT","RIGHT","UP","DOWN"]) {
          match.command(seat,{kind:"betKey",key,held:true});
          for (let i=0; i<12; i++) match.tick();
          match.command(seat,{kind:"betKey",key,held:false});
          wager[key]=match.snapshot().players[seat].bet;
        }
        assert.equal(wager.LEFT.side,1);
        assert.equal(wager.RIGHT.side,2);
        assert(wager.UP.gold>wager.RIGHT.gold && wager.DOWN.gold<wager.UP.gold);
        return wager;
      }
      play(state);
    }
    match.tick();
  }
  throw Error("Дуэль со ставками не началась");
}
async function run(){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"arena-parity-"));
  const file=process.env.ARENA_CAMPAIGN_REPLAY||path.join(temp,"campaign.json");
  const commands=[];
  class ObservedMatch extends Match {
    constructor(...args) {
      super(...args);
      const player=this.e.obj(this.e.players[0]);
      player.state[1]=1000;
      player.state[2]=30;
      // Open the map's between-wave shops so the UI can exercise its shared AI tactician.
      this.e.invoke(this.e.f.xU);
    }
    command(seat,m){commands.push({kind:m.kind,queue:m.queue,held:m.held});return super.command(seat,m);}
  }
  // Only wall time is accelerated here. Every step runs through the production match.
  class SoloMatch extends Match {
    tick(){for(let i=0;i<180&&!this.result;i++)super.tick();}
  }
  let host,solo;
  try {
    require("./prepare.cjs");
    execFileSync(engine,["--headless","--editor","--path",path.join(root,"client-godot"),"--import"],{stdio:"ignore"});
    if(!process.env.ARENA_CAMPAIGN_REPLAY) execFileSync(process.execPath,[path.join(root,"scripts/check-campaign.cjs")],{env:{...process.env,ARENA_CAMPAIGN_REPLAY:file},stdio:"ignore"});
    host=await service({port:0,host:"127.0.0.1",seed:11,matchClass:ObservedMatch});
    solo=await service({port:0,host:"127.0.0.1",seed:11,matchClass:SoloMatch});
    const client=spawn(engine,["--path",path.join(root,"client-godot"),"--resolution","1280x720","--audio-driver","Dummy","--script","res://tests/Parity.gd"],{env:{...process.env,ARENA_TEST_ADDRESS:"ws://127.0.0.1:"+host.port,ARENA_END_ADDRESS:"ws://127.0.0.1:"+solo.port,ARENA_CAMPAIGN_REPLAY:file},timeout:100000});
    let stdout="",stderr="";
    client.stdout.on("data",b=>stdout+=b);
    client.stderr.on("data",b=>stderr+=b);
    const [code]=await once(client,"exit");
    assert.equal(code,0,stderr.slice(0,4000)+"\n"+stdout.slice(-1200));
    assert(!/SCRIPT ERROR|^ERROR:/m.test(stderr),stderr.slice(0,4000));
    const checks=JSON.parse(stdout.split("\n").find(s=>s.startsWith("PARITY ")).slice(7));
    for(const kind of ["tactic","quickbuy","buy","use","transfer","sell","research","learn","cast","chat","move","attackMove","patrol","hold","stop","skip","betKey"])assert(commands.some(c=>c.kind===kind),kind);
    assert(commands.some(c=>c.kind==="patrol"&&c.queue));
    assert(commands.some(c=>c.kind==="betKey"&&c.held) && commands.some(c=>c.kind==="betKey"&&c.held===false));
    const evidence={seed:11,checks,commands,wager:verifyWager(),source:"Матч по WebSocket для экономики и приказов. Предупреждения, ставки и победа из снимков кампании seed 11."};
    fs.writeFileSync(path.join(root,"test/evidence/godot-parity.json"),JSON.stringify(evidence,null,2)+"\n");
    console.log("Проверок клиента:",checks.length);
  } finally {if(solo)await solo.close();if(host)await host.close();fs.rmSync(temp,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
