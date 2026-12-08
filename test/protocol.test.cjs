"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Ajv = require("ajv");
const { WebSocket } = require("ws");
const { service } = require("../src/server.cjs");
const schema = require("../docs/protocol/arena-v1.json");
const ajv = new Ajv({ strict: false }).addSchema(schema, "arena");
const fromServer = ajv.compile({ $ref: "arena#/definitions/server" });
const fromClient = ajv.compile({ $ref: "arena#/definitions/client" });

test("v1 validates a live lobby, battle, delta and resynchronization", { timeout: 15000 }, async (t) => {
  const host = await service({ port: 0, host: "127.0.0.1", seed: 11 });
  const ws = new WebSocket(`ws://127.0.0.1:${host.port}/arena`);
  t.after(async () => { ws.terminate(); await host.close(); });
  const send = (packet) => {
    assert.ok(fromClient(packet), JSON.stringify(fromClient.errors));
    ws.send(JSON.stringify(packet));
  };
  assert.ok(fromClient({t:"input",kind:"tactic",target:42,id:"n06N"}));
  assert.equal(fromClient({t:"input",kind:"tactic",id:"n06N"}),false);
  const effect = ajv.compile({ $ref: "arena#/definitions/effect" });
  const spell = { kind:"spell", skill:"PS03", x:0, y:0, target:1, id:1, color:"phone" };
  assert.ok(effect(spell));
  assert.equal(effect({...spell, skill:3}), false);
  assert.equal(fromClient({ t: "input", kind: "patrol", x: 1 }), false);
  assert.equal(fromServer({ t: "state", revision: 1, s: { wave: 1 } }), false);
  await new Promise((resolve, reject) => {
    let deltas = 0, started = false, battle = false, skipped = false;
    ws.once("error", reject);
    ws.once("open", () => send({ t: "join", v: 1, stateDeltas: true, heroCatalogHash: "" }));
    ws.on("message", (buf) => {
      try {
        const m = JSON.parse(buf);
        if (!fromServer(m)) throw Error(m.t + " " + JSON.stringify(fromServer.errors.filter(e => !["const","oneOf","additionalProperties"].includes(e.keyword)).slice(-45)));
        if (m.t === "welcome") send({ t: "ready", ready: true });
        if (m.t === "lobby" && m.slots[0].ready && !started) {
          started = true;
          send({t:"start"});
        }
        if (m.t === "state" && !skipped) { skipped = true; send({t:"input",kind:"skip"}); }
        if (m.t === "stateDelta") {
          deltas++;
          if (m.values.phase === "battle") { battle = true; send({t:"syncState"}); }
        }
        if (m.t === "state" && m.s.phase === "battle" && deltas && battle) resolve();
      } catch (error) { reject(error); }
    });
  });
});
