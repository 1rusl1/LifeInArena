"use strict";
const { four, raw } = require("../../src/engine/data.cjs");
const heroes = ["H00Z", "N00H", "O000", "E00D", "H001", "N00H"];

// Materialize a peak population in an isolated match. No map data is edited.
function prepare(match, scenario) {
  const { e } = match, api = e.api;
  if (!heroes.every((id, i) => match.hero(i).type === id)) throw Error("Unexpected stress roster");
  const centerY = scenario === "ereb" ? -2700 : 1000;
  const spawn = (owner, type, distance) => {
    const angle = e.random() * Math.PI * 2;
    const r = distance * Math.sqrt(e.random());
    return e.obj(api.CreateUnit(owner, four(type), r * Math.cos(angle), centerY + r * Math.sin(angle), 0));
  };
  api.PauseTimer(e.g.nr);
  e.g.Vr = scenario === "ereb" ? 25 : 21;
  for (let i = 0; i < heroes.length; i++) {
    const u = match.hero(i);
    api.SetHeroLevel(u.id, 50, false);
    api.SetUnitPosition(u.id, (i - 2) * 90, centerY + 260);
    // Keep the six observation points active for the whole measurement.
    u.permanentHp = 100000;
    api.invalidate(u);
    u.hp = api.calc(u).hp;
    const book = api.CreateItem(four("I01J"), u.x, u.y);
    api.UnitAddItem(u.id, book);
    api.useItem(u.id, book);
  }
  const summons = [
    [1, "n06C", 13], [1, "n01O", 4], [2, "e00A", 4],
    [5, "n06C", 13], [5, "n01O", 4], [3, "E00E", 6], [4, "n01Q", 2], [4, "o009", 4]
  ];
  for (const [seat, type, count] of summons)
    for (let i = 0; i < count; i++) spawn(e.players[seat], type, 510).summoned = true;
  if (scenario === "wave") {
    // Ezv: a4()/2 triples. Each n069 splits three times (28581–28597).
    const descendants = e.invoke(e.f.a4) / 2 * 3 * 2 ** 3;
    for (let i = 0; i < descendants; i++) spawn(e.players[11], "n06C", 1100);
    for (const type of [raw(e.g.Xr[21]), raw(e.g.Dn[21]), raw(e.g.Dn[21])])
      spawn(e.players[11], type, 580);
    return { wave: 21, descendants, mages: 2, summons };
  }
  const boss = spawn(e.players[11], "n0AW", 0);
  e.g.AD = boss.id;
  e.g.Yd = 3;
  boss.hp = api.calc(boss).hp * 0.55;
  e.invoke(e.f.VCv); // Trigger the 56% transition, real beam and crystals.
  for (let i = 0; i < 354; i++) e.tick(1 / 30);
  return { wave: 25, threshold: 0.56, summons };
}
module.exports = { prepare, heroes };
