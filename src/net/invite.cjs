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

  if (!externalIp) {
    try {
      const detected = (await httpGetText("https://api.ipify.org", 1200)).trim();
      if (net.isIPv4(detected)) externalIp = detected;
    } catch {}
  }

  return {
    ok: method === "upnp",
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
};
