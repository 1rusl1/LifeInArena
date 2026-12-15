"use strict";
const { Runtime } = require("../engine/runtime.cjs");
const { data, four, raw, list, field, tooltip } = require("../engine/data.cjs");
const { isPassive, displacementCodes, SPELL_CAST_TOLERANCE } = require("../engine/combat.cjs");
const { abilityAppearance } = require("./hero-skins.cjs");
const { ru, desc, icon } = require("./catalog.cjs");
const mainRoster = require("../content/roster.json");
const { rules, validOptions } = require("./rules.cjs");
const DT = 1 / 30;
const movementOrders = new Set(["move", "moveOnly", "attack", "attackMove", "stop", "hold", "patrol", "face"]);
const orderQueueLimit = 32;
const n = (v) => Math.round(Number(v) || 0);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const scenery = {
  n02S: "ice",
  n02Q: "ice",
  n02P: "crystal",
  n06L: "tomb",
  h029: "pulse",
  h033: "pulseRune",
  n06H: "pulseRune",
  h04R: "chargeWarning",
  h016: "charge",
  n07E: "whirlwind",
  h02P: "textbook",
};
const visibleSupport = new Set(["u00H", "n01V", "ohwd"]);
const propForms = {
  LTbr: "barrel",
  LTbs: "barrel",
  LTex: "powder",
  LTba: "crate",
  B003: "crate",
  B001: "ward",
  B002: "ice",
  B004: "portal",
  B005: "rock",
  B006: "platform",
  B007: "platform",
  B008: "platform",
  B009: "rift",
};
const knownSkill = (a) =>
  a &&
  a.Name &&
  a.Name !== "_" &&
  a.Art &&
  a.Art !== "_" &&
  (!isPassive(a) || a.Hotkey);
class Match {
  constructor(roster, settings = {}, seed) {
    this.roster = roster.map((p) => ({ ...p }));
    this.settings = settings;
    this.heroPool = settings.showAllHeroes === false ? mainRoster : data.heroes;
    this.ready = new Set();
    this.orders = new Map();
    this.e = new Runtime(this.roster, seed, settings.heroSkins);
    const e = this.e;
    const expOpt = settings.soloExperiments || {};
    e.soloExperiments = {
      wave1MageTelegraph: !!(
        (expOpt.wave1MageTelegraph ?? true) &&
        this.roster.length === 1 &&
        (settings.difficulty || 2) === 2
      ),
      zakirovSoloLevel1E: !!(
        (expOpt.zakirovSoloLevel1E ?? true) &&
        this.roster.length === 1
      ),
    };
    this.frame = 0;
    this.result = null;
    for (let i = 0; i < 60; i++) e.tick(DT);
    e.g.Qc = settings.difficulty || 2;
    e.invoke(e.f.UZ);
    const options = validOptions(settings.options);
    for (const rule of rules)
      if (options[rule.id]) e.g[rule.variable] = options[rule.id];
    if (rules.slice(0, 8).some((rule) => options[rule.id])) e.invoke(e.f.wZ);
    e.g.qc = settings.mode || 1;
    // Keep the map's original indices. Its selector v2 rejects entries in Ln.
    const randomPool =
      e.g.qc !== 3 && [2, 4].includes(e.g.sc) && this.roster.some((p) => p.bot)
        ? mainRoster
        : this.heroPool;
    if (randomPool !== data.heroes)
      data.heroes.forEach((id, i) => {
        if (!randomPool.includes(id)) e.g.Ln[i + 1] = true;
      });
    e.withContext({ GetTriggerPlayer: e.g.KB }, () => e.invoke(e.f.M4));
    if (e.g.qc !== 3 && e.g.sc === 4 && randomPool !== data.heroes) {
      // C2 has scheduled the common pick and cleared AB. A2 reuses it if IB is set.
      e.g.AB = data.heroes.indexOf(randomPool[e.int(0, randomPool.length - 1)]) + 1;
      e.g.IB = true;
    }
    for (let i = 0; i < 90; i++) e.tick(DT);
    this.drafting = settings.mode === 3;
    if (!this.drafting && [2, 4].includes(e.g.sc)) {
      for (
        let j = 0;
        j < 600 && !this.roster.every((p, i) => this.hero(i));
        j++
      )
        e.tick(DT);
      if (!this.roster.every((p, i) => this.hero(i)))
        throw Error("Карта не закончила случайный выбор героев");
    } else if (!this.drafting)
      for (const [i, p] of this.roster.entries()) {
        if (!this.heroPool.includes(p.hero) || (p.bot && !mainRoster.includes(p.hero))) {
          e.dispose();
          throw Error("Герой недоступен: " + p.hero);
        }
        this.pick(i, p.hero);
        if (!this.hero(i)?.hero) throw Error("Карта не выдала героя " + p.hero);
      }
    e.events.length = 0;
    this.started = e.time;
    this.prevWave = 0;
    this.buys = new Map();
  }
  pick(i, id) {
    const e = this.e;
    const tavern =
      [...e.units.values()].find((u) => u.stockUnits.has(id)) ||
      e.obj(e.g.Di[1]);
    const sold = e.api.CreateUnit(e.players[i], four(id), -50, 1000, 270);
    e.event("SELL", tavern.id, {
      GetSellingUnit: tavern.id,
      GetSoldUnit: sold,
      GetBuyingUnit: e.g.da[i + 1],
    });
  }
  mayDraft(i) {
    const e = this.e;
    return (
      this.drafting &&
      !this.hero(i) &&
      e.api.GetPlayerTechMaxAllowed(e.players[i], four("HERO")) === 1
    );
  }
  draftChoice(i, id) {
    const e = this.e,
      position = data.heroes.indexOf(id);
    if (!this.mayDraft(i)) return "Дождитесь своего хода";
    if (!this.heroPool.includes(id) || !e.invoke(e.f.v2, position + 1))
      return "Герой недоступен";
    this.pick(i, id);
  }
  hero(i) {
    return this.e.units.get(this.e.g.ar[i + 1]);
  }
  prep() {
    const e = this.e;
    return e.schedules.has(e.g.nr) && !e.g.Mr && !e.g.cr;
  }
  shops() {
    return [...this.e.units.values()].filter(
      (u) => !u.dead && !u.hidden && u.stockItems.size > 0,
    );
  }
  tactician() {
    const e = this.e;
    const seller = e.units.get(e.g.jB);
    if (e.obj(e.g.lb).enabled && seller?.type === "u00O" && !seller.dead && !seller.hidden) return seller;
  }
  abilityInfo(u) {
    const e = this.e;
    const result = [];
    for (const [id, level] of Object.entries(u.abilities)) {
      const a = data.abilities[id];
      if (
        !knownSkill(a) ||
        e.obj(u.owner).available[id] === false ||
        ["AInv", "A001", "A197", "A0PC"].includes(id)
      )
        continue;
      const hotkey = String(a.Hotkey || "")
        .split(",")[0]
        .toUpperCase();
      const passive = isPassive(a);
      if (!hotkey && !passive) continue;
      let area = Number(field(a, "Area", level)) || 0;
      let range = Number(field(a, "Rng", level)) || 0;
      let point = a.code === "ANcl" ? field(a, "DataB", level) : null;
      const geo = {};
      if (a.code === "KHgs") {
        const travel = Number(field(a, "DataC", level)) || 700;
        range = travel;
        area = area || 165;
        Object.assign(geo, { direction: true, shape: "dash", travel, speed: 1250 });
      } else if (a.code === "KHul") {
        const travel = Number(field(a, "DataC", level)) || 950;
        range = travel;
        area = area || 220;
        Object.assign(geo, {
          direction: true,
          shape: "boomerang",
          travel,
          minTravel: 520,
          defaultTravel: Math.round(travel * 0.85),
        });
      } else if (["SBbk", "SLdf", "LNsp", "SAhn", "PSbl"].includes(a.code)) {
        const coneSpecs = {
          SBbk: [320, 130, 40],
          SLdf: [300, 140, 40],
          LNsp: [420, 100, 40],
          SAhn: [360, 110, 40],
          PSbl: [300, Number(field(a, "DataB", level)) || 140, 0],
        };
        const [defArea, angle, closeRadius] = coneSpecs[a.code];
        area = area || defArea;
        range = area;
        Object.assign(geo, { direction: true, shape: "cone", angle, closeRadius });
      } else if (a.code === "JNfb") {
        point = 1;
        Object.assign(geo, { shape: "blinkBehind", behindDist: 75 });
      } else if (a.code === "KHrd" || a.code === "ZKtw") {
        point = 1;
        Object.assign(geo, { targetFilter: "ally" });
      } else if (a.code === "SAul") {
        Object.assign(geo, { targetFilter: "allyOrSelf" });
      }
      if (id === "A06I") geo.hpCostPct = 0.1;
      result.push(abilityAppearance({
        id,
        l: level,
        name: ru(a.Name),
        key: hotkey,
        icon: icon(a),
        desc: desc(a, level),
        passive,
        mp: field(a, "Cost", level),
        cooldown: field(a, "Cool", level),
        cd: Math.max(0, (u.cooldowns[id] || 0) - e.time),
        range,
        ...(area > 0 && { area }),
        order: a.Order || "",
        ...geo,
        point,
      }, e.heroSkins[u.type]));
    }
    return result;
  }
  upgrades(i) {
    const e = this.e,
      p = e.obj(e.players[i]),
      panel = e.obj(e.g.da[i + 1]);
    return list(panel.def?.Researches).map((id) => {
      const a = data.upgrades[id],
        lv = p.tech[four(id)] || 0;
      return {
        id,
        name: ru(String(a.Name || id).split('","')[0]),
        level: lv,
        max: a.maxlevel || 1,
        cost: (a.lumberbase || 0) + lv * (a.lumbermod || 0),
        icon: icon(a),
        desc: desc(a, Math.max(1, lv + 1)),
        locked:
          (p.maxTech[four(id)] ?? -1) === 0 ||
          (id.startsWith("R00") &&
            "EFGHIJ".includes(id[3]) &&
            list(panel.def.Researches)
              .slice(0, 6)
              .some((k) => (p.tech[four(k)] || 0) < 10)),
      };
    });
  }
  command(i, m) {
    const e = this.e,
      p = e.obj(e.players[i]);
    let u = this.hero(i);
    if (m.actor && (m.kind === "cast" || movementOrders.has(m.kind))) {
      const selected = e.units.get(m.actor);
      if (
        !selected ||
        selected.owner !== p.id ||
        selected.abilities.Aloc ||
        (!selected.def.weapsOn && !visibleSupport.has(selected.type)) ||
        selected.hidden ||
        selected.dead
      )
        return "Союзник недоступен";
      u = selected;
    }
    if (this.result) return "Матч завершён";
    if (
      m.kind === "betKey" &&
      e.obj(e.g.Te).enabled &&
      ["LEFT", "RIGHT", "UP", "DOWN"].includes(m.key)
    ) {
      const event =
        e.g["EVENT_PLAYER_ARROW_" + m.key + "_" + (m.held ? "DOWN" : "UP")];
      e.fire(
        "player",
        event,
        { GetTriggerPlayer: p.id, GetTriggerEventId: event },
        (r) => r.player === p.id,
      );
      return;
    }
    if (m.kind === "dialog") {
      const d = e.obj(p.dialog);
      if (!d.buttons?.includes(m.button)) return;
      p.dialog = 0;
      const ctx = {
        GetTriggerPlayer: p.id,
        GetClickedDialog: d.id,
        GetClickedButton: m.button,
      };
      e.fire("button", m.button, ctx);
      e.fire("dialog", d.id, ctx);
      return;
    }
    if (m.kind === "draft") return this.draftChoice(i, m.id);
    if (this.drafting && m.kind !== "chat") return;
    if (!u && m.kind !== "chat") return;
    if (m.kind === "tactic") {
      const seller = this.tactician();
      if (!seller || seller.id !== m.target || !seller.stockUnits.has(m.id)) return "Область тактика недоступна";
      const token = e.api.CreateUnit(p.id, four(m.id), seller.x, seller.y, seller.facing);
      // This shop issues tactic tokens. The generic tavern sale handler removes non-hero tokens.
      e.process(e.g.lb, {
        GetTriggerUnit:seller.id, GetTriggerPlayer:seller.owner, GetTriggerEventId:e.g.EVENT_PLAYER_UNIT_SELL,
        GetSellingUnit:seller.id, GetSoldUnit:token, GetBuyingUnit:u.id,
      });
      return;
    }
    if (m.kind === "skip") {
      if (!this.prep()) return;
      this.ready.add(i);
      return;
    }
    if (m.kind === "chat") {
      const txt = String(m.text || "")
        .trim()
        .slice(0, 180);
      if (txt) {
        if (txt.startsWith("-")) e.chat(p.id, txt);
        else e.notice(this.roster[i].name + " · " + txt);
      }
      return;
    }
    if (m.kind === "learn") {
      if (!e.api.learn(u.id, four(String(m.id || ""))))
        return "Не хватает очков или уровня героя";
      return;
    }
    if (m.kind === "research") {
      const a = this.upgrades(i).find((v) => v.id === m.id);
      if (!a || a.locked || a.level >= a.max) return "Улучшение недоступно";
      if ((p.state[2] || 0) < a.cost) return "Не хватает душ";
      const id = four(a.id);
      e.api.SetPlayerState(p.id, 2, p.state[2] - a.cost);
      p.tech[id] = a.level + 1;
      for (const z of e.units.values())
        if (z.owner === p.id) e.api.invalidate(z);
      const panel = e.g.da[i + 1];
      e.event("RESEARCH_FINISH", panel, {
        GetResearchingUnit: panel,
        GetResearched: id,
      });
      return;
    }
    if (m.kind === "quickbuy") {
      e.g.Ix[i + 1] = !e.g.Ix[i + 1];
      return;
    }
    if (u.dead || u.hidden) return "Герой недоступен";
    const panel = e.obj(e.g.da[i + 1]);
    const carrier = m.bag && panel.inventory ? panel : u;
    const validSlot = Number.isInteger(m.slot) && m.slot >= 0 && m.slot < 6;
    if (m.kind === "buy") {
      const d = data.items[m.id],
        shop = this.shops().find((s) => s.stockItems.has(m.id));
      if (!d || !shop) return "Товар недоступен";
      const gold = d.goldcost || 0,
        souls = d.lumbercost || 0;
      if ((p.state[1] || 0) < gold || (p.state[2] || 0) < souls)
        return "Не хватает золота или душ";
      const restocks = (shop.restocks.get(m.id) || []).filter(
        (t) => t > e.time + 1e-8,
      );
      const maximum = Number(d.stockMax) || 1;
      if (restocks.length >= maximum) return "Товар пополняется";
      const refill = Number(d.stockRegen) || 0;
      if (refill > 0) {
        restocks.push((restocks.at(-1) || e.time) + refill);
        shop.restocks.set(m.id, restocks);
      }
      const recipient = carrier;
      e.api.SetPlayerState(p.id, 1, (p.state[1] || 0) - gold);
      e.api.SetPlayerState(p.id, 2, (p.state[2] || 0) - souls);
      const it = e.api.CreateItem(four(m.id), u.x, u.y);
      e.api.SetItemUserData(it, i + 1);
      e.event("SELL_ITEM", shop.id, {
        GetSellingUnit: shop.id,
        GetBuyingUnit: recipient.id,
        GetSoldItem: it,
      });
      if (e.items.has(it)) e.api.UnitAddItem(recipient.id, it);
      return;
    }
    if (["drop", "sell", "transfer", "use"].includes(m.kind)) {
      if (!validSlot) return;
      const id = carrier.inventory[m.slot];
      if (!id) return "Пустая ячейка";
      const it = e.obj(id);
      if (m.kind === "drop") {
        e.api.UnitRemoveItem(carrier.id, id);
        e.api.SetItemPosition(id, u.x + 40, u.y);
        return;
      }
      if (m.kind === "transfer") {
        const dest = carrier === u ? panel : u;
        if (!dest.inventory?.includes(0)) return "Нет свободной ячейки";
        e.api.UnitRemoveItem(carrier.id, id);
        e.api.UnitAddItem(dest.id, id);
        return;
      }
      if (m.kind === "sell") {
        if (!it.def.pawnable) return "Предмет нельзя продать";
        const value = Math.floor((it.def.goldcost || 0) * 0.5);
        e.api.RemoveItem(id);
        e.api.SetPlayerState(p.id, 1, (p.state[1] || 0) + value);
        return;
      }
      if (carrier !== u) return "Переложите предмет герою";
      const t = e.units.get(m.target) || e.items.get(m.target);
      return e.api.useItem(
        u.id,
        id,
        t?.id || 0,
        t?.x ?? (Number.isFinite(m.x) ? m.x : u.x),
        t?.y ?? (Number.isFinite(m.y) ? m.y : u.y),
      )
        ? undefined
        : "Предмет сейчас недоступен";
    }
    if (movementOrders.has(m.kind)) return this.movementOrder(u, m);
    if (m.kind === "cast") {
      const a = this.abilityInfo(u).find((a) => a.id === m.id && !a.passive);
      if (!a) return "Способность недоступна";
      const def = data.abilities[a.id];
      const instant = a.point === 0 || !a.range;
      const t = instant ? null : e.units.get(m.target);
      if (!t && a.point === 1 && !["KHrd", "ZKtw", "JNfb"].includes(def?.code))
        return "Выберите цель для способности";
      const x = instant ? u.x : (t?.x ?? (Number.isFinite(m.x) ? m.x : u.x)),
        y = instant ? u.y : (t?.y ?? (Number.isFinite(m.y) ? m.y : u.y));
      const outOfRange =
        !instant &&
        a.range > 0 &&
        !a.direction &&
        Math.hypot(x - u.x, y - u.y) > a.range + SPELL_CAST_TOLERANCE;
      if (u.manualHold && outOfRange) {
        if (a.cd) return "Способность перезаряжается";
        if (u.mp < a.mp) return "Не хватает маны";
        return "Вне дальности · H удерживает позицию";
      }
      if (!a.cd && u.mp >= a.mp && !u.paused && outOfRange) {
        this.orders.delete(u.id);
        u.pendingCast = { id: a.id, target: t?.id || 0, x, y, range: a.range };
        u.target = 0;
        u.goal = null;
        u.route = null;
        return;
      }
      u.pendingCast = null;
      if (!e.api.cast(u.id, a.id, t?.id || 0, x, y)) {
        if (a.cd) return "Способность перезаряжается";
        if (u.mp < a.mp) return "Не хватает маны";
        if (def?.code === "KHrd") return "Рядом нет подходящего союзника для посадки";
        if (def?.code === "ZKtw") return "Рядом нет подходящего союзника для буксира";
        return "Цель вне радиуса или герой обездвижен";
      }
      u.goal = null;
      u.route = null;
      u.target = 0;
      u.manualTarget = false;
      u.goalStuck = 0;
      if (displacementCodes.has(def?.code)) {
        this.orders.delete(u.id);
        u.manualHold = false;
        u.order = 0;
      } else if (u.manualHold) {
        u.order = data.orders.holdposition;
      } else {
        this.orders.delete(u.id);
        u.order = 0;
      }
      return;
    }
  }
  movementOrder(u, input) {
    const e = this.e;
    if (u.paused && input.kind !== "stop") return;
    const order = { kind: input.kind };
    if (["move", "attack"].includes(input.kind)) {
      const target = e.units.get(input.target) || e.items.get(input.target) || e.destructibles.get(input.target);
      if (target && !target.dead && !target.hidden && !target.carrier &&
          (target.kind !== "unit" || e.api.IsUnitEnemy(target.id, u.owner))) {
        order.target = target.id;
      }
    }
    if (!order.target && Number.isFinite(input.x) && Number.isFinite(input.y)) {
      [order.x, order.y] = this.destination(input.x, input.y);
    }
    if (!["stop", "hold"].includes(order.kind) && !order.target && order.x === undefined) return;

    const active = this.orders.get(u.id);
    if (input.queue === true && active && active.serial === u.orderSerial) {
      if (active.queue.length >= orderQueueLimit) return "Очередь приказов заполнена";
      active.queue.push(order);
      return;
    }
    this.issueMovement(u, order, []);
  }
  issueMovement(u, order, queue, origin = { x: u.x, y: u.y }) {
    const e = this.e;
    let issued;
    if (order.kind === "stop" || order.kind === "hold") {
      issued = e.api.IssueImmediateOrder(u.id, order.kind === "hold" ? "holdposition" : "stop");
      if (issued && order.kind === "hold") u.manualHold = true;
    } else if (order.kind === "face") {
      if (Number.isFinite(order.x) && Number.isFinite(order.y)) {
        const dx = order.x - u.x,
          dy = order.y - u.y;
        if (dx * dx + dy * dy > 1)
          u.facing = (Math.atan2(dy, dx) * 180) / Math.PI;
      }
      u.goal = null;
      u.route = null;
      u.order = u.manualHold ? data.orders.holdposition : 0;
      return true;
    } else if (order.target) {
      const t = e.obj(order.target);
      if (!t.kind || t.dead || t.hidden || t.carrier ||
          (t.kind === "unit" && !e.api.IsUnitEnemy(t.id, u.owner))) return false;
      issued = e.api.IssueTargetOrder(u.id, t.kind === "item" ? "smart" : "attack", t.id);
    } else {
      if (
        (order.kind === "move" || order.kind === "moveOnly") &&
        !u.goal &&
        Math.hypot(order.x - u.x, order.y - u.y) < 42
      ) {
        const dx = order.x - u.x,
          dy = order.y - u.y;
        if (dx * dx + dy * dy > 1)
          u.facing = (Math.atan2(dy, dx) * 180) / Math.PI;
        return true;
      }
      const pointOrder = order.kind === "patrol" ? "patrol" : (order.kind === "move" || order.kind === "moveOnly") ? "move" : "attack";
      issued = e.api.IssuePointOrder(u.id, pointOrder, order.x, order.y);
    }
    if (!issued) return false;
    this.orders.set(u.id, { order, queue, origin, owner: u.owner, serial: u.orderSerial });
    return true;
  }
  advanceOrders() {
    const e = this.e;
    for (const [id, active] of this.orders) {
      const u = e.units.get(id);
      if (!u || u.dead || u.owner !== active.owner || u.orderSerial !== active.serial) {
        this.orders.delete(id);
        continue;
      }
      if (u.paused) continue;
      const { order, queue, origin } = active;
      if ((order.kind === "hold" && !queue.length) || u.goal || (order.target && u.target === order.target)) continue;
      this.orders.delete(id);
      while (queue.length) {
        if (this.issueMovement(u, queue.shift(), queue)) break;
      }
      if (!this.orders.has(id) && order.kind === "patrol")
        this.issueMovement(u, { kind: "patrol", ...origin }, [], { x: order.x, y: order.y });
    }
  }
  destination(x, y) {
    const e = this.e,
      r = e.obj(e.g.bj_mapInitialPlayableArea);
    return [clamp(x, r.x1, r.x2), clamp(y, r.y1, r.y2)];
  }
  bot(i) {
    const u = this.hero(i);
    if (!u || u.dead) return;
    const skills = list(u.def.heroAbilList);
    if (u.skillPoints)
      for (const id of [
        skills[3],
        skills[0],
        skills[1],
        skills[2],
        skills[4],
      ].filter(Boolean))
        if (this.e.api.learn(u.id, four(id))) break;
    if (this.prep()) {
      this.ready.add(i);
      if (this.buys.get(i) !== this.e.g.Vr) {
        const owns = (id) => u.inventory.some((h) => this.e.obj(h).type === id);
        const purchases =
          this.e.g.Vr <= 1
            ? ["I04J", "I04Q"]
            : ["I032", "I08P", "I04K", "I04L", "I04Y"];
        for (const id of purchases) {
          const upgraded = owns("I001");
          if (id === "I032" && (upgraded || owns("I003"))) continue;
          if (id !== "I032" && this.boughtItems?.get(i)?.has(id)) continue;
          if (!u.inventory.includes(0)) break;
          const error = this.command(i, { kind: "buy", id });
          if (!error) {
            this.boughtItems ??= new Map();
            if (!this.boughtItems.has(i)) this.boughtItems.set(i, new Set());
            this.boughtItems.get(i).add(id);
          }
        }
        const recipe = u.inventory.findIndex(
          (h) => this.e.obj(h).type === "I003",
        );
        if (recipe >= 0) this.command(i, { kind: "use", slot: recipe });
        for (const id of ["R002", "R001", "R000", "R006"])
          this.command(i, { kind: "research", id });
        this.buys.set(i, this.e.g.Vr);
      }
      return;
    }
    const target = this.e.api.nearest(u, 1100);
    if (target) {
      if (!u.target) this.command(i, { kind: "attack", target: target.id });
      const spell = this.abilityInfo(u).find(
        (a) => !a.passive && !a.cd && a.mp <= u.mp,
      );
      if (spell)
        this.command(i, { kind: "cast", id: spell.id, target: target.id });
    }
  }
  tick() {
    if (this.result) return;
    const e = this.e;
    e.tick(DT);
    this.advanceOrders();
    this.frame++;
    if (this.drafting) {
      if (this.frame % 15 === 0)
        this.roster.forEach((p, i) => {
          if (!p.bot || !this.mayDraft(i)) return;
          const temporarilyBanned = [];
          data.heroes.forEach((id, j) => {
            if (!mainRoster.includes(id) && !e.g.Ln[j + 1]) {
              e.g.Ln[j + 1] = true;
              temporarilyBanned.push(j + 1);
            }
          });
          try {
            e.invoke(e.f.O2, e.players[i]);
          } finally {
            for (const j of temporarilyBanned) e.g.Ln[j] = false;
          }
        });
      this.drafting = !this.roster.every(
        (p, i) => this.hero(i) && !this.hero(i).hidden,
      );
      if (this.drafting) return;
    }
    if (this.frame % 15 === 0) {
      for (let i = 0; i < this.roster.length; i++)
        if (this.roster[i].bot) this.bot(i);
    }
    if (this.ready.size === this.roster.length && this.prep()) {
      this.ready.clear();
      for (
        let j = 0;
        j < 3200 && this.prep() && e.api.TimerGetRemaining(e.g.nr) > 1;
        j++
      )
        e.tick(DT);
      e.events.length = 0;
    }
    if (this.prevWave !== e.g.Vr || !this.prep()) {
      this.ready.clear();
      this.prevWave = e.g.Vr;
    }
    if (
      !this.result &&
      e.g.Dr &&
      !e.g.Wa &&
      e.defeatTimer &&
      e.schedules.has(e.defeatTimer) &&
      !e.results
    ) {
      e.defeatPendingAt ??= e.time;
      if (e.time - e.defeatPendingAt >= 0.25) {
        e.schedules.delete(e.defeatTimer);
        e.invoke(e.f.q0);
      }
    }
    const results = e.results || {};
    if (this.roster.every((p, i) => results[i] !== undefined))
      this.result = Object.values(results).some((r) => r === 0)
        ? "victory"
        : "defeat";
  }
  snapshot() {
    const e = this.e;
    if (this.drafting)
      return {
        phase: "draft",
        wave: 1,
        time: n(e.time - this.started),
        fx: [],
        units: [],
        loot: [],
        players: this.roster.map((p, i) => ({
          name: p.name,
          hero: this.hero(i)?.type,
          turn: this.mayDraft(i),
        })),
        draft: {
          ban: !!e.g.hn,
          round: e.g.Jn,
          available: this.heroPool.filter((id) =>
            e.invoke(e.f.v2, data.heroes.indexOf(id) + 1),
          ),
          banned: this.heroPool.filter((id) => e.g.Ln[data.heroes.indexOf(id) + 1]),
        },
        logs: e.logs.slice(-5),
      };
    const people = this.roster.map((p, i) => {
      const u = this.hero(i),
        pl = e.obj(e.players[i]);
      if (!u) return { name: p.name, hero: p.hero, dead: true };
      const s = e.api.calc(u),
        panel = e.obj(e.g.da[i + 1]);
      const inventory = (z) =>
        (z.inventory || Array(6).fill(0)).map((k) => {
          const it = e.obj(k);
          return it.id
            ? {
                id: it.type,
                count: it.charges || 0,
                cd: Math.max(
                  0,
                  (u.cooldowns["item-" + (it.def.cooldownID || it.type)] || 0) -
                    e.time,
                ),
              }
            : null;
        });
      return {
        name: p.name,
        hero: u.type,
        uid: u.id,
        dead: u.dead,
        level: u.level,
        xp: u.xp,
        points: u.skillPoints,
        hp: n(u.hp),
        hpMax: n(s.hp),
        mp: n(u.mp),
        mpMax: n(s.mp),
        gold: pl.state[1] || 0,
        souls: pl.state[2] || 0,
        atk: n(s.atk + ((u.def.dice1 || 1) * ((u.def.sides1 || 1) + 1)) / 2),
        armor: n(s.armor),
        range: n(s.attackRange || u.def.rangeN1 || 100),
        speed: n(s.speed),
        skills: this.abilityInfo(u),
        learn: list(u.def.heroAbilList).map((id) => {
          const lv = u.abilities[id] || 0;
          const soloEarlyE =
            e.soloExperiments?.zakirovSoloLevel1E &&
            u.type === "H00F" &&
            id === "ZK03" &&
            lv === 0;
          return {
            id,
            level: lv,
            req: soloEarlyE
              ? 1
              : (Number(data.abilities[id]?.reqLevel) || 1) +
                lv * (data.abilities[id]?.levelSkip || 2),
            max: data.abilities[id]?.levels || 1,
            passive: isPassive(data.abilities[id]),
            key: String(data.abilities[id]?.Hotkey || "").split(",")[0].toUpperCase(),
          };
        }),
        inv: inventory(u),
        bag: inventory(panel),
        research: this.upgrades(i),
        quick: !!e.g.Ix[i + 1],
        ready: this.ready.has(i),
        hold: !!u.manualHold,
        ...(u.dead && u.deathRecap ? { deathRecap: u.deathRecap } : {}),
        bet:
          e.obj(e.g.Te).enabled && !e.g.HH[i + 1]
            ? { side: e.g.FH[i + 1], gold: e.g.fH[i + 1] }
            : null,
        dialog: pl.dialog
          ? {
              id: pl.dialog,
              title: ru(e.obj(pl.dialog).message),
              buttons: (e.obj(pl.dialog).buttons || []).map((h) => ({
                id: h,
                text: ru(e.obj(h).text),
              })),
            }
          : null,
      };
    });
    const heroIds = new Set(people.map((p) => p.uid));
    const locations = people
      .map((p) => e.obj(p.uid))
      .filter((u) => Number.isFinite(u.x));
    const nearPlayers = (entity, radius) =>
      locations.some(
        (u) =>
          Math.abs(u.x - entity.x) < radius &&
          Math.abs(u.y - entity.y) < radius,
      );
    const units = [];
    const erebRay = [];
    for (const u of e.units.values()) {
      const player = e.obj(u.owner).index;
      // Vev emits h05V at 0.094 s intervals. n8v removes each front at a crystal.
      if (e.g.Vr === 25 && e.g.Zd && player === 11 && u.type === "h05V" && !u.dead) {
        const angle = u.facing * Math.PI / 180;
        erebRay.push({ id: -100 - erebRay.length, x: n(u.x - 100 * Math.cos(angle)),
          y: n(u.y - 100 * Math.sin(angle)), z: 50, tx: n(u.x), ty: n(u.y), tz: 50,
          color: [1, 0.25, 0.08], alpha: 0.9 });
      }
      if (scenery[u.type] && !u.hidden && !u.dead) {
        units.push({
          id: u.id,
          t: u.type,
          p: player,
          x: n(u.x),
          y: n(u.y),
          f: n(u.facing),
          h: n(u.hp),
          m: n(e.api.calc(u).hp),
          form:
            u.type === "h016" && u.alpha !== undefined
              ? "echo"
              : scenery[u.type],
          ...(u.type === "n02S" ? { locked: u.tint === 0x64ffff } : {}),
          ...(u.type === "h02P" ? { ttl: Math.max(0, Math.round((15 - (e.time - u.spawned)) * 10) / 10) } : {}),
          size: u.scale,
          dead: false,
        });
        continue;
      }
      if (
        u.hidden ||
        ((u.abilities.Aloc || u.alpha === 0 || u.def.file === "_") &&
          !heroIds.has(u.id)) ||
        (!heroIds.has(u.id) &&
          ((u.dead && e.time - u.deadAt > 1.3) ||
            (!u.def.weapsOn && !visibleSupport.has(u.type)) ||
            u.stockItems.size ||
            u.stockUnits.size ||
            player === 15))
      )
        continue;
      const s = e.api.calc(u);
      const st = [];
      if (u.buffs.stun) st.push("stun");
      if (u.buffs.root) st.push("root");
      if (u.buffs.silence) st.push("silence");
      if (u.buffs.slow) st.push("slow");
      if (u.buffs.poison || u.buffs.dot) st.push("poison");
      if (u.buffs.hpShield?.power > 0 || u.buffs.magicShield?.power > 0 || u.invul) st.push("shield");
      units.push({
        id: u.id,
        t: u.type,
        p: player,
        ...(st.length && { st }),
        control:
          player < 6 && !heroIds.has(u.id)
            ? { name: ru(u.def.Name), mp: n(u.mp), skills: this.abilityInfo(u) }
            : null,
        x: n(u.x),
        y: n(u.y),
        f: n(u.facing),
        h: n(u.hp),
        m: n(s.hp),
        a: u.animation,
        seq: u.attackSerial,
        ...(u.attackPeriod && { attackPeriod: u.attackPeriod }),
        ...(u.type === "O006" && u.abilities.A077 ? { spinning: true } : {}),
        z: n(u.fly),
        boss:
          player === 11 &&
          (u.user === 1 ||
            u.user === 2 ||
            ((e.g.Vr || 0) % 5 === 0 && s.hp > 2000)),
        size: u.scale,
        r: Number(u.def?.collision) || 16,
        dead: u.dead,
        ...(u.manualHold && { hold: true }),
        ...(player === 11 && u.def?.weapTp1 && u.def.weapTp1 !== "normal" && { ranged: true }),
        ...(u.timedLifeUntil > e.time && { ttl: Math.max(0, Math.round((u.timedLifeUntil - e.time) * 10) / 10) }),
        ...(u.buffs?.honeyDot?.until > e.time && { honeyLeft: Math.round((u.buffs.honeyDot.until - e.time) * 10) / 10 }),
        ...(u.abilities.TZ02 && { belly: 1 + 0.4 * (u.level - 1) / 49 }),
        ...(u.abilities.TZ01 && { friendAura: true }),
        ...(u.buffs.motherGuard && { motherGuard: true }),
        ...(u.busMission && { busAway: true }),
        ...(u.buffs.busPassenger && { busPassenger: true }),
        ...(u.buffs.windwalk && { invis: true }),
        ...(u.buffs.hpShield?.power > 0 && { shield: Math.round(u.buffs.hpShield.power) }),
        ...(u.customForm && { form: u.customForm }),
        ...(u.ponoMarks?.size && { mark: Math.max(0, Math.ceil(Math.max(...u.ponoMarks.values()) - e.time - 1e-8)) }),
      });
    }
    const loot = [...e.items.values()]
      .filter((it) => !it.carrier && nearPlayers(it, 2800))
      .slice(-200)
      .map((it) => ({ id: it.id, t: it.type, x: n(it.x), y: n(it.y) }));
    const timer = e.obj(e.currentTimer);
    const ready = this.prep();
    const board = e.obj(e.visibleBoard);
    const safeRect = e.g.sd
      ? e.obj(e.g[["", "zE", "ZE", "vX", "eX"][e.g.Qd]])
      : null;
    const props = [...e.destructibles.values()]
        .filter(
          (d) =>
            !d.dead && !d.hidden && propForms[d.type] && nearPlayers(d, 1600),
        )
        .map((d) => ({
          id: d.id,
          t: d.type,
          x: n(d.x),
          y: n(d.y),
          f: n(d.facing),
          form: propForms[d.type],
          size: d.scale,
        }));
    const seller = this.tactician();
    if (seller) props.push({
      id:seller.id, t:seller.type, x:n(seller.x), y:n(seller.y), f:n(seller.facing),
      size:seller.scale, form:"tactician",
      areas:[...seller.stockUnits].map(id => ({id, name:ru(data.units[id].Tip)})),
    });
    for (const m of e.busMissions || []) {
      props.push({
        id: -5000 - m.id,
        t: "H018",
        x: n(m.x),
        y: n(m.y),
        f: n(m.facing),
        size: 1,
        form: "liaz_bus",
      });
    }
    for (const m of e.ladaMissions || []) {
      props.push({
        id: -6000 - m.id,
        t: "H024",
        x: n(m.x),
        y: n(m.y),
        f: n(m.facing),
        size: 1,
        form: "zhiguli",
      });
    }
    return {
      wave: clamp(e.g.Vr || 1, 1, 30),
      waveName: ru(data.waveNames[clamp((e.g.Vr || 1) - 1, 0, 29)]),
      phase:
        this.result || (ready ? "prep" : e.g.Jr || e.g.vi ? "duel" : "battle"),
      left: ready
        ? Math.ceil(e.api.TimerGetRemaining(e.g.nr))
        : timer.visible
          ? Math.ceil(e.api.TimerGetRemaining(timer.timer))
          : 0,
      time: n(e.time - this.started),
      altars: e.g.tB || 0,
      safeZone:
        safeRect?.kind === "rect"
          ? {
              x1: safeRect.x1,
              y1: safeRect.y1,
              x2: safeRect.x2,
              y2: safeRect.y2,
            }
          : null,
      pulses: !!e.g.Ud,
      remaining: Math.max(0, e.g.bD || 0),
      portals:
        e.g.Vr === 26
          ? [
              [64, 2624],
              [-1984, 576],
              [1734, 1224],
            ].map(([x, y], j) => ({ x, y, closed: !!e.g.Ad[j + 1] }))
          : null,
      clans: this.settings.mode > 1 ? [e.g.PD || 0, e.g.qD || 0] : null,
      winningClan:
        this.settings.mode > 1
          ? e.g.PD === e.g.qD
            ? 0
            : e.g.PD > e.g.qD
              ? 1
              : 2
          : null,
      fighters: e.obj(e.g.Te).enabled
        ? [1, 2].map((j) => e.obj(e.obj(e.g.ui[j]).owner).name || "Гладиатор")
        : null,
      board: board.visible
        ? {
            title: ru(board.title),
            rows: Array.from(
              { length: Math.min(16, board.rows || 0) },
              (_, r) =>
                Array.from(
                  { length: Math.min(16, board.columns || 0) },
                  (_, c) =>
                    ru(e.obj(board.cells?.get(r + "," + c)).value) || "",
                ),
            ),
          }
        : null,
      props,
      ...(erebRay.length && { erebRay }),
      beams: [...e.lightnings.values()]
        .filter((l) => l.alpha > 0)
        .map((l) => ({
          id: l.id,
          x: l.x,
          y: l.y,
          z: l.z,
          tx: l.tx,
          ty: l.ty,
          tz: l.tz,
          color: l.color,
          alpha: l.alpha,
        })),
      players: people,
      units,
      loot,
      fx: e.events.splice(0, 450).slice(-75),
      shops: this.shops().map((s) => {
        const restocks = {};
        for (const [id, times] of s.restocks || []) {
          const active = times.filter((t) => t > e.time + 1e-8);
          const max = Number(data.items[id]?.stockMax) || 1;
          if (active.length >= max)
            restocks[id] = Math.max(1, Math.ceil(active[0] - e.time));
        }
        return {
          id: s.type,
          name: ru(s.def.Name),
          items: [...s.stockItems],
          ...(Object.keys(restocks).length && { restocks }),
        };
      }),
      rules: {
        mages: (e.g.tc || 1) === 1,
        barrels: e.g.Uc || 2,
        altars: (e.g.Yc || 1) === 1,
      },
      logs: e.logs.slice(-14),
      result: this.result,
    };
  }
}
module.exports = { Match, DT };
