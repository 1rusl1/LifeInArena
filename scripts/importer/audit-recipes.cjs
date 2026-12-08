"use strict";
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { Match } = require("../../src/game/match.cjs");
const input = JSON.parse(fs.readFileSync(0, "utf8")),
  m = new Match([{ hero: "H01Z" }], { difficulty: 2 }, 32),
  e = m.e;
try {
  assert(input.WL.length > 0 && input.zm.length > 0 && input.oM.length > 0);
  const products = new Map(input.WL.map((r) => [r[0], r.slice(1)]));
  for (const [id, values] of products) {
    const index = e.invoke(e.f.ZL, id);
    assert.ok(index, id.toString(16));
    assert.deepEqual(
      ["Vg", "Eg", "Xg", "Og", "Rg", "Ag", "Ng", "bg"].map(
        (n) => e.g[n][index],
      ),
      values,
    );
  }
  const lookup = (i, k) => e.obj(e.g.dv).values.get(i)?.get(k) ?? 0;
  for (const [delivered, sold, stack] of input.oM) {
    assert.equal(lookup(sold, 30), delivered);
    assert.equal(lookup(delivered, 31), sold);
    assert.equal(lookup(delivered, 40), stack);
  }
  for (const [product, ...components] of input.zm) {
    const first = components[0],
      entries = Array.from({ length: lookup(first, 50) }, (_, j) =>
        lookup(first, 51 + j),
      );
    const expected = components.filter(Boolean).sort().join(",");
    assert.ok(
      entries.some((i) => {
        if (lookup(i, 2) !== product) return false;
        const actual = [];
        for (let j = 1; j <= lookup(i, 1); j++)
          for (let n = 0; n < lookup(i, 20 + j); n++)
            actual.push(lookup(i, e.g.Dv + j));
        return actual.sort().join(",") === expected;
      }),
      "recipe " + product.toString(16),
    );
  }
  console.log(
    JSON.stringify({
      shopPricesAndComponents: products.size,
      stockAliases: input.oM.length,
      automaticRecipes: input.zm.length,
    }),
  );
} finally {
  e.dispose();
}
