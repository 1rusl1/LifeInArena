"use strict";
const { pub: catalog } = require("../../src/game/catalog.cjs");
const { data } = require("../../src/engine/data.cjs");
// The shopping list pairs a shop entry with its inventory receipt and finished item in 3.9c.
const equipment = {
  I02R: { recipe: "I00D", result: "I00B" },
  I02V: { recipe: "I00Q", result: "I00O" },
  I02W: { recipe: "I01S", result: "I01R" },
  I031: { recipe: "I01Q", result: "I01P" },
  I032: { recipe: "I003", result: "I001" },
  I03C: { recipe: "I00U", result: "I00T" },
  I03J: { recipe: "I01G", result: "I01F" },
  I03R: { recipe: "I03Q", result: "I03S" },
  I043: { recipe: "I044", result: "I045" },
  I04A: { recipe: "I063", result: "I04B" },
  I04J: { recipe: "I000", result: null },
  I04K: { recipe: "I00E", result: null },
  I051: { recipe: "I052", result: "I050" },
  I07D: { recipe: "I07B", result: "I07A" },
  I08C: { recipe: "I059", result: "I05A" },
  I08W: { recipe: "I08X", result: "I0A7" },
};
const distance = (a, b) =>
  a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity;
const carry = (player, id) => player.inv.findIndex((item) => item?.id === id);

function dodgeOrn(state, player, hero, focus, orn) {
  const centerY = -2700;
  const danger = state.units.filter(
    (unit) =>
      !unit.dead &&
      ["chargeWarning", "charge", "echo", "whirlwind"].includes(unit.form),
  );
  const rotating = orn?.spinning;
  const finalKite = orn && orn.h / orn.m < 0.55;
  const retreatHealth = 0.65;
  const injured = finalKite && player.hp < player.hpMax * retreatHealth;
  const radius = catalog.heroes.find((index) => index.id === player.hero).range;
  const atRisk = (place) => {
    let severity = 0;
    for (const unit of danger) {
      const d = distance(unit, place);
      if (unit.form === "charge" || unit.form === "chargeWarning") {
        const a = (unit.f * Math.PI) / 180,
          dx = place.x - unit.x,
          dy = place.y - unit.y,
          along = dx * Math.cos(a) + dy * Math.sin(a),
          lateral = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
        if (along >= -45 && along < (unit.form === "charge" ? 870 : 1600))
          severity +=
            Math.max(0, 200 - lateral) * (unit.form === "charge" ? 1 : 0.8);
      } else {
        severity += Math.max(0, (unit.form === "echo" ? 220 : 430) - d);
      }
    }
    if (orn && (rotating || injured))
      severity += Math.max(0, (rotating ? 680 : 560) - distance(orn, place));
    if (state.safeZone) {
      const zone = state.safeZone;
      if (
        place.x < zone.x1 + 28 ||
        place.x > zone.x2 - 28 ||
        place.y < zone.y1 + 28 ||
        place.y > zone.y2 - 28
      )
        severity += 1000;
    }
    return severity;
  };
  if (atRisk(hero) > 0 && (danger.length || rotating || injured)) {
    const candidates = [];
    for (let directionIndex = 0; directionIndex < 20; directionIndex++) {
      const a = (directionIndex * Math.PI) / 10;
      for (const ahead of [230, 420, 650]) {
        const pt = {
          x: Math.max(-790, Math.min(790, hero.x + ahead * Math.cos(a))),
          y: Math.max(
            centerY - 790,
            Math.min(centerY + 790, hero.y + ahead * Math.sin(a)),
          ),
        };
        candidates.push(pt);
      }
    }
    const cost = (entry) =>
      atRisk(entry) * 8 +
      distance(entry, hero) * 0.18 +
      (finalKite && !injured && !rotating
        ? Math.max(0, distance(entry, focus) - radius) * 0.2
        : 0);
    candidates.sort((a, b) => cost(a) - cost(b));
    return candidates[0];
  }
}

// Reserve room for wards, healing scrolls and immunity potions during the last phase.
function stockForOrn(
  state,
  player,
  hero,
  souls,
  enemies,
  team,
  command,
  use,
  buy,
) {
  const closeFriends = state.players.filter(
    (ally) =>
      !ally.dead &&
      distance(
        hero,
        state.units.find((unit) => unit.id === ally.uid),
      ) < 650,
  );
  const danger = enemies.some((enemy) => distance(enemy, hero) < 900);
  const hurt = closeFriends.some((ally) => ally.hp < ally.hpMax * 0.8);
  const keep = ["I076", "I01R", "I04B", "I05A", "I00T", "I03S"];
  const supplies = [
    "I021",
    "I01A",
    "I01M",
    "I01L",
    "I06O",
    "I02H",
    "I01Y",
    "I03M",
  ];
  const empty = player.inv.filter((item) => !item).length;
  const gearCount = player.inv.filter(
    (item) => item && !supplies.includes(item.id),
  ).length;
  if (!empty && gearCount > 2) {
    const slots = player.inv
      .map((item, slot) => ({ item, slot }))
      .filter(
        ({ item }) =>
          item &&
          !supplies.includes(item.id) &&
          (!keep.includes(item.id) || keep.indexOf(item.id) >= 4),
      )
      .sort((a, b) => keep.indexOf(a.item.id) - keep.indexOf(b.item.id));
    if (slots.length)
      command({
        kind: player.bag.includes(null) ? "transfer" : "sell",
        slot: slots[0].slot,
      });
  }
  const cooldowns = (team.supplyTimes ||= {});
  const plan = [
    ["I021", "I069", 12, souls >= 2],
    ["I01A", "I01C", 20, souls >= 4],
    ["I01M", "I06H", 40, souls >= 5],
    ["I01L", "I06E", 1, hurt],
    ["I02H", "I066", 6, danger],
    ["I06O", "I06P", 0, player.hp / player.hpMax < 0.7],
    ["I01Y", "I068", 0, danger],
    ["I03M", "I06G", 0, player.mp / player.mpMax < 0.5],
  ];
  for (const [item, sale, interval, needed] of plan) {
    if (!needed || state.time < (cooldowns[item] || 0)) continue;
    const slot = carry(player, item);
    if (slot >= 0 && !player.inv[slot].cd && danger) {
      if (!use(slot, hero)) cooldowns[item] = state.time + interval;
    } else if (
      slot < 0 &&
      empty &&
      player.gold >= catalog.items[sale].gold &&
      !buy(sale)
    )
      break;
  }
}

// This controller receives the same snapshots and issues the same orders as a client.
// It has no reference to the match, runtime, units, random generator or game clock.
module.exports = function createPartyController(command) {
  const claimed = new Set(),
    team = {};
  const progress = Array.from({ length: 6 }, () => ({
    stage: 0,
    nextTurn: 0,
    recipe: null,
  }));
  let lastStand = false,
    finalSupplies = false;
  return function play(state) {
    const orn = state.units.find(
      (unit) => unit.t === "O006" && !unit.dead && !unit.form,
    );
    if (orn && orn.h / orn.m < 0.73) lastStand = true;
    if (state.wave === 30 && orn && orn.h / orn.m < 0.5) finalSupplies = true;
    const active = state.units.filter((u) => u.p === 11 && !u.dead && !u.form);
    claimed.clear();
    for (let seat = 0; seat < state.players.length; seat++) {
      const player = state.players[seat],
        hero = state.units.find((u) => u.id === player.uid);
      if (!hero || player.dead) continue;
      const planState = progress[seat];
      let availableSouls = player.souls;
      if (player.dialog) {
        const b = player.dialog.buttons.find((b) =>
          /возрод|да|принять/i.test(b.text),
        );
        if (b) command(seat, { kind: "dialog", button: b.id });
      }
      const skills = player.learn.map((ability) => ({ ...ability }));
      let skillPoints = player.points;
      while (skillPoints) {
        let priorities = [
          skills[3],
          skills[{ O003: 2, O000: 1, H00Z: 1, H01Z: 2 }[player.hero] ?? 0],
          ...skills,
        ];
        let a = priorities.find(
          (a) => a && a.level < a.max && a.req <= player.level,
        );
        if (!a || command(seat, { kind: "learn", id: a.id })) break;
        a.level++;
        a.req = Infinity;
        skillPoints--;
      }
      // Spend only the souls awarded to this player by the scenario.
      if (
        !finalSupplies &&
        seat % 3 === 0 &&
        availableSouls >= 2 &&
        carry(player, "I021") < 0 &&
        player.inv.includes(null)
      )
        command(seat, { kind: "buy", id: "I069" });
      if (
        !finalSupplies &&
        seat % 3 === 1 &&
        availableSouls >= 5 &&
        carry(player, "I01M") < 0 &&
        player.inv.includes(null)
      )
        command(seat, { kind: "buy", id: "I06H" });
      if (state.phase === "prep" && availableSouls && seat % 3 !== 1) {
        for (const id of ["R002", "R000", "R001", "R006", "R003", "R004"]) {
          const a = player.research.find((a) => a.id === id);
          if (a && a.cost <= availableSouls && !a.locked && a.level < a.max) {
            if (!command(seat, { kind: "research", id }))
              availableSouls -= a.cost;
          }
        }
      }
      const use = (slot, target) =>
        command(seat, {
          kind: "use",
          slot,
          target: target?.id,
          x: target?.x ?? hero.x,
          y: target?.y ?? hero.y,
        });
      const buy = (id) => command(seat, { kind: "buy", id });
      if (finalSupplies)
        stockForOrn(
          state,
          player,
          hero,
          availableSouls,
          active,
          team,
          (order) => command(seat, order),
          use,
          buy,
        );
      const healthPotion = carry(player, "I03L");
      if (
        player.hp < player.hpMax - Math.min(260, 0.26 * player.hpMax) &&
        healthPotion >= 0 &&
        !player.inv[healthPotion].cd
      ) {
        use(healthPotion, hero);
      }
      const manaPotion = carry(player, "I03M");
      if (
        player.mp < player.mpMax - 240 &&
        manaPotion >= 0 &&
        !player.inv[manaPotion].cd
      )
        use(manaPotion, hero);
      // Buy components, activate receipts and restock shared consumables.
      if (!finalSupplies && state.time >= planState.nextTurn) {
        planState.nextTurn = state.time + 1;
        const consumables = [
          ["I06E", "I01L", state.wave >= 4 ? 3 : 1],
          seat % 2 === 0 && state.wave >= 5
            ? ["I066", "I02H", 2]
            : ["I06C", "I022", 1],
        ];
        const support = seat === 1 || seat === 3;
        const plan =
          seat === 4
            ? ["I04K", "I03J", "I07D", "I04A", "I03C", "I02W", "I03R"]
            : support
              ? ["I04J", "I032", "I03C", "I02V", "I03R", "I02W", "I02R", "I031"]
              : [
                  "I04J",
                  "I032",
                  "I02R",
                  "I02V",
                  "I03R",
                  "I031",
                  "I02W",
                  "I08W",
                ];
        let sale = plan[planState.stage],
          definition = equipment[sale];
        let purchased = false;
        if (planState.recipe) {
          const item = equipment[planState.recipe],
            slotIndex = carry(player, item.recipe);
          if (carry(player, item.result) >= 0) {
            planState.stage++;
            planState.recipe = null;
          } else if (slotIndex >= 0) use(slotIndex);
        } else if (
          sale &&
          definition &&
          player.gold >= catalog.items[sale].gold &&
          player.inv.includes(null)
        ) {
          if (!buy(sale)) {
            purchased = true;
            if (definition.result) planState.recipe = sale;
            else planState.stage++;
          }
        }
        if (
          !purchased &&
          (!planState.recipe || state.wave % 5 === 0 || player.gold > 1800)
        )
          for (const [sale, id, count] of consumables) {
            const slot = carry(player, id);
            if (
              player.gold >= catalog.items[sale].gold &&
              (slot >= 0 || player.inv.includes(null)) &&
              (player.inv[slot]?.count || 0) < count
            ) {
              if (!buy(sale)) break;
            }
          }
      }
      for (const zone of ["I021", "I01M"]) {
        const slot = carry(player, zone);
        if (
          slot >= 0 &&
          !player.inv[slot].cd &&
          state.phase === "battle" &&
          active.some((v) => distance(v, hero) < 700) &&
          state.time >= (team["pet" + zone] || 0)
        ) {
          if (!use(slot, hero))
            team["pet" + zone] = state.time + (zone === "I021" ? 18 : 38);
        }
      }
      const scroll = carry(player, "I01L");
      if (
        scroll >= 0 &&
        !player.inv[scroll].cd &&
        state.players.some(
          (entry) =>
            !entry.dead &&
            entry.hp < entry.hpMax * 0.68 &&
            distance(
              hero,
              state.units.find((y) => y.id === entry.uid),
            ) < 600,
        ) &&
        state.time > (team.lastTeamHeal || 0) + 0.4
      ) {
        if (!use(scroll, hero)) team.lastTeamHeal = state.time;
      }
      const stone = carry(player, "I022"),
        armorScroll = carry(player, "I02H"),
        blood = carry(player, "I03S"),
        god = carry(player, "I01R");
      if (
        stone >= 0 &&
        !player.inv[stone].cd &&
        player.hp < player.hpMax - Math.min(750, 0.35 * player.hpMax)
      )
        use(stone, hero);
      if (
        god >= 0 &&
        !player.inv[god].cd &&
        player.hp / player.hpMax < 0.6 &&
        player.mp / player.mpMax > player.hp / player.hpMax + 0.25
      )
        use(god, hero);
      if (state.wave >= 21) {
        let armor = carry(player, "I076"),
          receipt = carry(player, "I077");
        if (
          armor >= 0 &&
          state.phase === "battle" &&
          !player.inv[armor].cd &&
          active.some((unit) => distance(unit, hero) < 290)
        )
          use(armor, hero);
        if (armor < 0 && state.time >= (planState.armorShop || 0)) {
          planState.armorShop = state.time + 1;
          if (receipt >= 0) use(receipt, hero);
          else if (player.gold >= catalog.items.I079.gold) {
            if (player.inv.includes(null)) buy("I079");
            else {
              const low = [
                "I03L",
                "I022",
                "I01L",
                "I02H",
                "I094",
                "I021",
                "I01M",
                "I001",
                "I01F",
                "I00E",
                "I08X",
                "I059",
                "I03S",
              ];
              const index = low
                .map((id) => carry(player, id))
                .find((index) => index >= 0);
              if (index !== undefined) {
                if (player.bag.includes(null))
                  command(seat, { kind: "transfer", slot: index });
                else command(seat, { kind: "sell", slot: index });
              }
            }
          }
        }
      }
      if (state.wave >= 20) {
        for (const id of [
          "R002",
          "R000",
          "R001",
          "R006",
          "R003",
          "R004",
          ...["R00G", "R00I", "R00F", "R00J", "R00H", "R00E"].slice(seat),
          "R00I",
          "R00G",
          "R00F",
          "R00J",
          "R00H",
          "R00E",
        ]) {
          const a = player.research.find((a) => a.id === id);
          if (a && !a.locked && a.level < a.max && availableSouls >= a.cost) {
            if (!command(seat, { kind: "research", id }))
              availableSouls -= a.cost;
          }
        }
        const flow =
            carry(player, "I096") >= 0
              ? carry(player, "I096")
              : carry(player, "I045"),
          ready = (index) => index >= 0 && !player.inv[index].cd;
        const low = state.players
          .filter(
            (entry) =>
              !entry.dead &&
              distance(
                hero,
                state.units.find((y) => y.id === entry.uid),
              ) < 600,
          )
          .sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0];
        for (const [id, threshold] of [
          ["I05A", 0.9],
          ["I04B", 0.9],
          ["I050", 0.9],
        ]) {
          let index = carry(player, id);
          if (ready(index) && low && low.hp < low.hpMax * threshold)
            use(index, hero);
        }
        if (
          ready(flow) &&
          low &&
          low.hp < low.hpMax * 0.8 &&
          state.time > (team.flow || 0) + 1.4
        ) {
          if (
            !use(
              flow,
              state.units.find((unit) => unit.id === low.uid),
            )
          )
            team.flow = state.time;
        }
        if (
          !finalSupplies &&
          state.wave >= 23 &&
          carry(player, "I077") < 0 &&
          player.gold >= 1500 &&
          planState.stage >= 5 &&
          state.time > (planState.lateAttempt || 0)
        ) {
          planState.lateAttempt = state.time + 1;
          const purchases =
            seat % 3 === 0
              ? ["I08C", "I043", "I051", "I08W"]
              : seat % 3 === 1
                ? ["I043", "I08C", "I08W", "I051"]
                : ["I08W", "I08C", "I043", "I051"];
          for (const sale of purchases) {
            const { recipe, result } = equipment[sale];
            if (
              carry(player, result) >= 0 ||
              (sale === "I043" && carry(player, "I096") >= 0)
            )
              continue;
            const slot = carry(player, recipe);
            if (slot >= 0) {
              use(slot, hero);
              break;
            }
            if (!player.inv.includes(null)) {
              const extra = player.inv.findIndex((zone) =>
                [
                  "I03L",
                  "I022",
                  "I01L",
                  "I02H",
                  "I021",
                  "I01M",
                  "I001",
                  "I01F",
                  "I00E",
                ].includes(zone?.id),
              );
              if (extra >= 0 && player.bag.includes(null))
                command(seat, { kind: "transfer", slot: extra });
            } else buy(sale);
            break;
          }
        }
      }
      if (
        state.phase === "prep" &&
        state.wave >= 8 &&
        player.inv.filter(Boolean).length >= 5
      ) {
        for (let id of ["I094", "I07K", "I07E", "I01A", "I00E"]) {
          let index = carry(player, id);
          if (index >= 0 && player.bag.includes(null)) {
            command(seat, { kind: "transfer", slot: index });
            break;
          }
        }
      }
      let nearest = active
        .filter((u) => distance(u, hero) < 3100)
        .sort((a, b) => distance(a, hero) - distance(b, hero))[0];
      if (
        state.phase === "battle" &&
        nearest &&
        distance(nearest, hero) < 600
      ) {
        if (
          (state.wave % 5 === 0 ||
            state.wave === 14 ||
            state.wave === 16 ||
            player.hp < player.hpMax * 0.7) &&
          armorScroll >= 0 &&
          !player.inv[armorScroll].cd &&
          state.time >= (team.lastArmor || 0)
        ) {
          if (!use(armorScroll, hero)) team.lastArmor = state.time + 6;
        }
        if (
          blood >= 0 &&
          !player.inv[blood].cd &&
          distance(nearest, hero) < 300
        )
          use(blood, hero);
        for (const id of ["I01D", "I01A", "I07K", "I07E", "I094", "I01J"]) {
          let index = carry(player, id);
          if (index >= 0 && !player.inv[index].cd) use(index, hero);
        }
        for (const id of ["I076", "I0A6", "I0A7"]) {
          let index = carry(player, id);
          if (index >= 0 && !player.inv[index].cd) use(index, nearest);
        }
      }
      if (
        !finalSupplies &&
        state.wave >= 25 &&
        availableSouls >= 9 &&
        state.phase !== "duel"
      ) {
        let pet = carry(player, "I01D");
        if (pet >= 0 && !player.inv[pet].cd) use(pet, hero);
        else if (
          pet < 0 &&
          player.inv.includes(null) &&
          state.time > (planState.lastDemon || 0) + 14 &&
          !buy("I06K")
        )
          planState.lastDemon = state.time;
      }
      if (
        !finalSupplies &&
        state.wave >= 27 &&
        (state.phase === "prep" || state.phase === "battle")
      ) {
        let danger = active.filter((unit) => distance(unit, hero) < 580);
        const dead = state.units.filter(
          (unit) => unit.p === 11 && unit.dead && distance(unit, hero) < 340,
        );
        const potion = carry(player, "I01Y"),
          invul = carry(player, "I06O");
        if (danger.length || dead.length) {
          if (
            potion >= 0 &&
            !player.inv[potion].cd &&
            state.time >= (planState.magicUntil || 0)
          ) {
            if (!use(potion, hero)) planState.magicUntil = state.time + 6;
          }
          if (
            invul >= 0 &&
            !player.inv[invul].cd &&
            player.hp < player.hpMax * 0.73 &&
            state.time >= (planState.immuneUntil || 0)
          ) {
            if (!use(invul, hero)) planState.immuneUntil = state.time + 3;
          }
        }
        const buyProtected = (item, id) => {
          if (carry(player, id) >= 0 || player.gold < catalog.items[item].gold)
            return;
          if (player.inv.includes(null)) {
            buy(item);
            return;
          }
          let extraSlot = player.inv.findIndex((index) =>
            [
              "I03L",
              "I022",
              "I01M",
              "I021",
              "I02H",
              "I01L",
              "I00E",
              "I001",
              "I01F",
              "I094",
            ].includes(index?.id),
          );
          if (extraSlot >= 0 && player.bag.includes(null))
            command(seat, { kind: "transfer", slot: extraSlot });
        };
        if (state.time >= (planState.protectShop || 0)) {
          planState.protectShop = state.time + 2;
          if (state.wave === 27 || state.wave === 30)
            buyProtected("I068", "I01Y");
          if (player.hp < player.hpMax * 0.85 || state.phase === "prep")
            buyProtected("I06P", "I06O");
        }
      }
      if (state.phase === "duel") {
        const rival = state.units.find(
          (u) =>
            u.p < 6 &&
            !u.form &&
            !u.dead &&
            u.p !== seat &&
            distance(u, hero) < 1100,
        );
        if (rival) command(seat, { kind: "attack", target: rival.id });
        continue;
      }
      let loot = state.loot
        .filter(
          (v) =>
            !claimed.has(v.id) &&
            ["I05T", "I05U", "I05W", "I07W"].includes(v.t) &&
            distance(v, hero) < (state.phase === "prep" ? 1100 : 350),
        )
        .sort((a, b) => distance(a, hero) - distance(b, hero))[0];
      if (loot && state.wave !== 20) {
        claimed.add(loot.id);
        command(seat, { kind: "attack", target: loot.id });
        continue;
      }
      if (state.phase === "prep") {
        if (hero.y > -1050) {
          const target =
            state.wave >= 27
              ? { x: 1110 + (seat % 3) * 70, y: 460 + ((seat / 3) | 0) * 80 }
              : { x: -90 + (seat % 3) * 78, y: 640 + ((seat / 3) | 0) * 80 };
          if (distance(hero, target) > 70)
            command(seat, { kind: "move", ...target });
        }
        if (state.left <= 27) command(seat, { kind: "skip" });
        continue;
      }
      let destination;
      // One hero pushes the ice from behind while the others leave the path clear.
      if (state.wave === 26 && state.portals && hero.y > -1200) {
        const portal = state.portals.find((entry) => !entry.closed);
        const blocks = state.units
          .filter((entry) => entry.t === "n02S" && !entry.dead && !entry.locked)
          .sort((a, b) => distance(a, portal) - distance(b, portal));
        if (portal && blocks.length) {
          const rock = blocks[0],
            dx = portal.x - rock.x,
            dy = portal.y - rock.y,
            len = Math.max(1, Math.hypot(dx, dy)),
            dir = { x: dx / len, y: dy / len };
          if (
            seat === 5 ||
            !state.players.slice(seat + 1).some((entry) => !entry.dead)
          ) {
            const side = (hero.x - rock.x) * dir.x + (hero.y - rock.y) * dir.y;
            const sign =
              (hero.x - rock.x) * -dir.y + (hero.y - rock.y) * dir.x >= 0
                ? 1
                : -1;
            destination =
              side > -50 && distance(hero, rock) > 155
                ? {
                    x: rock.x - 265 * dir.x - 240 * dir.y * sign,
                    y: rock.y - 265 * dir.y + 240 * dir.x * sign,
                  }
                : { x: rock.x - dir.x * 65, y: rock.y - dir.y * 65 };
          } else if (distance(rock, hero) < 430) {
            destination = { x: rock.x - 480 * dir.y, y: rock.y + 480 * dir.x };
          }
          if (destination) {
            command(seat, { kind: "move", ...destination });
            continue;
          }
        }
      }
      if (!nearest) continue;
      const bosses = active.filter(
        (unit) => unit.boss && distance(hero, unit) < 2500,
      );
      let focus = bosses.length
        ? bosses.sort((a, b) => b.m - a.m || a.id - b.id)[0]
        : nearest;
      if (state.safeZone) {
        const ghoul = active
          .filter((unit) => unit.t === "n017")
          .sort((a, b) => b.m - a.m || a.id - b.id)[0];
        if (ghoul) focus = ghoul;
        const zone = state.safeZone,
          clamp = (n, a, b) => Math.max(a, Math.min(n, b));
        const point = {
          x: clamp(focus.x, zone.x1 + 85, zone.x2 - 85),
          y: clamp(focus.y, zone.y1 + 85, zone.y2 - 85),
        };
        if (
          hero.x < zone.x1 + 18 ||
          hero.x > zone.x2 - 18 ||
          hero.y < zone.y1 + 18 ||
          hero.y > zone.y2 - 18 ||
          focus.x < zone.x1 ||
          focus.x > zone.x2 ||
          focus.y < zone.y1 ||
          focus.y > zone.y2
        )
          destination = point;
      }
      const centerY = -2700;
      let ally = state.players
        .filter(
          (entry) =>
            !entry.dead &&
            distance(
              hero,
              state.units.find((y) => y.id === entry.uid),
            ) < 980,
        )
        .sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0];
      const staff =
          carry(player, "I00T") >= 0
            ? carry(player, "I00T")
            : carry(player, "I00V"),
        ferus = carry(player, "I04B");
      if (
        staff >= 0 &&
        ally &&
        ally.hp < ally.hpMax - 250 &&
        !player.inv[staff].cd &&
        state.time > (team.lastStaff || 0) + 1
      ) {
        if (
          !use(
            staff,
            state.units.find((y) => y.id === ally.uid),
          )
        )
          team.lastStaff = state.time;
      }
      if (ferus >= 0 && !player.inv[ferus].cd && distance(nearest, hero) < 295)
        use(ferus, hero);
      // The necromancer's eight projectiles leave gaps between their paths.
      if (hero.y < -1300 && state.pulses) {
        const raw = Math.atan2(hero.y - centerY, hero.x);
        const step = Math.PI / 4;
        if (!planState.pulse) {
          const face = ((focus.f || 0) * Math.PI) / 180,
            offset = face + Math.PI / 16;
          planState.pulse =
            Math.round((raw - offset) / step) * step + offset + Math.PI * 2;
        }
        const r = 825;
        destination = {
          x: Math.cos(planState.pulse) * r,
          y: centerY + Math.sin(planState.pulse) * r,
        };
        command(seat, { kind: "move", ...destination });
        continue;
      } else planState.pulse = 0;

      if (
        (state.wave === 20 || focus.t === "u00G") &&
        hero.y < -1300 &&
        focus.boss
      ) {
        const banshee = active
          .filter((unit) => unit.t === "u00H")
          .sort((a, b) => distance(a, hero) - distance(b, hero))[0];
        if (banshee && distance(hero, banshee) < 1300) focus = banshee;
        const currentAngle = Math.atan2(hero.y - centerY, hero.x);
        const reach = catalog.heroes.find(
          (index) => index.id === player.hero,
        ).range;
        if (
          (reach > 280 && distance(hero, focus) < 440) ||
          (hero.t === "H002" && distance(hero, focus) < 425) ||
          (player.hp < player.hpMax * 0.52 && distance(hero, focus) < 600)
        ) {
          const angle = currentAngle + (seat % 2 ? 0.65 : -0.65);
          destination = {
            x: Math.cos(angle) * 670,
            y: centerY + Math.sin(angle) * 670,
          };
        }
      }
      // During the breath attack the crystal has to be between the player and the boss.
      if (
        (state.wave === 25 || state.wave === 30) &&
        state.beams?.length &&
        focus.t === "n0AW"
      ) {
        const crystal = state.units
          .filter((unit) => unit.t === "n02P" && !unit.dead)
          .sort((a, b) => distance(a, hero) - distance(b, hero))[0];
        if (crystal) {
          const d = distance(focus, crystal) || 1;
          destination = {
            x: crystal.x + ((crystal.x - focus.x) * 100) / d,
            y: crystal.y + ((crystal.y - focus.y) * 100) / d,
          };
        }
      }
      const ghoulBoss = active.find(
        (unit) => unit.t === "n017" && unit.m > 40000,
      );
      if (state.wave === 30 && state.phase === "battle") {
        const small = active
          .filter(
            (unit) =>
              ["n00K", "n00Z", "u00H"].includes(unit.t) &&
              distance(hero, unit) < 1200,
          )
          .sort((a, b) => a.h - b.h);
        if (small.length && !state.safeZone) focus = small[0];
        if (ghoulBoss && state.safeZone) {
          const zone = state.safeZone,
            xSign = zone.x2 > 0 ? 1 : -1,
            ySign = zone.y2 > -2720 ? 1 : -1;
          if (
            hero.x < zone.x1 + 28 ||
            hero.x > zone.x2 - 28 ||
            hero.y < zone.y1 + 28 ||
            hero.y > zone.y2 - 28
          ) {
            command(seat, {
              kind: "move",
              x: xSign * (115 + (seat % 3) * 55),
              y: -2720 + ySign * (90 + Math.floor(seat / 3) * 75),
            });
            continue;
          }
        }
        if (
          ghoulBoss &&
          distance(hero, ghoulBoss) < 360 &&
          (player.hp < player.hpMax * 0.8 || seat === 1 || seat === 3)
        ) {
          const candidates = Array.from({ length: 24 }, (_, directionIndex) => {
            const a = (directionIndex * Math.PI) / 12;
            return { x: Math.cos(a) * 680, y: -2700 + Math.sin(a) * 680 };
          }).filter(
            (entry) =>
              !state.safeZone ||
              (entry.x > state.safeZone.x1 + 36 &&
                entry.x < state.safeZone.x2 - 36 &&
                entry.y > state.safeZone.y1 + 36 &&
                entry.y < state.safeZone.y2 - 36),
          );
          candidates.sort(
            (a, b) =>
              distance(b, ghoulBoss) -
              0.57 * distance(b, hero) -
              (distance(a, ghoulBoss) - 0.57 * distance(a, hero)),
          );
          if (candidates.length) destination = candidates[0];
        }
      }
      if (
        state.wave === 30 &&
        state.phase === "battle" &&
        lastStand &&
        hero.y < -1300
      ) {
        const escape = dodgeOrn(state, player, hero, focus, orn);
        if (escape) destination = escape;
      }
      if (destination) command(seat, { kind: "move", ...destination });
      else command(seat, { kind: "attack", target: focus.id });
      for (const pet of state.units.filter(
        (unit) =>
          unit.p === seat &&
          unit.control &&
          !unit.dead &&
          distance(unit, hero) < 1800,
      )) {
        if (destination)
          command(seat, { kind: "move", actor: pet.id, ...destination });
        else command(seat, { kind: "attack", actor: pet.id, target: focus.id });
      }
      for (const a of player.skills) {
        if (a.passive || a.cd || a.mp > player.mp || !a.key) continue;
        const definition = data.abilities[a.id];
        let target = focus;
        const t = String(definition["targs" + a.l] || definition.targs1 || "");
        if (/friend|allies/.test(t) && !/enemy|enemies/.test(t)) {
          const ally = state.players
            .filter((entry) => !entry.dead)
            .sort((entry, r) => entry.hp / entry.hpMax - r.hp / r.hpMax)[0];
          target = state.units.find((zone) => zone.id === ally.uid) || hero;
        }
        if (distance(hero, target) > Math.max(a.range + 40, 360)) continue;
        command(seat, {
          kind: "cast",
          id: a.id,
          target: target.id,
          x: target.x,
          y: target.y,
        });
      }
    }
  };
};
