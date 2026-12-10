"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { execFileSync: exec } = require("node:child_process");
const { findGodot } = require("./find-godot.cjs");
const root = path.resolve(__dirname, "../..");
const project = path.join(root, "client-godot");
const engine = findGodot();
const out = path.join(root, "dist");
const cache = path.join(os.tmpdir(), "life-in-arena-node-24.23.0");
const version = "24.23.0";
const macArchive = 'node-v'+version+'-darwin-arm64.tar.gz';
const stdio = {stdio: "inherit"};
function cached(name,file,hash) {
  const local = path.join(cache,file);
  if (!fs.existsSync(local)) {
    const temp = local+"."+process.pid;
    exec("curl",["-fLsS","--retry","2","https://nodejs.org/dist/v"+version+"/"+name,"-o",temp],stdio);
    if (digest(temp)!==hash) throw Error("Checksum mismatch: "+file);
    fs.renameSync(temp,local);
  }
  if (digest(local)!==hash) throw Error("Checksum mismatch: "+file);
  return local;
}
function digest(file) { return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"); }
function server(dest, binary, filename) {
  fs.mkdirSync(dest,{recursive:true});
  for (const dir of ["src/engine","src/game","src/net","src/content","mods","node_modules/ws"]) {
    fs.cpSync(path.join(root,dir),path.join(dest,dir),{recursive:true});
  }
  for(const name of ["src/server.cjs","assets/models.json","assets/heroes.json","scripts/godot/host.cjs","CREDITS.md"]) {
    fs.mkdirSync(path.dirname(path.join(dest,name)),{recursive:true});
    fs.copyFileSync(path.join(root,name),path.join(dest,name));
  }
  for (const dir of ["portraits","models","licenses"]) {
    fs.cpSync(path.join(root,"assets",dir),path.join(dest,"assets",dir),{recursive:true});
  }
  fs.copyFileSync(binary,path.join(dest,filename));
  fs.copyFileSync(path.join(cache,"node-v"+version+"-darwin-arm64","LICENSE"),path.join(dest,"NODE-LICENSE"));
}
function build() {
  if(process.platform!=="darwin") throw Error("Build both targets on macOS with Apple codesign and ditto.");
  require("./prepare.cjs");
  const actual = exec(engine,["--version"],{encoding:"utf8"}).trim();
  if (!actual.startsWith("4.7.2.stable.")) throw Error("Expected Godot 4.7.2, got "+actual);
  fs.mkdirSync(cache,{recursive:true});
  const archive = cached(macArchive,macArchive,"fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6");
  const win = cached("win-x64/node.exe","node.exe","1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25");
  exec("tar",["-xzf",archive,"-C",cache]);
  fs.mkdirSync(out,{recursive:true});
  const stage = fs.mkdtempSync(path.join(out,".export-"));
  try {
    const windows = path.join(stage,"Windows");
    fs.mkdirSync(windows);
    const app = path.join(stage,"Life in Arena.app");
    exec(engine,["--headless","--editor","--path",project,"--import"],stdio);
    const motionSources = process.env.MIXAMO_DIR || path.join(root, "art/mixamo");
    if (fs.existsSync(motionSources) || process.env.MIXAMO_DIR) {
      exec(engine, ["--headless", "--path", project, "--script", "res://art/BakeMotions.gd"], stdio);
    }
    const roster = require("../../src/content/roster.json");
    const profiles = require("../../client-godot/art/motions.json");
    const libraries = [...roster, ...roster.filter(id => profiles[id]).map(id => id+"-team")];
    for (const id of libraries) {
      if (!fs.existsSync(path.join(project,"content/motions",id+".res")))
        throw Error("Нет библиотеки Mixamo для "+id+". Укажите MIXAMO_DIR и повторите сборку.");
    }
    for(const [preset,target] of [["Windows x64",path.join(windows,"LifeInArena.exe")],["macOS arm64",app]])
      exec(engine,["--headless","--path",project,"--export-release",preset,target],stdio);
    const macBinDir = path.join(app,"Contents/MacOS");
    const macBin = path.join(macBinDir,fs.readdirSync(macBinDir)[0]);
    exec("lipo",[macBin,"-thin","arm64","-output",macBin+".arm64"]);
    fs.renameSync(macBin+".arm64",macBin);
    server(path.join(windows,"arena-server"),win,"node.exe");
    server(path.join(app,"Contents/Resources/arena-server"),path.join(cache,"node-v"+version+"-darwin-arm64/bin/node"),"node");
    exec("codesign",["--force","--deep","--sign","-",app],stdio);
    exec("codesign",["--verify","--deep","--strict",app],stdio);
    const zip = "Life-in-Arena-Windows-x64.zip";
    fs.cpSync(path.join(root,"mods"),path.join(windows,"mods"),{recursive:true});
    for (const file of ["README.md","CREDITS.md"]) {
      fs.copyFileSync(path.join(root,file),path.join(windows,file));
      fs.copyFileSync(path.join(root,file),path.join(out,file));
    }
    fs.cpSync(path.join(root,"mods"),path.join(out,"mods"),{recursive:true,force:false});
    for (const script of ["godot/stress.cjs","stress/fixture.cjs"]) {
      const dest=path.join(windows,"arena-server/scripts",script);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(path.join(root,"scripts",script),dest);
    }
    const launcher = fs.readFileSync(path.join(root,"scripts/godot/Benchmark.cmd"),"utf8");
    fs.writeFileSync(path.join(windows,"Benchmark.cmd"),launcher.replace(/\r?\n/g,"\r\n"));
    exec("ditto",["-c","-k","--norsrc","--noextattr","--noqtn","--keepParent",windows,path.join(stage,zip)]);
    for (const file of ["Life in Arena.app",zip]) {
      const dest=path.join(out,file);
      if(fs.existsSync(dest)) fs.renameSync(dest,path.join(stage,file+".old"));
      fs.renameSync(path.join(stage,file),dest);
    }
    console.log(out);
  } finally { fs.rmSync(stage,{recursive:true,force:true}); }
}
build();
