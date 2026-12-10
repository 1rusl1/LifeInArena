"use strict";
const dgram = require("node:dgram");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");

function ipv4Bytes(ip) {
  if (net.isIPv4(ip) === false) return null;
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => n < 0 || n > 255)) return null;
  return parts;
}

function addressScore(ip) {
  const b = ipv4Bytes(ip);
  if (!b) return -1;
  if (b[0] === 127 || b[0] === 0) return -1;
  if (b[0] === 169 && b[1] === 254) return 0; // link-local
  if (b[0] === 192 && b[1] === 168) return 40; // common home LAN
  if (b[0] === 10) return 35; // LAN / VPN
  if (b[0] === 172 && b[1] >= 16 && b[1] <= 31) return 20; // private / Docker
  if (b[0] === 100 && b[1] >= 64 && b[1] <= 127) return 38; // Tailscale / CGNAT VPN
  return 50; // public IP
}

function prioritizeAddresses(addresses) {
  const seen = new Set();
  const list = [];
  for (const raw of addresses || []) {
    const ip = String(raw || "").trim();
    if (!ip || seen.has(ip) || addressScore(ip) < 0) continue;
    seen.add(ip);
    list.push(ip);
  }
  return list.sort((a, b) => addressScore(b) - addressScore(a));
}

function encodeInvite(addresses, port) {
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) return "";
  const ips = prioritizeAddresses(addresses).slice(0, 4);
  if (!ips.length) return "";
  const buf = Buffer.alloc(2 + ips.length * 4);
  buf.writeUInt16BE(p, 0);
  ips.forEach((ip, idx) => {
    const bytes = ipv4Bytes(ip);
    for (let i = 0; i < 4; i++) buf[2 + idx * 4 + i] = bytes[i];
  });
  return "LIA-" + buf.toString("base64url");
}

function decodeInvite(code) {
  const match = /^LIA-([A-Za-z0-9_-]+)$/i.exec(String(code || "").trim());
  if (!match) return null;
  let buf;
  try {
    buf = Buffer.from(match[1], "base64url");
  } catch {
    return null;
  }
  if (buf.length < 6 || (buf.length - 2) % 4 !== 0) return null;
  const port = buf.readUInt16BE(0);
  if (port < 1) return null;
  const addresses = [];
  for (let offset = 2; offset < buf.length; offset += 4) {
    addresses.push(`${buf[offset]}.${buf[offset + 1]}.${buf[offset + 2]}.${buf[offset + 3]}`);
  }
  return { port, addresses };
}

function httpGetText(url, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith("https:") ? https : http;
    const req = mod.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 400) {
        res.resume();
        return reject(new Error("HTTP " + res.statusCode));
      }
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (data.length < 131072) data += chunk;
      });
      res.on("end", () => resolve(data));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}

function soapAction(controlUrl, serviceType, action, bodyXml, timeoutMs = 1500) {
  const xml =
    `<?xml version="1.0"?>` +
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<s:Body><u:${action} xmlns:u="${serviceType}">${bodyXml}</u:${action}></s:Body></s:Envelope>`;
  return new Promise((resolve, reject) => {
    const u = new URL(controlUrl);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port || 80,
        path: u.pathname + u.search,
        method: "POST",
        timeout: timeoutMs,
        headers: {
          "Content-Type": 'text/xml; charset="utf-8"',
          "Content-Length": Buffer.byteLength(xml),
          SOAPAction: `"${serviceType}#${action}"`,
        },
      },
      (res) => {
        let out = "";
        res.setEncoding("utf8");
        res.on("data", (c) => {
          if (out.length < 65536) out += c;
        });
        res.on("end", () => {
          if (res.statusCode >= 400) return reject(new Error("SOAP " + res.statusCode));
          resolve(out);
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.write(xml);
    req.end();
  });
}

function discoverUpnpGateway(timeoutMs = 1300) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
    let finished = false;
    const done = (value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        sock.close();
      } catch {}
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    timer.unref();
    sock.on("error", () => done(null));
    sock.on("message", (msg, rinfo) => {
      const text = msg.toString("utf8");
      const locMatch = /^LOCATION:\s*(.+)$/im.exec(text);
      if (locMatch) done({ location: locMatch[1].trim(), localAddress: rinfo.address });
    });
    sock.bind(() => {
      for (const st of [
        "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
        "urn:schemas-upnp-org:device:InternetGatewayDevice:2",
        "urn:schemas-upnp-org:service:WANIPConnection:1",
      ]) {
        const packet = Buffer.from(
          `M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${st}\r\n\r\n`,
        );
        sock.send(packet, 1900, "239.255.255.250", () => {});
      }
    });
  });
}

const NAT_PMP_PORT = 5351;
const PORT_FALLBACK_SPAN = 10;

/**
 * Bind a host service sequentially across preferredPort..preferredPort+9 when EADDRINUSE occurs,
 * falling back to port 0 (OS-assigned ephemeral port) if all consecutive ports are busy.
 */
async function bindWithPortFallback(preferredPort, startFn, span = PORT_FALLBACK_SPAN) {
  const base = Number(preferredPort);
  if (!Number.isInteger(base) || base <= 0) {
    return startFn(Number.isFinite(base) ? base : 0);
  }
  const limit = Math.min(65535, base + Math.max(1, span) - 1);
  for (let p = base; p <= limit; p++) {
    try {
      return await startFn(p);
    } catch (err) {
      if (!err || err.code !== "EADDRINUSE") throw err;
    }
  }
  return startFn(0);
}

function inferGatewayCandidates(localAddresses) {
  const seen = new Set();
  const gateways = [];
  for (const ip of prioritizeAddresses(localAddresses)) {
    const b = ipv4Bytes(ip);
    if (!b) continue;
    const isPrivateLan =
      (b[0] === 192 && b[1] === 168) ||
      b[0] === 10 ||
      (b[0] === 172 && b[1] >= 16 && b[1] <= 31);
    if (!isPrivateLan) continue;
    const gw = `${b[0]}.${b[1]}.${b[2]}.1`;
    if (gw !== ip && !seen.has(gw)) {
      seen.add(gw);
      gateways.push(gw);
    }
  }
  return gateways;
}

function buildNatPmpPublicAddressRequest() {
  return Buffer.from([0, 0]);
}

function buildNatPmpMapRequest(internalPort, externalPort, lifetimeSeconds = 3600) {
  const buf = Buffer.alloc(12);
  buf[0] = 0; // NAT-PMP version 0
  buf[1] = 2; // opcode 2 = map TCP
  buf.writeUInt16BE(0, 2);
  buf.writeUInt16BE(internalPort & 0xffff, 4);
  buf.writeUInt16BE(externalPort & 0xffff, 6);
  buf.writeUInt32BE(lifetimeSeconds >>> 0, 8);
  return buf;
}

function parseNatPmpResponse(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const version = buf[0];
  const opcode = buf[1];
  const resultCode = buf.readUInt16BE(2);
  const epoch = buf.readUInt32BE(4);
  if (version !== 0 || resultCode !== 0) return null;
  if (opcode === 128 && buf.length >= 12) {
    return {
      kind: "public-address",
      epoch,
      externalIp: `${buf[8]}.${buf[9]}.${buf[10]}.${buf[11]}`,
    };
  }
  if (opcode === 130 && buf.length >= 16) {
    return {
      kind: "map-tcp",
      epoch,
      internalPort: buf.readUInt16BE(8),
      externalPort: buf.readUInt16BE(10),
      lifetime: buf.readUInt32BE(12),
    };
  }
  return null;
}

function natPmpExchange(gatewayIp, payload, timeoutMs = 800) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket("udp4");
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock.close();
      } catch {}
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref();
    sock.on("error", () => finish(null));
    sock.on("message", (msg, rinfo) => {
      if (rinfo.address !== gatewayIp) return;
      const parsed = parseNatPmpResponse(msg);
      if (parsed) finish(parsed);
    });
    sock.bind(0, () => {
      sock.send(payload, NAT_PMP_PORT, gatewayIp, (err) => {
        if (err) finish(null);
      });
    });
  });
}

async function tryNatPmpMapping(port, localAddresses) {
  const gateways = inferGatewayCandidates(localAddresses);
  for (const gw of gateways) {
    const mapResp = await natPmpExchange(gw, buildNatPmpMapRequest(port, port, 3600), 750);
    if (!mapResp || mapResp.kind !== "map-tcp" || mapResp.externalPort !== port || mapResp.lifetime <= 0) {
      continue;
    }
    let externalIp = "";
    const ipResp = await natPmpExchange(gw, buildNatPmpPublicAddressRequest(), 600);
    if (ipResp && ipResp.kind === "public-address" && net.isIPv4(ipResp.externalIp)) {
      externalIp = ipResp.externalIp;
    }
    return {
      ok: true,
      gateway: gw,
      externalIp,
      cleanup: async () => {
        try {
          await natPmpExchange(gw, buildNatPmpMapRequest(port, 0, 0), 500);
        } catch {}
      },
    };
  }
  return null;
}

function pickLocalIpForGateway(gatewayHost, candidates) {
  const gPrefix = gatewayHost.split(".").slice(0, 3).join(".");
  const sameSubnet = candidates.find((ip) => ip.startsWith(gPrefix + "."));
  return sameSubnet || candidates[0] || "";
}

async function openPortMapping(port, localAddresses) {
  const candidates = prioritizeAddresses(localAddresses);
  let externalIp = "";
  let cleanup = async () => {};
  let method = "none";

  try {
    const gw = await discoverUpnpGateway();
    if (gw?.location) {
      const descXml = await httpGetText(gw.location, 1500);
      const serviceMatch =
        /<serviceType>\s*(urn:schemas-upnp-org:service:WAN(?:IP|PPP)Connection:\d+)\s*<\/serviceType>[\s\S]*?<controlURL>\s*([^<\s]+)\s*<\/controlURL>/i.exec(
          descXml,
        );
      if (serviceMatch) {
        const serviceType = serviceMatch[1];
        const base = new URL(gw.location);
        const controlUrl = new URL(serviceMatch[2], base).toString();
        const internalClient = pickLocalIpForGateway(base.hostname, candidates);
        if (internalClient) {
          await soapAction(
            controlUrl,
            serviceType,
            "AddPortMapping",
            `<NewRemoteHost></NewRemoteHost>` +
              `<NewExternalPort>${port}</NewExternalPort>` +
              `<NewProtocol>TCP</NewProtocol>` +
              `<NewInternalPort>${port}</NewInternalPort>` +
              `<NewInternalClient>${internalClient}</NewInternalClient>` +
              `<NewEnabled>1</NewEnabled>` +
              `<NewPortMappingDescription>Life in Arena</NewPortMappingDescription>` +
              `<NewLeaseDuration>3600</NewLeaseDuration>`,
            1500,
          );
          method = "upnp";
          cleanup = async () => {
            try {
              await soapAction(
                controlUrl,
                serviceType,
                "DeletePortMapping",
                `<NewRemoteHost></NewRemoteHost><NewExternalPort>${port}</NewExternalPort><NewProtocol>TCP</NewProtocol>`,
                800,
              );
            } catch {}
          };
          try {
            const ipResp = await soapAction(controlUrl, serviceType, "GetExternalIPAddress", "", 1200);
            const m = /<NewExternalIPAddress>\s*([^<\s]+)\s*<\/NewExternalIPAddress>/i.exec(ipResp);
            if (m && net.isIPv4(m[1])) externalIp = m[1];
          } catch {}
        }
      }
    }
  } catch {}

  if (method === "none") {
    try {
      const pmp = await tryNatPmpMapping(port, candidates);
      if (pmp?.ok) {
        method = "nat-pmp";
        cleanup = pmp.cleanup;
        if (pmp.externalIp) externalIp = pmp.externalIp;
      }
    } catch {}
  }

  if (!externalIp) {
    try {
      const detected = (await httpGetText("https://api.ipify.org", 1200)).trim();
      if (net.isIPv4(detected)) externalIp = detected;
    } catch {}
  }

  return {
    ok: method === "upnp" || method === "nat-pmp",
    method,
    externalIp,
    cleanup,
  };
}

module.exports = {
  encodeInvite,
  decodeInvite,
  prioritizeAddresses,
  openPortMapping,
  bindWithPortFallback,
  inferGatewayCandidates,
  buildNatPmpPublicAddressRequest,
  buildNatPmpMapRequest,
  parseNatPmpResponse,
};
