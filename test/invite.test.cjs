"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const {
  encodeInvite,
  decodeInvite,
  prioritizeAddresses,
  bindWithPortFallback,
  inferGatewayCandidates,
  buildNatPmpPublicAddressRequest,
  buildNatPmpMapRequest,
  parseNatPmpResponse,
} = require("../src/net/invite.cjs");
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

test("bindWithPortFallback steps sequentially through ports on EADDRINUSE before ephemeral 0", async () => {
  const attempts = [];
  const res = await bindWithPortFallback(47630, async (p) => {
    attempts.push(p);
    if (p === 47630 || p === 47631) {
      const err = new Error("busy");
      err.code = "EADDRINUSE";
      throw err;
    }
    return { port: p };
  });
  assert.deepEqual(attempts, [47630, 47631, 47632]);
  assert.equal(res.port, 47632);

  const fullAttempts = [];
  const ephemeral = await bindWithPortFallback(47630, async (p) => {
    fullAttempts.push(p);
    if (p !== 0) {
      const err = new Error("busy");
      err.code = "EADDRINUSE";
      throw err;
    }
    return { port: 55123 };
  });
  assert.equal(fullAttempts.length, 11);
  assert.equal(fullAttempts[0], 47630);
  assert.equal(fullAttempts[9], 47639);
  assert.equal(fullAttempts[10], 0);
  assert.equal(ephemeral.port, 55123);

  await assert.rejects(
    () =>
      bindWithPortFallback(47630, async () => {
        const err = new Error("perm");
        err.code = "EACCES";
        throw err;
      }),
    /perm/,
  );

  const serverA = net.createServer();
  await new Promise((resolve) => serverA.listen(0, "127.0.0.1", resolve));
  const busyPort = serverA.address().port;
  let serverB = null;
  try {
    serverB = await bindWithPortFallback(busyPort, async (p) => {
      const srv = net.createServer();
      await new Promise((resolve, reject) => {
        srv.once("error", reject);
        srv.listen(p, "127.0.0.1", resolve);
      });
      return srv;
    });
    assert.equal(serverB.address().port, busyPort + 1);
  } finally {
    await new Promise((resolve) => serverA.close(resolve));
    if (serverB) await new Promise((resolve) => serverB.close(resolve));
  }
});

test("NAT-PMP packet builders, parser, and gateway inference behave according to RFC 6886", () => {
  assert.deepEqual(
    inferGatewayCandidates(["127.0.0.1", "169.254.1.2", "192.168.1.42", "10.8.0.5", "85.12.34.56"]),
    ["192.168.1.1", "10.8.0.1"],
  );

  const pubReq = buildNatPmpPublicAddressRequest();
  assert.deepEqual([...pubReq], [0, 0]);

  const mapReq = buildNatPmpMapRequest(47631, 47631, 3600);
  assert.equal(mapReq.length, 12);
  assert.equal(mapReq[0], 0);
  assert.equal(mapReq[1], 2);
  assert.equal(mapReq.readUInt16BE(4), 47631);
  assert.equal(mapReq.readUInt16BE(6), 47631);
  assert.equal(mapReq.readUInt32BE(8), 3600);

  const pubResp = Buffer.alloc(12);
  pubResp[0] = 0;
  pubResp[1] = 128;
  pubResp.writeUInt16BE(0, 2);
  pubResp.writeUInt32BE(12345, 4);
  pubResp[8] = 93;
  pubResp[9] = 184;
  pubResp[10] = 216;
  pubResp[11] = 34;
  assert.deepEqual(parseNatPmpResponse(pubResp), {
    kind: "public-address",
    epoch: 12345,
    externalIp: "93.184.216.34",
  });

  const mapResp = Buffer.alloc(16);
  mapResp[0] = 0;
  mapResp[1] = 130;
  mapResp.writeUInt16BE(0, 2);
  mapResp.writeUInt32BE(12346, 4);
  mapResp.writeUInt16BE(47631, 8);
  mapResp.writeUInt16BE(47631, 10);
  mapResp.writeUInt32BE(3600, 12);
  assert.deepEqual(parseNatPmpResponse(mapResp), {
    kind: "map-tcp",
    epoch: 12346,
    internalPort: 47631,
    externalPort: 47631,
    lifetime: 3600,
  });

  const errResp = Buffer.from(mapResp);
  errResp.writeUInt16BE(3, 2);
  assert.equal(parseNatPmpResponse(errResp), null);
});
