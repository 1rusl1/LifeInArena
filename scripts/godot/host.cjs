"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { service } = require("../../src/server.cjs");
const { bindWithPortFallback } = require("../../src/net/invite.cjs");
async function main() {
  const [discovery, ticket, parent, port = "47630", adjacentMods] = process.argv.slice(2);
  if (!discovery || !ticket || !(Number(parent) > 0)) throw Error("Missing host launch parameters");
  const modRoot = adjacentMods && fs.existsSync(adjacentMods) ? adjacentMods : path.resolve(__dirname, "../../mods");
  const host = await bindWithPortFallback(Number(port), (tryPort) =>
    service({ port: tryPort, hostTicket: ticket, modRoot }),
  );
  fs.writeFileSync(discovery, String(host.port), { flag: "wx", mode: 0o600 });
  const timer = setInterval(() => {
    try { process.kill(Number(parent), 0); }
    catch { shutdown(); }
  }, 1000);
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    await host.close();
    fs.rmSync(discovery, {force:true});
  }
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
