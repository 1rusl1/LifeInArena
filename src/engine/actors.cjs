"use strict";
const { data, raw, four, clean, list, field, constant, heroAbilities } = require("./data.cjs");
const itemTypes = [
  "Permanent",
  "Charged",
  "PowerUp",
  "Artifact",
  "Purchasable",
  "Campaign",
  "Miscellaneous",
];
module.exports = function actors(e) {
  const obj = (h) => e.obj(h);
  const dist = (a, b) =>
    Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
  const pos = (h, x, y) => e.move(h, x, y);
  function unit(owner, id, x, y, facing) {
    const type = raw(id);
    const base = data.units[type] || {};
    const skin = obj(owner).index < e.rosterSize ? e.heroSkins[type] : null;
    const def = skin && Object.keys(skin.abilityOverrides || {}).length
      ? { ...base, heroAbilList: heroAbilities(base, skin).join(",") }
      : base;
    const hero = !!def.Primary && def.Primary !== "_" && /^[A-Z]/.test(type);
    const abilities = Object.fromEntries(list(def.abilList).map((a) => [a, 1]));
    const groundActor =
      !def.isbldg &&
      !abilities.Aloc &&
      def.movetp !== "fly" &&
      def.movetp !== "hover" &&
      Number(def.collision) > 0 &&
      def.weapsOn;
    if (groundActor && e.nav) {
      const obsR = Math.min(20, Math.max(8, Number(def.collision) * 0.45));
      if (!e.nav.walkable(x, y, obsR)) {
        const free = e.nav.nearest(x, y, obsR) || e.nav.nearest(x, y, 0);
        if (free) {
          x = free.x;
          y = free.y;
        }
      }
    }
    const h = e.make("unit", {
      owner,
      type,
      def,
      hero,
      x,
      y,
      facing,
      abilities,
      cooldowns: {},
      buffs: {},
      inventory: Array(6).fill(0),
      stockItems: new Set(list(def.Sellitems)),
      restocks: new Map(),
      stockUnits: new Set(list(def.Sellunits)),
      user: 0,
      level: 1,
      xp: 0,
      skillPoints: hero ? 1 : 0,
      str: def.STR || 0,
      agi: def.AGI || 0,
      int: def.INT || 0,
      moveSpeed: Number(def.spd || 0),
      speedFactor: 1,
      scale: 1,
      fly: 0,
      dead: false,
      paused: false,
      hidden: false,
      invul: false,
      order: 0,
      readyAt: e.time,
      nextAttack: e.time,
      animation: "idle",
      attackSerial: 0,
      spawned: e.time,
    });
    const u = obj(h);
    e.units.set(h, u);
    calc(u);
    u.hp = u.stats.hp;
    u.mp = Math.min(
      u.stats.mp,
      (def.mana0 ?? u.stats.mp) + (hero ? u.int * 10 : 0),
    );
    return h;
  }
  function remove(h) {
    const u = obj(h);
    if (!u.id) return;
    e.units.delete(h);
    if (!u.dispatchingDeath) e.handles.delete(h);
  }
  function calc(u) {
    if (!u?.def) return {};
    if (u.stats) return u.stats;
    let str = u.str,
      agi = u.agi,
      int = u.int,
      atk = Number(u.def.dmgplus1 || 0),
      armor = Number(u.def.def || 0),
      hp = Number(u.def.HP || 1) + (u.permanentHp || 0),
      mp = Number(u.def.manaN || 0) + (u.permanentMana || 0),
      speed = 0,
      speedBuff = 0,
      atkBuffPct = 0,
      haste = 0,
      regen = u.def.regenHP || 0,
      manaRegen = u.def.regenMana || 0,
      regenMult = 1,
      manaMult = 1,
      steal = 0,
      evasion = 0,
      crit = 0,
      critMult = 1,
      thorns = 0,
      flatThorns = 0,
      cleave = 0,
      block = 0,
      bash = 0,
      bashTime = 0,
      bashHeroTime = 0,
      bashDamage = 0,
      blockChance = 0,
      blockMin = 0,
      attackRange = u.def.rangeN1 || 0,
      dice = u.def.dice1 || 0,
      targets = u.def.targCount1 || 1,
      splash = 0,
      feedback,
      orb,
      shield,
      demolish,
      spellResist = 0,
      magicImmune = false;
    const visit = (id, lv, depth = 0) => {
      const a = data.abilities[id];
      if (!a) return;
      const A = Number(field(a, "DataA", lv)) || 0,
        B = Number(field(a, "DataB", lv)) || 0,
        C = Number(field(a, "DataC", lv)) || 0;
      switch (a.code) {
        case "Amim":
          magicImmune = true;
          break;
        case "ANde":
          demolish = {
            chance: A / 100,
            building: B,
            unit: C,
            hero: Number(field(a, "DataD", lv)),
          };
          break;
        case "AIfb":
        case "AIob":
        case "AIcb":
        case "AIsb":
          if (!orb) {
            orb = { a, lv };
            atk += A;
          }
          break;
        case "Afbk":
          feedback = { a, lv };
          break;
        case "ANss":
          shield = id;
          break;
        case "AIsr":
          spellResist = Math.max(spellResist, B);
          break;
        case "Aspb":
          if (depth < 3)
            for (const child of list(field(a, "DataA", lv, "")))
              visit(child, 1, depth + 1);
          break;
        case "TZhp":
          hp += A * u.level;
          speedBuff -= Math.min(C, B * u.level);
          break;
        case "PSau":
          hp += B;
          break;
        case "AIab":
        case "Aamk":
          str += C;
          agi += A;
          int += B;
          break;
        case "AIx1":
        case "AIx2":
        case "AIx3":
        case "AIx4":
        case "AIx5":
        case "AIx6":
          agi += A;
          int += B;
          str += C;
          break;
        case "AIstr":
        case "AIs1":
        case "AIs3":
        case "AIs4":
        case "AIs6":
          str += C || A;
          break;
        case "AIa1":
        case "AIa3":
        case "AIa4":
        case "AIa6":
          agi += A;
          break;
        case "AIi1":
        case "AIi3":
        case "AIi4":
        case "AIi6":
          int += B || A;
          break;
        case "AIat":
        case "AItg":
        case "AIth":
          atk += A;
          break;
        case "AIde":
        case "AId1":
        case "AId2":
        case "AId3":
        case "AId4":
        case "AId5":
        case "AId8":
        case "AId0":
          armor += A;
          break;
        case "AIml":
        case "AIlf":
        case "AIl1":
        case "AIl2":
          hp += A;
          break;
        case "AImm":
        case "AImb":
          mp += A;
          break;
        case "AIms":
          speed = Math.max(speed, A);
          break;
        case "AIas":
        case "AIsx":
          haste += A;
          break;
        case "Arel":
          regen += A;
          break;
        case "AIrm":
        case "AIrn":
          manaMult += A;
          break;
        case "AIva":
        case "Avam":
          steal = Math.max(steal, A);
          break;
        case "AEev":
        case "AIev":
          evasion = Math.max(evasion, A > 1 ? A / 100 : A);
          break;
        case "AOcr":
        case "ANdb":
        case "AIcs":
          if (B > critMult) {
            crit = A / 100;
            critMult = B;
          }
          evasion = Math.max(evasion, Number(field(a, "DataD", lv)) || 0);
          break;
        case "AHbh":
        case "AIbx":
          if (A > 0) {
            bash = A / 100;
            bashTime = field(a, "Dur", lv);
            bashHeroTime = field(a, "HeroDur", lv);
            bashDamage = C;
          }
          break;
        case "ANca":
        case "AVcl":
          cleave = Math.max(cleave, A);
          break;
        case "SAps":
          regenMult = Math.max(regenMult, A || 2);
          regen += B;
          manaRegen += C;
          break;
        case "AUts":
          thorns = Math.max(thorns, A);
          armor += C;
          break;
        case "Assk":
          if (C >= block) {
            block = C;
            blockChance = A / 100;
            blockMin = B;
          }
          break;
      }
    };
    for (const [id, lv] of Object.entries(u.abilities)) visit(id, lv);
    for (const h of u.inventory) {
      const it = obj(h);
      if (it.def) for (const id of list(it.def.abilList)) visit(id, 1);
    }
    for (const [k, b] of Object.entries(u.buffs || {})) {
      if (b.until <= e.time) continue;
      if (k === "haste") haste += b.power;
      if (k === "armor") armor += b.power;
      if (k === "attack") atk += b.power;
      if (k === "attackPercent") atkBuffPct += b.power;
      if (k === "vampiric") steal = Math.max(steal, b.power);
      if (k === "slowAttack") haste -= b.power;
      if (k === "movePercent") speedBuff += b.power;
      if (k === "manaRegen") manaRegen += b.power;
      if (k === "busPassenger") attackRange += b.power;
      if (k === "evasion") evasion = Math.max(evasion, b.power);
      if (k === "hpBonus") hp += b.power;
      if (k === "windwalk" && b.regen) regen += b.regen;
    }
    for (const id of list(u.def.upgrades)) {
      const up = data.upgrades[id],
        lv = obj(u.owner).tech?.[four(id)] || 0;
      if (!lv || !up) continue;
      for (let i = 1; i <= 4; i++) {
        const value = (up["base" + i] || 0) + (up["mod" + i] || 0) * (lv - 1);
        switch (up["effect" + i]) {
          case "rhpx":
            hp += value;
            break;
          case "rmnx":
            mp += value;
            break;
          case "rhpr":
            regen += value * (u.def.regenHP || 0);
            break;
          case "rmnr":
            manaRegen += value * (u.def.regenMana || 0);
            break;
          case "rhpo":
            hp += Math.round((u.def.HP || 0) * value);
            break;
          case "rman":
            mp += Math.round((u.def.manaN || 0) * value);
            break;
          case "rmvx":
            speed += value;
            break;
          case "ratr":
            attackRange += value;
            break;
          case "ratd":
            dice += value;
            break;
          case "ratc":
            targets += value;
            break;
          case "rasd":
            splash += value;
            break;
          case "ratt":
            atk += value * (u.def.dmgUp1 || 1);
            break;
          case "rarm":
            armor += lv * (u.def.defUp || 1);
            break;
          case "rats":
            haste += value;
            break;
        }
      }
    }
    if (u.hero) {
      hp += constant("StrHitPointBonus", 25) * str;
      mp += constant("IntManaBonus", 15) * int;
      armor +=
        agi * constant("AgiDefenseBonus", 0.3) + constant("AgiDefenseBase", -2);
      haste += agi * constant("AgiAttackSpeedBonus", 0.02);
      atk +=
        u.def.Primary === "STR"
          ? constant("StrAttackBonus", 1) * str
          : u.def.Primary === "AGI"
            ? agi
            : int;
      regen += str * 0.05;
      manaRegen += int * 0.05;
    }
    let attackPercent = atkBuffPct,
      armorPercent = 0,
      movePercent = speedBuff;
    for (const a of u.auras || []) {
      switch (a.base) {
        case "AHad":
          if (a.B) armorPercent += a.A;
          else armor += a.A;
          break;
        case "AHab":
          if (a.B) manaMult += a.A;
          else manaRegen += a.A;
          break;
        case "AOae":
          movePercent += a.A;
          haste += a.B;
          break;
        case "AUau":
          movePercent += a.A;
          regen += a.C ? hp * a.B : a.B;
          break;
        case "Aasl":
          movePercent -= a.A;
          haste -= a.B;
          break;
        case "AUav":
          if ((u.def.rangeN1 || 0) <= 220) steal = Math.max(steal, a.A);
          break;
        case "Aoar":
          regen += a.B ? hp * a.A : a.A;
          break;
        case "Aarm":
          manaRegen += a.B ? mp * a.A : a.A;
          break;
        case "AEah":
          if (a.B) thorns = Math.max(thorns, a.A);
          else flatThorns = Math.max(flatThorns, a.A);
          break;
        case "Aakb":
        case "AEar":
        case "AOac":
          if ((u.def.rangeN1 || 0) > 220 ? a.C : a.B) {
            if (a.D) atk += a.A;
            else attackPercent += a.A;
          }
          break;
        case "ZKau":
          armor += a.A;
          evasion = Math.max(evasion, a.B);
          break;
        case "SLau":
          armor -= a.A;
          break;
      }
    }
    const isWaveCreep = !u.hero && obj(u.owner).index === 11;
    const creepSpeedScale = isWaveCreep ? 0.85 : 1;
    return (u.stats = {
      hp: Math.max(1, hp),
      mp: Math.max(0, mp),
      str,
      agi,
      int,
      atk: atk * (1 + attackPercent),
      armor: armor * (1 + armorPercent),
      haste,
      regen: regen * regenMult,
      manaRegen: manaRegen * manaMult * regenMult,
      speed: Math.min(
        constant("MaxUnitSpeed", 400),
        Math.max(0, (u.moveSpeed + speed) * (1 + movePercent) * creepSpeedScale),
      ),
      steal,
      evasion,
      crit,
      critMult,
      cleave,
      thorns,
      flatThorns,
      block,
      bash,
      bashTime,
      bashHeroTime,
      bashDamage,
      blockChance,
      blockMin,
      attackRange,
      dice,
      targets,
      splash,
      feedback,
      orb,
      shield,
      spellResist,
      magicImmune,
      demolish,
    });
  }
  function invalidate(u) {
    if (!u.def) return;
    const old = u.stats;
    u.stats = null;
    const s = calc(u);
    if (Number.isFinite(u.hp) && old && !u.dead)
      u.hp = Math.max(1, Math.min(s.hp, u.hp + s.hp - old.hp));
    if (Number.isFinite(u.mp) && old)
      u.mp = Math.max(0, Math.min(s.mp, u.mp + s.mp - old.mp));
  }
  function ability(h, id, lv) {
    const u = obj(h);
    if (!u.abilities || !id) return false;
    const k = raw(id);
    const previous = u.abilities[k],
      a = data.abilities[k];
    if (
      previous &&
      lv > 0 &&
      previous !== lv &&
      (a?.code === "AIml" || a?.code === "AImm")
    ) {
      // Warcraft applies the initial maximum on add and removes the current
      // level's value on removal. The map uses this to scale boss HP and mana.
      const property = a.code === "AIml" ? "permanentHp" : "permanentMana";
      u[property] =
        (u[property] || 0) +
        Number(field(a, "DataA", previous)) -
        Number(field(a, "DataA", lv));
    }
    if (lv <= 0) delete u.abilities[k];
    else u.abilities[k] = lv;
    invalidate(u);
    return true;
  }
  function item(id, x, y) {
    const type = raw(id),
      def = data.items[type] || {};
    const h = e.make("item", {
      type,
      def,
      x,
      y,
      hp: def.HP || 75,
      charges: def.uses || 0,
      user: 0,
      carrier: 0,
    });
    e.items.set(h, obj(h));
    return h;
  }
  function take(h, i, slot) {
    const u = obj(h),
      it = obj(i);
    if (!u.inventory || !it.def || it.carrier) return false;
    const power = it.def.powerup || it.def.class === "PowerUp";
    const idx = slot ?? u.inventory.indexOf(0);
    if (!power && (idx < 0 || idx > 5 || u.inventory[idx])) return false;
    it.carrier = h;
    if (!power) u.inventory[idx] = i;
    invalidate(u);
    e.event("PICKUP_ITEM", h, {
      GetManipulatingUnit: h,
      GetManipulatedItem: i,
    });
    if (power && e.items.has(i) && !u.inventory.includes(i)) {
      e.api.useItem(h, i, 0, it.x, it.y, true);
      api.RemoveItem(i);
    }
    return true;
  }
  function drop(h, i, fire = true) {
    const u = obj(h),
      it = obj(i);
    if (!u.inventory || it.carrier !== h) return;
    const slot = u.inventory.indexOf(i);
    if (slot >= 0) u.inventory[slot] = 0;
    Object.assign(it, { carrier: 0, x: u.x, y: u.y });
    invalidate(u);
    if (fire)
      e.event("DROP_ITEM", h, {
        GetManipulatingUnit: h,
        GetManipulatedItem: i,
      });
  }
  function kill(h, killer = 0) {
    const u = obj(h);
    if (!u.def || u.dead) return;
    u.hp = 0;
    u.dead = true;
    u.order = 0;
    u.goal = null;
    u.target = 0;
    u.animation = "death";
    u.deadAt = e.time;
    u.pendingCast = null;
    e.fx("death", u.x, u.y, h, "", h);
    // A resurrection trigger can remove its corpse before the wave's death
    // trigger reads the same dying unit's owner and abilities.
    u.dispatchingDeath = true;
    try {
      e.event("DEATH", h, { GetDyingUnit: h, GetKillingUnit: killer });
      e.fire("death", h, {
        GetTriggerUnit: h,
        GetDyingUnit: h,
        GetKillingUnit: killer,
      });
    } finally {
      u.dispatchingDeath = false;
      if (!e.units.has(h)) e.handles.delete(h);
    }
    if (!u.hero)
      e.after(Math.max(4, Number(u.def.death) || 0) + 2, () => {
        if (e.units.get(h)?.dead) remove(h);
      });
  }
  function life(h, v) {
    const u = obj(h);
    if (!u.id) return;
    if (u.kind === "destructable") {
      u.hp = v;
      if (v <= 0.405 && !u.dead) {
        u.dead = true;
        e.nav?.syncDestructible(u);
        e.fx("barrelBreak", u.x, u.y, u.id, u.type === "LTex" ? "powder" : "wood");
        e.fire("death", h, { GetTriggerDestructable: h });
      }
      return;
    }
    if (!u.def || u.kind !== "unit" || u.dead) return;
    if (v <= 0.405) kill(h);
    else u.hp = Math.min(calc(u).hp, v);
  }
  function level(h, target) {
    const u = obj(h);
    if (!u.hero) return;
    target = Math.min(50, Math.max(1, Math.trunc(target)));
    while (u.level < target) {
      u.level++;
      u.skillPoints++;
      for (const stat of ["str", "agi", "int"]) {
        const growth = Number(u.def[stat.toUpperCase() + "plus"] || 0);
        u[stat] +=
          Math.floor(growth * (u.level - 1) + 1e-6) -
          Math.floor(growth * (u.level - 2) + 1e-6);
      }
      invalidate(u);
      e.event("HERO_LEVEL", h, { GetLevelingUnit: h });
    }
    if (u.level > target) u.level = target;
  }
  function learn(h, id) {
    const u = obj(h),
      key = raw(id),
      a = data.abilities[key],
      lv = u.abilities?.[key] || 0;
    const req =
      e.soloExperiments?.zakirovSoloLevel1E &&
      u.type === "H00F" &&
      key === "ZK03" &&
      lv === 0
        ? 1
        : (Number(a?.reqLevel) || 1) + lv * (a?.levelSkip || 2);
    if (
      !u.hero ||
      !a ||
      !list(u.def.heroAbilList).includes(key) ||
      u.skillPoints < 1 ||
      lv >= (a.levels || 1) ||
      u.level < req
    )
      return false;
    u.skillPoints--;
    ability(h, id, lv + 1);
    e.event("HERO_SKILL", h, { GetLearningUnit: h, GetLearnedSkill: id });
    return true;
  }
  function revive(h, x, y) {
    const u = obj(h);
    if (!u.hero) return false;
    u.dead = false;
    u.hidden = false;
    u.deathRecap = null;
    u.damageLog = [];
    u.hp = calc(u).hp;
    u.mp = calc(u).mp;
    u.animation = "idle";
    pos(h, x, y);
    e.event("HERO_REVIVE_FINISH", h, {
      GetRevivingUnit: h,
      GetRevivableUnit: h,
    });
    return true;
  }
  function destruct(t, x, y, face, scale) {
    const type = raw(t);
    const key = [type, Math.round(x), Math.round(y)].join(",");
    const existing = e.preplaced?.get(key);
    if (existing) {
      e.preplaced.delete(key);
      return existing;
    }
    const maxHp = data.destructibles[type]?.bhps || (type === "LTex" ? 20 : 50);
    const h = e.make("destructable", {
      type,
      x,
      y,
      facing: face,
      scale,
      hp: maxHp,
      maxHp,
      dead: false,
    });
    const d = obj(h);
    e.destructibles.set(h, d);
    e.nav?.syncDestructible(d);
    return h;
  }
  const api = {
    calc,
    invalidate,
    learn,
    kill,
    life,
    CreateUnit: unit,
    CreateUnitAtLoc: (p, t, l, f) =>
      unit(p, t, obj(l).x || 0, obj(l).y || 0, f),
    CreateBlightedGoldmine: unit,
    RemoveUnit: remove,
    GetUnitTypeId: (h) => four(obj(h).type || ""),
    GetUnitName: (h) => {
      const u = obj(h);
      const skin = u.hero ? e.heroSkins?.[u.type] : null;
      return clean(skin?.name || u.def?.Name);
    },
    GetOwningPlayer: (h) => obj(h).owner || 0,
    SetUnitOwner: (h, p) => {
      obj(h).owner = p;
    },
    GetUnitState: (h, s) =>
      [
        obj(h).hp || 0,
        calc(obj(h)).hp || 0,
        obj(h).mp || 0,
        calc(obj(h)).mp || 0,
      ][s] || 0,
    SetUnitState: (h, s, v) => {
      const u = obj(h);
      if (s === 0) life(h, v);
      if (s === 2) u.mp = Math.max(0, Math.min(calc(u).mp || 0, v));
    },
    GetWidgetLife: (h) => obj(h).hp || 0,
    SetWidgetLife: life,
    KillUnit: kill,
    ReviveHero: revive,
    ReviveHeroLoc: (h, l) => revive(h, obj(l).x, obj(l).y),
    GetUnitLevel: (h) => (obj(h).hero ? obj(h).level : obj(h).def?.level || 1),
    GetHeroLevel: (h) => obj(h).level || 0,
    GetHeroXP: (h) => obj(h).xp || 0,
    SetHeroLevel: level,
    AddHeroXP: (h, xp) => {
      const u = obj(h);
      if (!u.hero || u.xpPaused) return;
      u.xp += xp;
      let next = u.level;
      while (next < 50 && u.xp >= 50 * next * (next + 3)) next++;
      level(h, next);
    },
    SuspendHeroXP: (h, on) => {
      obj(h).xpPaused = on;
    },
    UnitModifySkillPoints: (h, n) => {
      const u = obj(h);
      u.skillPoints = Math.max(0, (u.skillPoints || 0) + n);
      return true;
    },
    SelectHeroSkill: learn,
    GetUnitAbilityLevel: (h, id) => {
      const u = obj(h),
        k = raw(id);
      if (u.abilities?.[k]) return u.abilities[k];
      if (u.auras?.some((a) => a.key === k) || u.buffs?.[k]?.until > e.time)
        return 1;
      return u.inventory?.some((slot) =>
        list(obj(slot).def?.abilList).includes(k),
      )
        ? 1
        : 0;
    },
    UnitAddAbility: (h, id) =>
      !obj(h).abilities?.[raw(id)] && ability(h, id, 1),
    UnitRemoveAbility: (h, id) => ability(h, id, 0),
    SetUnitAbilityLevel: (h, id, l) => {
      if (obj(h).abilities?.[raw(id)]) ability(h, id, l);
      return obj(h).abilities?.[raw(id)] || 0;
    },
    UnitMakeAbilityPermanent: () => true,
    UnitResetCooldown: (h) => {
      obj(h).cooldowns = {};
    },
    UnitRemoveBuffs: (h) => {
      const u = obj(h);
      if (u.buffs) {
        u.buffs = {};
        invalidate(u);
      }
    },
    UnitApplyTimedLife: (h, buff, ttl) => {
      const u = obj(h);
      u.summoned = true;
      u.timedLifeUntil = e.time + (Number(ttl) || 0);
      e.after(ttl, () => kill(h));
    },
    GetUnitX: (h) => obj(h).x || 0,
    GetUnitY: (h) => obj(h).y || 0,
    GetWidgetX: (h) => obj(h).x || 0,
    GetWidgetY: (h) => obj(h).y || 0,
    GetUnitLoc: (h) => e.api.Location(obj(h).x || 0, obj(h).y || 0),
    SetUnitX: (h, x) => pos(h, x, obj(h).y),
    SetUnitY: (h, y) => pos(h, obj(h).x, y),
    SetUnitPosition: pos,
    SetUnitPositionLoc: (h, l) => pos(h, obj(l).x, obj(l).y),
    GetUnitFacing: (h) => obj(h).facing || 0,
    SetUnitFacing: (h, f) => {
      obj(h).facing = f;
    },
    SetUnitFacingTimed: (h, f) => {
      obj(h).facing = f;
    },
    GetUnitFlyHeight: (h) => obj(h).fly || 0,
    SetUnitFlyHeight: (h, z) => {
      obj(h).fly = z;
    },
    GetUnitMoveSpeed: (h) => calc(obj(h)).speed || 0,
    GetUnitDefaultMoveSpeed: (h) => obj(h).def?.spd || 0,
    SetUnitMoveSpeed: (h, s) => {
      obj(h).moveSpeed = s;
      invalidate(obj(h));
    },
    GetUnitCurrentOrder: (h) => obj(h).order || 0,
    GetUnitUserData: (h) => obj(h).user || 0,
    SetUnitUserData: (h, v) => {
      obj(h).user = v;
    },
    SetUnitInvulnerable: (h, v) => {
      obj(h).invul = v;
    },
    PauseUnit: (h, v) => {
      obj(h).paused = v;
    },
    IsUnitPaused: (h) => !!obj(h).paused,
    ShowUnit: (h, on) => {
      obj(h).hidden = !on;
    },
    IsUnitHidden: (h) => !!obj(h).hidden,
    IsUnitVisible: (h) => !obj(h).hidden,
    IsUnitInvisible: (h) => !!obj(h).hidden,
    IsUnitIllusion: (h) => !!obj(h).illusion,
    SetUnitScale: (h, x) => {
      obj(h).scale = x;
    },
    SetUnitPathing: (h, on) => {
      obj(h).pathing = on;
    },
    SetUnitVertexColor: (h, r, g, b, a) => {
      const u = obj(h);
      u.alpha = a;
      u.tint = r * 65536 + g * 256 + b;
    },
    SetUnitTimeScale: (h, s) => {
      obj(h).animSpeed = s;
    },
    GetUnitFoodUsed: (h) => obj(h).def?.fused || 0,
    GetFoodUsed: (id) => data.units[raw(id)]?.fused || 0,
    IsUnitInRange: (a, b, r) => dist(obj(a), obj(b)) <= r,
    IsUnitInRangeXY: (h, x, y, r) => dist(obj(h), { x, y }) <= r,
    IsUnitAlly: (u, p) => e.api.IsPlayerAlly(obj(u).owner, p),
    IsUnitEnemy: (u, p) => e.api.IsPlayerEnemy(obj(u).owner, p),
    IsUnitType: (h, t) => {
      const u = obj(h),
        d = u.def;
      if (!d) return false;
      const types = String(d.type || "").split(",");
      return !![
        u.hero,
        u.dead,
        !!d.isbldg,
        d.movetp === "fly",
        d.movetp !== "fly",
        !!d.weapsOn,
        !!d.weapsOn,
        !!d.weapsOn && d.weapTp1 === "normal",
        !!d.weapsOn && d.weapTp1 !== "normal",
        types.includes("giant"),
        u.summoned,
        u.buffs.stun,
        0,
        u.buffs.root,
        types.includes("undead") || d.race === "undead",
        types.includes("mechanical"),
        types.includes("peon"),
        false,
        false,
        types.includes("ancient"),
        types.includes("tauren"),
        u.buffs.poison,
        0,
        0,
        types.includes("resistant"),
        u.buffs.ethereal,
        calc(u).magicImmune || !!u.buffs.magicImmune,
      ][t];
    },
    CreateItem: item,
    UnitAddItem: take,
    UnitAddItemById: (h, id) => {
      const i = item(id, obj(h).x, obj(h).y);
      take(h, i);
      return i;
    },
    UnitAddItemToSlotById: (h, id, s) => {
      if (obj(h).inventory?.[s]) return false;
      return take(h, item(id, obj(h).x, obj(h).y), s);
    },
    UnitItemInSlot: (h, s) => obj(h).inventory?.[s] || 0,
    UnitRemoveItem: (h, i) => drop(h, i),
    UnitRemoveItemFromSlot: (h, s) => {
      const i = obj(h).inventory?.[s] || 0;
      if (i) drop(h, i);
      return i;
    },
    UnitDropItemSlot: (h, i, s) => {
      const u = obj(h),
        old = u.inventory?.indexOf(i) ?? -1;
      if (old < 0 || s < 0 || s > 5) return false;
      [u.inventory[old], u.inventory[s]] = [u.inventory[s], u.inventory[old]];
      return true;
    },
    RemoveItem: (i) => {
      const it = obj(i);
      if (it.carrier) drop(it.carrier, i, false);
      e.items.delete(i);
      e.handles.delete(i);
    },
    GetItemName: (i) => clean(obj(i).def?.Name),
    IsItemOwned: (i) => !!obj(i).carrier,
    IsItemVisible: (i) => e.items.has(i) && !obj(i).carrier,
    GetItemCharges: (i) => obj(i).charges || 0,
    SetItemCharges: (i, n) => {
      obj(i).charges = n;
    },
    GetItemUserData: (i) => obj(i).user || 0,
    SetItemUserData: (i, n) => {
      obj(i).user = n;
    },
    GetItemTypeId: (i) => four(obj(i).type || ""),
    GetItemType: (i) => Math.max(0, itemTypes.indexOf(obj(i).def?.class)),
    GetItemX: (i) => obj(i).x || 0,
    GetItemY: (i) => obj(i).y || 0,
    SetItemPosition: (i, x, y) => {
      const it = obj(i);
      if (it.carrier) drop(it.carrier, i);
      Object.assign(it, { x, y });
    },
    IsItemIdSellable: (id) => !!data.items[raw(id)]?.sellable,
    CreateItemPool: () => e.make("pool", { entries: [] }),
    ItemPoolAddItemType: (h, t, w) => obj(h).entries?.push([t, w]),
    PlaceRandomItem: (h, x, y) => {
      const entries = obj(h).entries || [];
      let v = e.random() * entries.reduce((s, [, w]) => s + w, 0);
      const r = entries.find(([, w]) => (v -= w) <= 0);
      return r ? item(r[0], x, y) : 0;
    },
    ChooseRandomItemEx: (type, level) => {
      const ids = Object.keys(data.items).filter(
        (k) =>
          data.items[k].Level === level &&
          (type === 9 || itemTypes.indexOf(data.items[k].class) === type),
      );
      return four(ids[e.int(0, ids.length - 1)] || "");
    },
    EnumItemsInRect: (h, filter, fn) => {
      const r = obj(h);
      for (const it of [...e.items.values()])
        if (
          !it.carrier &&
          it.x >= r.x1 &&
          it.x <= r.x2 &&
          it.y >= r.y1 &&
          it.y <= r.y2
        )
          e.withContext({ GetEnumItem: it.id }, () => e.invoke(fn));
    },
    AddItemToStock: (h, id) => obj(h).stockItems?.add(raw(id)),
    RemoveItemFromStock: (h, id) => {
      const shop = obj(h),
        key = raw(id);
      // Blizzard.j clears randomized marketplace offers on every neutral sale.
      // The object's permanent Sellitems replenish according to ItemData.slk.
      if (
        e.context.GetTriggeringTrigger === e.g.bj_stockItemPurchased &&
        list(shop.def?.Sellitems).includes(key)
      )
        return;
      shop.stockItems?.delete(key);
      shop.restocks?.delete(key);
    },
    AddUnitToStock: (h, id) => obj(h).stockUnits?.add(raw(id)),
    RemoveUnitFromStock: (h, id) => obj(h).stockUnits?.delete(raw(id)),
    CreateDestructable: destruct,
    CreateDestructableZ: (id, x, y, z, f, s) => destruct(id, x, y, f, s),
    GetDestructableTypeId: (h) => four(obj(h).type || ""),
    GetDestructableLife: (h) => obj(h).hp || 0,
    GetDestructableMaxLife: (h) => obj(h).maxHp || 0,
    SetDestructableLife: life,
    DestructableRestoreLife: (h, hp) => {
      const d = obj(h);
      if (d.id) {
        d.dead = false;
        d.hp = Math.min(d.maxHp, hp);
        e.nav?.syncDestructible(d);
      }
    },
    ShowDestructable: (h, show) => {
      const d = obj(h);
      d.hidden = !show;
      e.nav?.syncDestructible(d);
    },
    GetDestructableX: (h) => obj(h).x || 0,
    GetDestructableY: (h) => obj(h).y || 0,
    KillDestructable: (h) => life(h, 0),
    RemoveDestructable: (h) => {
      e.nav?.removeDestructible(obj(h));
      e.destructibles.delete(h);
      e.handles.delete(h);
    },
    SetDestructableInvulnerable: (h, v) => {
      obj(h).invul = v;
    },
    EnumDestructablesInRect: (h, filter, fn) => {
      const r = obj(h);
      for (const d of [...e.destructibles.values()])
        if (d.x >= r.x1 && d.x <= r.x2 && d.y >= r.y1 && d.y <= r.y2)
          e.withContext(
            { GetEnumDestructable: d.id, GetFilterDestructable: d.id },
            () => {
              if (!filter || e.invoke(filter)) e.invoke(fn);
            },
          );
    },
  };
  for (const [label, k] of [
    ["Str", "str"],
    ["Agi", "agi"],
    ["Int", "int"],
  ]) {
    api["GetHero" + label] = (h, bonus) =>
      bonus ? calc(obj(h))[k] || 0 : obj(h)[k] || 0;
    api["SetHero" + label] = (h, v) => {
      const u = obj(h);
      u[k] = v;
      invalidate(u);
    };
  }
  return api;
};
