"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeInvite, decodeInvite, prioritizeAddresses } = require("../src/net/invite.cjs");
const { service } = require("../src/server.cjs");
const { WebSocket } = require("ws");
const { once } = require("node:events");

test("invite code encodes and decodes prioritized IPv4 addresses and port", () => {
  const ordered = prioritizeAddresses(["127.0.0.1", "169.254.10.5", "192.168.1.42", "10.8.0.2"]);
  assert.deepEqual(ordered, ["192.168.1.42", "10.8.0.2", "169.254.10.5"]);

  const code = encodeInvite(["169.254.10.5", "192.168.1.42", "85.12.34.56"], 47630);
  assert(code.startsWith("LIA-"), code);
  const decoded = decodeInvite(code);
  assert.deepEqual(decoded, {
    port: 47630,
    addresses: ["85.12.34.56", "192.168.1.42", "169.254.10.5"],
  });
  assert.equal(decodeInvite("192.168.1.1:47630"), null);
  assert.equal(decodeInvite("LIA-bad"), null);
});

test("lobby packet exposes a valid inviteCode matching the server port", async () => {
  const host = await service({ port: 0, host: "127.0.0.1" });
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${host.port}/arena`);
    await once(ws, "open");
    const packets = [];
    ws.on("message", (buf) => packets.push(JSON.parse(buf.toString("utf8"))));
    ws.send(JSON.stringify({ t: "join", v: 1, name: "Host" }));
    await new Promise((r) => setTimeout(r, 120));
    const lobby = packets.find((p) => p.t === "lobby");
    assert(lobby, "expected lobby packet");
    if (lobby.addresses.length) {
      const decoded = decodeInvite(lobby.inviteCode);
      assert(decoded, "expected valid invite code");
      assert.equal(decoded.port, host.port);
      assert(decoded.addresses.length >= 1);
    }
    ws.close();
  } finally {
    await host.close();
  }
});
