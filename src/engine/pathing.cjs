"use strict";
const { data } = require("./data.cjs");
const cells = Buffer.from(data.pathing.cells, "hex"),
  width = data.pathing.width,
  height = data.pathing.height;
const originX = data.terrain.x,
  originY = data.terrain.y,
  cellSize = 32;
const grid = (x, y) => [
  Math.floor((x - originX) / cellSize),
  Math.floor((y - originY) / cellSize),
];
const point = (x, y) => ({
  x: originX + (x + 0.5) * cellSize,
  y: originY + (y + 0.5) * cellSize,
});
const open = (x, y) =>
  x >= 0 &&
  y >= 0 &&
  x < width &&
  y < height &&
  (cells[y * width + x] & 2) === 0;
function walkable(x, y) {
  return open(...grid(x, y));
}
function nearest(x, y) {
  const [cx, cy] = grid(x, y);
  if (open(cx, cy)) return { x, y };
  for (let k = 1; k <= 12; k++)
    for (let d = -k; d <= k; d++)
      for (const [a, b] of [
        [cx + d, cy - k],
        [cx + d, cy + k],
        [cx - k, cy + d],
        [cx + k, cy + d],
      ])
        if (open(a, b)) return point(a, b);
  return null;
}
function clear(x, y, tx, ty) {
  const dx = tx - x,
    dy = ty - y,
    n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 24);
  for (let i = 1; i <= n; i++)
    if (!walkable(x + (dx * i) / n, y + (dy * i) / n)) return false;
  return true;
}
// Walking orders use the map's pathing cells. Teleports and scripted knockbacks are independent.
function route(x, y, tx, ty) {
  const dest = nearest(tx, ty);
  if (!dest) return [];
  if (clear(x, y, dest.x, dest.y)) return [dest];
  const [sx, sy] = grid(x, y),
    [ex, ey] = grid(dest.x, dest.y),
    start = sy * width + sx,
    end = ey * width + ex;
  const queue = [start],
    prev = new Map([[start, -1]]);
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  for (let head = 0; head < queue.length && head < 12500; head++) {
    const id = queue[head],
      cx = id % width,
      cy = (id / width) | 0;
    if (id === end) {
      const points = [dest];
      let i = id;
      while (prev.get(i) !== start && prev.get(i) !== -1) {
        i = prev.get(i);
        points.push(point(i % width, (i / width) | 0));
      }
      points.reverse();
      return points;
    }
    for (const [dx, dy] of directions) {
      const nx = cx + dx,
        ny = cy + dy,
        next = ny * width + nx;
      if (
        prev.has(next) ||
        !open(nx, ny) ||
        (dx && dy && (!open(cx + dx, cy) || !open(cx, cy + dy)))
      )
        continue;
      prev.set(next, id);
      queue.push(next);
    }
  }
  return [];
}
module.exports = { walkable, nearest, clear, route };
