// Rebuild a fresh snapshot so the HUD can compare old and new player state.
export function applyStateDelta(previous, delta) {
  const next = { ...previous, ...delta.values };
  for (const key of delta.removed || []) delete next[key];
  for (const [name, { ids, edits }] of Object.entries(delta.rows)) {
    const order = previous[name].map((row, i) => name === "players" ? i : row.id);
    const rows = new Map(order.map((id, i) => [id, previous[name][i]]));
    for (const [id, values, removed] of edits) {
      const row = { ...rows.get(id), ...values };
      for (const key of removed || []) delete row[key];
      rows.set(id, row);
    }
    next[name] = (ids || order).map(id => rows.get(id));
  }
  return next;
}
