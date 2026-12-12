"use strict";
const { data, field, list } = require("./data.cjs");
const bases = new Set([
  "AHad",
  "AHab",
  "AOae",
  "AOac",
  "AUau",
  "AUav",
  "AEar",
  "Aasl",
  "AEah",
  "Aakb",
  "Aoar",
  "Aarm",
  "ZKau",
  "SLau",
]);
function emitters(engine, unit) {
  const found = [];
  function read(id, level, depth) {
    const a = data.abilities[id];
    if (!a) return;
    if (a.code === "Aspb" && depth < 3) {
      for (const child of list(field(a, "DataA", level, "")))
        read(child, 1, depth + 1);
      return;
    }
    if (!bases.has(a.code)) return;
    const aura = {
      base: a.code,
      id,
      level,
      key: list(field(a, "BuffID", level, ""))[0] || id,
      targets: new Set(
        String(field(a, "targs", level, "self"))
          .toLowerCase()
          .split(",")
          .map(
            (t) =>
              ({ enemies: "enemy", allies: "friend", allied: "friend" })[t] ||
              t,
          ),
      ),
      radius: Number(field(a, "Area", level)) || 0,
    };
    for (const k of ["A", "B", "C", "D"])
      aura[k] = Number(field(a, "Data" + k, level)) || 0;
    found.push(aura);
  }
  for (const [id, level] of Object.entries(unit.abilities)) read(id, level, 0);
  for (const h of unit.inventory)
    for (const id of list(engine.obj(h).def?.abilList)) read(id, 1, 0);
  return found;
}
function applies(e, source, target, a) {
  if (source === target)
    return (
      a.targets.has("self") ||
      (a.targets.has("friend") && !a.targets.has("notself"))
    );
  if (
    !a.radius ||
    Math.hypot(source.x - target.x, source.y - target.y) > a.radius
  )
    return false;
  const friendly = e.api.IsPlayerAlly(source.owner, target.owner);
  const allegiance = ["friend", "enemy", "self", "player", "neutral"].some(
    (k) => a.targets.has(k),
  );
  if (
    allegiance &&
    (friendly
      ? !(
          a.targets.has("friend") ||
          (a.targets.has("player") && source.owner === target.owner)
        )
      : !a.targets.has("enemy"))
  )
    return false;
  if (target.def.isbldg && !a.targets.has("structure")) return false;
  return !(
    (target.def.movetp === "fly" && !a.targets.has("air")) ||
    (a.targets.has("hero") && !target.hero) ||
    (a.targets.has("nonhero") && target.hero)
  );
}
function refresh(e) {
  const sources = [...e.units.values()].filter((u) => !u.dead && !u.hidden);
  const units = sources.filter((u) => !u.abilities.Aloc);
  const received = new Map();
  for (const source of sources)
    for (const aura of emitters(e, source))
      for (const target of units) {
        if (!applies(e, source, target, aura)) continue;
        let current = received.get(target);
        if (!current) received.set(target, (current = new Map()));
        const prior = current.get(aura.key);
        if (
          !prior ||
          prior.level < aura.level ||
          (prior.level === aura.level && Math.abs(prior.A) < Math.abs(aura.A))
        )
          current.set(aura.key, aura);
      }
  for (const u of units) {
    const auras = Array.from(received.get(u)?.values() || []);
    const key = auras
      .map((a) => a.id + a.level)
      .sort()
      .join("|");
    if (key === (u.auraKey || "")) continue;
    u.auraKey = key;
    u.auras = auras;
    e.api.invalidate(u);
  }
}
module.exports = { refresh };
