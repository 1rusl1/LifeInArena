"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  vm = require("node:vm");
const { data, root, four, raw, clean } = require("./data.cjs");
const math = require("./natives.cjs");
const { createPathing } = require("./pathing.cjs");
const actors = require("./actors.cjs");
const combat = require("./combat.cjs");
const buildScenario = new vm.Script(
  zlib
    .gunzipSync(fs.readFileSync(path.join(root, "scenario.js.gz")))
    .toString(),
  { filename: "life-in-arena-3.9c.jass.js" },
).runInThisContext();
class Runtime {
  constructor(roster, seed = Date.now(), heroSkins = {}) {
    this.heroSkins = heroSkins;
    this.rosterSize = roster.length;
    this.handles = new Map();
    this.units = new Map();
    this.items = new Map();
    this.destructibles = new Map();
    this.lightnings = new Map();
    this.schedules = new Map();
    this.timerQueue = [];
    this.timerSerial = 0;
    this.registrations = new Map();
    this.regions = new Set();
    this.players = [];
    this.sequence = 1048576;
    this.time = 0;
    this.seed = seed >>> 0;
    this.context = {};
    this.events = [];
    this.revision = 0;
    this.logs = [];
    this.buffers = new Map();
    this.diagnostics = new Set();
    this.outcome = null;
    this.depth = 0;
    this.ranges = new Set();
    this.clock = 6;
    for (let i = 0; i < 16; i++)
      this.players.push(
        this.make("player", {
          index: i,
          name: roster[i]?.name || `Игрок ${i + 1}`,
          active: !!roster[i] || i >= 8,
          controller: i >= 8 || roster[i]?.bot ? 1 : 0,
          state: {},
          tech: {},
          maxTech: {},
          available: {},
          alliances: {},
          xpRate: 1,
        }),
      );
    this.orders = data.orders;
    this.nav = createPathing();
    this.api = { ...math(this), ...actors(this), ...combat(this) };
    this.scenario = buildScenario({
      native: (n, t) => this.native(n, t),
      array: (def) =>
        new Proxy(Object.create(null), { get: (obj, k) => obj[k] ?? def }),
    });
    this.g = this.scenario.globals;
    this.f = this.scenario.functions;
    this.invoke(this.f.config);
    this.preplaced = new Map();
    for (const [type, x, y, face, scale, life] of data.placedDestructibles) {
      const handle = this.api.CreateDestructable(four(type), x, y, face, scale);
      const prop = this.obj(handle);
      prop.hp = (prop.maxHp * Math.min(100, life)) / 100;
      prop.dead = prop.hp <= 0.405;
      this.nav.syncDestructible(prop);
      this.preplaced.set(
        [type, Math.round(x), Math.round(y)].join(","),
        handle,
      );
    }
    this.invoke(this.f.main);
    this.preplaced = null;
  }
  make(kind, fields = {}) {
    const id = ++this.sequence;
    this.handles.set(id, { id, kind, ...fields });
    return id;
  }
  obj(id) {
    return this.handles.get(id) || {};
  }
  random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  int(a, b) {
    return a + Math.floor(this.random() * (Math.max(a, b) - a + 1));
  }
  native(name, type) {
    if (this.api[name]) return this.api[name];
    if (name.startsWith("Convert")) return (n) => n;
    if (/^Save/.test(name))
      return (h, p, c, v) => {
        const table = this.obj(h).values;
        if (table) {
          if (!table.has(p)) table.set(p, new Map());
          table.get(p).set(c, v);
        }
        return true;
      };
    if (/^Load(?:Str|Real|Integer|Boolean|.*Handle)$/.test(name))
      return (h, p, c) =>
        this.obj(h).values?.get(p)?.get(c) ?? (type === "string" ? "" : 0);
    if (/^HaveSaved/.test(name))
      return (h, p, c) => !!this.obj(h).values?.get(p)?.has(c);
    if (/^RemoveSaved/.test(name))
      return (h, p, c) => this.obj(h).values?.get(p)?.delete(c);
    if (
      /^(Get(?:Trigger|Event|Spell|Enum|Filter|Killing|Dying|Learning|Learned|Manipulat|Sold|Sell|Buy|Leveling|Attacker|Expired|Entering|Leaving|Issu|Order(?:ed|Target|Point)|Summoned|Reviv|Changed|Changing|Construct|Researche|Researching|Trained|Rescuer))/.test(
        name,
      )
    )
      return () => this.context[name] ?? (type === "string" ? "" : 0);
    if (/^Create|^DialogAddButton|^QuestCreateItem/.test(name))
      return (...args) => this.make(name, { args });
    if (/^Destroy/.test(name)) return (id) => this.handles.delete(id);
    // Presentation primitives are consumed by the desktop renderer and have no simulation result.
    return () => (type === "string" ? "" : type === "boolean" ? false : 0);
  }
  withContext(context, callback) {
    const previous = this.context;
    this.context = { ...previous, ...context };
    try {
      return callback();
    } finally {
      this.context = previous;
    }
  }
  invoke(fn, ...args) {
    if (typeof fn !== "function") return 0;
    const result = fn(...args);
    if (!result?.next) return result;
    const context = { ...this.context };
    const resume = () =>
      this.withContext(context, () => {
        const r = result.next();
        if (!r.done) this.after(Math.max(0.01, r.value || 0), resume);
      });
    return resume();
  }
  after(delay, callback) {
    const h = this.make("callback");
    this.schedule(h, {
      time: this.time + Math.max(0.001, delay),
      callback,
      auto: true,
    });
    return h;
  }
  timer(h, delay, repeat, callback) {
    if (!this.handles.has(h)) return;
    delete this.obj(h).remaining;
    const interval = Math.max(0.01, Number(delay) || 0);
    this.schedule(h, {
      time: this.time + interval,
      interval: repeat ? interval : 0,
      callback,
    });
  }
  schedule(h, timer) {
    timer.handle = h;
    timer.serial = ++this.timerSerial;
    this.schedules.set(h, timer);
    const queue = this.timerQueue;
    let i = queue.length;
    queue.push(timer);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.earlier(timer, queue[parent])) break;
      queue[i] = queue[parent];
      i = parent;
    }
    queue[i] = timer;
  }
  earlier(a, b) {
    return a.time < b.time || (a.time === b.time && a.serial < b.serial);
  }
  nextTimer() {
    const queue = this.timerQueue,
      first = queue[0],
      last = queue.pop();
    if (queue.length) {
      let i = 0;
      while (i * 2 + 1 < queue.length) {
        let child = i * 2 + 1;
        if (
          child + 1 < queue.length &&
          this.earlier(queue[child + 1], queue[child])
        )
          child++;
        if (!this.earlier(queue[child], last)) break;
        queue[i] = queue[child];
        i = child;
      }
      queue[i] = last;
    }
    return first;
  }
  register(channel, key, trigger, fields = {}) {
    const bucket = channel + ":" + key;
    if (!this.registrations.has(bucket))
      this.registrations.set(bucket, new Set());
    const r = { trigger, ...fields };
    this.registrations.get(bucket).add(r);
    this.obj(trigger).regs?.push([bucket, r]);
    return trigger;
  }
  process(trigger, context = {}, filter = 0) {
    const t = this.obj(trigger);
    if (!t.enabled || !t.actions) return;
    return this.withContext(
      { ...context, GetTriggeringTrigger: trigger },
      () => {
        if (filter && !this.invoke(filter)) return;
        if (!this.evaluate(trigger)) return;
        this.execute(trigger);
      },
    );
  }
  evaluate(h) {
    const t = this.obj(h);
    if (!t.conditions) return false;
    t.count++;
    return this.withContext({ GetTriggeringTrigger: h }, () =>
      t.conditions.every((f) => !!this.invoke(f)),
    );
  }
  execute(h) {
    return this.withContext({ GetTriggeringTrigger: h }, () => {
      for (const r of [...(this.obj(h).actions || [])]) this.invoke(r.fn);
    });
  }
  fire(channel, key, context, accept = () => true) {
    for (const r of [...(this.registrations.get(channel + ":" + key) || [])])
      if (accept(r)) this.process(r.trigger, context, r.filter);
  }
  event(suffix, unit, details = {}) {
    const owner = this.obj(unit).owner || 0;
    const ctx = {
      GetTriggerUnit: unit,
      GetTriggerPlayer: owner,
      GetFilterUnit: unit,
      ...details,
    };
    const pe =
        this.g?.[
          (suffix.startsWith("HERO_")
            ? "EVENT_PLAYER_"
            : "EVENT_PLAYER_UNIT_") + suffix
        ],
      ue = this.g?.["EVENT_UNIT_" + suffix];
    if (pe !== undefined)
      this.fire(
        "playerUnit",
        pe,
        { ...ctx, GetTriggerEventId: pe },
        (r) => r.owner === owner,
      );
    if (ue !== undefined)
      this.fire(
        "unit",
        ue,
        { ...ctx, GetTriggerEventId: ue },
        (r) => r.unit === unit,
      );
  }
  chat(player, message) {
    this.fire(
      "chat",
      player,
      { GetTriggerPlayer: player, GetEventPlayerChatString: message },
      (r) => (r.exact ? message === r.text : message.includes(r.text)),
    );
  }
  tick(dt) {
    const end = this.time + dt;
    while (this.timerQueue.length && this.timerQueue[0].time <= end + 1e-9) {
      const s = this.nextTimer(),
        h = s.handle;
      if (this.schedules.get(h) !== s) continue;
      this.time = Math.min(end, s.time);
      if (s.interval) {
        s.time += s.interval;
        this.schedule(h, s);
      } else this.schedules.delete(h);
      if (s.auto) this.handles.delete(h);
      s.callback();
    }
    this.time = end;
    this.clock = (this.clock + (dt * (this.dayScale ?? 1)) / 20) % 24;
    this.api.step(dt);
  }
  move(id, x, y, checkRegions = true) {
    const u = this.handles.get(id);
    if (!u || !Number.isFinite(x + y)) return;
    const oldX = u.x,
      oldY = u.y;
    u.x = Math.max(-4080, Math.min(4080, x));
    u.y = Math.max(-4080, Math.min(4080, y));
    if (!checkRegions || this.depth > 12 || !this.g) return;
    for (const r of this.regions) {
      const rect = this.obj(r).bounds;
      if (!rect) continue;
      const inside = (px, py) =>
        px >= rect.x1 && px <= rect.x2 && py >= rect.y1 && py <= rect.y2;
      const was = inside(oldX, oldY),
        now = inside(u.x, u.y);
      if (was === now) continue;
      this.depth++;
      try {
        this.fire(now ? "enter" : "leave", r, {
          GetTriggerUnit: id,
          GetFilterUnit: id,
          GetEnteringUnit: now ? id : 0,
          GetLeavingUnit: was ? id : 0,
          GetTriggerPlayer: u.owner,
        });
      } finally {
        this.depth--;
      }
    }
  }
  notice(text, owner = 0) {
    const msg = clean(text).trim();
    if (!msg) return;
    const recipient = owner ? this.obj(owner).index : -1;
    const prior = this.logs.findLast(
      (row) => row.time === this.time && row.text === msg,
    );
    if (prior) {
      if (!prior.recipients.includes(recipient))
        prior.recipients.push(recipient);
      return;
    }
    this.logs.push({
      id: ++this.revision,
      text: msg,
      recipients: [recipient],
      time: this.time,
    });
    if (this.logs.length > 45) this.logs.shift();
  }
  fx(kind, x, y, target = 0, color = "", source = 0, skill, heading, extra) {
    if (Number.isFinite(x + y) && this.events.length < 450) {
      const tint = this.heroSkins[this.units.get(source)?.type]?.vfxTint;
      this.events.push({ kind, x, y, target, color, ...(source && { source }), ...(skill && { skill }), ...(Number.isFinite(heading) && {heading}), ...(tint ? { tint } : {}), ...(extra || {}), id: ++this.revision });
    }
  }
  dispose() {
    this.timerQueue.length = 0;
    this.schedules.clear();
    this.handles.clear();
    this.units.clear();
    this.items.clear();
    this.registrations.clear();
  }
}
module.exports = { Runtime };
