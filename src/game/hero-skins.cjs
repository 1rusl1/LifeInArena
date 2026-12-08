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
const ponoSlots = { 2: "PS01", 3: "PS02", 4: "PS03" };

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
    if (id === "E00C") {
      for (const [slot, ability] of Object.entries(ponoSlots)) {
        if (value.abilityOverrides?.[slot] === ability) skin.abilityOverrides[slot] = ability;
      }
    }
    skins[id] = skin;
  }
  return skins;
}

function loadHeroSkins(modRoot) {
  try {
    return parseHeroSkins(JSON.parse(fs.readFileSync(path.join(modRoot, "heroes.json"), "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("heroes.json", error.message);
    return {};
  }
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
