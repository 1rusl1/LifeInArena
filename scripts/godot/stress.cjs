"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const readline = require("node:readline");
const assert = require("node:assert/strict");
const { WebSocket } = require("ws");
const { Match } = require("../../src/game/match.cjs");
const { service } = require("../../src/server.cjs");
const { prepare, heroes } = require("../stress/fixture.cjs");
const { findGodot } = require("./find-godot.cjs");
const root = path.resolve(__dirname, "../..");
const engine = findGodot();
function stats(values) {
  assert(values.length, "Empty measurement");
  return { samples: values.length, average: values.reduce((a,b)=>a+b)/values.length, peak: Math.max(...values) };
}
async function measure(scenario) {
  const ticks = [], sizes = heroes.slice(1,5).map(()=>[]);
  let fixture, beam = false, phaseIII = false;
  class StressMatch extends Match {
    constructor(...args) { super(...args); fixture = prepare(this, scenario); }
    tick() {
      const start = performance.now();
      super.tick();
      if (scenario==="ereb" && this.e.g.Yd===2 && !phaseIII) {
        this.e.withContext({GetSpellAbilityUnit:this.e.g.AD},()=>this.e.invoke(this.e.f.aXv));
        phaseIII=true;
      }
      ticks.push([Date.now(),performance.now()-start]);
    }
    snapshot() {
      const state=super.snapshot();
      beam ||= !!state.erebRay?.length;
      return state;
    }
  }
  const host=await service({port:0,host:"127.0.0.1",seed:11,matchClass:StressMatch});
  const address="ws://127.0.0.1:"+host.port;
  const peers=[];
  let client, render, errors="";
  try {
    let started=false;
    for (let i=0;i<5;i++) {
      const ws=new WebSocket(address+"/arena");
      peers.push(ws);
      await once(ws,"open");
      ws.on("message",raw=>{
        const m=JSON.parse(raw);
        if(i===0 && m.t==="lobby" && !started && m.slots.every(s=>s?.ready)) {
          started=true;
          ws.send(JSON.stringify({t:"start"}));
        }
        if(i>0 && (m.t==="stateDelta"||m.t==="state")) sizes[i-1].push([Date.now(),raw.length]);
      });
      const welcome=once(ws,"message");
      ws.send(JSON.stringify({t:"join",v:1,stateDeltas:true,name:"Stress "+(i+1)}));
      await welcome;
      if(i===0) ws.send(JSON.stringify({t:"settings",options:{pick:3}}));
      ws.send(JSON.stringify({t:"hero",hero:heroes[i]}));
      ws.send(JSON.stringify({t:"ready",ready:true}));
    }
    const packaged = process.env.ARENA_STRESS_CLIENT;
    const project = path.join(root,"client-godot");
    const launchArgs = packaged ? [] : ["--path",project];
    client=spawn(packaged||engine,[...launchArgs,"--resolution","1920x1080","--audio-driver","Dummy","--","--benchmark"],{env:{...process.env,ARENA_TEST_ADDRESS:address},timeout:65000,stdio:["ignore","pipe","pipe"]});
    client.stderr.on("data",b=>{ errors+=b; });
    readline.createInterface({input:client.stdout}).on("line",line=>{
      if(line.startsWith("BENCH ")) render=JSON.parse(line.slice(6));
    });
    const [code]=await once(client,"exit");
    assert.equal(code,0,errors.slice(0,2000));
    assert(!/SCRIPT ERROR|^ERROR:/m.test(errors),errors.slice(0,2000));
    assert(render?.frames>0 && render.peakDrawCalls>0,"Missing rendered frames");
    const targetResolution = render.resolution[0]===1920 && render.resolution[1]===1080;
    if (!targetResolution) console.warn("Expected 1920x1080, actual "+render.resolution.join("x")+".");
    if(scenario==="ereb")assert(beam&&phaseIII,"Missing Ereb beam or phase III");
    // Export templates can buffer stdout until shutdown. Use the actual frame window.
    const windowStats = samples => stats(samples
      .filter(([time]) => time >= render.startMs && time <= render.endMs)
      .map(([,value]) => value));
    const guestBytes=[...sizes.map(windowStats),render.guestBytes];
    assert(render.guestBytes.samples>0);
    const stepMs=windowStats(ticks);
    const pass=targetResolution && render.meanFps>=60 && render.onePercentLowFps>=30 && render.maxFrameMs<=33 && stepMs.average<=10 && stepMs.peak<=25 && guestBytes.every(x=>x.peak<=30000);
    return {scenario,fixture,beam,phaseIII,render,stepMs,guestBytes,targetResolution,pass};
  } finally {
    if(client?.exitCode===null)client.kill();
    for(const ws of peers)ws.terminate();
    await host.close();
  }
}
(async()=>{
  const name=process.argv[2]||"godot";
  assert(/^[a-zA-Z0-9_-]+$/.test(name));
  const results=[];
  for(const scenario of process.env.ARENA_STRESS_SCENARIO ? [process.env.ARENA_STRESS_SCENARIO] : ["wave","ereb"]) {
    const report=await measure(scenario);
    results.push(report);
    console.log(scenario,JSON.stringify(report.render),JSON.stringify(report.stepMs),report.pass);
  }
  const data={seed:11,platform:process.platform,osRelease:os.release(),cpu:os.cpus()[0].model,client:process.env.ARENA_STRESS_CLIENT?"export":"editor",engine:execFileSync(process.env.ARENA_STRESS_CLIENT||engine,["--version"],{encoding:"utf8"}).trim(),sampleSeconds:16,results};
  const reports = process.env.ARENA_STRESS_REPORT_DIR || path.join(root,"test/evidence");
  fs.mkdirSync(reports,{recursive:true});
  const file=path.join(reports,"perf-"+name+".json");
  fs.writeFileSync(file,JSON.stringify(data,null,2)+"\n");
  console.log(file);
  if(results.some(s=>!s.pass))process.exitCode=2;
})().catch(err=>{console.error(err);process.exitCode=1;});
