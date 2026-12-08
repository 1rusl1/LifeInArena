"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {spawnSync} = require("node:child_process");
const root = path.resolve(__dirname,"../..");
const project = path.join(root,"client-godot");
const appBinary = path.join("Godot.app","Contents","MacOS","Godot");
const engine = process.env.GODOT_BIN || [path.join("/Applications",appBinary),path.join(os.homedir(),"Applications",appBinary)].find(fs.existsSync) || "godot";
const args = process.argv.slice(2);
if (args.includes("--viewer")) args.splice(args.indexOf("--viewer"),1,"res://art/Viewer.tscn");
const env = {...process.env,ARENA_NODE:process.execPath};
function run(bin,arguments_) {
  const result=spawnSync(bin,arguments_,{stdio:"inherit",env});
  if (result.error) {console.error(result.error.message);process.exit(1);}
  if (result.status!==0) process.exit(result.status||1);
}
if (!process.env.GODOT_BIN && spawnSync(engine,["--version"]).error?.code==="ENOENT") {
  const packaged = process.platform==="darwin"
    ? path.join(root,"dist/Life in Arena.app/Contents/MacOS/Жизнь на арене")
    : path.join(root,"dist/Windows/LifeInArena.exe");
  if (fs.existsSync(packaged)) {run(packaged,args);process.exit(0);}
  console.error("Укажите GODOT_BIN для запуска из исходников или откройте готовую сборку.");
  process.exit(1);
}
require("./prepare.cjs");
run(engine,["--headless","--editor","--path",project,"--import"]);
run(engine,["--path",project,...args]);
