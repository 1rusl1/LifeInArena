"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { data } = require("../../src/engine/data.cjs");
const { staticCells } = require("../../src/engine/pathing.cjs");
const root = path.resolve(__dirname, "../..");
const output = path.join(root, "client-godot/content");
fs.mkdirSync(output, {recursive: true});
fs.copyFileSync(path.join(root,"assets/models.json"),path.join(output,"models.json"));
fs.writeFileSync(path.join(output, "terrain.json"), JSON.stringify(data.terrain));
const packed = Buffer.alloc(Math.ceil(staticCells.length / 8));
for (let i = 0; i < staticCells.length; i++) {
  if ((staticCells[i] & 2) !== 0) packed[i >> 3] |= 1 << (i & 7);
}
fs.writeFileSync(
  path.join(output, "pathing.json"),
  JSON.stringify({
    width: data.pathing.width,
    height: data.pathing.height,
    x: data.terrain.x,
    y: data.terrain.y,
    cellSize: 32,
    blocked: packed.toString("base64"),
  }),
);
for (const name of ["models", "portraits"]) {
  fs.cpSync(path.join(root, "assets", name), path.join(output, name), {recursive: true});
}
