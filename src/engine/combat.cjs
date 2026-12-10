"use strict";
const navigation = require("./pathing.cjs");
const auras = require("./auras.cjs");
const {
  data,
  raw,
  four,
  list,
  field,
  orderNames,
  groundHeight,
  constant,
} = require("./data.cjs");
const asNum = (a, k, l) => Number(field(a, k, l)) || 0;
const distance = (u, v) => Math.hypot(u.x - v.x, u.y - v.y);
const attackIds = {
  spells: 0,
  normal: 1,
  pierce: 2,
  siege: 3,
  magic: 4,
  chaos: 5,
  hero: 6,
};
const armorIds = {
  small: 0,
  medium: 1,
  large: 2,
  fort: 3,
  normal: 4,
  hero: 5,
  divine: 6,
  none: 7,
};
const damageTables = [
  "Spells",
  "Normal",
  "Pierce",
  "Siege",
  "Magic",
  "Chaos",
  "Hero",
].map((name) => {
  const standard =
    name === "Normal" ? "1,1.5,1,0.7,1,1,0.05,1" : "1,0.5,1,1.5,1,0.5,0.05,1.5";
  return (data.misc.Misc["DamageBonus" + name] || standard)
    .split(",")
    .map(Number);
});
const passiveCodes = new Set([
  "PSau",
  "TZhp",
  "AHbh",
  "AEev",
  "Aamk",
  "AOae",
  "AOac",
  "AUts",
  "AHad",
  "AHab",
  "AUau",
  "AEar",
  "AUav",
  "A gyb",
  "Amgl",
  "Amim",
  "ANde",
  "ANca",
  "AIdd",
  "Assk",
  "AOcr",
  "Aven",
  "Agyb",
  "Aasl",
]);
// Native unit-targeted spells that invoke Warcraft's hostile spell reaction.
// Point and area spells can carry a clicked unit in the client input as well.
const targetedSpells = new Set([
  "AEer",
  "Acyc",
  "AUsl",
  "Aply",
  "Aslo",
  "ANdh",
  "AEmb",
  "AUdc",
  "AUfn",
  "Afae",
  "Aste",
  "Acri",
  "ANfd",
  "ANab",
  "AEsh",
  "ANmo",
  "AHtb",
  "ACtb",
  "ACfb",
  "ANfb",
  "AHhb",
  "AOcl",
  "Aclf",
  "AHbn",
]);
function isPassive(a) {
  if (!a) return true;
  const ord = a.Order || a.order || "";
  return (
    passiveCodes.has(a.code) ||
    /passivebuttons/i.test(a.Art || "") ||
    (!ord && (!a.DataF1 || a.DataF1 === "_") && !a.Hotkey)
  );
}
module.exports = function combat(e) {
  const obj = (h) => e.obj(h);
  const enemies = (u, r) =>
    [...e.units.values()].filter(
      (v) =>
        v !== u &&
        canTarget(v) &&
        e.api.IsUnitEnemy(v.id, u.owner) &&
        distance(u, v) <= r,
    );
  function canTarget(u) {
    return (
      (u?.kind === "unit" || u?.kind === "destructable") &&
      !u.dead &&
      !u.hidden &&
      !u.invul &&
      !u.buffs?.immune &&
      !u.abilities?.Aloc &&
      !u.abilities?.Avul &&
      u.def?.targType !== "none" &&
      u.hp > 0.405
    );
  }
  function nearest(u, r, attackRange) {
    let best = null,
      min = r;
    for (const v of e.units.values()) {
      if (v === u || !canTarget(v) || !e.api.IsUnitEnemy(v.id, u.owner))
        continue;
      const d = distance(u, v);
      if (d <= min && (attackRange === undefined || d <= attackRange + (Number(v.def?.collision) || 16))) {
        best = v;
        min = d;
      }
    }
    return best;
  }
  function buff(u, key, ttl, power = 0) {
    if (!u?.buffs || ttl <= 0) return;
    u.buffs[key] = { until: e.time + ttl, power };
    e.api.invalidate(u);
  }
  function damage(
    source,
    target,
    amount,
    attack = false,
    ranged = false,
    atype = 0,
    dtype = 4,
  ) {
    const u = obj(source),
      v = obj(target);
    if (
      !v.id ||
      v.dead ||
      v.invul ||
      v.abilities?.Avul ||
      v.buffs?.immune ||
      (v.buffs?.busPassenger && v.buffs.busPassenger.until > e.time) ||
      !Number.isFinite(amount) ||
      amount === 0 ||
      e.depth > 22
    )
      return false;
    if (v.kind === "destructable") {
      e.api.life(target, v.hp - amount);
      return true;
    }
    if (v.kind !== "unit") return false;
    const guard = v.buffs.motherGuard;
    if (amount > 0) {
      if (guard && guard.until > e.time) amount *= 1 - guard.power;
      const s = e.api.calc(v);
      if (v.buffs.vulnerability) amount *= 1 + v.buffs.vulnerability.power;
      if (dtype !== 26)
        amount *= damageTables[atype]?.[armorIds[v.def.defType] ?? 4] ?? 1;
      if (u.illusion) amount *= u.outgoing ?? 1;
      if (v.illusion) amount *= v.incoming ?? 1;
      if (dtype === 14) amount *= 1 - (s.spellResist || 0);
      if (dtype === 14 && v.buffs.magicShield) {
        const absorbed = Math.min(v.buffs.magicShield.power, amount);
        v.buffs.magicShield.power -= absorbed;
        amount -= absorbed;
        if (v.buffs.magicShield.power <= 0) delete v.buffs.magicShield;
      }
      if (v.buffs.ethereal) {
        if (attack && dtype === 4) return false;
        if (dtype === 14) amount *= 1.66;
      }
      if (v.buffs.defend && ranged && attack) amount *= v.buffs.defend.power;
      if (v.buffs.manaShield && v.mp > 0) {
        const { power, ratio } = v.buffs.manaShield;
        const absorbed = Math.min(v.mp * ratio, amount * power);
        amount -= absorbed;
        v.mp -= absorbed / ratio;
      }
      if (dtype === 4) {
        const a = s.armor;
        amount *= a >= 0 ? 1 / (1 + 0.06 * a) : 2 - Math.pow(0.94, -a);
        if (attack && s.block && e.random() < s.blockChance)
          amount = Math.min(amount, Math.max(s.blockMin, amount - s.block));
      }
      if (
        dtype === 14 &&
        e.api.IsUnitType(target, 26) &&
        data.misc.Misc.MagicImmunesResistDamage !== "0"
      )
        amount = 0;
    }
    e.depth++;
    try {
      e.event("DAMAGED", target, {
        GetEventDamage: amount,
        GetEventDamageSource: source,
      });
    } finally {
      e.depth--;
    }
    if (!v.dead) {
      if (e.onDamage && amount > 0) e.onDamage(u, v, Math.min(v.hp, amount));
      v.hp = Math.min(e.api.calc(v).hp, v.hp - amount);
      if (v.hp <= 0.405) {
        if (u.owner && obj(v.owner).state?.[7]) {
          const n =
            (v.def.bountyplus || 0) +
            Array.from({ length: v.def.bountydice || 0 }, () =>
              e.int(1, Math.max(1, v.def.bountysides || 1)),
            ).reduce((a, b) => a + b, 0);
          if (n)
            e.api.SetPlayerState(u.owner, 1, (obj(u.owner).state[1] || 0) + n);
        }
        e.api.kill(target, source);
      } else if (amount > 0 && guard && guard.until > e.time) {
        e.api.life(target, v.hp + guard.heal);
        e.fx("spell", v.x, v.y, target, "motherHeal");
      }
    }
    if (amount > 1 && (u.hero || v.hero))
      e.fx("hit", v.x, v.y, target, Math.round(amount));
    return true;
  }
  function beginAttack(u, v) {
    const ranged = !!u.def.weapTp1 && u.def.weapTp1 !== "normal";
    const disabledWeapons = u.buffs.disabledWeapons?.power || 0;
    if (
      u.buffs.stun ||
      u.buffs.disarm ||
      u.buffs.ethereal ||
      disabledWeapons & (ranged ? 2 : 1)
    )
      return;
    const s = e.api.calc(u),
      vs = e.api.calc(v);
    u.attackPeriod = Math.max(
      0.15,
      (u.def.cool1 || 1.7) / Math.max(0.2, Math.min(5, 1 + s.haste)),
    );
    u.nextAttack = e.time + u.attackPeriod;
    u.facing = (Math.atan2(v.y - u.y, v.x - u.x) * 180) / Math.PI;
    u.attackSerial++;
    if (u.buffs.windwalk) {
      u.windStrike = u.buffs.windwalk.power;
      delete u.buffs.windwalk;
    }
    u.animation = "attack";
    u.animUntil = e.time + 0.45;
    e.event("ATTACKED", v.id, { GetAttacker: u.id });
    if (ranged) e.fx("bolt", u.x, u.y, v.id);
    const land = () => {
      if (
        !canTarget(v) ||
        !e.units.has(u.id) ||
        !e.handles.has(v.id) ||
        (!ranged &&
          (u.dead ||
            distance(u, v) >
              s.attackRange +
                (u.def.rangeBuffer || 120) +
                (v.def?.collision || 0)))
      )
        return;
      if (e.random() < vs.evasion) return;
      if (u.buffs.blind && e.random() < u.buffs.blind.power) return;
      if (
        ranged &&
        u.def.movetp !== "fly" &&
        groundHeight(v.x, v.y) > groundHeight(u.x, u.y) + 64 &&
        e.random() < constant("ChanceToMiss", 0.25)
      )
        return;
      let amount = s.atk;
      if (u.windStrike) {
        amount += u.windStrike;
        u.windStrike = 0;
      }
      for (let i = 0; i < s.dice && u.def.sides1 > 0; i++)
        amount += e.int(1, u.def.sides1);
      if (s.demolish && e.random() < s.demolish.chance)
        amount *=
          (v.def.isbldg
            ? s.demolish.building
            : v.hero
              ? s.demolish.hero
              : s.demolish.unit) || 1;
      if (e.random() < s.crit) amount *= s.critMult;
      const before = v.hp;
      damage(
        u.id,
        v.id,
        Math.max(1, amount),
        true,
        ranged,
        attackIds[u.def.atkType1] ?? 1,
        4,
      );
      const dealt = Math.max(0, before - v.hp);
      if (s.steal && !u.dead && !v.def.isbldg)
        e.api.life(u.id, u.hp + dealt * s.steal);
      if (
        !ranged &&
        (vs.thorns || vs.flatThorns) &&
        !u.dead &&
        (!constant("MagicImmunesResistThorns", 0) ||
          !e.api.IsUnitType(u.id, 26))
      )
        damage(
          v.id,
          u.id,
          amount * vs.thorns + vs.flatThorns,
          false,
          true,
          0,
          21,
        );
      if (s.bash && !v.dead && e.random() < s.bash) {
        buff(v, "stun", v.hero ? s.bashHeroTime : s.bashTime);
        if (s.bashDamage) damage(u.id, v.id, s.bashDamage, false, false, 0, 14);
      }
      if (s.feedback && v.mp > 0 && !v.dead) {
        const { a, lv } = s.feedback,
          burned = Math.min(v.mp, asNum(a, v.hero ? "DataA" : "DataC", lv));
        v.mp -= burned;
        damage(
          u.id,
          v.id,
          burned * asNum(a, v.hero ? "DataB" : "DataD", lv),
          false,
          false,
          0,
          14,
        );
      }
      const nearby = (radius) =>
        enemies(u, distance(u, v) + radius).filter(
          (o) => o !== v && distance(o, v) <= radius,
        );
      if (s.orb && !v.dead) {
        const { a, lv } = s.orb,
          ttl = asNum(a, v.hero ? "HeroDur" : "Dur", lv);
        if (a.code === "AIob") {
          buff(v, "slow", ttl, constant("FrostMoveSpeedDecrease", 0.5));
          buff(
            v,
            "slowAttack",
            ttl,
            constant("FrostAttackSpeedDecrease", 0.25),
          );
        }
        if (a.code === "AIfb")
          for (const other of nearby(asNum(a, "Area", lv)))
            damage(u.id, other.id, asNum(a, "DataA", lv), false, false, 0, 14);
        if (a.code === "AIsb") {
          const sub = data.abilities[field(a, "UnitID", lv, "")];
          if (
            sub &&
            e.random() * 100 < asNum(a, v.hero ? "DataC" : "DataB", lv)
          )
            abilityEffect(u, sub, 1, v.id, v.x, v.y);
        }
      }
      if (["msplash", "artillery", "aline", "mline"].includes(u.def.weapTp1)) {
        for (const other of nearby(
          (u.def.Qarea1 || u.def.Harea1 || u.def.Farea1 || 0) + s.splash,
        )) {
          const d = distance(other, v),
            factor =
              d <= (u.def.Farea1 || 0) + s.splash
                ? 1
                : d <= (u.def.Harea1 || 0) + s.splash
                  ? u.def.Hfact1 || 0
                  : u.def.Qfact1 || 0;
          if (factor)
            damage(
              u.id,
              other.id,
              amount * factor,
              true,
              true,
              attackIds[u.def.atkType1] ?? 1,
              4,
            );
        }
      }
      if (s.cleave)
        for (const other of enemies(u, 220))
          if (other !== v)
            damage(u.id, other.id, amount * s.cleave, false, false, 6, 4);
    };
    e.after(
      (Number(u.def.dmgpt1) || 0) / Math.max(0.2, Math.min(5, 1 + s.haste)) +
        (ranged && Number(u.def.Missilespeed) > 0
          ? distance(u, v) / Number(u.def.Missilespeed)
          : 0),
      land,
    );
  }
  function knockback(v, dx, dy, dist) {
    if (!v || v.dead || v.def?.isbldg) return;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const steps = 4;
    let cx = v.x, cy = v.y;
    for (let i = 1; i <= steps; i++) {
      const nx = cx + (ux * dist) / steps, ny = cy + (uy * dist) / steps;
      if (!navigation.walkable(nx, ny)) break;
      cx = nx; cy = ny;
    }
    if (cx !== v.x || cy !== v.y) e.move(v.id, cx, cy);
  }
  function findBusAlly(u, target, x, y, range) {
    const valid = (o) =>
      o?.kind === "unit" &&
      o !== u &&
      !o.dead &&
      !o.hidden &&
      !o.abilities?.Aloc &&
      !o.def?.isbldg &&
      o.def?.weapsOn &&
      e.api.IsPlayerAlly(u.owner, o.owner) &&
      distance(u, o) <= range + 80;
    const t = obj(target);
    if (valid(t)) return t;
    const candidates = [...e.units.values()]
      .filter((o) => valid(o) && Math.hypot(o.x - x, o.y - y) <= 240)
      .sort((a, b) => (b.hero ? 1 : 0) - (a.hero ? 1 : 0) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    return candidates[0] || null;
  }
  function dismountPassenger(driver) {
    if (!driver?.busPassengerId) return;
    const p = e.units.get(driver.busPassengerId);
    driver.busPassengerId = 0;
    if (!p) return;
    delete p.buffs.busPassenger;
    p.fly = 0;
    e.api.invalidate(p);
    if (!p.dead && !driver.dead) {
      const rad = ((driver.facing || 0) + 90) * Math.PI / 180;
      const nx = driver.x + Math.cos(rad) * 55, ny = driver.y + Math.sin(rad) * 55;
      if (navigation.walkable(nx, ny)) e.move(p.id, nx, ny);
    }
  }
  function abilityEffect(u, a, l, target, x, y) {
    const v = obj(target),
      A = asNum(a, "DataA", l),
      B = asNum(a, "DataB", l),
      C = asNum(a, "DataC", l),
      D = asNum(a, "DataD", l),
      E = asNum(a, "DataE", l),
      F = asNum(a, "DataF", l),
      duration = asNum(a, v.hero ? "HeroDur" : "Dur", l) || asNum(a, "Dur", l);
    const area = asNum(a, "Area", l) || 250;
    const magic = (other, n) => {
      if (other?.id && n) damage(u.id, other.id, n, false, false, 0, 14);
    };
    const around = (at, r) =>
      enemies(u, 9000).filter((o) => distance(o, at) <= r);
    const loc = { x, y };
    const heal = (o, n) => {
      if (o?.kind === "unit" && !o.dead) e.api.life(o.id, o.hp + n);
    };
    const friends = (at, r) =>
      [...e.units.values()].filter(
        (o) =>
          !o.dead &&
          !o.hidden &&
          !o.abilities.Aloc &&
          e.api.IsPlayerAlly(u.owner, o.owner) &&
          distance(o, at) <= r,
      );
    const timed = (ttl, step, fn) => {
      for (let t = step; t <= Math.min(180, ttl) + 0.001; t += step)
        e.after(t, fn);
    };
    const tag = (who) => {
      for (const id of list(field(a, "BuffID", l, ""))) buff(who, id, duration);
    };
    switch (a.code) {
      case "KHgs": {
        const s = e.api.calc(u);
        let dx = x - u.x, dy = y - u.y;
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        else {
          const rad = (u.facing || 0) * Math.PI / 180;
          dx = Math.cos(rad); dy = Math.sin(rad);
        }
        u.facing = (Math.atan2(dy, dx) * 180) / Math.PI;
        u.goal = null; u.route = null; u.target = 0;
        u.busCharge = {
          dx,
          dy,
          remaining: C || 700,
          speed: 1250,
          area: area || 165,
          dmg: A + B * (s.agi || 0),
          stun: duration || 1.0,
          hit: new Set(),
        };
        break;
      }
      case "KHrd": {
        const ally = findBusAlly(u, target, x, y, asNum(a, "Rng", l) || 500);
        if (!ally) break;
        if (u.busPassengerId && u.busPassengerId !== ally.id) dismountPassenger(u);
        buff(ally, "busPassenger", duration || A || 6, B || 140);
        ally.buffs.busPassenger.driver = u.id;
        u.busPassengerId = ally.id;
        ally.goal = null;
        ally.route = null;
        e.move(ally.id, u.x, u.y);
        ally.fly = 105;
        e.fx("spell", ally.x, ally.y, ally.id, "shield", u.id, "KH02");
        break;
      }
      case "KHst": {
        const s = e.api.calc(u);
        const dmg = A + B * (s.agi || 0);
        for (const other of enemies(u, area || 350)) {
          magic(other, dmg);
          buff(other, "stun", duration || 1.8);
        }
        e.fx("spell", u.x, u.y, u.id, "busSlam", u.id, "KH03");
        break;
      }
      case "KHul": {
        dismountPassenger(u);
        const s = e.api.calc(u);
        let dx = x - u.x, dy = y - u.y;
        const clickDist = Math.hypot(dx, dy);
        if (clickDist > 1) { dx /= clickDist; dy /= clickDist; }
        else {
          const rad = (u.facing || 0) * Math.PI / 180;
          dx = Math.cos(rad); dy = Math.sin(rad);
        }
        const maxDist = C || 950;
        const travel = clickDist >= 250 ? Math.min(maxDist, Math.max(520, clickDist)) : maxDist * 0.85;
        e.busMissions ||= [];
        e.busSeq = (e.busSeq || 0) + 1;
        const mission = {
          id: e.busSeq,
          ownerId: u.id,
          x: u.x,
          y: u.y,
          ox: u.x,
          oy: u.y,
          tx: u.x + dx * travel,
          ty: u.y + dy * travel,
          dx,
          dy,
          facing: (Math.atan2(dy, dx) * 180) / Math.PI,
          speed: 1150,
          area: area || 220,
          dmg: A + B * (s.agi || 0),
          stun: duration || 1.5,
          phase: "out",
          elapsed: 0,
          hitOut: new Set(),
          hitBack: new Set(),
        };
        u.busMission = mission;
        u.busCharge = null;
        e.busMissions.push(mission);
        e.fx("spell", u.x, u.y, u.id, "busCharge", u.id, "KH04", Math.atan2(dy, dx));
        break;
      }
      case "TZgr":
        buff(u, "motherGuard", duration, A);
        u.buffs.motherGuard.heal = B;
        break;
      case "PSbl": {
        const heading = Math.atan2(y - u.y, x - u.x);
        const cos = Math.cos((B / 2) * Math.PI / 180);
        for (const other of enemies(u, area)) {
          const ox = other.x - u.x, oy = other.y - u.y;
          if (ox * Math.cos(heading) + oy * Math.sin(heading) >= cos * Math.hypot(ox, oy))
            buff(other, "blind", duration, A);
        }
        break;
      }
      case "PSmk": {
        const targets = enemies(u, area);
        for (const other of targets) {
          other.ponoMarks ||= new Map();
          other.ponoMarks.set(u.id, e.time + duration);
        }
        e.after(duration, () => {
          for (const other of targets) {
            other.ponoMarks.delete(u.id);
            if (other.dead || !e.units.has(other.id)) continue;
            e.invoke(e.f.hL, u.id, other.id, A, 2);
            e.fx("spell", other.x, other.y, other.id, "phone", u.id, "PS03");
          }
        });
        break;
      }
      case "AIam":
      case "AIim":
      case "AIsm":
        u.agi += A;
        u.int += B;
        u.str += C;
        e.api.invalidate(u);
        break;
      case "AIvi":
      case "Apiv":
        buff(u, "windwalk", duration);
        break;
      case "AIpv":
        buff(u, "vampiric", duration, A || B);
        break;
      case "Aami":
        if (A > 0) buff(v.id ? v : u, "magicShield", duration, A);
        else buff(v.id ? v : u, "magicImmune", duration);
        tag(v.id ? v : u);
        break;
      case "ANfd":
        magic(v, C);
        break;
      case "AIct":
        e.clock = A + B / 60;
        break;
      case "Ahea":
        heal(v, A);
        break;
      case "Aens":
      case "AEer":
        buff(v, "root", duration);
        tag(v);
        if (a.code === "AEer")
          timed(duration, 1, () => {
            if (!v.dead) magic(v, A);
          });
        break;
      case "Acyc":
      case "AUsl":
      case "Aply":
        buff(v, "stun", duration);
        tag(v);
        break;
      case "Aslo":
      case "ANdh":
        for (const who of a.code === "ANdh"
          ? around(v.id ? v : loc, area)
          : [v]) {
          buff(who, "slow", duration, A);
          buff(who, "slowAttack", duration, B);
          tag(who);
        }
        break;
      case "Ablo":
        buff(v, "haste", duration, A);
        buff(v, "movePercent", duration, B);
        tag(v);
        break;
      case "Alsh": {
        const who = v.id ? v : u;
        tag(who);
        timed(duration, 1, () => {
          if (!who.dead)
            for (const o of around(who, area)) if (o !== who) magic(o, A);
        });
        break;
      }
      case "AEmb": {
        const mana = Math.min(v.mp || 0, A);
        if (v.id) v.mp -= mana;
        magic(v, mana);
        break;
      }
      case "AUdc":
        if (e.api.IsPlayerAlly(u.owner, v.owner)) heal(v, A);
        else magic(v, A * 0.5);
        break;
      case "AUfn":
        magic(v, A);
        for (const who of around(v, area)) {
          magic(who, B);
          buff(who, "slow", duration, constant("FrostMoveSpeedDecrease", 0.5));
          tag(who);
        }
        break;
      case "Afae":
        buff(v, "armor", duration, -A);
        tag(v);
        break;
      case "Aste": {
        if (!v.id || v.dead) break;
        const life = v.hp,
          health = B * (D ? life : 1),
          mana = A * (C ? life : 1);
        heal(u, health);
        u.mp = Math.min(e.api.calc(u).mp, u.mp + mana);
        if (!E) e.api.kill(v.id, u.id);
        break;
      }
      case "Abrf":
      case "AEme": {
        const normal = field(a, "DataA", l, ""),
          alt = field(a, "UnitID", l, "");
        const swap = (type) => {
          const def = data.units[type];
          if (!def || u.dead) return;
          for (const k of list(u.def.abilList))
            if (!list(def.abilList).includes(k)) delete u.abilities[k];
          for (const k of list(def.abilList)) u.abilities[k] ??= 1;
          u.type = type;
          u.def = def;
          u.moveSpeed = Number(def.spd || 0);
          e.api.invalidate(u);
        };
        if (typeof alt === "string" && data.units[alt]) {
          swap(alt);
          if (duration && typeof normal === "string")
            e.after(duration, () => {
              if (u.type === alt) swap(normal);
            });
        }
        break;
      }
      case "AIha":
        for (const ally of friends(u, area)) heal(ally, A);
        break;
      case "AIra":
        for (const ally of friends(u, area)) {
          heal(ally, A);
          ally.mp = Math.min(e.api.calc(ally).mp, ally.mp + B);
        }
        break;
      case "AImr":
        for (const ally of friends(u, area))
          ally.mp = Math.min(e.api.calc(ally).mp, ally.mp + A);
        break;
      case "AIrg":
        for (const ally of friends(u, area))
          buff(ally, "regen", duration, A / Math.max(1, duration));
        break;
      case "AIda":
      case "AItb":
        for (const ally of friends(u, area)) {
          buff(ally, "armor", duration, A);
          if (a.code === "AIda") {
            heal(ally, B);
            ally.mp = Math.min(e.api.calc(ally).mp, ally.mp + C);
          }
          tag(ally);
        }
        break;
      case "AIgo":
      case "AIlu": {
        const key = a.code === "AIgo" ? 1 : 2;
        e.api.SetPlayerState(u.owner, key, (obj(u.owner).state[key] || 0) + A);
        break;
      }
      case "ANms":
        if (u.buffs.manaShield) delete u.buffs.manaShield;
        else
          u.buffs.manaShield = {
            until: Infinity,
            ratio: Math.max(0.01, A || 1),
            power: Math.min(1, B || 1),
          };
        break;
      case "Adef":
        if (u.buffs.defend) delete u.buffs.defend;
        else buff(u, "defend", Infinity, A || 0.5);
        break;
      case "AOmi":
      case "AIil": {
        const original = a.code === "AIil" && v.hero ? v : u,
          count = a.code === "AIil" ? 1 : Math.max(1, A);
        for (let i = 0; i < Math.min(12, count); i++) {
          const h = e.api.CreateUnit(
            u.owner,
            four(original.type),
            original.x + e.int(-75, 75),
            original.y + e.int(-75, 75),
            original.facing,
          );
          const copy = obj(h);
          Object.assign(copy, {
            illusion: true,
            summoned: true,
            level: original.level,
            str: original.str,
            agi: original.agi,
            int: original.int,
            outgoing: a.code === "AIil" ? A : B,
            incoming: a.code === "AIil" ? B : C,
          });
          e.api.invalidate(copy);
          copy.hp = original.hp;
          copy.mp = original.mp;
          e.event("SUMMON", u.id, {
            GetSummonedUnit: h,
            GetSummoningUnit: u.id,
          });
          e.api.UnitApplyTimedLife(h, 0, duration || 30);
        }
        break;
      }
      case "Atau":
        for (const o of enemies(u, area).slice(0, Math.max(1, A || 10)))
          e.api.IssueTargetOrder(o.id, "attack", u.id);
        break;
      case "ANbr":
      case "Aroa":
        for (const o of E && !F ? enemies(u, area) : friends(u, area)) {
          buff(o, a.code === "Aroa" ? "attackPercent" : "attack", duration, A);
          if (B) buff(o, "armor", duration, B);
          if (C) buff(o, "regen", duration, C);
          if (D) buff(o, "manaRegen", duration, D);
          tag(o);
        }
        break;
      case "AUfu":
        buff(v, "armor", A || duration, B);
        tag(v);
        break;
      case "Auhf":
        buff(v, "haste", duration, A);
        tag(v);
        timed(duration, 1, () => {
          if (!v.dead) damage(u.id, v.id, B, false, false, 0, 26);
        });
        break;
      case "AHca":
      case "AHfa":
        magic(v, A);
        if (a.code === "AHca") {
          buff(v, "slow", duration, B);
          buff(v, "slowAttack", duration, C);
        }
        tag(v);
        break;
      case "AOww":
        timed(duration, 1, () => {
          if (!u.dead) for (const o of enemies(u, area)) magic(o, A);
        });
        tag(u);
        break;
      case "ANab":
      case "AEsh": {
        if (!v.id) break;
        const victims =
          a.code === "ANab"
            ? [v, ...around(v, area).filter((o) => o !== v)]
            : [v];
        for (const o of victims) {
          if (a.code === "ANab") {
            buff(o, "armor", duration, -C);
            buff(o, "slow", duration, A);
            buff(o, "slowAttack", duration, B);
          } else {
            magic(o, E);
            buff(o, "slow", duration, B);
            buff(o, "slowAttack", duration, C);
          }
          tag(o);
          timed(
            duration,
            a.code === "ANab" ? Math.max(0.25, F || 1) : 1,
            () => {
              if (!o.dead) magic(o, a.code === "ANab" ? (o === v ? D : E) : A);
            },
          );
        }
        break;
      }
      case "AOvd":
        for (const o of friends(u, area))
          if (o !== u) {
            buff(o, "immune", duration);
            tag(o);
          }
        break;
      case "Aivs":
        buff(v.id ? v : u, "windwalk", duration, 0);
        break;
      case "Adis":
      case "AIdi":
        for (const o of [...friends(loc, area), ...around(loc, area)]) {
          o.buffs = {};
          e.api.invalidate(o);
          if (o.summoned) magic(o, B);
        }
        break;
      case "ANmo":
        timed(duration, Math.max(0.25, B || 1), () => {
          for (const o of around(loc, area)) magic(o, A);
        });
        break;
      case "AUim": {
        const a0 = Math.atan2(y - u.y, x - u.x);
        for (const o of enemies(u, A || 650)) {
          const dx = o.x - u.x,
            dy = o.y - u.y;
          if (
            dx * Math.cos(a0) + dy * Math.sin(a0) > 0 &&
            Math.abs(dx * Math.sin(a0) - dy * Math.cos(a0)) <= area
          ) {
            magic(o, C);
            buff(o, "stun", duration);
            tag(o);
          }
        }
        break;
      }
      case "AUan": {
        const dead = [...e.units.values()]
          .filter((o) => o.dead && !o.hero && distance(o, u) <= area)
          .slice(0, Math.max(1, A));
        for (const corpse of dead) {
          const h = e.api.CreateUnit(
            u.owner,
            four(corpse.type),
            corpse.x,
            corpse.y,
            corpse.facing,
          );
          obj(h).summoned = true;
          obj(h).invul = !!B;
          e.api.UnitApplyTimedLife(h, 0, duration);
          e.api.RemoveUnit(corpse.id);
        }
        break;
      }
      case "AIhe":
      case "A replen":
        heal(u, A);
        break;
      case "AImi":
      case "AIma":
        u.mp = Math.min(e.api.calc(u).mp, u.mp + A);
        break;
      case "AIre":
        heal(u, A);
        u.mp = Math.min(e.api.calc(u).mp, u.mp + B);
        break;
      case "AHtb":
      case "ACtb":
      case "ACfb":
      case "ANfb":
      case "AUcb":
        magic(v, A);
        buff(v, "stun", duration);
        break;
      case "AHtc":
      case "ACtc":
        for (const other of around(u, area)) {
          magic(other, A);
          buff(other, "slow", duration, C);
          buff(other, "slowAttack", duration, D);
        }
        break;
      case "AHhb":
        if (v.owner && e.api.IsPlayerAlly(u.owner, v.owner)) heal(v, A);
        else magic(v, A / 2);
        break;
      case "AOhw": {
        let next = v,
          power = A;
        const healed = new Set();
        while (next?.id && healed.size < Math.max(1, B)) {
          if (next.dead || !e.api.IsPlayerAlly(next.owner, u.owner)) break;
          heal(next, power);
          healed.add(next.id);
          power *= 1 - C;
          next = friends(next, asNum(a, "Area", l) || 500)
            .filter((z) => !healed.has(z.id) && z.hp < e.api.calc(z).hp)
            .sort(
              (a, b) => a.hp / e.api.calc(a).hp - b.hp / e.api.calc(b).hp,
            )[0];
        }
        break;
      }
      case "AOcl":
      case "Aclf": {
        let n = 0;
        for (const other of [v, ...around(v, 500).filter((z) => z !== v)]) {
          if (!other.id || n >= Math.max(1, B || 1)) break;
          magic(other, A * Math.pow(1 - C, n++));
        }
        break;
      }
      case "AUcs":
      case "AOsh":
      case "AOws":
      case "ANbf": {
        const angle = Math.atan2(y - u.y, x - u.x),
          range = C || asNum(a, "Rng", l) || 700;
        for (const o of enemies(u, range + 100)) {
          const dx = o.x - u.x,
            dy = o.y - u.y,
            along = dx * Math.cos(angle) + dy * Math.sin(angle);
          if (
            along >= 0 &&
            Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle)) < area
          )
            magic(o, A);
        }
        break;
      }
      case "AEfk": {
        const targets = enemies(u, area).slice(0, C > 0 ? C : undefined);
        for (const o of targets)
          magic(o, B > 0 ? Math.min(A, B / targets.length) : A);
        break;
      }
      case "AHwe":
      case "AOsf":
      case "AHpx":
      case "AOwd":
      case "ANsy":
      case "ANlm":
      case "AUin":
      case "Ahwd":
      case "Asta":
      case "Ainf": {
        const id = [field(a, "UnitID", l, ""), field(a, "DataC", l, "")].find(
          (k) => typeof k === "string" && data.units[k.split(",")[0]],
        );
        if (id && id !== "_")
          for (
            let j = 0;
            j <
            Math.max(
              1,
              ["AUin", "Asta", "Ahwd", "ANsy"].includes(a.code) ? 1 : A || 1,
            );
            j++
          ) {
            const n = e.api.CreateUnit(
              u.owner,
              four(String(id).split(",")[0]),
              x + e.int(-55, 55),
              y + e.int(-55, 55),
              u.facing,
            );
            obj(n).summoned = true;
            e.event("SUMMON", u.id, {
              GetSummonedUnit: n,
              GetSummoningUnit: u.id,
            });
            if (duration) e.api.UnitApplyTimedLife(n, 0, duration);
            if (a.code === "ANsy" && A > 0) {
              const type = field(a, "DataB", l, ""),
                factory = obj(n);
              if (data.units[type])
                timed(duration, A, () => {
                  if (factory.dead || !e.units.has(n)) return;
                  const angle = (factory.facing * Math.PI) / 180;
                  const child = e.api.CreateUnit(
                    factory.owner,
                    four(type),
                    factory.x + D * Math.cos(angle),
                    factory.y + D * Math.sin(angle),
                    factory.facing,
                  );
                  obj(child).summoned = true;
                  e.event("SUMMON", n, {
                    GetSummonedUnit: child,
                    GetSummoningUnit: n,
                  });
                  if (C > 0) e.api.UnitApplyTimedLife(child, 0, C);
                });
            }
          }
        break;
      }
      case "AIfs":
      case "AIrd":
      case "Arai": {
        let origin = u;
        if (a.code !== "AIfs") {
          origin = [...e.units.values()]
            .filter(
              (o) => o.dead && !o.hero && !o.hidden && distance(o, loc) <= area,
            )
            .sort((a, b) => distance(a, loc) - distance(b, loc))[0];
          if (!origin) break;
        }
        for (const [amount, key] of [
          [A, "DataC"],
          [B, "DataD"],
        ]) {
          const type = field(a, key, l, "");
          if (!data.units[type]) continue;
          for (let j = 0; j < amount; j++) {
            const h = e.api.CreateUnit(
              u.owner,
              four(type),
              origin.x + e.int(-55, 55),
              origin.y + e.int(-55, 55),
              u.facing,
            );
            obj(h).summoned = true;
            e.event("SUMMON", u.id, {
              GetSummonedUnit: h,
              GetSummoningUnit: u.id,
            });
            if (duration) e.api.UnitApplyTimedLife(h, 0, duration);
          }
        }
        if (a.code !== "AIfs") e.api.RemoveUnit(origin.id);
        break;
      }
      case "AHds":
      case "AIvu":
        buff(u, "immune", duration || A);
        break;
      case "Absk":
        buff(u, "haste", duration, B);
        buff(u, "movePercent", duration, A);
        buff(u, "vulnerability", duration, C);
        break;
      case "Acri":
        buff(v, "slow", duration, A);
        break;
      case "ANsi":
      case "ANht":
        for (const o of around(loc, area))
          if (a.code === "ANsi") {
            const ttl = asNum(a, o.hero ? "HeroDur" : "Dur", l) || duration;
            if (A & 8) buff(o, "silence", ttl);
            if (A & 3) buff(o, "disabledWeapons", ttl, A & 3);
            if (B) buff(o, "blind", ttl, B);
            if (C) buff(o, "movePercent", ttl, C);
            if (D) buff(o, "haste", ttl, D);
            tag(o);
          } else {
            buff(o, "attackPercent", duration, A);
            if (B) buff(o, "armor", duration, B);
            tag(o);
          }
        break;
      case "AHbn":
        buff(v, "ethereal", duration);
        break;
      case "AOwk":
        buff(u, "windwalk", duration, C);
        break;
      case "Arej":
        buff(v, "regen", duration, A / Math.max(1, duration));
        break;
      case "AHbz":
      case "AHfs":
      case "ANst":
      case "AEsf": {
        const ticks = Math.min(
          25,
          Math.max(1, Math.round(a.code === "AHbz" ? A : duration || 3)),
        );
        for (let i = 0; i < ticks; i++)
          e.after(0.2 + i, () => {
            for (const other of around(loc, area))
              magic(other, a.code === "AHbz" ? B : A);
          });
        break;
      }
    }
  }
  function cast(h, id, target = 0, x, y, options = {}) {
    const u = obj(h),
      a = data.abilities[id],
      l = options.item ? 1 : u.abilities?.[id];
    if (
      !l ||
      !a ||
      u.dead ||
      u.paused ||
      u.buffs?.stun ||
      (!options.item && u.buffs?.silence)
    )
      return false;
    if (!options.item && isPassive(a)) return false;
    const cost = asNum(a, "Cost", l);
    if ((u.cooldowns[id] || 0) > e.time || u.mp < cost) return false;
    const t = obj(target);
    const hostileSpell =
      t.kind === "unit" &&
      targetedSpells.has(a.code) &&
      e.api.IsUnitEnemy(t.id, u.owner);
    if (
      hostileSpell &&
      e.api.IsUnitType(t.id, 26) &&
      (Number(a.reqLevel || 0) < 6 ||
        constant("MagicImmunesResistUltimates", 0))
    )
      return false;
    x = Number.isFinite(x) ? x : (t.x ?? u.x);
    y = Number.isFinite(y) ? y : (t.y ?? u.y);
    const range = asNum(a, "Rng", l);
    if (["KHgs", "KHrd", "KHst", "KHul"].includes(a.code) && u.busMission)
      return false;
    if (a.code === "KHrd" && !findBusAlly(u, target, x, y, range || 500))
      return false;
    if (
      !options.script && !["PSbl", "KHgs", "KHul"].includes(a.code) &&
      range > 0 &&
      Math.hypot(x - u.x, y - u.y) > range + 65
    )
      return false;
    u.mp -= cost;
    u.cooldowns[id] = e.time + asNum(a, "Cool", l);
    u.attackSerial++;
    u.animation = a.code === "KHgs" ? "walk" : "cast";
    u.animUntil = e.time + (a.code === "KHgs" ? 0.35 : 0.6);
    if (x !== u.x || y !== u.y)
      u.facing = (Math.atan2(y - u.y, x - u.x) * 180) / Math.PI;
    const ctx = {
      GetSpellAbilityUnit: h,
      GetSpellAbilityId: four(id),
      GetSpellTargetUnit: e.units.has(target) ? target : 0,
      GetSpellTargetX: x,
      GetSpellTargetY: y,
      GetSpellTargetItem: options.targetItem || 0,
    };
    for (const ev of ["SPELL_CHANNEL", "SPELL_CAST", "SPELL_EFFECT"])
      e.event(ev, h, ctx);
    const shield = hostileSpell && e.api.calc(t).shield;
    if (shield && !(t.cooldowns[shield] > e.time)) {
      t.cooldowns[shield] =
        e.time +
        asNum(data.abilities[shield], "Cool", t.abilities[shield] || 1);
      e.fx("spell", t.x, t.y, t.id, "shield");
    } else abilityEffect(u, a, l, target, x, y);
    if (a.code === "PSbl")
      e.fx("spell", u.x, u.y, target, "arcane", h, id, Math.atan2(y-u.y, x-u.x));
    else if (a.code === "KHgs")
      e.fx("spell", u.x, u.y, h, "busCharge", h, id, Math.atan2(y - u.y, x - u.x));
    else if (!["KHrd", "KHst", "KHul"].includes(a.code))
      e.fx("spell", x, y, target, a.code === "AHhb" ? "heal" : "arcane", h, id);
    e.event("SPELL_FINISH", h, ctx);
    e.event("SPELL_ENDCAST", h, ctx);
    return true;
  }
  function useItem(h, i, target = 0, x, y, force = false) {
    const it = obj(i),
      u = obj(h);
    if (!it.def || u.dead || (!force && it.carrier !== h) || u.paused)
      return false;
    if (!force && !it.def.usable) return false;
    const abilities = list(it.def.abilList);
    const key = "item-" + (it.def.cooldownID || it.type);
    if ((u.cooldowns[key] || 0) > e.time) return false;
    let used = false,
      activated = false;
    for (const a of abilities) {
      const def = data.abilities[a];
      if (
        def &&
        (def.Order || def.Cool1 || def.code === "AIhe" || def.code === "AIma")
      ) {
        activated = true;
        used =
          cast(h, a, target, x, y, {
            item: true,
            targetItem: e.items.has(target) ? target : 0,
          }) || used;
      }
    }
    if (activated && !used) return false;
    e.event("USE_ITEM", h, {
      GetManipulatingUnit: h,
      GetManipulatedItem: i,
      GetSpellTargetUnit: e.units.has(target) ? target : 0,
      GetSpellTargetItem: e.items.has(target) ? target : 0,
      GetSpellTargetX: x ?? u.x,
      GetSpellTargetY: y ?? u.y,
    });
    u.cooldowns[key] =
      e.time +
      Math.max(
        0,
        ...abilities.map((k) => Number(data.abilities[k]?.Cool1) || 0),
      );
    if (it.charges > 0 && --it.charges === 0 && it.def.perishable)
      e.api.RemoveItem(i);
    return true;
  }
  function order(h, id, target, x, y, mode) {
    const u = obj(h);
    if (!u.def || u.dead || !id || e.depth > 20) return false;
    const name = typeof id === "string" ? id : orderNames[id],
      num = typeof id === "number" ? id : data.orders[id] || 0;
    const t = obj(target);
    const context = {
      GetOrderedUnit: h,
      GetIssuedOrderId: num,
      GetOrderTarget: target || 0,
      GetOrderTargetUnit: t.kind === "unit" ? target : 0,
      GetOrderTargetDestructable: t.kind === "destructable" ? target : 0,
      GetOrderTargetItem: t.kind === "item" ? target : 0,
      GetOrderPointX: x ?? t.x ?? u.x,
      GetOrderPointY: y ?? t.y ?? u.y,
    };
    e.depth++;
    try {
      e.event(
        mode === "point"
          ? "ISSUED_POINT_ORDER"
          : mode === "target"
            ? "ISSUED_TARGET_ORDER"
            : "ISSUED_ORDER",
        h,
        context,
      );
    } finally {
      e.depth--;
    }
    if (u.paused) return false;
    u.pendingCast = null;
    if (name === "stop" || name === "holdposition") {
      u.orderSerial = (u.orderSerial || 0) + 1;
      u.manualHold = false;
      u.goal = null;
      u.route = null;
      u.target = 0;
      u.order = num;
      return true;
    }
    if (["attack", "move", "smart", "attackground", "patrol"].includes(name)) {
      u.orderSerial = (u.orderSerial || 0) + 1;
      u.manualHold = false;
      u.order = num;
      u.route = null;
      u.goal = Number.isFinite(x + y) ? { x, y } : null;
      u.target = target || 0;
      return true;
    }
    if (num >= 852008 && num <= 852013 && u.inventory[num - 852008])
      return useItem(h, u.inventory[num - 852008], target, x, y);
    for (const [a, lv] of Object.entries(u.abilities)) {
      const def = data.abilities[a];
      if (
        def &&
        (def.Order === name || field(def, "DataF", lv) === name) &&
        !isPassive(def)
      )
        return cast(h, a, target, x, y, { script: true });
    }
    return false;
  }
  function walk(u, v, dt, within = 0) {
    let target = v;
    if (Math.hypot(v.x - u.x, v.y - u.y) <= within + 3) return true;
    if (
      u.pathing !== false &&
      u.def.movetp !== "fly" &&
      u.def.movetp !== "hover"
    ) {
      if (
        !u.route ||
        e.time > u.routeUntil ||
        Math.hypot((u.routeX ?? 0) - v.x, (u.routeY ?? 0) - v.y) > 120
      ) {
        u.route = navigation.route(u.x, u.y, v.x, v.y);
        u.routeX = v.x;
        u.routeY = v.y;
        u.routeUntil = e.time + 0.65 + e.random() * 0.25;
      }
      if (!u.route.length) return true;
      while (
        u.route.length > 1 &&
        Math.hypot(u.route[0].x - u.x, u.route[0].y - u.y) < 10
      )
        u.route.shift();
      target = u.route[0];
      if (u.route.length > 1) within = 0;
    }
    const dx = target.x - u.x,
      dy = target.y - u.y,
      dist = Math.hypot(dx, dy);
    if (dist <= within + 2) return true;
    const s = e.api.calc(u);
    if (s.speed <= 0 || u.buffs.root) return false;
    const pace =
      s.speed * (u.buffs.slow ? Math.max(0.1, 1 - u.buffs.slow.power) : 1);
    const step = Math.min(dist - within, pace * dt);
    u.facing = (Math.atan2(dy, dx) * 180) / Math.PI;
    e.move(u.id, u.x + (dx / dist) * step, u.y + (dy / dist) * step);
    u.animation = "walk";
    return false;
  }
  function separateGroundUnits() {
    const cells = new Map(),
      cellSize = 100;
    for (const unit of e.units.values()) {
      if (
        unit.dead ||
        unit.hidden ||
        unit.paused ||
        unit.busCharge ||
        unit.buffs?.busPassenger ||
        unit.pathing === false ||
        unit.abilities.Aloc ||
        !unit.def.weapsOn ||
        unit.def.movetp === "fly" ||
        !unit.def.collision
      )
        continue;
      const cx = Math.floor(unit.x / cellSize),
        cy = Math.floor(unit.y / cellSize),
        radius = Math.min(48, unit.def.collision);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          for (const other of cells.get(cx + dx + "," + (cy + dy)) || []) {
            if (!unit.target && !unit.goal && !other.target && !other.goal)
              continue;
            let nx = unit.x - other.x,
              ny = unit.y - other.y;
            const d = Math.hypot(nx, ny),
              overlap = radius + Math.min(48, other.def.collision) - d;
            if (overlap <= 0) continue;
            if (d > 0.001) {
              nx /= d;
              ny /= d;
            } else {
              const angle = (unit.id + other.id) * 2.39996;
              nx = Math.cos(angle);
              ny = Math.sin(angle);
            }
            const shift = Math.min(overlap * 0.5, 12);
            const x = unit.x + nx * shift,
              y = unit.y + ny * shift,
              ox = other.x - nx * shift,
              oy = other.y - ny * shift;
            if (!unit.manualHold && navigation.walkable(x, y)) e.move(unit.id, x, y);
            if (!other.manualHold && navigation.walkable(ox, oy)) e.move(other.id, ox, oy);
          }
        }
      const key = cx + "," + cy;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(unit);
    }
  }
  function step(dt) {
    if (e.time >= (e.nextSeparation || 0)) {
      e.nextSeparation = e.time + 0.1;
      separateGroundUnits();
    }
    if (e.time >= (e.nextAuras || 0)) {
      e.nextAuras = e.time + 0.45;
      auras.refresh(e);
    }
    for (const u of e.units.values()) {
      if (u.dead || u.hidden) {
        if (u.busPassengerId) dismountPassenger(u);
        u.busCharge = null;
        continue;
      }
      for (const [k, b] of Object.entries(u.buffs))
        if (b.until <= e.time) {
          delete u.buffs[k];
          if (k === "busPassenger") {
            u.fly = 0;
            const driver = e.units.get(b.driver);
            if (driver?.busPassengerId === u.id) driver.busPassengerId = 0;
          }
          e.api.invalidate(u);
        }
      if (u.paused) {
        if (u.abilities.PS01) u.ponoAuraAt = undefined;
        continue;
      }
      const auraLevel = u.abilities.PS01;
      if (auraLevel && (u.ponoAuraAt ??= e.time + 1) <= e.time) {
        u.ponoAuraAt += 1;
        const aura = data.abilities.PS01;
        for (const target of enemies(u, field(aura, "Area", auraLevel)))
          e.invoke(e.f.hL, u.id, target.id, field(aura, "DataA", auraLevel), 2);
        e.fx("spell", u.x, u.y, u.id, "ponoAura", u.id, "PS01");
      }
      if (u.busCharge) {
        if (u.buffs.stun) {
          u.busCharge = null;
        } else {
          const ch = u.busCharge;
          const stepDist = Math.min(ch.remaining, ch.speed * dt);
          const nx = u.x + ch.dx * stepDist, ny = u.y + ch.dy * stepDist;
          if (navigation.walkable(nx, ny)) {
            e.move(u.id, nx, ny);
            ch.remaining -= stepDist;
          } else {
            ch.remaining = 0;
          }
          u.facing = (Math.atan2(ch.dy, ch.dx) * 180) / Math.PI;
          u.animation = "walk";
          for (const other of enemies(u, ch.area)) {
            if (ch.hit.has(other.id)) continue;
            ch.hit.add(other.id);
            damage(u.id, other.id, ch.dmg, false, false, 0, 14);
            buff(other, "stun", ch.stun);
            // Push enemy forward + slightly aside from the bus path
            const rx = other.x - u.x, ry = other.y - u.y;
            const side = rx * -ch.dy + ry * ch.dx >= 0 ? 1 : -1;
            knockback(other, ch.dx * 0.8 + -ch.dy * side * 0.6, ch.dy * 0.8 + ch.dx * side * 0.6, 155);
            e.fx("spell", other.x, other.y, other.id, "busHit", u.id, "KH01");
          }
          if (ch.remaining <= 0.5) u.busCharge = null;
          continue;
        }
      }
      if (u.buffs.stun) continue;
      const s = e.api.calc(u);
      if (u.hp < s.hp)
        u.hp = Math.min(
          s.hp,
          u.hp + dt * (s.regen + (u.buffs.regen?.power || 0)),
        );
      if (u.mp < s.mp) u.mp = Math.min(s.mp, u.mp + dt * s.manaRegen);
      if (u.buffs.busPassenger) {
        // Riding on Captain Khalyapov's bus: cannot walk off, can freely attack enemies in range!
        u.goal = null;
        u.route = null;
        if (!(u.animUntil > e.time)) u.animation = "idle";
        let t = e.handles.get(u.target);
        if (t && (!canTarget(t) || !e.api.IsUnitEnemy(t.id, u.owner))) {
          t = null;
          u.target = 0;
        }
        if (!t && u.def.weapsOn && (u.scanAt || 0) <= e.time) {
          u.scanAt = e.time + 0.18;
          t = nearest(u, s.attackRange + 120, s.attackRange);
          if (t) u.target = t.id;
        }
        if (t && canTarget(t) && u.def.weapsOn) {
          const reach = s.attackRange + (Number(t.def?.collision) || 16);
          if (distance(u, t) <= reach && e.time >= u.nextAttack) beginAttack(u, t);
        }
        continue;
      }
      if (u.animUntil > e.time && u.animation === "cast") continue;
      if (u.def.auto && u.def.auto !== "_" && (u.nextAuto || 0) <= e.time) {
        u.nextAuto = e.time + 0.4;
        const a = data.abilities[u.def.auto],
          lv = u.abilities[u.def.auto];
        if (
          a?.code === "Ahea" &&
          lv &&
          (u.cooldowns[u.def.auto] || 0) <= e.time
        ) {
          const reach = asNum(a, "Rng", lv);
          const ally = [...e.units.values()]
            .filter(
              (o) =>
                !o.dead &&
                !o.hidden &&
                !o.abilities.Aloc &&
                !o.def.isbldg &&
                e.api.IsPlayerAlly(u.owner, o.owner) &&
                o.hp + 1 < e.api.calc(o).hp &&
                distance(u, o) <= reach,
            )
            .sort(
              (a, b) => a.hp / e.api.calc(a).hp - b.hp / e.api.calc(b).hp,
            )[0];
          if (
            ally &&
            cast(u.id, u.def.auto, ally.id, ally.x, ally.y, { script: true })
          )
            continue;
        }
      }
      if (u.pendingCast) {
        const command = u.pendingCast,
          dest = command.target ? e.units.get(command.target) : command;
        if (!dest || dest.dead || dest.hidden) u.pendingCast = null;
        else if (distance(u, dest) > command.range + 45) {
          walk(u, dest, dt, command.range);
          continue;
        } else {
          u.pendingCast = null;
          cast(u.id, command.id, command.target, dest.x, dest.y);
          continue;
        }
      }
      if (!u.def.weapsOn && !u.goal && !u.target) continue;
      if (u.abilities.Aloc && !u.goal && !u.target) continue;
      if (!(u.animUntil > e.time)) u.animation = "idle";
      let t = e.handles.get(u.target);
      if (
        t && (t.dead || t.hidden || !t.id ||
          (u.manualHold && (!canTarget(t) || distance(u, t) > s.attackRange + (Number(t.def?.collision) || 16))))
      ) {
        t = null;
        u.target = 0;
      }
      if (t && t.kind === "item") {
        if (walk(u, t, dt, constant("PickupItemRange", 150))) {
          e.api.UnitAddItem(u.id, t.id);
          u.target = 0;
        }
        continue;
      }
      if (u.goal && u.order === data.orders.move) {
        if (walk(u, u.goal, dt)) {
          u.goal = null;
          u.order = 0;
        }
        continue;
      }
      if (t && t.kind === "unit" && !e.api.IsUnitEnemy(t.id, u.owner)) {
        walk(u, t, dt, 110);
        continue;
      }
      if (!t && u.def.weapsOn && (u.scanAt || 0) <= e.time) {
        u.scanAt = e.time + 0.22;
        t = nearest(u, Number(u.def.acquire) || 500, u.manualHold ? s.attackRange : undefined);
        if (t) u.target = t.id;
      }
      if (t && canTarget(t) && u.def.weapsOn) {
        const reach = s.attackRange + (Number(t.def?.collision) || 16);
        if (distance(u, t) > reach) {
          if (u.order !== data.orders.holdposition)
            walk(u, t, dt, reach * 0.93);
        } else if (e.time >= u.nextAttack) beginAttack(u, t);
      } else if (u.goal) {
        if (walk(u, u.goal, dt)) {
          u.goal = null;
          u.order = 0;
        }
      } else if (t && !canTarget(t)) u.target = 0;
    }
    // Sync any bus passengers onto their driver's bus AFTER all driver movement & dashes
    for (const u of e.units.values()) {
      if (!u.busPassengerId) continue;
      const p = e.units.get(u.busPassengerId);
      if (!p || p.dead || p.hidden || u.dead || u.hidden || !p.buffs.busPassenger || p.buffs.busPassenger.until <= e.time) {
        dismountPassenger(u);
      } else {
        e.move(p.id, u.x, u.y);
        p.fly = 105;
      }
    }
    // Advance unmanned LIAZ buses launched by Ultimate "Последний рейс"
    if (e.busMissions?.length) {
      for (let i = e.busMissions.length - 1; i >= 0; i--) {
        const m = e.busMissions[i];
        m.elapsed += dt;
        const owner = e.units.get(m.ownerId);
        const targetPt = m.phase === "out"
          ? { x: m.tx, y: m.ty }
          : (owner && !owner.dead ? { x: owner.x, y: owner.y } : { x: m.ox, y: m.oy });
        const dx = targetPt.x - m.x, dy = targetPt.y - m.y;
        const dist = Math.hypot(dx, dy);
        const spd = m.phase === "out" ? m.speed : m.speed * 1.1;
        const stepDist = Math.min(dist, spd * dt);
        const ux = dist > 1e-4 ? dx / dist : m.dx;
        const uy = dist > 1e-4 ? dy / dist : m.dy;
        m.x += ux * stepDist;
        m.y += uy * stepDist;
        m.facing = (Math.atan2(uy, ux) * 180) / Math.PI;
        if (owner) {
          const hitSet = m.phase === "out" ? m.hitOut : m.hitBack;
          const mult = m.phase === "out" ? 1 : 0.75;
          for (const v of e.units.values()) {
            if (v === owner || hitSet.has(v.id) || !canTarget(v) || !e.api.IsUnitEnemy(v.id, owner.owner))
              continue;
            if (Math.hypot(v.x - m.x, v.y - m.y) <= m.area) {
              hitSet.add(v.id);
              damage(owner.id, v.id, m.dmg * mult, false, false, 0, 14);
              buff(v, "stun", m.stun * mult);
              knockback(v, ux, uy, m.phase === "out" ? 175 : 140);
              e.fx("spell", v.x, v.y, v.id, "busHit", owner.id, "KH04");
            }
          }
        }
        if (m.phase === "out" && dist <= Math.max(32, stepDist + 4)) {
          m.phase = "return";
          e.fx("spell", m.x, m.y, m.ownerId, "busSlam", m.ownerId, "KH04");
        } else if (m.phase === "return" && (dist <= 65 || m.elapsed > 4.5)) {
          if (owner && owner.busMission === m) owner.busMission = null;
          e.fx("spell", m.x, m.y, m.ownerId, "busCharge", m.ownerId, "KH04");
          e.busMissions.splice(i, 1);
        }
      }
    }
    if (e.ranges.size && e.time >= (e.nextRanges || 0)) {
      e.nextRanges = e.time + 0.2;
      for (const r of e.ranges) {
        const u = e.units.get(r.unit);
        if (!u || !e.handles.has(r.h)) {
          e.ranges.delete(r);
          continue;
        }
        const now = new Set();
        for (const v of e.units.values())
          if (!v.dead && v !== u && distance(u, v) <= r.radius) {
            now.add(v.id);
            if (!r.known.has(v.id))
              e.process(
                r.h,
                {
                  GetTriggerUnit: v.id,
                  GetEnteringUnit: v.id,
                  GetFilterUnit: v.id,
                },
                r.filter,
              );
          }
        r.known = now;
      }
    }
  }
  return {
    step,
    cast,
    useItem,
    nearest,
    canTarget,
    UnitDamageTarget: damage,
    GetOrderPointLoc: () =>
      e.api.Location(
        e.context.GetOrderPointX || 0,
        e.context.GetOrderPointY || 0,
      ),
    GetSpellTargetLoc: () =>
      e.api.Location(
        e.context.GetSpellTargetX || 0,
        e.context.GetSpellTargetY || 0,
      ),
    IssueTargetOrderById: (h, id, t) =>
      order(h, id, t, undefined, undefined, "target"),
    IssueTargetOrder: (h, id, t) =>
      order(h, id, t, undefined, undefined, "target"),
    IssuePointOrderById: (h, id, x, y) => order(h, id, 0, x, y, "point"),
    IssuePointOrder: (h, id, x, y) => order(h, id, 0, x, y, "point"),
    IssueImmediateOrderById: (h, id) =>
      order(h, id, 0, undefined, undefined, "immediate"),
    IssueImmediateOrder: (h, id) =>
      order(h, id, 0, undefined, undefined, "immediate"),
    IssueBuildOrderById: (h, id, x, y) => {
      const builder = obj(h),
        def = data.units[raw(id)];
      if (!def || !list(builder.def?.Builds).includes(raw(id))) return false;
      const player = obj(builder.owner);
      if (
        (player.state[1] || 0) < (def.goldcost || 0) ||
        (player.state[2] || 0) < (def.lumbercost || 0)
      )
        return false;
      e.api.SetPlayerState(
        builder.owner,
        1,
        (player.state[1] || 0) - (def.goldcost || 0),
      );
      e.api.SetPlayerState(
        builder.owner,
        2,
        (player.state[2] || 0) - (def.lumbercost || 0),
      );
      const u = e.api.CreateUnit(builder.owner, id, x, y, 0);
      obj(u).buildTime = def.bldtm || 60;
      const timer = e.api.CreateTimer();
      obj(u).buildingTimer = timer;
      const finish = () => {
        if (e.units.has(u))
          e.event("CONSTRUCT_FINISH", u, { GetConstructedStructure: u });
        e.api.DestroyTimer(timer);
      };
      obj(u).finishConstruction = finish;
      e.timer(timer, obj(u).buildTime, false, finish);
      e.event("CONSTRUCT_START", u, { GetConstructingStructure: u });
      return true;
    },
    UnitSetConstructionProgress: (h, percent) => {
      const u = obj(h);
      if (u.buildingTimer && e.schedules.has(u.buildingTimer))
        e.timer(
          u.buildingTimer,
          Math.max(0.01, u.buildTime * (1 - percent / 100)),
          false,
          u.finishConstruction,
        );
    },
    UnitUseItem: (h, i) => useItem(h, i, 0, obj(h).x, obj(h).y),
    UnitUseItemPoint: (h, i, x, y) => useItem(h, i, 0, x, y),
    UnitUseItemTarget: (h, i, t) => useItem(h, i, t, obj(t).x, obj(t).y),
  };
};
module.exports.isPassive = isPassive;
