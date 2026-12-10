"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { Match } = require("../../src/game/match.cjs");
const {pub} = require("../../src/game/catalog.cjs");
const { findGodot } = require("./find-godot.cjs");
const engine = findGodot();
const root = path.resolve(__dirname,"../..");
const project = path.join(root,"client-godot");
const temp = fs.mkdtempSync(path.join(os.tmpdir(),"arena-renderers-"));
try {
  const match = new Match(["E00C","H00Z","N00H","E00D","O000","U00B"].map((hero,i)=>({name:"Герой "+(i+1),hero})),{difficulty:2},11);
  const frames = [];
  for(let i=0;i<6;i++) match.command(i,{kind:"skip"});
  for(let tick=0;tick<6000 && frames.length<110;tick++) {
    match.tick();
    if(tick%3!==0) continue;
    const state=match.snapshot();
    if(state.phase==="battle" && state.units.some(u=>u.p===11 && !u.form)) frames.push(state);
  }
  match.e.dispose();
  if(frames.length!==110) throw Error("Wave fixture unavailable");
  const file=path.join(temp,"replay.json");
  fs.writeFileSync(file,JSON.stringify({frames,catalog:pub}));
  const reports=[];
  for(const renderer of ["forward_plus","mobile","gl_compatibility"]) {
    const log=execFileSync(engine,["--path",project,"--resolution","1920x1080","--rendering-method",renderer,"--script","res://tests/Renderer.gd"],{env:{...process.env,ARENA_REPLAY:file},encoding:"utf8",timeout:120000});
    const line=log.split("\n").find(s=>s.startsWith("BENCH "));
    if (!line) throw Error("No measurements: "+renderer);
    reports.push(JSON.parse(line.slice(6)));
  }
  const output={seed:11,wave:1,heroes:6,hardware:os.cpus()[0].model,engine:execFileSync(engine,["--version"],{encoding:"utf8"}).trim(),reports};
  fs.writeFileSync(path.join(root,"test/evidence/godot-renderers.json"),JSON.stringify(output,null,2)+"\n");
  console.log(output);
} finally { fs.rmSync(temp,{recursive:true,force:true}); }
