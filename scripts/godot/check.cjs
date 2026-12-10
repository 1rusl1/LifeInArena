"use strict";
const path = require("node:path");
const {spawn,execFileSync} = require("node:child_process");
const readline = require("node:readline");
const { findGodot } = require("./find-godot.cjs");
const root = path.resolve(__dirname, "../..");
const engine = findGodot();
const project = path.join(root,"client-godot");
require("./prepare.cjs");
execFileSync(engine,["--headless","--editor","--path",project,"--import"],{stdio:"ignore"});
const tournament = execFileSync(engine, ["--headless", "--path", project, "--script", "res://tests/Tournament.gd"], {
  env: {...process.env, ARENA_NODE:process.execPath}, encoding:"utf8", timeout:135000
});
if (!tournament.includes("TOURNAMENT [")) throw Error("Нет результата турнирной проверки");
console.log(tournament.trim());
const children = new Set();
const result = [];
let done = false;
function finish(code) {
  if (done) return;
  done = true;
  clearTimeout(timer);
  for(const child of children) child.kill();
  process.exitCode = code;
}
function peer(leader,address) {
  const args=["--headless","--path",project,"--script","res://tests/Peer.gd","--",leader?"--leader":"--guest"];
  const child=spawn(engine,args,{env:{...process.env,ARENA_NODE:process.execPath,ARENA_TEST_ADDRESS:address||""}});
  children.add(child);
  child.stderr.on("data",data=>process.stderr.write(data));
  readline.createInterface({input:child.stdout}).on("line",line=>{
    if (line.startsWith("HOST ")) peer(false,line.slice(5));
    if (line.startsWith("NOTICE ")) console.log(line);
    if (line.startsWith("VERIFIED ")) {
      result.push(JSON.parse(line.slice(9)));
      console.log(line);
      if(result.length===2) finish(0);
    }
  });
  child.on("error",err=>{ console.error(err); finish(1); });
  child.on("exit",code=>{ children.delete(child); if(code && !done) finish(1); });
}
const timer=setTimeout(()=>{ console.error("Timed out waiting for two Godot clients"); finish(1); },60000);
peer(true);
