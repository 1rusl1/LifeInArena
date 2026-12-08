"use strict";
const { app, BrowserWindow } = require("electron");
const { PerformanceObserver } = require("node:perf_hooks");
const { service } = require("../../src/server.cjs");
const { Match } = require("../../src/game/match.cjs");
const { prepare } = require("./fixture.cjs");
const scenario = process.argv.at(-1);
const record = { steps: [], gc: [], units: 0, beam: false, phaseIII: false };
let active = false;
new PerformanceObserver(list => {
  if (active) record.gc.push(...list.getEntries().map(e => e.duration));
}).observe({ entryTypes: ["gc"] });
class StressMatch extends Match {
  constructor(...args) {
    super(...args);
    record.fixture = prepare(this, scenario);
  }
  tick() {
    const start = performance.now();
    super.tick();
    if (scenario === "ereb" && this.e.g.Yd === 2 && !record.phaseIII) {
      this.e.withContext({GetSpellAbilityUnit: this.e.g.AD}, () => this.e.invoke(this.e.f.aXv));
      record.phaseIII = true;
    }
    if (active) record.steps.push(performance.now() - start);
  }
  snapshot() {
    const s = super.snapshot();
    record.units = Math.max(record.units, s.units.length);
    record.beam ||= !!s.erebRay?.length;
    return s;
  }
}
let window, host;
app.whenReady().then(async () => {
  host = await service({ port: 0, host: "127.0.0.1", seed: 11, matchClass: StressMatch });
  app.stress = { port: host.port, record, measure(on) { active = on; } };
  window = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true,
    webPreferences: { backgroundThrottling: false, sandbox: true } });
  await window.loadURL("http://127.0.0.1:" + host.port);
}).catch(error => { console.error(error); app.exit(1); });
app.on("window-all-closed", () => app.quit());
