"use strict";
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { _electron } = require("playwright-core");
const { WebSocket } = require("ws");
const { heroes } = require("./stress/fixture.cjs");
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const round = x => Math.round(x * 100) / 100;
const peak = a => a.reduce((x, y) => Math.max(x, y), 0);
const duration = 16000;

async function measure(scenario) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "arena-perf-"));
  const app = await _electron.launch({ executablePath: require("electron"),
    args: ["--user-data-dir=" + profile, path.join(__dirname, "stress/host.cjs"), scenario] });
  const guests = [];
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await page.locator("#create").click();
    await page.locator("#connectgo").click();
    await page.locator("#ready").waitFor();
    await page.locator("#ruleSettings").click();
    await page.locator('[data-rule="pick"]').selectOption("3");
    await page.locator("#saveRules").click();
    const port = await app.evaluate(({ app }) => app.stress.port);
    const sizes = [], compressed = [];
    let measuring = false;
    for (const hero of heroes.slice(1)) {
      const ws = new WebSocket("ws://127.0.0.1:" + port + "/arena");
      guests.push(ws);
      await once(ws, "open");
      ws.send(JSON.stringify({ t:"join", v:1, stateDeltas:true, name:hero }));
      await once(ws, "message");
      ws.send(JSON.stringify({ t:"hero", hero }));
      ws.send(JSON.stringify({ t:"ready", ready:true }));
      if (guests.length === 1) {
        // ws exposes the frame length while delivering the complete production message.
        ws.on("message", data => {
          if (!measuring) return;
          sizes.push(data.length);
          compressed.push(ws._receiver._payloadLength);
        });
      }
    }
    await page.locator("#ready").click();
    await page.locator("#start").click();
    await page.locator("#bottom").waitFor();
    await page.waitForTimeout(1000);
    const trace = [];
    cdp.on("Tracing.dataCollected", m => trace.push(...m.value));
    await cdp.send("Tracing.start", { categories: "devtools.timeline,v8", transferMode:"ReportEvents" });
    measuring = true;
    await app.evaluate(({ app }) => app.stress.measure(true));
    const frame = await page.evaluate(async ms => {
      const { Scene } = await import("three");
      const add = Scene.prototype.add;
      const seen = new WeakSet();
      let distinctEffects = 0, effectUses = 0;
      Scene.prototype.add = function(...objects) {
        for (const mesh of objects) {
          if (!mesh.isMesh || !(mesh.geometry.type === "RingGeometry" ||
              (mesh.geometry.type === "IcosahedronGeometry" && mesh.scale.x === 0.17))) continue;
          effectUses++;
          if (!seen.has(mesh)) { seen.add(mesh); distinctEffects++; }
        }
        return add.apply(this, objects);
      };
      return new Promise(resolve => {
      const deltas = [];
      const gl = document.querySelector("canvas#world")?.getContext("webgl2");
      let labelsCreated = 0, draws = 0;
      const observer = new MutationObserver(changes => {
        for (const change of changes) labelsCreated += change.addedNodes.length;
      });
      observer.observe(document.querySelector("#labels"), {childList:true});
      const methods = ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"];
      const original = methods.map(name => gl[name]);
      methods.forEach((name, i) => { gl[name] = function(...args) {
        draws++;
        return original[i].apply(this, args);
      }; });
      let first, previous;
      function frame(t) {
        first ??= t;
        if (previous !== undefined) deltas.push(t - previous);
        previous = t;
        if (t - first >= ms) {
          observer.disconnect();
          Scene.prototype.add = add;
          methods.forEach((name, i) => { gl[name] = original[i]; });
          resolve({ deltas, draws, labelsCreated, effectUses, distinctEffects, webgl: !!gl, buffer: gl && [gl.drawingBufferWidth, gl.drawingBufferHeight], width: innerWidth, height: innerHeight });
        }
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      });
    }, duration);
    const record = await app.evaluate(({ app }) => {
      app.stress.measure(false);
      return app.stress.record;
    });
    measuring = false;
    const done = once(cdp, "Tracing.tracingComplete");
    await cdp.send("Tracing.end");
    await done;
    assert.equal(frame.width, 1920);
    assert.equal(frame.height, 1080);
    assert(frame.webgl, "Three.js WebGL renderer required");
    assert(sizes.length && compressed.length && record.steps.length && frame.deltas.length);
    assert.deepEqual(errors, []);
    assert(frame.draws > frame.deltas.length, "game canvas did not render");
    if (scenario === "ereb") assert(record.beam && record.phaseIII, "missing Ereb beam or phase III");
    const renderThread = trace.find(e => e.name === "thread_name" && e.args.name === "CrRendererMain");
    assert(renderThread, "renderer trace missing");
    const clientGC = trace.filter(e => e.pid === renderThread.pid && e.tid === renderThread.tid &&
      ["MajorGC", "MinorGC"].includes(e.name) && e.ph === "X").map(e => e.dur / 1000);
    const worst = frame.deltas.sort((a,b) => b-a).slice(0, Math.ceil(frame.deltas.length / 100));
    return { scenario, fixture: record.fixture, peakVisibleUnits: record.units, beam: record.beam, phaseIII: record.phaseIII,
      drawsPerFrame: round(frame.draws / frame.deltas.length), labelsCreated: frame.labelsCreated, effectUses: frame.effectUses, distinctEffectMeshes: frame.distinctEffects, renderBuffer: frame.buffer, frames: frame.deltas.length, steps: record.steps.length, snapshots: sizes.length,
      fps: { average: round(1000 / mean(frame.deltas)), onePercentLow: round(1000 / mean(worst)) },
      serverStepMs: { average: round(mean(record.steps)), peak: round(peak(record.steps)) },
      snapshotBytesPerGuest: { average: Math.round(mean(sizes)), max: peak(sizes), compressedMax: peak(compressed) },
      gcMs: { rendererEvents: clientGC.length, rendererPeak: round(peak(clientGC)), serverEvents: record.gc.length, serverPeak: round(peak(record.gc)) } };
  } finally {
    for (const ws of guests) ws.terminate();
    await app.close();
    fs.rmSync(profile, {recursive:true, force:true});
  }
}
(async () => {
  const name = process.argv[2] || new Date().toISOString().replace(/[:.]/g, "-");
  assert(/^[a-zA-Z0-9_-]+$/.test(name));
  const results = [];
  for (const scenario of ["wave", "ereb"]) {
    results.push(await measure(scenario));
    console.log(JSON.stringify(results.at(-1)));
  }
  const file = path.join(__dirname, "../test/evidence", "perf-" + name + ".json");
  fs.writeFileSync(file, JSON.stringify({seed:11, cpu:os.cpus()[0].model, os:os.platform() + " " + os.release(),
    electron:require("electron/package.json").version, resolution:[1920,1080], sampleMs:duration,
    reproduction:"npm run stress; use a 1920×1080 display on an Intel Iris Xe or Apple M1 notebook.", results}, null, 2) + "\n");
  console.log(file);
})().catch(err => { console.error(err); process.exitCode = 1; });
