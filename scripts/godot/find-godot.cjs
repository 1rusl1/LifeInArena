"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function findGodot() {
  if (process.env.GODOT_BIN) return process.env.GODOT_BIN;
  const appBinary = path.join("Godot.app", "Contents", "MacOS", "Godot");
  const candidates = [
    path.join("/Applications", appBinary),
    path.join(os.homedir(), "Applications", appBinary),
    "/private/tmp/lia-godot/Godot.app/Contents/MacOS/Godot",
  ];
  return candidates.find((p) => fs.existsSync(p)) || "godot";
}

module.exports = { findGodot };
