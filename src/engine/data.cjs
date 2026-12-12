"use strict";
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const root = path.join(__dirname, "../content");
const data = JSON.parse(
  zlib.gunzipSync(fs.readFileSync(path.join(root, "objects.json.gz"))),
);
Object.assign(
  data.abilities,
  require("../content/pono-abilities.json"),
  require("../content/tanya-abilities.json"),
  require("../content/khalyapov-abilities.json"),
  require("../content/johnny-abilities.json"),
  require("../content/sibagat-abilities.json"),
  require("../content/zakirov-abilities.json"),
  require("../content/sun-abilities.json"),
  require("../content/latfullin-abilities.json"),
  require("../content/agliev-abilities.json"),
  require("../content/antokha-abilities.json"),
);
const constant = (name, fallback) => Number(data.misc.Misc[name] ?? fallback);
function groundHeight(x, y) {
  const t = data.terrain,
    gx = Math.max(0, Math.min(t.width - 1.001, (x - t.x) / 128)),
    gy = Math.max(0, Math.min(t.height - 1.001, (y - t.y) / 128));
  const col = Math.floor(gx),
    row = Math.floor(gy),
    dx = gx - col,
    dy = gy - row;
  const at = (a, b) => {
    const j = (row + b) * t.width + col + a;
    return (t.heights[j] - 8192) / 4 + (t.cliffs[j] - 2) * 128;
  };
  return (
    (1 - dy) * (at(0, 0) * (1 - dx) + at(1, 0) * dx) +
    dy * (at(0, 1) * (1 - dx) + at(1, 1) * dx)
  );
}
const four = (value) =>
  typeof value === "string"
    ? [...value].reduce((n, c) => n * 256 + c.charCodeAt(0), 0)
    : value;
const raw = (number) =>
  typeof number === "string"
    ? number
    : String.fromCharCode(
        number >>> 24,
        (number >>> 16) & 255,
        (number >>> 8) & 255,
        number & 255,
      );
const clean = (value) =>
  String(value || "")
    .replace(/\|c[\da-f]{8}|\|r/gi, "")
    .replace(/\|n/gi, "\n")
    .replace(/^"|"$/g, "");
const list = (value) =>
  String(value || "")
    .split(",")
    .filter((k) => k.length === 4);
const heroAbilities = (definition, skin) => list(definition.heroAbilList)
  .map((id, i) => skin?.abilityOverrides?.[i + 1] || id);
function field(a, key, level = 1, def = 0) {
  if (!a) return def;
  if (a[key + level] != null) return a[key + level];
  // The SLK has four base columns. Additional ranks use binary overrides,
  // falling back to the last base value when the map omits an override.
  if (level > 4)
    for (let rank = 4; rank > 1; rank--)
      if (a[key + rank] != null) return a[key + rank];
  return a[key + 1] ?? a[key] ?? def;
}
const orderNames = Object.fromEntries(
  Object.entries(data.orders).map(([k, v]) => [v, k]),
);
const objects = {
  ...data.units,
  ...data.items,
  ...data.abilities,
  ...data.upgrades,
};
function tooltip(value, level = 1) {
  const parts = String(value || "").split('","');
  return clean(
    parts[Math.min(Math.max(0, level - 1), parts.length - 1)],
  ).replace(/<([\w]{4}),(\w+)(,%)?>/g, (all, id, key, percent) => {
    const o = objects[id] || {};
    const k = Object.keys(o).find((t) => t.toLowerCase() === key.toLowerCase());
    if (!k) return "—";
    return String(percent ? Math.round(Number(o[k]) * 100) : o[k]);
  });
}
module.exports = {
  groundHeight,
  constant,
  data,
  four,
  raw,
  clean,
  list,
  field,
  heroAbilities,
  orderNames,
  objects,
  tooltip,
  root,
};
