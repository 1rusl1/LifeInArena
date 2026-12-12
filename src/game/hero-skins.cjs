"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { data } = require("../engine/data.cjs");

const shortText = (value, limit) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : null;
const localPath = (value) => {
  const name = shortText(value, 240);
  return name && /^(?!\/)[\p{L}\p{N}_. /-]+$/u.test(name) && !name.includes("..")
    ? name
    : null;
};
const imagePath = (value) => {
  const name = localPath(value);
  return name && /\.(?:png|webp|jpe?g)$/i.test(name) ? name : null;
};
const slots = {
  E00C: { 2: "PS01", 3: "PS02", 4: "PS03" },
  H00M: { 2: "TZ01", 3: "TZ02", 4: "TZ03" },
  H018: { 1: "KH01", 2: "KH02", 3: "KH03", 4: "KH04" },
  E00S: { 1: "JN01", 2: "JN02", 3: "JN03", 4: "JN04" },
  H00R: { 1: "SB01", 2: "SB02", 3: "SB03", 4: "SB04" },
  H00F: { 1: "ZK01", 2: "ZK02", 3: "ZK03", 4: "ZK04" },
  H01I: { 1: "SL01", 2: "SL02", 3: "SL03", 4: "SL04" },
  H024: { 1: "LN01", 2: "LN02", 3: "LN03", 4: "LN04" },
  H017: { 1: "SA01", 2: "SA02", 3: "SA03", 4: "SA04" },
  N0A3: { 1: "AV01", 2: "AV02", 3: "AV03", 4: "AV04" },
};

function parseHeroSkins(input) {
  const skins = {};
  for (const [id, value] of Object.entries(input || {})) {
    if (!data.heroes.includes(id) || !value || typeof value !== "object") continue;
    const skin = {
      name: shortText(value.name, 80),
      properName: shortText(value.properName, 80),
      role: shortText(value.role, 60),
      portrait: imagePath(value.portrait),
      voice: localPath(value.voice)?.replace(/\/+$/, "") || null,
      vfxTint: /^#[0-9a-f]{6}$/i.test(value.vfxTint) ? value.vfxTint : null,
      abilities: {},
      abilityOverrides: {},
    };
    for (const [ability, appearance] of Object.entries(value.abilities || {})) {
      if (!data.abilities[ability] || !appearance || typeof appearance !== "object") continue;
      skin.abilities[ability] = {
        name: shortText(appearance.name, 80),
        modIcon: imagePath(appearance.icon),
        desc: shortText(appearance.tooltip, 1500),
      };
    }
    if (slots[id]) {
      for (const [slot, ability] of Object.entries(slots[id])) {
        if (value.abilityOverrides?.[slot] === ability) skin.abilityOverrides[slot] = ability;
      }
    }
    skins[id] = skin;
  }
  return skins;
}

function loadHeroSkins(modRoot, disabled = process.env.LIA_DISABLE_SKINS === "1") {
  if (disabled) return {};
  const skins = parseHeroSkins(require("../../assets/heroes.json"));
  for (const skin of Object.values(skins)) {
    if (skin.portrait) skin.portrait = "/assets/" + skin.portrait;
    if (skin.voice) skin.voice = "/assets/" + skin.voice;
    for (const ability of Object.values(skin.abilities))
      if (ability.modIcon) ability.modIcon = "/assets/" + ability.modIcon;
  }
  if (!modRoot) return skins;
  try {
    const mods = parseHeroSkins(JSON.parse(fs.readFileSync(path.join(modRoot, "heroes.json"), "utf8")));
    for (const [id, mod] of Object.entries(mods)) {
      const base = skins[id] ||= { abilities: {}, abilityOverrides: {} };
      Object.assign(base.abilityOverrides, mod.abilityOverrides);
      for (const [ability, appearance] of Object.entries(mod.abilities)) {
        const merged = base.abilities[ability] ||= {};
        for (const [key, value] of Object.entries(appearance))
          if (value != null) merged[key] = value;
      }
      for (const key of ["name", "properName", "role", "portrait", "voice", "vfxTint"])
        if (mod[key] != null) base[key] = mod[key];
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("heroes.json", error.message);
  }
  return skins;
}

function abilityAppearance(defaults, skin) {
  const custom = skin?.abilities[defaults.id];
  if (!custom) return defaults;
  return {
    ...defaults,
    name: custom.name || defaults.name,
    desc: custom.desc || defaults.desc,
    modIcon: custom.modIcon,
  };
}

module.exports = { loadHeroSkins, parseHeroSkins, abilityAppearance };
