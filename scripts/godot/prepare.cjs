"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { data } = require("../../src/engine/data.cjs");
const root = path.resolve(__dirname, "../..");
const output = path.join(root, "client-godot/content");
fs.mkdirSync(output, {recursive: true});
fs.copyFileSync(path.join(root,"assets/models.json"),path.join(output,"models.json"));
fs.writeFileSync(path.join(output, "terrain.json"), JSON.stringify(data.terrain));
for (const name of ["models", "portraits"]) {
  fs.cpSync(path.join(root, "assets", name), path.join(output, name), {recursive: true});
}
