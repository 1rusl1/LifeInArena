"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { stateDelta } = require("../src/game/state-delta.cjs");

test("state deltas reconstruct reordered units, removed fields and one-shot events", async () => {
  const { applyStateDelta } = await import("../src/client/state-delta.mjs");
  const a = { units:[{id:3,h:8,mark:3},{id:4,h:12}], players:[{uid:0, hp:5}], beams:[], fx:[{kind:"hit"}], left:1 };
  const b = { units:[{id:7,h:4},{id:3,h:8}], players:[{uid:9,hp:3}], props:[{id:3}], fx:[], phase:"battle" };
  const copy = structuredClone(a);
  assert.deepEqual(applyStateDelta(a, stateDelta(a, b)), b);
  assert.deepEqual(applyStateDelta(b, stateDelta(b, a)), a);
  assert.deepEqual(a, copy);
});
