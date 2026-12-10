"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const {service} = require("../../src/server.cjs");
const { findGodot } = require("./find-godot.cjs");
const root = path.resolve(__dirname,"../..");
async function run(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"arena-art-"));
  let host;
  try {
    const source=fs.readFileSync(path.join(root,"assets/models/Knight.glb"));
    fs.writeFileSync(path.join(dir,"hero.glb"),source);
    const jsonBytes=source.readUInt32LE(12);
    const gltf=JSON.parse(source.subarray(20,20+jsonBytes));
    gltf.buffers[0].uri="boss.bin";
    fs.writeFileSync(path.join(dir,"boss.gltf"),JSON.stringify(gltf));
    fs.writeFileSync(path.join(dir,"boss.bin"),source.subarray(28+jsonBytes));
    const appearance={scale:1.42,yaw:35,animations:{idle:"2H_Melee_Idle"}};
    fs.writeFileSync(path.join(dir,"models.json"),JSON.stringify({heroes:{H00Z:{...appearance,file:"hero.glb"}},bosses:{n0AW:{...appearance,file:"boss.gltf"}}}));
    host=await service({port:0,host:"127.0.0.1",modRoot:dir});
    const displayArgs = process.env.ARENA_ART_GPU === "1" ? ["--resolution", "640x360", "--audio-driver", "Dummy"] : ["--headless"];
    const child=spawn(findGodot(),[...displayArgs,"--path",path.join(root,"client-godot"),"--script","res://tests/ArtCheck.gd"],{stdio:"inherit",env:{...process.env,ARENA_ART_URL:"http://127.0.0.1:"+host.port},timeout:60000});
    const [code]=await once(child,"exit");
    if(code!==0) throw Error("Godot art check failed: "+code);
  } finally { if(host) await host.close(); fs.rmSync(dir,{recursive:true,force:true}); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
