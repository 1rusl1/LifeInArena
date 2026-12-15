"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { data, clean, tooltip, list, field, heroAbilities } = require("../engine/data.cjs");
const { isPassive } = require("../engine/combat.cjs");
const charmap = {
  A: "А",
  a: "а",
  B: "В",
  C: "С",
  c: "с",
  E: "Е",
  e: "е",
  H: "Н",
  K: "К",
  k: "к",
  M: "М",
  O: "О",
  o: "о",
  P: "Р",
  p: "р",
  T: "Т",
  X: "Х",
  x: "х",
  y: "у",
};
const ru = (v) =>
  clean(v)
    .split(/(\s+)/)
    .map((word) =>
      /[А-Яа-яЁё]/.test(word)
        ? word.replace(/[AaBCcEeHKkMOoPpTXxy]/g, (c) => charmap[c])
        : word,
    )
    .join("")
    .trim();
// Map art paths are identities only. The client draws original glyphs for these entries.
const icon = () => "";
const desc = (o, lv = 1) =>
  ru(tooltip(o?.Ubertip || o?.Researchubertip || o?.Description, lv));
const { abilityAppearance } = require("./hero-skins.cjs");
const heroes = data.heroes.map((id) => heroView(id));
function heroView(id, skin) {
  const u = data.units[id];
  return {
    id,
    name: skin?.name || ru(u.Name),
    person: skin?.properName || ru(String(u.Propernames || "").split(",")[0]),
    ...(skin && { role: skin.role, portrait: skin.portrait, voice: skin.voice }),
    attr: u.Primary,
    range: u.rangeN1 || 100,
    str: u.STR || 0,
    agi: u.AGI || 0,
    int: u.INT || 0,
    hp: (u.HP || 0) + 8 * (u.STR || 0),
    mp: (u.manaN || 0) + 10 * (u.INT || 0),
    icon: icon(u),
    story: desc(u).replace(/^Сложность[^\n]*\n?/i, ""),
    skills: heroAbilities(u, skin).map((k) => {
      const a = data.abilities[k];
      const passive = isPassive(a);
      const hotkey = String(a?.Hotkey || "")
        .split(",")[0]
        .toUpperCase();
      return abilityAppearance({
        id: k,
        name: ru(a?.Name),
        desc: desc(a),
        icon: icon(a),
        passive,
        key: passive ? "" : hotkey,
        req: Number(a?.reqLevel) || 1,
        max: Number(a?.levels) || 1,
        skip: Number(a?.levelSkip) || 2,
        mp: Number(field(a, "Cost", 1)) || 0,
        cooldown: Number(field(a, "Cool", 1)) || 0,
      }, skin);
    }),
  };
}
const item = {};
for (const [id, d] of Object.entries(data.items)) {
  const itemName = ru(d.Name);
  const itemDesc = desc(d);
  const gold = d.goldcost || 0;
  const totalMatch = itemName.match(/\((\d+)\)\s*$/);
  const listedTotal = totalMatch ? Number(totalMatch[1]) : 0;
  const isRecipeOffer = listedTotal > gold && gold > 0 && /требуется:/i.test(itemDesc);
  item[id] = {
    id,
    name: itemName,
    gold,
    ...(isRecipeOffer ? { recipePrice: gold, totalPrice: listedTotal } : {}),
    souls: d.lumbercost || 0,
    desc: itemDesc,
    icon: icon(d),
    active: !!d.usable,
    stockMax: Number(d.stockMax) || 1,
    stockRegen: Number(d.stockRegen) || 0,
    aimed:
      !!d.usable &&
      list(d.abilList).some((id) => {
        const a = data.abilities[id];
        if (!a) return false;
        return a.code === "ANcl"
          ? Number(a.DataB1) > 0
          : !!a.Rng1 && /enemy|friend|item|point/.test(a.targs1 || "");
      }),
  };
}
const stockByBaseName = new Map();
for (const [id, entry] of Object.entries(item)) {
  if (entry.gold > 0 && /\(\d+\)\s*$/.test(entry.name)) {
    const base = entry.name.replace(/\s*\(\d+\)\s*$/, "").trim().toLowerCase();
    if (!stockByBaseName.has(base)) stockByBaseName.set(base, entry);
  }
}
for (const entry of Object.values(item)) {
  if (!entry.recipePrice) continue;
  const reqIdx = entry.desc.search(/требуется:/i);
  if (reqIdx < 0) continue;
  const lines = entry.desc.slice(reqIdx).split(/\r?\n/).slice(1);
  const comps = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith("-")) break;
    const cleanName = line.replace(/^-\s*/, "").replace(/\s*\[[^\]]+\]\s*$/, "").trim();
    const match = stockByBaseName.get(cleanName.toLowerCase());
    if (match) comps.push({ id: match.id, name: cleanName, gold: match.totalPrice || match.gold });
    else comps.push({ id: "", name: cleanName, gold: 0 });
  }
  if (comps.length) entry.components = comps;
}
const unitNames = {};
for (const [id, u] of Object.entries(data.units)) {
  if (u?.Name && u.Name !== "_") {
    const cleanName = ru(u.Name);
    if (cleanName) unitNames[id] = cleanName;
  }
}
const manifestPath = path.join(__dirname, "../../assets/models.json");
const models = JSON.parse(fs.readFileSync(manifestPath));
const pub = {
  rules: require("./rules.cjs").rules.map(({ variable, ...r }) => r),
  heroes,
  items: item,
  unitNames,
  models,
  version: "3.9c",
  waves: data.waveNames,
  waveDescriptions: data.waveDescriptions.slice(0, 30).map(ru),
};
module.exports = { pub, ru, icon, desc, heroView };
