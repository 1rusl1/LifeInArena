"use strict";
const { data } = require("./data.cjs");
const baseCells = Buffer.from(data.pathing.cells, "hex"),
  width = data.pathing.width,
  height = data.pathing.height;
const originX = data.terrain.x,
  originY = data.terrain.y,
  cellSize = 32;

// Bake the 4 arena perimeter stone walls (matching World.gd 3D walls) into static pathing,
// leaving the 4 arena gates open (north/south |x|<280, west/east |y-960|<400) and keeping all
// 3 creep spawn zones (N: y<=2749, W: x>=-2109, E: x<=1859) strictly inside the arena.
const staticCells = Buffer.from(baseCells);
for (let cy = 0; cy < height; cy++) {
  const wy = originY + (cy + 0.5) * cellSize;
  for (let cx = 0; cx < width; cx++) {
    const wx = originX + (cx + 0.5) * cellSize;
    const inNorth = wy >= 2768 && wy <= 2864 && wx >= -2224 && wx <= 2080 && Math.abs(wx) >= 280;
    const inSouth = wy >= -944 && wy <= -848 && wx >= -2224 && wx <= 2080 && Math.abs(wx) >= 280;
    const inWest = wx >= -2224 && wx <= -2128 && wy >= -944 && wy <= 2864 && Math.abs(wy - 960) >= 400;
    const inEast = wx >= 1984 && wx <= 2080 && wy >= -944 && wy <= 2864 && Math.abs(wy - 960) >= 400;
    if (inNorth || inSouth || inWest || inEast) {
      staticCells[cy * width + cx] |= 2;
    }
  }
}
const footprintCache = new Map();
function destructibleFootprint(type) {
  if (footprintCache.has(type)) return footprintCache.get(type);
  const bptx = data.destructibles[type]?.bptx || "";
  const m = bptx.match(/(\d+)x(\d+)/);
  const fp = m ? [Number(m[1]), Number(m[2])] : null;
  footprintCache.set(type, fp);
  return fp;
}
const grid = (x, y) => [
  Math.floor((x - originX) / cellSize),
  Math.floor((y - originY) / cellSize),
];
const point = (x, y) => ({
  x: originX + (x + 0.5) * cellSize,
  y: originY + (y + 0.5) * cellSize,
});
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

function createPathing() {
  const dyn = new Uint16Array(width * height);
  const nav = {
    version: 0,
    syncDestructible,
    removeDestructible,
    walkable,
    resolve,
    nearest,
    clear,
    route,
  };

  function open(cx, cy) {
    return (
      cx >= 0 &&
      cy >= 0 &&
      cx < width &&
      cy < height &&
      (staticCells[cy * width + cx] & 2) === 0 &&
      dyn[cy * width + cx] === 0
    );
  }

  function applyFootprint(d, delta) {
    const fp = destructibleFootprint(d.type);
    if (!fp) return;
    const x0 = Math.round((d.x - originX) / cellSize - fp[0] / 2);
    const y0 = Math.round((d.y - originY) / cellSize - fp[1] / 2);
    let changed = false;
    for (let dy = 0; dy < fp[1]; dy++) {
      const cy = y0 + dy;
      if (cy < 0 || cy >= height) continue;
      for (let dx = 0; dx < fp[0]; dx++) {
        const cx = x0 + dx;
        if (cx < 0 || cx >= width) continue;
        const idx = cy * width + cx;
        const prev = dyn[idx];
        const next = Math.max(0, prev + delta);
        dyn[idx] = next;
        if ((prev === 0) !== (next === 0)) changed = true;
      }
    }
    if (changed) nav.version++;
  }

  function syncDestructible(d) {
    if (!d || d.kind !== "destructable") return;
    const shouldBlock = !d.dead && !d.hidden && !d._removed;
    const wasBlocked = !!d._pathBlocked;
    if (shouldBlock === wasBlocked) return;
    applyFootprint(d, shouldBlock ? 1 : -1);
    d._pathBlocked = shouldBlock;
  }

  function removeDestructible(d) {
    if (!d || d.kind !== "destructable") return;
    d._removed = true;
    syncDestructible(d);
  }

  function walkable(x, y, radius = 0) {
    const [cx0, cy0] = grid(x, y);
    if (!open(cx0, cy0)) return false;
    if (radius <= 0) return true;
    const eff = Math.max(0, radius - 0.5);
    const r2 = eff * eff;
    const minCx = Math.floor((x - radius - originX) / cellSize);
    const maxCx = Math.floor((x + radius - originX) / cellSize);
    const minCy = Math.floor((y - radius - originY) / cellSize);
    const maxCy = Math.floor((y + radius - originY) / cellSize);
    for (let cy = minCy; cy <= maxCy; cy++) {
      const cellY0 = originY + cy * cellSize;
      const closestY = Math.max(cellY0, Math.min(y, cellY0 + cellSize));
      const dy = y - closestY;
      const dy2 = dy * dy;
      if (dy2 >= r2) continue;
      for (let cx = minCx; cx <= maxCx; cx++) {
        if (open(cx, cy)) continue;
        const cellX0 = originX + cx * cellSize;
        const closestX = Math.max(cellX0, Math.min(x, cellX0 + cellSize));
        const dx = x - closestX;
        if (dx * dx + dy2 < r2) return false;
      }
    }
    return true;
  }

  function resolve(ox, oy, nx, ny, radius = 0) {
    if (walkable(nx, ny, radius)) return { x: nx, y: ny };
    // If already starting inside a blocked cell or overlapping an obstacle,
    // allow stepping closer to the nearest open space so units can always unstick.
    if (!walkable(ox, oy, radius)) {
      if (open(...grid(nx, ny)) && walkable(nx, ny, radius)) return { x: nx, y: ny };
      const esc = nearest(ox, oy, radius) || nearest(ox, oy, 0);
      if (esc) {
        const dOld = Math.hypot(ox - esc.x, oy - esc.y);
        const dNew = Math.hypot(nx - esc.x, ny - esc.y);
        if (dNew < dOld - 1e-4) return { x: nx, y: ny };
        const stepLen = Math.hypot(nx - ox, ny - oy);
        if (dOld > 1e-4 && stepLen > 1e-4) {
          const move = Math.min(dOld, stepLen);
          return {
            x: ox + ((esc.x - ox) / dOld) * move,
            y: oy + ((esc.y - oy) / dOld) * move,
          };
        }
      }
      if (!open(...grid(ox, oy)) && open(...grid(nx, ny))) return { x: nx, y: ny };
      return { x: ox, y: oy };
    }
    if (radius <= 0) {
      if (walkable(nx, oy, 0)) return { x: nx, y: oy };
      if (walkable(ox, ny, 0)) return { x: ox, y: ny };
      return { x: ox, y: oy };
    }
    let px = nx,
      py = ny;
    for (let iter = 0; iter < 2; iter++) {
      const minCx = Math.floor((px - radius - originX) / cellSize);
      const maxCx = Math.floor((px + radius - originX) / cellSize);
      const minCy = Math.floor((py - radius - originY) / cellSize);
      const maxCy = Math.floor((py + radius - originY) / cellSize);
      let pushed = false;
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cellY0 = originY + cy * cellSize;
        for (let cx = minCx; cx <= maxCx; cx++) {
          if (open(cx, cy)) continue;
          const cellX0 = originX + cx * cellSize;
          const closestX = Math.max(cellX0, Math.min(px, cellX0 + cellSize));
          const closestY = Math.max(cellY0, Math.min(py, cellY0 + cellSize));
          const dx = px - closestX;
          const dy = py - closestY;
          const d2 = dx * dx + dy * dy;
          if (d2 >= radius * radius) continue;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            const push = radius - d;
            px += (dx / d) * push;
            py += (dy / d) * push;
            pushed = true;
          } else {
            px = ox;
            py = oy;
            pushed = true;
          }
        }
      }
      if (!pushed) break;
    }
    if (walkable(px, py, radius)) return { x: px, y: py };
    if (walkable(nx, oy, radius)) return { x: nx, y: oy };
    if (walkable(ox, ny, radius)) return { x: ox, y: ny };
    return { x: ox, y: oy };
  }

  function nearest(x, y, radius = 0) {
    if (walkable(x, y, radius)) return { x, y };
    const [cx, cy] = grid(x, y);
    if (radius <= 0 && open(cx, cy)) return { x, y };
    for (let k = 1; k <= 16; k++)
      for (let d = -k; d <= k; d++)
        for (const [a, b] of [
          [cx + d, cy - k],
          [cx + d, cy + k],
          [cx - k, cy + d],
          [cx + k, cy + d],
        ]) {
          if (!open(a, b)) continue;
          const pt = point(a, b);
          if (radius <= 0 || walkable(pt.x, pt.y, radius)) return pt;
        }
    return null;
  }

  function clear(x, y, tx, ty, radius = 0) {
    const dx = tx - x,
      dy = ty - y,
      clearance = Math.min(20, Math.max(0, radius)),
      n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 16);
    for (let i = 1; i <= n; i++)
      if (!walkable(x + (dx * i) / n, y + (dy * i) / n, clearance))
        return false;
    return true;
  }

  // Walking orders use the map's static pathing cells plus live blocking destructibles.
  // Teleports and scripted knockbacks are independent.
  function route(x, y, tx, ty, radius = 0) {
    const dest = nearest(tx, ty);
    if (!dest) return [];
    if (clear(x, y, dest.x, dest.y, radius)) return [dest];
    const startPt = open(...grid(x, y)) ? { x, y } : nearest(x, y);
    if (!startPt) return [];
    const [sx, sy] = grid(startPt.x, startPt.y),
      [ex, ey] = grid(dest.x, dest.y),
      start = sy * width + sx,
      end = ey * width + ex;
    const queue = [start],
      prev = new Map([[start, -1]]);
    let bestId = start,
      bestDist2 = (sx - ex) * (sx - ex) + (sy - ey) * (sy - ey);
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
      const d2 = (cx - ex) * (cx - ex) + (cy - ey) * (cy - ey);
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestId = id;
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
    if (bestId === start) return [];
    const points = [point(bestId % width, (bestId / width) | 0)];
    let i = bestId;
    while (prev.get(i) !== start && prev.get(i) !== -1) {
      i = prev.get(i);
      points.push(point(i % width, (i / width) | 0));
    }
    points.reverse();
    return points;
  }

  return nav;
}

const staticNav = createPathing();
module.exports = {
  createPathing,
  staticCells,
  walkable: staticNav.walkable,
  nearest: staticNav.nearest,
  clear: staticNav.clear,
  route: staticNav.route,
};
