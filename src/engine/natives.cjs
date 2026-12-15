"use strict";
const { data, raw, clean, orderNames, groundHeight } = require("./data.cjs");
module.exports = function natives(e) {
  const obj = (h) => e.obj(h),
    make = (k, v) => e.make(k, v),
    run = (f) => e.invoke(f),
    p = (i) => e.players[i] || 0;
  const within = (a, r) =>
    a.x >= r.x1 && a.x <= r.x2 && a.y >= r.y1 && a.y <= r.y2;
  const members = (id) => obj(id).members || new Set();
  function collect(group, iter, predicate, filter) {
    const set = members(group);
    set.clear();
    for (const u of iter) {
      if (
        predicate(u) &&
        (!filter || e.withContext({ GetFilterUnit: u.id }, () => run(filter)))
      )
        set.add(u.id);
    }
  }
  const enumerate = (iter, key, cb) => {
    for (const id of [...iter]) e.withContext({ [key]: id }, () => run(cb));
  };
  const mkrect = (x1, y1, x2, y2) => make("rect", { x1, y1, x2, y2 });
  const world = mkrect(-4096, -4096, 4096, 4096);
  const timed = (dest, text) => e.notice(text, dest === p(0) ? 0 : dest);
  function destroyTrigger(h) {
    const t = obj(h);
    t.enabled = false;
    for (const [k, r] of t.regs || []) e.registrations.get(k)?.delete(r);
    for (const timer of t.timers || []) {
      e.schedules.delete(timer);
      e.handles.delete(timer);
    }
    e.handles.delete(h);
  }
  const state = (h, key, value) => {
    const a = obj(h);
    if (!a.state) return;
    const before = a.state[key] || 0;
    a.state[key] = Math.trunc(value);
    if (a.state[key] === before) return;
    e.fire(
      "playerState",
      h,
      { GetTriggerPlayer: h },
      (r) =>
        r.state === key &&
        [
          value < r.value,
          value <= r.value,
          value === r.value,
          value >= r.value,
          value > r.value,
          value !== r.value,
        ][r.op],
    );
  };
  const rectChange = (h, x1, y1, x2, y2) =>
    Object.assign(obj(h), { x1, y1, x2, y2 });
  const hash = (s) => {
    let n = 2166136261;
    for (const b of Buffer.from(String(s).toUpperCase().replace(/\//g, "\\")))
      n = Math.imul(n ^ b, 16777619);
    return n | 0;
  };
  const fog = new Map();
  function visible(x, y, player) {
    let state;
    for (const mod of fog.values())
      if (mod.on && mod.p === player && within({ x, y }, mod.r))
        state = mod.state;
    if (state === 4) return true;
    for (const u of e.units.values())
      if (
        !u.dead &&
        !u.hidden &&
        u.owner === player &&
        Math.hypot(u.x - x, u.y - y) <= (u.def.sight ?? 0)
      )
        return true;
    return false;
  }
  const api = {
    GetHandleId: (x) => (typeof x === "number" ? x : 0),
    InitHashtable: () => make("hash", { values: new Map() }),
    FlushChildHashtable: (h, k) => obj(h).values?.delete(k),
    StringHash: hash,
    StringLength: (s) => Buffer.byteLength(String(s || "")),
    SubString: (s, a, b) =>
      Buffer.from(String(s || ""))
        .subarray(Math.max(0, a), Math.max(0, b))
        .toString(),
    GetLocalizedString: (s) => s,
    GetLocalizedHotkey: (s) => String(s || "").charCodeAt(0) || 0,
    I2S: (x) => String(Math.trunc(x || 0)),
    I2R: Number,
    R2I: Math.trunc,
    S2I: (s) => parseInt(s, 10) || 0,
    S2R: (s) => parseFloat(s) || 0,
    R2SW: (v, w, prec) => Number(v).toFixed(Math.max(0, Math.min(12, prec))),
    MathRound: Math.round,
    Sin: Math.sin,
    Cos: Math.cos,
    Atan2: Math.atan2,
    Tan: Math.tan,
    SquareRoot: (x) => Math.sqrt(Math.max(0, x)),
    Pow: Math.pow,
    Deg2Rad: (x) => (x * Math.PI) / 180,
    Rad2Deg: (x) => (x * 180) / Math.PI,
    GetRandomInt: (a, b) => e.int(a, b),
    GetRandomReal: (a, b) => a + e.random() * (b - a),
    OrderId2String: (id) => orderNames[id] || "",
    VersionGet: () => 1,
    Player: p,
    GetPlayerId: (h) => obj(h).index ?? -1,
    GetLocalPlayer: () => p(0),
    GetBJMaxPlayers: () => 12,
    GetBJMaxPlayerSlots: () => 16,
    GetBJPlayerNeutralVictim: () => 13,
    GetPlayerNeutralAggressive: () => 12,
    GetPlayerController: (h) => obj(h).controller ?? 3,
    GetPlayerSlotState: (h) => (obj(h).active ? 1 : 0),
    GetPlayerName: (h) => obj(h).name || "",
    SetPlayerName: (h, n) => {
      obj(h).name = n;
    },
    SetPlayerController: () => {},
    GetPlayerState: (h, k) => obj(h).state?.[k] || 0,
    SetPlayerState: state,
    SetPlayerTeam: (h, t) => {
      obj(h).team = t;
    },
    SetPlayerHandicapXP: (h, r) => {
      obj(h).xpRate = r;
    },
    SetPlayerAbilityAvailable: (h, id, on) => {
      if (obj(h).available) obj(h).available[raw(id)] = !!on;
    },
    GetPlayerTechCount: (h, id) => obj(h).tech?.[id] || 0,
    GetPlayerTechResearched: (h, id) => obj(h).tech?.[id] || 0,
    GetPlayerTechMaxAllowed: (h, id) => obj(h).maxTech?.[id] ?? -1,
    SetPlayerTechMaxAllowed: (h, id, count) => {
      if (obj(h).maxTech) obj(h).maxTech[id] = count;
    },
    SetPlayerTechResearched: (h, id, count) => {
      if (!obj(h).tech || obj(h).tech[id] === count) return;
      obj(h).tech[id] = count;
      for (const unit of e.units.values())
        if (unit.owner === h) e.api.invalidate(unit);
    },
    SetPlayerAlliance: (a, b, mode, on) => {
      if (mode === 0 && obj(a).alliances) obj(a).alliances[b] = !!on;
    },
    IsPlayerAlly: (a, b) =>
      a === b ||
      (obj(a).alliances?.[b] ??
        ((obj(a).index < 8 && obj(b).index < 8) ||
          obj(a).index === 15 ||
          obj(b).index === 15)),
    IsPlayerEnemy: (a, b) => !api.IsPlayerAlly(a, b),
    GetGameDifficulty: () => e.difficulty ?? 1,
    SetGameDifficulty: (d) => {
      e.difficulty = d;
    },
    GetDefaultDifficulty: () => 1,
    GetGameSpeed: () => 3,
    GetFloatGameState: () => e.clock,
    SetTimeOfDayScale: (scale) => {
      e.dayScale = scale;
    },
    SetFloatGameState: (k, v) => {
      e.clock = v;
    },
    RemovePlayer: (h, result) => {
      if (obj(h).index < 6) {
        e.results ??= {};
        e.results[obj(h).index] = result;
      }
    },
    EndGame: () => {
      e.ended = true;
    },
    Location: (x, y) => make("location", { x, y }),
    GetLocationX: (h) => obj(h).x || 0,
    GetLocationY: (h) => obj(h).y || 0,
    GetLocationZ: (h) => {
      const loc = obj(h);
      return loc.kind === "location" ? groundHeight(loc.x, loc.y) : 0;
    },
    MoveLocation: (h, x, y) => Object.assign(obj(h), { x, y }),
    RemoveLocation: (h) => e.handles.delete(h),
    Rect: mkrect,
    GetWorldBounds: () => world,
    GetCameraBoundMinX: () => -2560,
    GetCameraBoundMaxX: () => 2432,
    GetCameraBoundMinY: () => -4096,
    GetCameraBoundMaxY: () => 3456,
    GetRectCenterX: (h) => (obj(h).x1 + obj(h).x2) / 2 || 0,
    GetRectCenterY: (h) => (obj(h).y1 + obj(h).y2) / 2 || 0,
    GetRectMinX: (h) => obj(h).x1 || 0,
    GetRectMinY: (h) => obj(h).y1 || 0,
    GetRectMaxX: (h) => obj(h).x2 || 0,
    GetRectMaxY: (h) => obj(h).y2 || 0,
    SetRect: rectChange,
    MoveRectTo: (h, x, y) => {
      const r = obj(h),
        w = (r.x2 - r.x1) / 2,
        d = (r.y2 - r.y1) / 2;
      rectChange(h, x - w, y - d, x + w, y + d);
    },
    RemoveRect: (h) => e.handles.delete(h),
    CreateRegion: () => make("region"),
    RegionAddRect: (h, r) => {
      obj(h).bounds = { ...obj(r) };
      e.regions.add(h);
    },
    CreateGroup: () => make("group", { members: new Set() }),
    GroupAddUnit: (g, u) => {
      if (u) members(g).add(u);
    },
    GroupRemoveUnit: (g, u) => members(g).delete(u),
    GroupClear: (g) => members(g).clear(),
    FirstOfGroup: (g) => members(g).values().next().value || 0,
    IsUnitInGroup: (u, g) => members(g).has(u),
    GroupEnumUnitsInRange: (g, x, y, r, f) =>
      collect(
        g,
        e.units.values(),
        (u) => !u.abilities.Aloc && (u.x - x) ** 2 + (u.y - y) ** 2 <= r * r,
        f,
      ),
    GroupEnumUnitsInRangeOfLoc: (g, l, r, f) =>
      api.GroupEnumUnitsInRange(g, obj(l).x, obj(l).y, r, f),
    GroupEnumUnitsInRect: (g, r, f) =>
      collect(
        g,
        e.units.values(),
        (u) => !u.abilities.Aloc && within(u, obj(r)),
        f,
      ),
    GroupEnumUnitsOfPlayer: (g, p, f) =>
      collect(g, e.units.values(), (u) => u.owner === p, f),
    GroupEnumUnitsOfType: (g, name, f) =>
      collect(
        g,
        e.units.values(),
        (u) => u.type === name || u.def?.Name === name,
        f,
      ),
    ForGroup: (g, cb) => enumerate(members(g), "GetEnumUnit", cb),
    CreateForce: () => make("force", { members: new Set() }),
    ForceAddPlayer: (g, p) => members(g).add(p),
    ForceRemovePlayer: (g, p) => members(g).delete(p),
    ForceClear: (g) => members(g).clear(),
    IsPlayerInForce: (p, g) => members(g).has(p),
    ForForce: (g, cb) => enumerate(members(g), "GetEnumPlayer", cb),
    ForceEnumPlayers: (g, f) => {
      for (const id of e.players)
        if (!f || e.withContext({ GetFilterPlayer: id }, () => run(f)))
          members(g).add(id);
    },
    Condition: (f) => f,
    Filter: (f) => f,
    DestroyFilter: () => {},
    DestroyBoolExpr: () => {},
    CreateTrigger: () =>
      make("trigger", {
        enabled: true,
        actions: [],
        conditions: [],
        regs: [],
        timers: [],
        count: 0,
      }),
    DestroyTrigger: destroyTrigger,
    TriggerAddAction: (h, fn) => {
      const ref = make("action");
      obj(h).actions?.push({ ref, fn });
      return ref;
    },
    TriggerRemoveAction: (h, ref) => {
      const t = obj(h);
      if (t.actions) t.actions = t.actions.filter((r) => r.ref !== ref);
      e.handles.delete(ref);
    },
    TriggerClearActions: (h) => {
      if (obj(h).actions) obj(h).actions = [];
    },
    TriggerAddCondition: (h, cond) => {
      obj(h).conditions?.push(cond);
      return h;
    },
    TriggerEvaluate: (h) => e.evaluate(h),
    TriggerExecute: (h) => e.execute(h),
    EnableTrigger: (h) => {
      obj(h).enabled = true;
    },
    DisableTrigger: (h) => {
      obj(h).enabled = false;
    },
    IsTriggerEnabled: (h) => !!obj(h).enabled,
    GetTriggerEvalCount: (h) => obj(h).count || 0,
    ExecuteFunc: (name) => e.invoke(e.f?.[name]),
    TriggerRegisterPlayerUnitEvent: (h, owner, ev, filter) =>
      e.register("playerUnit", ev, h, { owner, filter }),
    TriggerRegisterUnitEvent: (h, unit, ev) =>
      e.register("unit", ev, h, { unit }),
    TriggerRegisterDeathEvent: (h, id) => e.register("death", id, h),
    TriggerRegisterEnterRegion: (h, r, filter) =>
      e.register("enter", r, h, { filter }),
    TriggerRegisterLeaveRegion: (h, r, filter) =>
      e.register("leave", r, h, { filter }),
    TriggerRegisterPlayerChatEvent: (h, player, text, exact) =>
      e.register("chat", player, h, { text, exact }),
    TriggerRegisterPlayerEvent: (h, player, ev) =>
      e.register("player", ev, h, { player }),
    TriggerRegisterGameEvent: (h, ev) => e.register("game", ev, h),
    TriggerRegisterDialogButtonEvent: (h, b) => e.register("button", b, h),
    TriggerRegisterPlayerStateEvent: (h, p, state, op, value) =>
      e.register("playerState", p, h, { state, op, value }),
    TriggerRegisterUnitInRange: (h, unit, radius, filter) => {
      e.ranges.add({ h, unit, radius, filter, known: new Set() });
      return h;
    },
    CreateTimer: () => make("timer"),
    TimerStart: (h, delay, repeat, cb) => {
      if (cb && cb === e.f?.q0) e.defeatTimer = h;
      e.timer(h, delay, repeat, () => {
        e.withContext({ GetExpiredTimer: h }, () => run(cb));
        e.fire("expiry", h, { GetExpiredTimer: h });
      });
    },
    DestroyTimer: (h) => {
      e.schedules.delete(h);
      e.handles.delete(h);
    },
    PauseTimer: (h) => {
      obj(h).remaining = api.TimerGetRemaining(h);
      e.schedules.delete(h);
    },
    TimerGetRemaining: (h) =>
      Math.max(
        0,
        (e.schedules.get(h)?.time ?? e.time + (obj(h).remaining || 0)) - e.time,
      ),
    TriggerRegisterTimerExpireEvent: (h, t) => e.register("expiry", t, h),
    TriggerRegisterTimerEvent: (h, delay, repeat) => {
      const t = make("timer");
      obj(h).timers?.push(t);
      e.timer(t, delay, repeat, () => e.process(h, { GetExpiredTimer: t }));
      return t;
    },
    CreateTimerDialog: (t) => make("timerDialog", { timer: t }),
    TimerDialogSetTitle: (h, title) => {
      obj(h).title = clean(title);
    },
    TimerDialogDisplay: (h, on) => {
      obj(h).visible = !!on;
      if (on) e.currentTimer = h;
    },
    DisplayTextToPlayer: (dest, x, y, text) => timed(dest, text),
    DisplayTimedTextToPlayer: (dest, x, y, ttl, text) => timed(dest, text),
    DisplayTimedTextFromPlayer: (dest, x, y, ttl, text) => timed(dest, text),
    GetObjectName: (id) =>
      clean(
        (
          data.units[raw(id)] ||
          data.items[raw(id)] ||
          data.abilities[raw(id)] ||
          data.upgrades[raw(id)]
        )?.Name,
      ) || raw(id),
    CreateMultiboard: () => make("board", { cells: new Map() }),
    MultiboardSetRowCount: (h, n) => {
      obj(h).rows = n;
    },
    MultiboardSetColumnCount: (h, n) => {
      obj(h).columns = n;
    },
    MultiboardGetRowCount: (h) => obj(h).rows || 0,
    MultiboardGetColumnCount: (h) => obj(h).columns || 0,
    MultiboardGetItem: (h, row, col) => {
      const b = obj(h);
      if (!b.cells) return 0;
      const k = row + "," + col;
      if (!b.cells.has(k)) b.cells.set(k, make("cell"));
      return b.cells.get(k);
    },
    MultiboardSetItemValue: (h, v) => {
      obj(h).value = clean(v);
    },
    MultiboardSetTitleText: (h, v) => {
      obj(h).title = clean(v);
    },
    MultiboardDisplay: (h, on) => {
      obj(h).visible = on;
      if (on) e.visibleBoard = h;
    },
    LeaderboardDisplay: (h, on) => {
      obj(h).visible = on;
    },
    IsLeaderboardDisplayed: (h) => !!obj(h).visible,
    CreateFogModifierRect: (p, state, r) => {
      const h = make("fog");
      fog.set(h, { p, state, r: { ...obj(r) }, on: false });
      return h;
    },
    FogModifierStart: (h) => {
      if (fog.has(h)) fog.get(h).on = true;
    },
    FogModifierStop: (h) => {
      if (fog.has(h)) fog.get(h).on = false;
    },
    IsVisibleToPlayer: visible,
    IsLocationVisibleToPlayer: (l, p) => visible(obj(l).x, obj(l).y, p),
    IsFogEnabled: () => true,
    IsFogMaskEnabled: () => true,
    IsNoDefeatCheat: () => false,
    IsNoVictoryCheat: () => false,
    GetSoundFileDuration: () => 2000,
    AddSpecialEffect: (path, x, y) => {
      if (e.time > 0)
        e.fx(
          "spell",
          x,
          y,
          0,
          String(path).includes("Fire") ? "fire" : "arcane",
        );
      return 0;
    },
    AddSpecialEffectLoc: (s, l) => api.AddSpecialEffect(s, obj(l).x, obj(l).y),
    AddSpecialEffectTarget: (path, u) => {
      if (e.time > 0 && e.units.has(u))
        e.fx(
          "spell",
          obj(u).x,
          obj(u).y,
          u,
          path.includes("Heal") ? "heal" : "arcane",
        );
      return 0;
    },
    AddLightning: (name, vis, x, y, tx, ty) =>
      api.AddLightningEx(name, vis, x, y, 40, tx, ty, 40),
    AddLightningEx: (name, vis, x, y, z, tx, ty, tz) => {
      const h = make("lightning", {
        name,
        x,
        y,
        z,
        tx,
        ty,
        tz,
        alpha: 1,
        color: [0.5, 0.85, 1],
      });
      e.lightnings.set(h, obj(h));
      return h;
    },
    MoveLightningEx: (h, vis, x, y, z, tx, ty, tz) => {
      if (!e.lightnings.has(h)) return false;
      Object.assign(obj(h), { x, y, z, tx, ty, tz });
      return true;
    },
    MoveLightning: (h, vis, x, y, tx, ty) =>
      api.MoveLightningEx(h, vis, x, y, obj(h).z, tx, ty, obj(h).tz),
    DestroyLightning: (h) => {
      e.lightnings.delete(h);
      return e.handles.delete(h);
    },
    GetLightningColorA: (h) => obj(h).alpha || 0,
    SetLightningColor: (h, r, g, b, a) => {
      obj(h).alpha = a;
      obj(h).color = [r, g, b];
      return true;
    },
    DialogCreate: () => make("dialog", { buttons: [] }),
    DialogAddButton: (h, text, key) => {
      const b = make("button", { text: clean(text), key });
      obj(h).buttons?.push(b);
      return b;
    },
    DialogSetMessage: (h, t) => {
      obj(h).message = clean(t);
    },
    DialogClear: (h) => {
      const d = obj(h);
      for (const b of d.buttons || []) e.handles.delete(b);
      d.buttons = [];
    },
    GetClickedButton: () => e.context.GetClickedButton || 0,
    GetClickedDialog: () => e.context.GetClickedDialog || 0,
    TriggerRegisterDialogEvent: (h, d) => e.register("dialog", d, h),
    DialogDisplay: (p, h, on) => {
      obj(p).dialog = on ? h : 0;
    },
  };
  return api;
};
