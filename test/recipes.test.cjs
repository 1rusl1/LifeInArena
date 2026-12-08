"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { data, raw } = require("../src/engine/data.cjs");
const { Match } = require("../src/game/match.cjs");

// Documented price differences in GDD Appendix E, in gold.
const expectedTotals = {
  "I015/I016": { result: 880, components: 885 },
  "I07M/I01T": { result: 2090, components: 1990 },
  "I07Y/I081": { result: 2055, components: 2050 },
  "I05D/I05B": { result: 2035, components: 1935 },
};
const expectedRecipeItemPrices = {
  I01Q: { item: 850, charged: 750 },
  I09K: { item: 960, charged: 690 },
};

test("В-08: all 101 automatic recipes reconcile against effective gold prices", (t) => {
  const { e } = new Match([{ hero: "H01Z" }], { difficulty: 2 }, 32);
  t.after(() => e.dispose());

  // The scenario populates this table with zm() and registers prices in WL().
  const recipes = e.obj(e.g.dv).values;
  const differentItemPrices = {};
  const price = (id) => {
    const rawId = raw(id);
    const index = e.invoke(e.f.ZL, id);
    const value = e.g.Vg[index];
    assert.ok(index && Number.isInteger(value), `Missing WL price for ${rawId}`);

    // Match.command("buy") charges the stock item's goldcost before delivery.
    const stock = recipes.get(id)?.get(31);
    if (stock) {
      assert.equal(data.items[raw(stock)]?.goldcost, value, `Stock price for ${rawId}`);
    }
    const item = data.items[rawId]?.goldcost;
    if (item !== value) differentItemPrices[rawId] = { item, charged: value };
    return value;
  };

  const differentTotals = {};
  assert.equal(e.g.fv - 1, 101);
  for (let recipe = 1; recipe < e.g.fv; recipe++) {
    const entry = recipes.get(recipe);
    const resultId = entry.get(2);
    const key = `${raw(resultId)}/${raw(entry.get(e.g.Dv + 1))}`;
    const result = price(resultId);
    let components = 0;
    for (let j = 1; j <= entry.get(1); j++) {
      const quantity = entry.get(20 + j);
      assert.ok(Number.isInteger(quantity) && quantity > 0, `Quantity for ${key}`);
      components += quantity * price(entry.get(e.g.Dv + j));
    }
    if (result !== components) differentTotals[key] = { result, components };
  }

  assert.deepEqual(differentTotals, expectedTotals);
  assert.deepEqual(differentItemPrices, expectedRecipeItemPrices);
});
