"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { data, clean, tooltip, list, heroAbilities } = require("../engine/data.cjs");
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
      }, skin);
    }),
  };
}
const item = {};
for (const [id, d] of Object.entries(data.items)) {
  item[id] = {
    id,
    name: ru(d.Name),
    gold: d.goldcost || 0,
    souls: d.lumbercost || 0,
    desc: desc(d),
    icon: icon(d),
    active: !!d.usable,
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
const manifestPath = path.join(__dirname, "../../assets/models.json");
const models = JSON.parse(fs.readFileSync(manifestPath));
const pub = {
  rules: require("./rules.cjs").rules.map(({ variable, ...r }) => r),
  heroes,
  items: item,
  models,
  version: "3.9c",
  waves: data.waveNames,
  waveDescriptions: data.waveDescriptions.slice(0, 30).map(ru),
};
module.exports = { pub, ru, icon, desc, heroView };
