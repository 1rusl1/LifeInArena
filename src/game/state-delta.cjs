"use strict";
// Diff JSON-normalized snapshots. Collections preserve the authoritative order.
const collections = new Set(["players", "units", "props", "loot", "beams"]);
const keyOf = (name, row, index) => name === "players" ? index : row.id;
const equal = (a, b) => a === b || (a !== null && typeof a === "object" &&
  b !== null && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

function fields(before, after, skip) {
  const values = {}, removed = [];
  for (const key of Object.keys(after))
    if (!skip?.has(key) && !equal(before[key], after[key])) values[key] = after[key];
  for (const key of Object.keys(before))
    if (!skip?.has(key) && !Object.hasOwn(after, key)) removed.push(key);
  return removed.length ? [values, removed] : [values];
}
function stateDelta(before, after) {
  const [values, removed = []] = fields(before, after, collections);
  const rows = {};
  for (const name of collections) {
    const next = after[name], prev = before[name];
    if (!Array.isArray(next) || !Array.isArray(prev)) {
      if (next === undefined && prev !== undefined) removed.push(name);
      else if (!equal(prev, next)) values[name] = next;
      continue;
    }
    const ids = next.map((row, i) => keyOf(name, row, i));
    const prior = new Map(prev.map((row, i) => [keyOf(name, row, i), row]));
    const reordered = ids.length !== prev.length || ids.some((id,i) => id !== keyOf(name, prev[i], i));
    const edits = [];
    for (const [i, row] of next.entries()) {
      const previous = prior.get(ids[i]);
      const change = previous ? fields(previous, row) : [row];
      if (!previous || Object.keys(change[0]).length || change.length > 1)
        edits.push([ids[i], ...change]);
    }
    if (reordered || edits.length) rows[name] = { edits, ...(reordered && { ids }) };
  }
  return { values, ...(removed.length && { removed }), rows };
}
module.exports = { stateDelta };
