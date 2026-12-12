"use strict";
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const rootDir = path.resolve(__dirname, "../..");
const outDir = path.join(rootDir, "client-godot/art/heroes");
const portraitDir = path.join(rootDir, "assets/portraits");

// ---------------------------------------------------------------------------
// Minimal PNG encoder + procedural noise for rich painted textures
// ---------------------------------------------------------------------------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return hash2(xi, yi) * (1 - u) * (1 - v) + hash2(xi + 1, yi) * u * (1 - v) + hash2(xi, yi + 1) * (1 - u) * v + hash2(xi + 1, yi + 1) * u * v;
}
function fbm(x, y) {
  return vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 17, y * 2.1 + 31) * 0.3 + vnoise(x * 4.3 + 5, y * 4.3 + 11) * 0.15;
}

// Build a 256x256 rich shaded swatch texture (cloth/denim/metal/wood/skin grain)
function buildSwatchPNG(hex, style = "cloth") {
  const w = 128, h = 128;
  const buf = Buffer.alloc(w * h * 4);
  const clean = hex.replace("#", "");
  const br = parseInt(clean.slice(0, 2), 16);
  const bg = parseInt(clean.slice(2, 4), 16);
  const bb = parseInt(clean.slice(4, 6), 16);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let shade = 1.0;
      const n = fbm(x * 0.08, y * 0.08) - 0.5;
      if (style === "cloth") {
        const weave = ((x + y) % 2 === 0 ? 0.03 : -0.03);
        const fold = Math.sin(x * 0.14 + n * 3) * 0.07 + Math.sin(y * 0.09) * 0.04;
        shade = 1.0 + n * 0.20 + weave + fold;
      } else if (style === "denim") {
        const twill = ((x + y * 2) % 4 === 0 ? -0.07 : 0.03);
        shade = 1.0 + n * 0.24 + twill;
      } else if (style === "wood") {
        const grain = Math.sin(y * 0.45 + fbm(x * 0.04, y * 0.12) * 8) * 0.12;
        shade = 1.0 + grain + n * 0.14;
      } else if (style === "metal") {
        const brush = (vnoise(x * 0.4, y * 0.04) - 0.5) * 0.18;
        shade = 1.0 + brush + n * 0.14;
      } else if (style === "leather") {
        const grain = (vnoise(x * 0.35, y * 0.35) - 0.5) * 0.16;
        shade = 1.0 + grain + n * 0.18;
      } else if (style === "skin") {
        shade = 1.0 + n * 0.08;
      } else if (style === "honey") {
        const gloss = Math.sin(x * 0.1 + y * 0.15) * 0.10;
        shade = 1.0 + gloss + n * 0.10;
      } else if (style === "tatar") {
        // Tractor hood: green top, white middle stripe, red bottom stripe
        const v = y / h;
        let tr = br, tg = bg, tb = bb;
        if (v > 0.62 && v < 0.74) { tr = 242; tg = 238; tb = 228; }
        else if (v >= 0.74) { tr = 198; tg = 52; tb = 48; }
        const s = 1.0 + n * 0.14;
        const i = (y * w + x) * 4;
        buf[i] = Math.max(0, Math.min(255, Math.round(tr * s)));
        buf[i + 1] = Math.max(0, Math.min(255, Math.round(tg * s)));
        buf[i + 2] = Math.max(0, Math.min(255, Math.round(tb * s)));
        buf[i + 3] = 255;
        continue;
      }
      const i = (y * w + x) * 4;
      buf[i] = Math.max(0, Math.min(255, Math.round(br * shade)));
      buf[i + 1] = Math.max(0, Math.min(255, Math.round(bg * shade)));
      buf[i + 2] = Math.max(0, Math.min(255, Math.round(bb * shade)));
      buf[i + 3] = 255;
    }
  }
  return encodePNG(w, h, buf);
}

// ---------------------------------------------------------------------------
// Math & Smooth Sculpted Mesh Builder (with UVs & smooth normals!)
// ---------------------------------------------------------------------------
function eulerToQuat(rx, ry, rz) {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

function hexToSrgb(hex) {
  const h = hex.replace("#", "");
  const c = (i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return [c(0), c(2), c(4)];
}

class MeshBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.idx = [];
  }
  v(x, y, z, nx, ny, nz, u = 0.5, v = 0.5) {
    const len = Math.hypot(nx, ny, nz) || 1;
    const i = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nor.push(nx / len, ny / len, nz / len);
    this.uv.push(u, v);
    return i;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }

  // Smooth ellipsoid (high-res organic form!)
  addEllipsoid(cx, cy, cz, rx, ry, rz, segs = 16, rings = 12, deform = null) {
    const grid = [];
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      const row = [];
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const nx = sp * Math.sin(th), ny = cp, nz = sp * Math.cos(th);
        let px = cx + nx * rx, py = cy + ny * ry, pz = cz + nz * rz;
        if (deform) [px, py, pz] = deform(px, py, pz, nx, ny, nz);
        row.push(this.v(px, py, pz, nx / rx, ny / ry, nz / rz, s / segs, r / rings));
      }
      grid.push(row);
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = grid[r][s], b = grid[r + 1][s], c = grid[r + 1][s + 1], d = grid[r][s + 1];
        this.tri(a, b, c);
        this.tri(a, c, d);
      }
    }
  }

  // Smooth lofted cross-section stack: rings = [{ y, rx, rz, ox, oz }]
  // Perfect for anatomical torsos, jackets, barrels, boots, tractor hoods!
  addLoft(rings, segs = 18, capBot = true, capTop = true, squareness = 0.0) {
    const grid = [];
    for (let r = 0; r < rings.length; r++) {
      const rg = rings[r];
      const ox = rg.ox || 0, oz = rg.oz || 0;
      const sq = rg.sq !== undefined ? rg.sq : squareness;
      const row = [];
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        let sx = Math.sin(th), sz = Math.cos(th);
        if (sq > 0) {
          const p = 2 / (1 + sq * 2.5);
          sx = Math.sign(sx) * Math.pow(Math.abs(sx), p);
          sz = Math.sign(sz) * Math.pow(Math.abs(sz), p);
        }
        const px = ox + sx * rg.rx;
        const pz = oz + sz * rg.rz;
        // Approximate smooth normal using neighbor rings
        const prev = rings[Math.max(0, r - 1)], next = rings[Math.min(rings.length - 1, r + 1)];
        const dy = (next.y - prev.y) || 0.1;
        const dr = ((next.rx + next.rz) - (prev.rx + prev.rz)) * 0.5;
        const ny = -dr / dy;
        row.push(this.v(px, rg.y, pz, sx / (rg.rx || 1), ny * 0.5, sz / (rg.rz || 1), s / segs, r / Math.max(1, rings.length - 1)));
      }
      grid.push(row);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      for (let s = 0; s < segs; s++) {
        const a = grid[r][s], b = grid[r][s + 1], c = grid[r + 1][s + 1], d = grid[r + 1][s];
        this.tri(a, b, c);
        this.tri(a, c, d);
      }
    }
    if (capBot) {
      const rg = rings[0];
      const cIdx = this.v(rg.ox || 0, rg.y, rg.oz || 0, 0, -1, 0, 0.5, 0.5);
      for (let s = 0; s < segs; s++) this.tri(cIdx, grid[0][s + 1], grid[0][s]);
    }
    if (capTop) {
      const rg = rings[rings.length - 1];
      const cIdx = this.v(rg.ox || 0, rg.y, rg.oz || 0, 0, 1, 0, 0.5, 0.5);
      for (let s = 0; s < segs; s++) this.tri(cIdx, grid[rings.length - 1][s], grid[rings.length - 1][s + 1]);
    }
  }

  // Smooth tapered limb capsule between p0 and p1 with muscle bulge & joint spheres
  addLimb(p0, p1, r0, r1, segs = 14, bulge = 0.06, caps = true) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ax = dx / len, ay = dy / len, az = dz / len;
    const ref = Math.abs(ay) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let bx = ay * ref[2] - az * ref[1], by = az * ref[0] - ax * ref[2], bz = ax * ref[1] - ay * ref[0];
    const bl = Math.hypot(bx, by, bz) || 1;
    bx /= bl; by /= bl; bz /= bl;
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const steps = 6;
    const grid = [];
    for (let st = 0; st <= steps; st++) {
      const t = st / steps;
      const r = (r0 * (1 - t) + r1 * t) * (1 + Math.sin(t * Math.PI) * bulge);
      const row = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const nx = bx * ca + cx * sa, ny = by * ca + cy * sa, nz = bz * ca + cz * sa;
        row.push(this.v(p0[0] + dx * t + nx * r, p0[1] + dy * t + ny * r, p0[2] + dz * t + nz * r, nx, ny, nz, i / segs, t));
      }
      grid.push(row);
    }
    for (let st = 0; st < steps; st++) {
      for (let i = 0; i < segs; i++) {
        this.tri(grid[st][i], grid[st][i + 1], grid[st + 1][i + 1]);
        this.tri(grid[st][i], grid[st + 1][i + 1], grid[st + 1][i]);
      }
    }
    if (caps) {
      this.addEllipsoid(p0[0], p0[1], p0[2], r0, r0, r0, segs, 6);
      this.addEllipsoid(p1[0], p1[1], p1[2], r1, r1, r1, segs, 6);
    }
  }

  // Smooth rounded cylinder along any axis
  addCylinder(cx, cy, cz, rTop, rBot, h, segs = 16, axis = "y") {
    const half = h * 0.5;
    const p0 = axis === "x" ? [cx - half, cy, cz] : axis === "z" ? [cx, cy, cz - half] : [cx, cy - half, cz];
    const p1 = axis === "x" ? [cx + half, cy, cz] : axis === "z" ? [cx, cy, cz + half] : [cx, cy + half, cz];
    this.addLimb(p0, p1, rBot, rTop, segs, 0.0, false);
    // Flat end caps
    const mapPt = (a, b, c) => axis === "x" ? [cx + c, cy + a, cz + b] : axis === "z" ? [cx + a, cy + b, cz + c] : [cx + a, cy + c, cz + b];
    const mapN = (end) => axis === "x" ? [end, 0, 0] : axis === "z" ? [0, 0, end] : [0, end, 0];
    for (const [end, r] of [[-1, rBot], [1, rTop]]) {
      if (r <= 1e-4) continue;
      const n = mapN(end);
      const cc = mapPt(0, 0, end * half);
      const cIdx = this.v(cc[0], cc[1], cc[2], n[0], n[1], n[2], 0.5, 0.5);
      const ring = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const p = mapPt(Math.cos(a) * r, Math.sin(a) * r, end * half);
        ring.push(this.v(p[0], p[1], p[2], n[0], n[1], n[2], 0.5 + Math.cos(a) * 0.48, 0.5 + Math.sin(a) * 0.48));
      }
      for (let i = 0; i < segs; i++) {
        const flip = axis === "y" ? end > 0 : end < 0;
        if (flip) this.tri(cIdx, ring[i + 1], ring[i]);
        else this.tri(cIdx, ring[i], ring[i + 1]);
      }
    }
  }

  // Smooth torus (steering wheel, ear rim, kettlebell handle, helmet rim, belt ring)
  addTorus(cx, cy, cz, majorR, minorR, segs = 20, tubeSegs = 10, axis = "z") {
    const grid = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const row = [];
      for (let j = 0; j <= tubeSegs; j++) {
        const b = (j / tubeSegs) * Math.PI * 2;
        const cb = Math.cos(b), sb = Math.sin(b);
        const lx = (majorR + minorR * cb) * ca;
        const ly = (majorR + minorR * cb) * sa;
        const lz = minorR * sb;
        let px, py, pz, nx, ny, nz;
        if (axis === "x") { px = lz; py = lx; pz = ly; nx = sb; ny = cb * ca; nz = cb * sa; }
        else if (axis === "y") { px = lx; py = lz; pz = ly; nx = cb * ca; ny = sb; nz = cb * sa; }
        else { px = lx; py = ly; pz = lz; nx = cb * ca; ny = cb * sa; nz = sb; }
        row.push(this.v(cx + px, cy + py, cz + pz, nx, ny, nz, i / segs, j / tubeSegs));
      }
      grid.push(row);
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < tubeSegs; j++) {
        this.tri(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1]);
        this.tri(grid[i][j], grid[i + 1][j + 1], grid[i][j + 1]);
      }
    }
  }

  // Beveled rounded box (via superellipsoid loft so corners are soft and catch specular light!)
  addRoundedBox(cx, cy, cz, sx, sy, sz, bevel = 0.22) {
    const hy = sy * 0.5, rx = sx * 0.5, rz = sz * 0.5;
    const b = Math.min(hy * 0.45, Math.min(rx, rz) * bevel);
    this.addLoft([
      { y: cy - hy, rx: Math.max(0.01, rx - b), rz: Math.max(0.01, rz - b), ox: cx, oz: cz },
      { y: cy - hy + b * 0.7, rx, rz, ox: cx, oz: cz },
      { y: cy + hy - b * 0.7, rx, rz, ox: cx, oz: cz },
      { y: cy + hy, rx: Math.max(0.01, rx - b), rz: Math.max(0.01, rz - b), ox: cx, oz: cz },
    ], 16, true, true, 0.42);
  }
}

// ---------------------------------------------------------------------------
// GLB 2.0 Serializer with embedded PNG textures + Portrait JPG face texture
// ---------------------------------------------------------------------------
class GLBBuilder {
  constructor() {
    this.images = [];
    this.textures = [];
    this.materials = [];
    this.matCache = new Map();
    this.meshes = [];
    this.nodes = [];
    this.animations = [];
    this.binChunks = [];
    this.binLen = 0;
    this.bufferViews = [];
    this.accessors = [];
  }
  pushBin(buf, target) {
    const pad = (4 - (this.binLen % 4)) % 4;
    if (pad) { this.binChunks.push(Buffer.alloc(pad)); this.binLen += pad; }
    const byteOffset = this.binLen;
    this.binChunks.push(buf);
    this.binLen += buf.length;
    const bv = { buffer: 0, byteOffset, byteLength: buf.length };
    if (target) bv.target = target;
    const idx = this.bufferViews.length;
    this.bufferViews.push(bv);
    return idx;
  }
  addImageTexture(buf, mimeType) {
    const bv = this.pushBin(buf);
    const imgIdx = this.images.length;
    this.images.push({ bufferView: bv, mimeType });
    const texIdx = this.textures.length;
    this.textures.push({ source: imgIdx, sampler: 0 });
    return texIdx;
  }
  matTextured(hex, style = "cloth", roughness = 0.78, metallic = 0.06, emissiveHex = null, emissiveStr = 0.8) {
    const key = `${hex}|${style}|${roughness}|${metallic}|${emissiveHex || ""}|${emissiveStr}`;
    if (this.matCache.has(key)) return this.matCache.get(key);
    const png = buildSwatchPNG(hex, style);
    const tex = this.addImageTexture(png, "image/png");
    const mat = {
      pbrMetallicRoughness: {
        baseColorTexture: { index: tex },
        roughnessFactor: roughness,
        metallicFactor: metallic,
      },
    };
    if (emissiveHex) {
      const e = hexToSrgb(emissiveHex);
      mat.emissiveFactor = [Math.min(1, e[0] * emissiveStr), Math.min(1, e[1] * emissiveStr), Math.min(1, e[2] * emissiveStr)];
    }
    const idx = this.materials.length;
    this.materials.push(mat);
    this.matCache.set(key, idx);
    return idx;
  }
  matPortrait(jpgBuf) {
    const tex = this.addImageTexture(jpgBuf, "image/jpeg");
    const idx = this.materials.length;
    this.materials.push({
      pbrMetallicRoughness: {
        baseColorTexture: { index: tex },
        roughnessFactor: 0.65,
        metallicFactor: 0.0,
      },
    });
    return idx;
  }
  addAccessor(typed, componentType, type, target, minMax = false) {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bv = this.pushBin(buf, target);
    const comps = type === "SCALAR" ? 1 : type === "VEC2" ? 2 : type === "VEC3" ? 3 : 4;
    const count = typed.length / comps;
    const acc = { bufferView: bv, componentType, count, type };
    if (minMax && count > 0) {
      const min = Array(comps).fill(Infinity), max = Array(comps).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < comps; c++) {
          const val = typed[i * comps + c];
          if (val < min[c]) min[c] = val;
          if (val > max[c]) max[c] = val;
        }
      }
      acc.min = min; acc.max = max;
    }
    const idx = this.accessors.length;
    this.accessors.push(acc);
    return idx;
  }
  addMesh(prims) {
    const primitives = [];
    for (const { buf, mat } of prims) {
      if (!buf.idx.length) continue;
      primitives.push({
        attributes: {
          POSITION: this.addAccessor(new Float32Array(buf.pos), 5126, "VEC3", 34962, true),
          NORMAL: this.addAccessor(new Float32Array(buf.nor), 5126, "VEC3", 34962, false),
          TEXCOORD_0: this.addAccessor(new Float32Array(buf.uv), 5126, "VEC2", 34962, false),
        },
        indices: this.addAccessor(new Uint32Array(buf.idx), 5125, "SCALAR", 34963, false),
        material: mat,
      });
    }
    const idx = this.meshes.length;
    this.meshes.push({ primitives });
    return idx;
  }
  addNode(name, { t, r, s, mesh, children } = {}) {
    const node = { name };
    if (t) node.translation = t;
    if (r) node.rotation = r;
    if (s) node.scale = s;
    if (mesh !== undefined) node.mesh = mesh;
    if (children?.length) node.children = children;
    const idx = this.nodes.length;
    this.nodes.push(node);
    return idx;
  }
  addAnimation(name, tracks) {
    const channels = [], samplers = [];
    for (const tr of tracks) {
      const inAcc = this.addAccessor(new Float32Array(tr.times), 5126, "SCALAR", undefined, true);
      const outAcc = this.addAccessor(new Float32Array(tr.values), 5126, tr.path === "rotation" ? "VEC4" : "VEC3", undefined, false);
      const sIdx = samplers.length;
      samplers.push({ input: inAcc, output: outAcc, interpolation: "LINEAR" });
      channels.push({ sampler: sIdx, target: { node: tr.node, path: tr.path } });
    }
    this.animations.push({ name, channels, samplers });
  }
  toGLB(rootNodes) {
    const pad = (4 - (this.binLen % 4)) % 4;
    if (pad) { this.binChunks.push(Buffer.alloc(pad)); this.binLen += pad; }
    const bin = Buffer.concat(this.binChunks);
    const gltf = {
      asset: { version: "2.0", generator: "lia-hero-sculpt-v2" },
      scene: 0,
      scenes: [{ nodes: rootNodes }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
      textures: this.textures,
      images: this.images,
      samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: bin.length }],
      animations: this.animations,
    };
    let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
    const jPad = (4 - (jsonBuf.length % 4)) % 4;
    if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
    const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(totalLen, 8);
    const jHead = Buffer.alloc(8);
    jHead.writeUInt32LE(jsonBuf.length, 0);
    jHead.writeUInt32LE(0x4e4f534a, 4);
    const bHead = Buffer.alloc(8);
    bHead.writeUInt32LE(bin.length, 0);
    bHead.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([header, jHead, jsonBuf, bHead, bin]);
  }
}

function sampleTrack(node, pathName, dur, steps, fn) {
  const times = [], values = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    times.push(u * dur);
    values.push(...fn(u));
  }
  return { node, path: pathName, times, values };
}

class Part {
  constructor(g) { this.g = g; this.map = new Map(); }
  m(matIdx) {
    if (!this.map.has(matIdx)) this.map.set(matIdx, new MeshBuilder());
    return this.map.get(matIdx);
  }
  mat(hex, style = "cloth", rough = 0.78, metal = 0.06, em = null, emStr = 0.8) {
    return this.m(this.g.matTextured(hex, style, rough, metal, em, emStr));
  }
  build() {
    return this.g.addMesh([...this.map.entries()].map(([mat, buf]) => ({ mat, buf })));
  }
}

// Sculpted stylized 3D head (clean eyes, brows, nose, smile — no creepy 2D photo projection!)
function addPortraitHead(part, g, skinHex, _portraitFile, _uvCrop, opts = {}) {
  const rx = opts.rx || 0.145, ry = opts.ry || 0.175, rz = opts.rz || 0.155;
  const cy = opts.cy || 0.19;
  const skinBuf = part.mat(skinHex, "skin", 0.68, 0.0);
  if (opts.neck !== false) skinBuf.addLimb([0, -0.02, 0], [0, cy - ry * 0.72, 0.01], 0.075, 0.068, 12, 0, false);

  // Smooth sculpted cranium with subtle jaw taper
  skinBuf.addEllipsoid(0, cy, 0, rx, ry, rz, 20, 14, (px, py, pz, nx, ny, nz) => {
    const jaw = ny < -0.18 ? 0.86 : 1.0;
    return [px * jaw, py, pz + (ny < -0.35 && nz > 0.35 ? 0.016 : 0)];
  });
  // Sculpted ears
  if (opts.ears !== false) {
    for (const sx of [-1, 1]) skinBuf.addEllipsoid(sx * (rx * 0.98), cy - 0.01, -0.01, 0.028, 0.048, 0.032, 10, 8);
  }
  // Sculpted nose
  skinBuf.addEllipsoid(0, cy - ry * 0.06, rz * 0.96, rx * 0.16, ry * 0.14, rz * 0.16, 10, 8);

  // Stylized 3D eyes, pupils, eyebrows, and mouth
  const eyeScale = opts.wideEyes ? 1.35 : 1.0;
  const eyeY = cy + ry * 0.14;
  const eyeX = rx * 0.36;
  const eyeZ = rz * 0.88;
  const white = part.mat("#f7f7f5", "skin", 0.30, 0.0);
  const dark = part.mat("#1c1816", "skin", 0.25, 0.0);
  const brow = part.mat(opts.browHex || "#3a281c", "cloth", 0.78, 0.0);
  for (const sx of [-1, 1]) {
    white.addEllipsoid(sx * eyeX, eyeY, eyeZ, rx * 0.17 * eyeScale, ry * 0.14 * eyeScale, rz * 0.09, 10, 8);
    dark.addEllipsoid(sx * eyeX, eyeY, eyeZ + rz * 0.07, rx * 0.08 * eyeScale, ry * 0.08 * eyeScale, rz * 0.04, 8, 6);
    brow.addLimb(
      [sx * (eyeX - rx * 0.16), eyeY + ry * 0.20 + (opts.wideEyes ? -0.012 : 0), eyeZ + rz * 0.04],
      [sx * (eyeX + rx * 0.18), eyeY + ry * 0.24 + (opts.wideEyes ? 0.018 : 0), eyeZ + rz * 0.01],
      rx * 0.055, rx * 0.045, 8, 0, true,
    );
  }
  // Mouth / smile
  const mouthY = cy - ry * 0.38;
  const mouthZ = rz * 0.87;
  if (opts.bigGrin) {
    white.addEllipsoid(0, mouthY, mouthZ, rx * 0.36, ry * 0.11, rz * 0.08, 12, 8);
  } else {
    part.mat("#8f4a3e", "skin", 0.72, 0.0).addEllipsoid(0, mouthY, mouthZ, rx * 0.24, ry * 0.055, rz * 0.06, 10, 6);
  }
}

// Helper: build full anatomical sculpted leg (thigh + knee + calf + sculpted boot)
function addSculptedLeg(part, pantsHex, pantsStyle, bootHex, opts = {}) {
  const len = opts.len || 0.76;
  const rThigh = opts.rThigh || 0.105, rKnee = opts.rKnee || 0.082, rAnkle = opts.rAnkle || 0.068;
  const pants = part.mat(pantsHex, pantsStyle, 0.84, 0.02);
  pants.addLimb([0, 0, 0], [0, -len * 0.48, 0.02], rThigh, rKnee, 14, 0.08);
  pants.addLimb([0, -len * 0.48, 0.02], [0, -len * 0.82, -0.01], rKnee, rAnkle, 14, 0.10);
  // Sculpted boot (cuff + shaft + rounded toe + chunky sole)
  const boot = part.mat(bootHex, "leather", 0.72, 0.10);
  boot.addLoft([
    { y: -len, rx: rAnkle * 1.15, rz: rAnkle * 1.35, oz: 0.03 },
    { y: -len * 0.88, rx: rAnkle * 1.10, rz: rAnkle * 1.25, oz: 0.02 },
    { y: -len * 0.72, rx: rAnkle * 1.20, rz: rAnkle * 1.22, oz: 0.0 },
  ], 14, true, true, 0.15);
  boot.addEllipsoid(0, -len + 0.065, 0.09, rAnkle * 1.05, 0.065, 0.125, 14, 10);
  if (opts.steelToe) {
    part.mat("#8a929c", "metal", 0.35, 0.82).addEllipsoid(0, -len + 0.06, 0.145, rAnkle * 0.92, 0.055, 0.075, 12, 8);
  }
}

// Helper: build sculpted humanoid rig with 5 fluid animation clips
function buildHumanoid(spec) {
  const g = new GLBBuilder();
  const pPelvis = new Part(g), pTorso = new Part(g), pHead = new Part(g);
  const pArmL = new Part(g), pArmR = new Part(g), pLegL = new Part(g), pLegR = new Part(g);

  spec.build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR });

  const hipY = spec.hipY || 0.78;
  const shY = spec.shoulderY || 0.50;
  const shX = spec.shoulderX || 0.27;
  const hipX = spec.hipX || 0.125;
  const headY = spec.headY || 0.60;

  const nHead = g.addNode("Head", { t: [0, headY, 0.01], mesh: pHead.build() });
  const nArmL = g.addNode("ArmL", { t: [shX, shY, 0], mesh: pArmL.build() });
  const nArmR = g.addNode("ArmR", { t: [-shX, shY, 0], mesh: pArmR.build() });
  const nTorso = g.addNode("Torso", { t: [0, 0.02, 0], mesh: pTorso.build(), children: [nHead, nArmL, nArmR] });
  const nLegL = g.addNode("LegL", { t: [hipX, 0, 0], mesh: pLegL.build() });
  const nLegR = g.addNode("LegR", { t: [-hipX, 0, 0], mesh: pLegR.build() });
  const nPelvis = g.addNode("Pelvis", { t: [0, hipY, 0], mesh: pPelvis.build(), children: [nTorso, nLegL, nLegR] });
  const nRoot = g.addNode("HeroRoot", { children: [nPelvis] });

  // 1. Idle (organic breathing + subtle weight shift)
  g.addAnimation("Idle", [
    sampleTrack(nPelvis, "translation", 1.8, 16, (u) => [0, hipY + Math.sin(u * Math.PI * 2) * 0.022, 0]),
    sampleTrack(nTorso, "rotation", 1.8, 16, (u) => eulerToQuat(0.03 + Math.sin(u * Math.PI * 2) * 0.035, Math.sin(u * Math.PI * 2) * 0.03, 0)),
    sampleTrack(nHead, "rotation", 1.8, 16, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.03, Math.sin(u * Math.PI * 2) * 0.06, 0)),
    sampleTrack(nArmL, "rotation", 1.8, 16, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.08, 0, 0.14)),
    sampleTrack(nArmR, "rotation", 1.8, 16, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.08, 0, -0.14)),
  ]);
  // 2. Running_A (athletic forward lean + rhythmic stride)
  g.addAnimation("Running_A", [
    sampleTrack(nPelvis, "translation", 0.65, 14, (u) => [0, hipY + Math.abs(Math.sin(u * Math.PI * 2)) * 0.075, 0]),
    sampleTrack(nTorso, "rotation", 0.65, 14, (u) => eulerToQuat(0.18, Math.sin(u * Math.PI * 2) * 0.14, 0)),
    sampleTrack(nLegL, "rotation", 0.65, 14, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.68, 0, 0)),
    sampleTrack(nLegR, "rotation", 0.65, 14, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.68, 0, 0)),
    sampleTrack(nArmL, "rotation", 0.65, 14, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.62, 0, 0.18)),
    sampleTrack(nArmR, "rotation", 0.65, 14, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.62, 0, -0.18)),
  ]);
  // 3. 1H_Melee_Attack_Chop (wind-up + snappy strike)
  g.addAnimation("1H_Melee_Attack_Chop", [
    sampleTrack(nTorso, "rotation", 0.55, 12, (u) => eulerToQuat(Math.sin(u * Math.PI) * 0.28, -Math.sin(u * Math.PI) * 0.42, 0)),
    sampleTrack(nArmR, "rotation", 0.55, 12, (u) => {
      const a = u < 0.35 ? -1.45 * (u / 0.35) : -1.45 + 2.65 * ((u - 0.35) / 0.65);
      return eulerToQuat(a, 0, -0.22);
    }),
    sampleTrack(nArmL, "rotation", 0.55, 12, (u) => eulerToQuat(-0.45 * Math.sin(u * Math.PI), 0, 0.35)),
  ]);
  // 4. Spellcast_Shoot (dramatic raise + release)
  g.addAnimation("Spellcast_Shoot", [
    sampleTrack(nPelvis, "translation", 0.72, 14, (u) => [0, hipY + Math.sin(u * Math.PI) * 0.12, 0]),
    sampleTrack(nTorso, "rotation", 0.72, 14, (u) => eulerToQuat(-0.16 * Math.sin(u * Math.PI), 0, 0)),
    sampleTrack(nArmL, "rotation", 0.72, 14, (u) => eulerToQuat(-1.38 * Math.sin(u * Math.PI), 0, 0.38 * Math.sin(u * Math.PI))),
    sampleTrack(nArmR, "rotation", 0.72, 14, (u) => eulerToQuat(-1.38 * Math.sin(u * Math.PI), 0, -0.38 * Math.sin(u * Math.PI))),
    sampleTrack(nHead, "rotation", 0.72, 14, (u) => eulerToQuat(-0.22 * Math.sin(u * Math.PI), 0, 0)),
  ]);
  // 5. Death_A (collapse backward)
  g.addAnimation("Death_A", [
    sampleTrack(nPelvis, "translation", 0.85, 12, (u) => [0, hipY * (1 - u * 0.82), -u * 0.48]),
    sampleTrack(nPelvis, "rotation", 0.85, 12, (u) => eulerToQuat(-u * 1.48, 0, u * 0.16)),
    sampleTrack(nArmL, "rotation", 0.85, 12, (u) => eulerToQuat(0, 0, u * 0.88)),
    sampleTrack(nArmR, "rotation", 0.85, 12, (u) => eulerToQuat(0, 0, -u * 0.88)),
  ]);

  return g.toGLB([nRoot]);
}

// ===========================================================================
// 1. Джонни Наркоман — wiry assassin, spiky yellow hair, torn orange vest,
//    ripped blue jeans, heavy steel-toe boots, gauntlets + glowing green/purple daggers!
// ===========================================================================
function buildJohnny() {
  return buildHumanoid({
    hipY: 0.77, shoulderY: 0.50, shoulderX: 0.24, hipX: 0.115, headY: 0.60,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      pPelvis.mat("#345c85", "denim", 0.85).addEllipsoid(0, 0.02, 0, 0.19, 0.12, 0.14, 16, 10);
      // Leather belt + brass buckle + side pouch
      pPelvis.mat("#5a3720", "leather", 0.72).addTorus(0, 0.08, 0, 0.175, 0.032, 18, 8, "y");
      pPelvis.mat("#c8b878", "metal", 0.32, 0.82).addRoundedBox(0, 0.08, 0.185, 0.085, 0.065, 0.035);
      pPelvis.mat("#6b4426", "leather", 0.75).addRoundedBox(0.20, -0.02, 0.04, 0.09, 0.15, 0.11);

      // Lean muscular torso in tattered orange tank top + leather chest harness
      pTorso.mat("#d85e1e", "cloth", 0.80).addLoft([
        { y: 0.06, rx: 0.165, rz: 0.115 },
        { y: 0.22, rx: 0.18, rz: 0.125 },
        { y: 0.42, rx: 0.225, rz: 0.14 },
        { y: 0.54, rx: 0.195, rz: 0.125 },
      ], 18, true, true, 0.18);
      // Shoulder strap across chest
      const leather = pTorso.mat("#5c3822", "leather", 0.72);
      leather.addLimb([-0.14, 0.53, 0.125], [0.15, 0.08, 0.125], 0.028, 0.028, 10);
      leather.addLimb([-0.14, 0.53, -0.115], [0.15, 0.08, -0.115], 0.028, 0.028, 10);

      // Sculpted head + wild spiky blonde hair!
      addPortraitHead(pHead, g, "#e5b592", "johnny_narkoman.jpg", null, { rx: 0.14, ry: 0.17, rz: 0.15, wideEyes: true, bigGrin: true, browHex: "#b88a18" });
      const hair = pHead.mat("#f2c832", "cloth", 0.55);
      hair.addEllipsoid(0, 0.28, -0.02, 0.155, 0.11, 0.15, 16, 10);
      const spikes = [
        [[0, 0.32, 0.04], [0, 0.54, 0.08], 0.055],
        [[0.08, 0.30, 0.02], [0.18, 0.50, 0.04], 0.05],
        [[-0.08, 0.30, 0.02], [-0.18, 0.50, 0.04], 0.05],
        [[0.12, 0.26, -0.05], [0.24, 0.42, -0.08], 0.045],
        [[-0.12, 0.26, -0.05], [-0.24, 0.42, -0.08], 0.045],
        [[0, 0.30, -0.09], [0, 0.48, -0.20], 0.055],
        [[0.06, 0.28, -0.10], [0.14, 0.44, -0.20], 0.045],
        [[-0.06, 0.28, -0.10], [-0.14, 0.44, -0.20], 0.045],
      ];
      for (const [p0, p1, r] of spikes) hair.addLimb(p0, p1, r, 0.006, 8, 0, false);

      // Muscular bare arms + armored steel bracers + glowing curved daggers (left purple, right green)
      for (const [part, glowHex] of [[pArmL, "#a84bf2"], [pArmR, "#4cf25a"]]) {
        part.mat("#e5b592", "skin", 0.70).addLimb([0, 0, 0], [0, -0.23, 0.03], 0.062, 0.052, 12, 0.12);
        part.mat("#5c3822", "leather", 0.72).addTorus(0, -0.12, 0.015, 0.06, 0.016, 12, 6, "y");
        // Armored steel gauntlet
        const metal = part.mat("#68707a", "metal", 0.35, 0.80);
        metal.addLimb([0, -0.23, 0.03], [0, -0.40, 0.09], 0.058, 0.064, 12, 0.04);
        metal.addTorus(0, -0.24, 0.035, 0.066, 0.018, 12, 6, "y");
        // Hand + raised middle finger!
        const skin = part.mat("#e5b592", "skin", 0.70);
        skin.addEllipsoid(0, -0.42, 0.11, 0.048, 0.045, 0.055, 10, 8);
        skin.addLimb([0, -0.40, 0.13], [0, -0.30, 0.19], 0.018, 0.014, 8);
        // Glowing jagged dagger blade mounted to gauntlet
        const blade = part.mat("#dbe3ec", "metal", 0.22, 0.88, glowHex, 0.65);
        blade.addLimb([0, -0.44, 0.15], [0, -0.48, 0.56], 0.058, 0.005, 8, 0.15, false);
        part.mat("#d4a848", "metal", 0.3, 0.85).addTorus(0, -0.44, 0.16, 0.065, 0.018, 12, 6, "z");
      }
      addSculptedLeg(pLegL, "#345c85", "denim", "#5c3b24", { steelToe: true });
      addSculptedLeg(pLegR, "#345c85", "denim", "#5c3b24", { steelToe: true });
    },
  });
}

// ===========================================================================
// 2. Сибагат — Asylum straitjacket with leather belts/buckles, curly dark hair,
//    wide charismatic smile, burgundy labor book (трудовая книжка)
// ===========================================================================
function buildSibagat() {
  return buildHumanoid({
    hipY: 0.80, shoulderY: 0.52, shoulderX: 0.25, hipX: 0.12, headY: 0.62,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Flared straitjacket coat skirt around hips
      pPelvis.mat("#cfc2ad", "cloth", 0.88).addLoft([
        { y: -0.22, rx: 0.26, rz: 0.19 },
        { y: -0.06, rx: 0.23, rz: 0.165 },
        { y: 0.09, rx: 0.20, rz: 0.145 },
      ], 18, true, true, 0.12);

      // Sculpted straitjacket torso + high collar + thick leather restraint straps & brass buckles
      pTorso.mat("#d4c7b2", "cloth", 0.88).addLoft([
        { y: 0.04, rx: 0.20, rz: 0.145 },
        { y: 0.26, rx: 0.22, rz: 0.155 },
        { y: 0.46, rx: 0.245, rz: 0.16 },
        { y: 0.58, rx: 0.16, rz: 0.13 },
      ], 18, true, true, 0.14);
      // High collar
      pTorso.mat("#c4b59e", "cloth", 0.88).addCylinder(0, 0.59, 0, 0.135, 0.145, 0.08, 16);
      // Leather straps + buckles
      const strap = pTorso.mat("#4a3122", "leather", 0.72);
      const brass = pTorso.mat("#c9a554", "metal", 0.35, 0.82);
      for (const [sy, bx] of [[0.42, 0.07], [0.22, -0.07], [0.08, 0.05]]) {
        strap.addTorus(0, sy, 0, 0.215, 0.028, 20, 8, "y");
        brass.addRoundedBox(bx, sy, 0.175, 0.065, 0.055, 0.03);
      }

      // Sculpted head + dark curly hair + wide smile
      addPortraitHead(pHead, g, "#dfb294", "sibagat.jpg", null, { rx: 0.14, ry: 0.17, rz: 0.148, bigGrin: true, browHex: "#221b18" });
      const hair = pHead.mat("#221b18", "cloth", 0.85);
      hair.addEllipsoid(0, 0.25, -0.025, 0.155, 0.125, 0.155, 18, 12);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        hair.addEllipsoid(Math.sin(a) * 0.11, 0.31 + (i % 2) * 0.03, Math.cos(a) * 0.11 - 0.02, 0.055, 0.05, 0.055, 8, 6);
      }

      // Straitjacket sleeves with straps + трудовая книжка in right hand
      for (const part of [pArmL, pArmR]) {
        part.mat("#d4c7b2", "cloth", 0.88).addLimb([0, 0, 0], [0, -0.25, 0.04], 0.078, 0.068, 14, 0.06);
        part.mat("#d4c7b2", "cloth", 0.88).addLimb([0, -0.25, 0.04], [0, -0.46, 0.11], 0.066, 0.058, 14, 0.04);
        part.mat("#4a3122", "leather", 0.72).addTorus(0, -0.34, 0.07, 0.068, 0.018, 12, 6, "y");
        part.mat("#dfb294", "skin", 0.70).addEllipsoid(0, -0.49, 0.12, 0.046, 0.046, 0.052, 10, 8);
      }
      // Трудовая книжка (burgundy cover + gold emblem + white pages)
      pArmR.mat("#8c262e", "leather", 0.65).addRoundedBox(0, -0.50, 0.20, 0.15, 0.21, 0.045);
      pArmR.mat("#f0e8d8", "cloth", 0.85).addRoundedBox(0, -0.50, 0.20, 0.135, 0.195, 0.052);
      pArmR.mat("#e6c367", "metal", 0.35, 0.8).addEllipsoid(0, -0.47, 0.228, 0.036, 0.036, 0.008, 10, 8);

      addSculptedLeg(pLegL, "#59402d", "cloth", "#2b211b", { len: 0.78 });
      addSculptedLeg(pLegR, "#59402d", "cloth", "#2b211b", { len: 0.78 });
    },
  });
}

// ===========================================================================
// 3. Трактор Закиров — Rounded Soviet green-white-red tractor, sculpted face
//    inside cab with green gold-embroidered tyubeteyka, exhaust stack,
//    glowing round headlights, and 4 organic sculpted ear-wheels!
// ===========================================================================
function buildTraktorZakirov() {
  const g = new GLBBuilder();
  const pBody = new Part(g);
  const pWheels = [new Part(g), new Part(g), new Part(g), new Part(g)];

  // Rounded tractor hood with Tatarstan green/white/red livery
  pBody.mat("#2e7d44", "tatar", 0.52, 0.25).addLoft([
    { y: 0.26, rx: 0.36, rz: 0.68, oz: 0.18 },
    { y: 0.44, rx: 0.38, rz: 0.70, oz: 0.18 },
    { y: 0.74, rx: 0.34, rz: 0.66, oz: 0.16 },
    { y: 0.86, rx: 0.28, rz: 0.58, oz: 0.14 },
  ], 20, true, true, 0.42);
  // Lower chassis red beam
  pBody.mat("#c43832", "metal", 0.55, 0.25).addRoundedBox(0, 0.28, 0.10, 0.74, 0.18, 1.38);
  // Front radiator grille + smiling front bumper
  pBody.mat("#383e44", "metal", 0.45, 0.75).addRoundedBox(0, 0.56, 0.86, 0.46, 0.38, 0.06);
  for (let i = -2; i <= 2; i++) {
    pBody.mat("#1e2226", "metal", 0.5, 0.7).addRoundedBox(0, 0.56 + i * 0.06, 0.895, 0.38, 0.025, 0.02);
  }
  // Round chrome headlights with warm amber glow
  for (const sx of [-1, 1]) {
    pBody.mat("#5a6268", "metal", 0.35, 0.8).addCylinder(sx * 0.36, 0.72, 0.68, 0.085, 0.095, 0.14, 14, "z");
    pBody.mat("#fff2a8", "honey", 0.18, 0.1, "#ffd858", 0.95).addEllipsoid(sx * 0.36, 0.72, 0.75, 0.08, 0.08, 0.04, 12, 8);
  }
  // Rounded tractor cab + roof + step ladder
  pBody.mat("#286b3a", "metal", 0.52, 0.25).addLoft([
    { y: 0.65, rx: 0.42, rz: 0.36, oz: -0.26 },
    { y: 1.28, rx: 0.40, rz: 0.34, oz: -0.26 },
    { y: 1.38, rx: 0.36, rz: 0.30, oz: -0.26 },
  ], 18, true, true, 0.45);
  // Friendly portrait face peeking out of the cab windshield!
  addPortraitHead(pBody, g, "#e5b592", "traktor_zakirov.jpg", [0.43, 0.61, 0.23, 0.43], {
    rx: 0.28, ry: 0.26, rz: 0.24, cy: 1.06, neck: false, ears: false,
  });
  // Gold-embroidered green Tatar tyubeteyka on top of cab/head!
  pBody.mat("#1d5932", "cloth", 0.72).addLoft([
    { y: 1.30, rx: 0.32, rz: 0.30, oz: -0.04 },
    { y: 1.48, rx: 0.29, rz: 0.27, oz: -0.04 },
    { y: 1.56, rx: 0.22, rz: 0.20, oz: -0.04 },
  ], 20, true, true, 0.12);
  pBody.mat("#e3be54", "metal", 0.35, 0.7).addTorus(0, 1.38, -0.04, 0.315, 0.026, 22, 8, "y");
  pBody.mat("#e3be54", "metal", 0.35, 0.7).addTorus(0, 1.50, -0.04, 0.275, 0.018, 22, 8, "y");
  // Diesel exhaust stack on right side with perforated heat shield
  const metal = pBody.mat("#4e545c", "metal", 0.38, 0.82);
  metal.addLimb([-0.42, 0.62, -0.18], [-0.48, 1.56, -0.18], 0.048, 0.045, 12, 0, false);
  metal.addCylinder(-0.47, 1.14, -0.18, 0.072, 0.072, 0.46, 12);
  metal.addLimb([-0.48, 1.56, -0.18], [-0.54, 1.66, -0.24], 0.045, 0.04, 10, 0, false);

  // 4 Sculpted organic ear-wheels (outer fleshy helix torus + inner conch depression!)
  const makeEarWheel = (part, r, w) => {
    part.mat("#e4ab8b", "skin", 0.68).addTorus(0, 0, 0, r * 0.78, r * 0.26, 22, 12, "x");
    part.mat("#d49676", "skin", 0.72).addCylinder(0, 0, 0, r * 0.78, r * 0.78, w * 0.88, 20, "x");
    part.mat("#b8785a", "skin", 0.78).addTorus(0, 0, 0, r * 0.42, r * 0.14, 18, 8, "x");
    part.mat("#945a42", "skin", 0.82).addEllipsoid(0, 0, 0, w * 0.52, r * 0.28, r * 0.28, 12, 8);
  };
  makeEarWheel(pWheels[0], 0.28, 0.22);
  makeEarWheel(pWheels[1], 0.28, 0.22);
  makeEarWheel(pWheels[2], 0.44, 0.28);
  makeEarWheel(pWheels[3], 0.44, 0.28);

  const wPos = [[0.46, 0.28, 0.52], [-0.46, 0.28, 0.52], [0.54, 0.44, -0.34], [-0.54, 0.44, -0.34]];
  const wNodes = pWheels.map((pw, i) => g.addNode(`Wheel${i}`, { t: wPos[i], mesh: pw.build() }));
  const nChassis = g.addNode("Chassis", { mesh: pBody.build(), children: wNodes });
  const nRoot = g.addNode("HeroRoot", { children: [nChassis] });

  g.addAnimation("Idle", [
    sampleTrack(nChassis, "translation", 1.2, 12, (u) => [0, Math.sin(u * Math.PI * 4) * 0.022, 0]),
    sampleTrack(nChassis, "rotation", 1.2, 12, (u) => eulerToQuat(0, 0, Math.sin(u * Math.PI * 2) * 0.018)),
  ]);
  g.addAnimation("Running_A", [
    sampleTrack(nChassis, "translation", 0.6, 12, (u) => [0, Math.abs(Math.sin(u * Math.PI * 2)) * 0.055, 0]),
    ...wNodes.map((w) => sampleTrack(w, "rotation", 0.6, 12, (u) => eulerToQuat(u * Math.PI * 2, 0, 0))),
  ]);
  g.addAnimation("1H_Melee_Attack_Chop", [
    sampleTrack(nChassis, "rotation", 0.5, 10, (u) => eulerToQuat(Math.sin(u * Math.PI) * 0.24, 0, 0)),
    sampleTrack(nChassis, "translation", 0.5, 10, (u) => [0, Math.sin(u * Math.PI) * 0.11, Math.sin(u * Math.PI) * 0.24]),
  ]);
  g.addAnimation("Spellcast_Shoot", [
    sampleTrack(nChassis, "translation", 0.7, 14, (u) => [0, Math.sin(u * Math.PI) * 0.24, 0]),
    sampleTrack(nChassis, "rotation", 0.7, 14, (u) => eulerToQuat(-0.28 * Math.sin(u * Math.PI), 0, 0)),
  ]);
  g.addAnimation("Death_A", [
    sampleTrack(nChassis, "rotation", 0.85, 12, (u) => eulerToQuat(0.12 * u, 0, -u * 0.95)),
    sampleTrack(nChassis, "translation", 0.85, 12, (u) => [u * 0.22, -u * 0.10, 0]),
  ]);
  return g.toGLB([nRoot]);
}

// ===========================================================================
// 4. Сунь Хуй Ляо — Martial artist in crimson-and-gold robe, rope sash + sake
//    gourd, acoustic guitar strapped on back, blazing fiery orange fists!
// ===========================================================================
function buildSunHuiLiao() {
  return buildHumanoid({
    hipY: 0.78, shoulderY: 0.51, shoulderX: 0.27, hipX: 0.125, headY: 0.61,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Flowing crimson martial robe skirt + thick braided rope sash + sake gourd
      pPelvis.mat("#b22c25", "cloth", 0.78).addLoft([
        { y: -0.20, rx: 0.27, rz: 0.19 },
        { y: -0.02, rx: 0.22, rz: 0.16 },
        { y: 0.09, rx: 0.20, rz: 0.145 },
      ], 18, true, true, 0.12);
      pPelvis.mat("#9c784c", "cloth", 0.88).addTorus(0, 0.07, 0, 0.215, 0.038, 20, 8, "y");
      // Sake gourd (two stacked spheres + cork!)
      const gourd = pPelvis.mat("#d2a66e", "wood", 0.62);
      gourd.addEllipsoid(0.24, -0.05, 0.12, 0.095, 0.11, 0.095, 14, 10);
      gourd.addEllipsoid(0.24, 0.06, 0.12, 0.06, 0.065, 0.06, 12, 8);
      pPelvis.mat("#8c2824", "cloth", 0.8).addTorus(0.24, 0.02, 0.12, 0.052, 0.015, 12, 6, "y");

      // Athletic V-neck crimson martial tunic with gold trim + exposed muscular chest
      pTorso.mat("#b82e26", "cloth", 0.78).addLoft([
        { y: 0.06, rx: 0.19, rz: 0.135 },
        { y: 0.26, rx: 0.22, rz: 0.15 },
        { y: 0.46, rx: 0.255, rz: 0.155 },
        { y: 0.56, rx: 0.21, rz: 0.135 },
      ], 18, true, true, 0.16);
      pTorso.mat("#e0b190", "skin", 0.70).addEllipsoid(0, 0.44, 0.12, 0.085, 0.11, 0.04, 12, 8); // open chest V
      const gold = pTorso.mat("#e6b64c", "cloth", 0.55, 0.25);
      gold.addLimb([-0.10, 0.55, 0.145], [0.02, 0.28, 0.155], 0.022, 0.022, 8);
      gold.addLimb([0.10, 0.55, 0.145], [-0.02, 0.28, 0.155], 0.022, 0.022, 8);

      // Detailed acoustic guitar strapped diagonally across his back!
      const gWood = pTorso.mat("#a66634", "wood", 0.58);
      gWood.addEllipsoid(0.02, 0.18, -0.21, 0.19, 0.18, 0.068, 16, 10); // lower bout
      gWood.addEllipsoid(-0.04, 0.36, -0.21, 0.14, 0.13, 0.065, 16, 10); // upper bout
      pTorso.mat("#24160e", "wood", 0.75).addCylinder(-0.01, 0.27, -0.275, 0.055, 0.055, 0.015, 12, "z"); // soundhole
      pTorso.mat("#4e301a", "wood", 0.68).addLimb([-0.08, 0.46, -0.21], [-0.22, 0.86, -0.21], 0.034, 0.028, 10); // neck
      pTorso.mat("#382012", "wood", 0.68).addRoundedBox(-0.24, 0.90, -0.21, 0.085, 0.12, 0.035); // headstock

      // Portrait head + dark sculpted hair
      addPortraitHead(pHead, g, "#e0b190", "sun_hui_liao.jpg", [0.41, 0.505, 0.12, 0.27], { rx: 0.142, ry: 0.168, rz: 0.15 });
      pHead.mat("#261e1a", "cloth", 0.82).addEllipsoid(0, 0.25, -0.025, 0.155, 0.115, 0.155, 18, 12);

      // Rolled red sleeves + muscular forearms + blazing fiery orange fists with flame wisps!
      for (const part of [pArmL, pArmR]) {
        part.mat("#b82e26", "cloth", 0.78).addLimb([0, 0, 0], [0, -0.18, 0.02], 0.082, 0.075, 14, 0.08);
        part.mat("#e0b190", "skin", 0.70).addLimb([0, -0.18, 0.02], [0, -0.40, 0.08], 0.064, 0.055, 14, 0.12);
        // Blazing fire fist!
        part.mat("#ffaa22", "honey", 0.15, 0.0, "#ff5500", 1.0).addEllipsoid(0, -0.44, 0.10, 0.105, 0.105, 0.11, 14, 10);
        part.mat("#ffe666", "honey", 0.15, 0.0, "#ff8800", 1.0).addLimb([0, -0.42, 0.10], [0, -0.28, 0.14], 0.065, 0.01, 8, 0, false);
      }
      addSculptedLeg(pLegL, "#3d2422", "cloth", "#523523", { rThigh: 0.115, rKnee: 0.092 });
      addSculptedLeg(pLegR, "#3d2422", "cloth", "#523523", { rThigh: 0.115, rKnee: 0.092 });
    },
  });
}

// ===========================================================================
// 5. Латфуллин Нечистый — Tall lanky muddy tattered suit & tie, dark sunglasses,
//    carrying his iconic bulky black plastic bag (Чёрный пакет)!
// ===========================================================================
function buildLatfullin() {
  return buildHumanoid({
    hipY: 0.84, shoulderY: 0.56, shoulderX: 0.25, hipX: 0.115, headY: 0.67,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Long muddy suit coat tails
      pPelvis.mat("#6b533a", "cloth", 0.90).addLoft([
        { y: -0.24, rx: 0.24, rz: 0.17 },
        { y: -0.04, rx: 0.21, rz: 0.15 },
        { y: 0.09, rx: 0.19, rz: 0.135 },
      ], 18, true, true, 0.16);

      // Lanky muddy suit jacket + dirty dress shirt + crooked tie + lapels
      pTorso.mat("#6e563c", "cloth", 0.90).addLoft([
        { y: 0.04, rx: 0.185, rz: 0.13 },
        { y: 0.28, rx: 0.205, rz: 0.14 },
        { y: 0.50, rx: 0.245, rz: 0.145 },
        { y: 0.60, rx: 0.18, rz: 0.125 },
      ], 18, true, true, 0.20);
      pTorso.mat("#bfb098", "cloth", 0.88).addEllipsoid(0, 0.42, 0.135, 0.075, 0.16, 0.025, 12, 8); // dirty shirt
      pTorso.mat("#453628", "cloth", 0.88).addLimb([0, 0.54, 0.155], [0.02, 0.18, 0.155], 0.024, 0.036, 8); // tie

      // Portrait head (already has iconic dark sunglasses!) + 3D sunglasses frame + messy hair
      addPortraitHead(pHead, g, "#bfa080", "latfullin_nechisty.jpg", [0.48, 0.59, 0.06, 0.215], { rx: 0.135, ry: 0.17, rz: 0.145 });
      pHead.mat("#16161a", "metal", 0.18, 0.55).addRoundedBox(0.055, 0.215, 0.142, 0.088, 0.055, 0.03);
      pHead.mat("#16161a", "metal", 0.18, 0.55).addRoundedBox(-0.055, 0.215, 0.142, 0.088, 0.055, 0.03);
      pHead.mat("#2e241c", "cloth", 0.92).addEllipsoid(0, 0.28, -0.02, 0.142, 0.095, 0.145, 16, 10);

      // Suit sleeves + hands + bulky sculpted Чёрный пакет in right hand!
      for (const part of [pArmL, pArmR]) {
        part.mat("#6e563c", "cloth", 0.90).addLimb([0, 0, 0], [0, -0.26, 0.03], 0.068, 0.06, 14, 0.04);
        part.mat("#6e563c", "cloth", 0.90).addLimb([0, -0.26, 0.03], [0, -0.48, 0.09], 0.058, 0.052, 14, 0.02);
        part.mat("#bfa080", "skin", 0.78).addEllipsoid(0, -0.51, 0.10, 0.044, 0.044, 0.05, 10, 8);
      }
      // Iconic bulky Чёрный пакет with crumpled shape & handles!
      const bag = pArmR.mat("#1c1c22", "leather", 0.36, 0.22);
      bag.addLoft([
        { y: -0.92, rx: 0.15, rz: 0.10, oz: 0.12 },
        { y: -0.78, rx: 0.17, rz: 0.12, oz: 0.12 },
        { y: -0.60, rx: 0.14, rz: 0.09, oz: 0.11 },
      ], 16, true, true, 0.32);
      bag.addTorus(0, -0.56, 0.11, 0.075, 0.016, 14, 6, "z");

      addSculptedLeg(pLegL, "#5c4732", "cloth", "#382a1e", { len: 0.84, rThigh: 0.095, rKnee: 0.08 });
      addSculptedLeg(pLegR, "#5c4732", "cloth", "#382a1e", { len: 0.84, rThigh: 0.095, rKnee: 0.08 });
    },
  });
}

// ===========================================================================
// 6. Сержант Аглиев — Stocky armored tank in padded olive jacket, sXe-16
//    steel exoskeleton, tanker helmet + goggles, wooden Bashkir honey barrel
//    on back with copper pipes & brass honey flamethrower!
// ===========================================================================
function buildAgliev() {
  return buildHumanoid({
    hipY: 0.78, shoulderY: 0.54, shoulderX: 0.33, hipX: 0.14, headY: 0.65,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      pPelvis.mat("#4e5a34", "cloth", 0.84).addEllipsoid(0, 0.02, 0, 0.26, 0.14, 0.20, 16, 10);
      pPelvis.mat("#5c636a", "metal", 0.38, 0.82).addRoundedBox(0, -0.02, 0.18, 0.22, 0.18, 0.08); // codpiece armor

      // Stocky olive padded jacket + steel exoskeleton bars + heavy curved pauldrons
      pTorso.mat("#5c6b3a", "cloth", 0.84).addLoft([
        { y: 0.04, rx: 0.26, rz: 0.20 },
        { y: 0.28, rx: 0.285, rz: 0.22 },
        { y: 0.50, rx: 0.30, rz: 0.21 },
        { y: 0.60, rx: 0.23, rz: 0.17 },
      ], 18, true, true, 0.22);
      // sXe-16 chest plate + steel exo tubes
      pTorso.mat("#d4c090", "cloth", 0.65).addRoundedBox(0, 0.44, 0.215, 0.22, 0.085, 0.03);
      const steel = pTorso.mat("#687078", "metal", 0.38, 0.84);
      for (const sx of [-1, 1]) {
        steel.addEllipsoid(sx * 0.32, 0.52, 0, 0.135, 0.115, 0.15, 14, 10); // rounded armored pauldron
        steel.addLimb([sx * 0.14, 0.58, 0.18], [sx * 0.16, 0.06, 0.20], 0.026, 0.026, 10); // front exo strut
      }
      // Giant wooden Bashkir honey barrel strapped horizontally on his back!
      const wood = pTorso.mat("#9c6836", "wood", 0.72);
      wood.addLoft([
        { y: 0.22, rx: 0.24, rz: 0.17, oz: -0.32 },
        { y: 0.44, rx: 0.28, rz: 0.22, oz: -0.34 },
        { y: 0.66, rx: 0.24, rz: 0.17, oz: -0.32 },
      ], 18, true, true, 0.08);
      steel.addTorus(0, 0.30, -0.33, 0.265, 0.022, 18, 6, "y");
      steel.addTorus(0, 0.58, -0.33, 0.265, 0.022, 18, 6, "y");
      // Copper hose + glowing golden honey nozzle!
      pTorso.mat("#b87a3e", "metal", 0.35, 0.82).addLimb([-0.26, 0.42, -0.30], [-0.34, 0.20, -0.10], 0.028, 0.028, 10);
      pTorso.mat("#f2b420", "honey", 0.18, 0.05, "#e69e10", 0.6).addEllipsoid(0, 0.20, -0.32, 0.075, 0.09, 0.075, 10, 8);

      // Portrait head + padded tanker helmet with ear flaps & aviator goggles!
      addPortraitHead(pHead, g, "#e6b996", "serzhant_agliev.jpg", [0.43, 0.63, 0.24, 0.42], { rx: 0.155, ry: 0.17, rz: 0.155 });
      const helm = pHead.mat("#585b40", "leather", 0.76);
      helm.addEllipsoid(0, 0.23, -0.02, 0.185, 0.155, 0.18, 18, 12);
      for (const sx of [-1, 1]) helm.addEllipsoid(sx * 0.175, 0.14, -0.01, 0.048, 0.085, 0.075, 10, 8); // earpads
      // Aviator goggles on forehead
      pHead.mat("#484c52", "metal", 0.38, 0.8).addTorus(0.065, 0.27, 0.15, 0.048, 0.014, 14, 6, "z");
      pHead.mat("#484c52", "metal", 0.38, 0.8).addTorus(-0.065, 0.27, 0.15, 0.048, 0.014, 14, 6, "z");
      pHead.mat("#9ec4dc", "metal", 0.15, 0.6).addEllipsoid(0.065, 0.27, 0.152, 0.042, 0.038, 0.015, 10, 8);
      pHead.mat("#9ec4dc", "metal", 0.15, 0.6).addEllipsoid(-0.065, 0.27, 0.152, 0.042, 0.038, 0.015, 10, 8);

      // Exo-arms + heavy brass honey sprayer cannon on right arm!
      for (const part of [pArmL, pArmR]) {
        part.mat("#5c6b3a", "cloth", 0.84).addLimb([0, 0, 0], [0, -0.24, 0.03], 0.092, 0.082, 14, 0.08);
        part.mat("#5c6b3a", "cloth", 0.84).addLimb([0, -0.24, 0.03], [0, -0.44, 0.10], 0.08, 0.072, 14, 0.06);
        part.mat("#687078", "metal", 0.38, 0.84).addLimb([0, -0.04, -0.08], [0, -0.40, -0.02], 0.026, 0.026, 8);
        part.mat("#e6b996", "skin", 0.70).addEllipsoid(0, -0.46, 0.12, 0.056, 0.052, 0.058, 10, 8);
      }
      // Brass honey cannon + glowing honey stream tip
      pArmR.mat("#94703c", "metal", 0.34, 0.82).addCylinder(0, -0.44, 0.30, 0.068, 0.088, 0.50, 14, "z");
      pArmR.mat("#525860", "metal", 0.38, 0.85).addTorus(0, -0.44, 0.50, 0.072, 0.018, 14, 6, "z");
      pArmR.mat("#ffbf24", "honey", 0.15, 0.0, "#ffa800", 0.95).addLimb([0, -0.44, 0.54], [0, -0.46, 0.72], 0.045, 0.018, 10, 0, false);

      addSculptedLeg(pLegL, "#4c5738", "cloth", "#585e66", { rThigh: 0.125, rKnee: 0.10, steelToe: true });
      addSculptedLeg(pLegR, "#4c5738", "cloth", "#585e66", { rThigh: 0.125, rKnee: 0.10, steelToe: true });
    },
  });
}

// ===========================================================================
// 7. Антоха Васильевский — Muscular brawler in pink polo shirt, blue jeans,
//    two cast-iron kettlebells on belt chains, taped wrists, HUGE spiked
//    barbell-club!
// ===========================================================================
function buildAntokha() {
  return buildHumanoid({
    hipY: 0.80, shoulderY: 0.53, shoulderX: 0.29, hipX: 0.13, headY: 0.63,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      pPelvis.mat("#345982", "denim", 0.85).addEllipsoid(0, 0.02, 0, 0.22, 0.13, 0.16, 16, 10);
      pPelvis.mat("#523420", "leather", 0.72).addTorus(0, 0.08, 0, 0.21, 0.032, 20, 8, "y");
      // Two sculpted cast-iron kettlebells (гири) hanging from belt!
      const iron = pPelvis.mat("#383d44", "metal", 0.40, 0.86);
      for (const [kx, kz] of [[0.26, 0.09], [-0.26, -0.04]]) {
        iron.addEllipsoid(kx, -0.09, kz, 0.085, 0.09, 0.085, 14, 10);
        iron.addTorus(kx, 0.01, kz, 0.055, 0.018, 14, 6, "z");
      }

      // Broad muscular torso in fitted pink polo shirt + folded collar
      pTorso.mat("#dc6278", "cloth", 0.76).addLoft([
        { y: 0.05, rx: 0.20, rz: 0.14 },
        { y: 0.28, rx: 0.24, rz: 0.165 },
        { y: 0.48, rx: 0.275, rz: 0.17 },
        { y: 0.58, rx: 0.21, rz: 0.14 },
      ], 18, true, true, 0.18);
      pTorso.mat("#eb8296", "cloth", 0.76).addTorus(0, 0.57, 0.01, 0.125, 0.032, 16, 8, "y");

      // Portrait head + short sculpted brown hair
      addPortraitHead(pHead, g, "#e5b592", "antokha_vasilevsky.jpg", [0.37, 0.49, 0.15, 0.29], { rx: 0.145, ry: 0.17, rz: 0.152 });
      pHead.mat("#755233", "cloth", 0.78).addEllipsoid(0, 0.25, -0.02, 0.156, 0.11, 0.156, 18, 12);

      // Muscular arms with short pink sleeves + athletic taped wrists + MASSIVE spiked barbell-club!
      for (const part of [pArmL, pArmR]) {
        part.mat("#dc6278", "cloth", 0.76).addLimb([0, 0, 0], [0, -0.15, 0.01], 0.088, 0.082, 14, 0.10);
        part.mat("#e5b592", "skin", 0.70).addLimb([0, -0.15, 0.01], [0, -0.34, 0.06], 0.075, 0.064, 14, 0.14);
        part.mat("#d8c8a6", "cloth", 0.85).addLimb([0, -0.32, 0.055], [0, -0.44, 0.09], 0.064, 0.06, 12, 0.02); // wrist wraps
        part.mat("#e5b592", "skin", 0.70).addEllipsoid(0, -0.46, 0.10, 0.054, 0.052, 0.058, 10, 8);
      }
      // MASSIVE spiked barbell-club (шипованная штанга-дубина)!
      pArmR.mat("#747c86", "metal", 0.30, 0.88).addCylinder(0, -0.46, 0.50, 0.032, 0.032, 1.24, 12, "z"); // steel bar
      pArmR.mat("#5c3a22", "leather", 0.75).addCylinder(0, -0.46, 0.05, 0.038, 0.038, 0.34, 12, "z"); // grip wrap
      const plates = pArmR.mat("#363b42", "metal", 0.38, 0.88);
      for (const pz of [0.80, 0.88, 0.96, 1.04]) {
        plates.addCylinder(0, -0.46, pz, 0.23, 0.23, 0.055, 18, "z");
      }
      const spikes = pArmR.mat("#c8d0da", "metal", 0.22, 0.92);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const dx = Math.cos(a), dy = Math.sin(a);
        spikes.addLimb([dx * 0.22, -0.46 + dy * 0.22, 0.92], [dx * 0.34, -0.46 + dy * 0.34, 0.92], 0.034, 0.004, 6, 0, false);
      }

      addSculptedLeg(pLegL, "#345982", "denim", "#6b4426", { len: 0.78, rThigh: 0.112 });
      addSculptedLeg(pLegR, "#345982", "denim", "#6b4426", { len: 0.78, rThigh: 0.112 });
    },
  });
}

// ===========================================================================
// 8. Био-голубь (smooth armored biomechanical pigeon)
// ===========================================================================
function buildBioPigeon() {
  const g = new GLBBuilder();
  const pBody = new Part(g), pWL = new Part(g), pWR = new Part(g);
  const hull = pBody.mat("#8e98a2", "metal", 0.38, 0.75);
  hull.addEllipsoid(0, 0.95, 0, 0.18, 0.15, 0.32, 18, 12);
  hull.addEllipsoid(0, 1.08, 0.26, 0.115, 0.115, 0.125, 16, 10);
  hull.addLimb([0, 0.94, -0.26], [0, 0.98, -0.48], 0.11, 0.04, 10, 0, false); // tail fan
  pBody.mat("#ff2e1e", "honey", 0.15, 0.1, "#ff2211", 1.0).addEllipsoid(0.06, 1.11, 0.34, 0.032, 0.032, 0.028, 10, 8);
  pBody.mat("#ff2e1e", "honey", 0.15, 0.1, "#ff2211", 1.0).addEllipsoid(-0.06, 1.11, 0.34, 0.032, 0.032, 0.028, 10, 8);
  pBody.mat("#d8a642", "metal", 0.4, 0.6).addLimb([0, 1.07, 0.36], [0, 1.04, 0.49], 0.038, 0.005, 8, 0, false);
  // Sculpted multi-feather mechanical wings
  for (const [pw, sx] of [[pWL, 1], [pWR, -1]]) {
    const wm = pw.mat("#7a848e", "metal", 0.38, 0.78);
    wm.addEllipsoid(sx * 0.24, 0, 0.02, 0.26, 0.038, 0.15, 14, 8);
    for (let f = 0; f < 4; f++) {
      wm.addLimb([sx * (0.28 + f * 0.05), 0, -0.02 - f * 0.04], [sx * (0.56 - f * 0.04), -0.02, -0.10 - f * 0.06], 0.035, 0.012, 8, 0, false);
    }
  }
  const nWL = g.addNode("WingL", { t: [0.14, 0.98, 0], mesh: pWL.build() });
  const nWR = g.addNode("WingR", { t: [-0.14, 0.98, 0], mesh: pWR.build() });
  const nBody = g.addNode("Body", { mesh: pBody.build(), children: [nWL, nWR] });
  const nRoot = g.addNode("PigeonRoot", { children: [nBody] });
  const flap = (dur) => [
    sampleTrack(nBody, "translation", dur, 12, (u) => [0, Math.sin(u * Math.PI * 2) * 0.09, 0]),
    sampleTrack(nWL, "rotation", dur, 12, (u) => eulerToQuat(0, 0, Math.sin(u * Math.PI * 2) * 0.68)),
    sampleTrack(nWR, "rotation", dur, 12, (u) => eulerToQuat(0, 0, -Math.sin(u * Math.PI * 2) * 0.68)),
  ];
  g.addAnimation("Idle", flap(0.65));
  g.addAnimation("Running_A", flap(0.40));
  g.addAnimation("1H_Melee_Attack_Chop", flap(0.35));
  g.addAnimation("Spellcast_Shoot", flap(0.35));
  g.addAnimation("Death_A", [sampleTrack(nBody, "translation", 0.6, 10, (u) => [0, -u * 0.9, 0])]);
  return g.toGLB([nRoot]);
}

// ===========================================================================
// 9. Санитар (asylum orderly in stained lab coat + head brace + mallet)
// ===========================================================================
function buildSanitar() {
  return buildHumanoid({
    hipY: 0.74, shoulderY: 0.49, shoulderX: 0.26, hipX: 0.12, headY: 0.59,
    build(g, { pPelvis, pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      pPelvis.mat("#cfd4cc", "cloth", 0.88).addLoft([
        { y: -0.22, rx: 0.24, rz: 0.18 }, { y: 0.08, rx: 0.20, rz: 0.145 },
      ], 16, true, true, 0.12);
      pTorso.mat("#d2d7cf", "cloth", 0.88).addLoft([
        { y: 0.04, rx: 0.20, rz: 0.145 }, { y: 0.30, rx: 0.225, rz: 0.155 }, { y: 0.52, rx: 0.24, rz: 0.15 },
      ], 16, true, true, 0.15);
      pHead.mat("#ada99c", "skin", 0.80).addEllipsoid(0, 0.17, 0, 0.135, 0.16, 0.14, 16, 12);
      pHead.mat("#545c64", "metal", 0.38, 0.82).addTorus(0, 0.21, 0, 0.148, 0.024, 18, 8, "y");
      for (const part of [pArmL, pArmR]) {
        part.mat("#d2d7cf", "cloth", 0.88).addLimb([0, 0, 0], [0, -0.42, 0.07], 0.072, 0.056, 12, 0.04);
      }
      // Heavy iron mallet
      pArmR.mat("#6b4c32", "wood", 0.76).addCylinder(0, -0.42, 0.28, 0.028, 0.028, 0.58, 10, "z");
      pArmR.mat("#4e545c", "metal", 0.40, 0.84).addRoundedBox(0, -0.42, 0.56, 0.24, 0.14, 0.14);
      addSculptedLeg(pLegL, "#44484e", "cloth", "#2a2c30", { len: 0.74 });
      addSculptedLeg(pLegR, "#44484e", "cloth", "#2a2c30", { len: 0.74 });
    },
  });
}

// ===========================================================================
// 10. Жигули (rounded classic blue VAZ-2106 + big brother on hood + banners)
// ===========================================================================
function buildZhiguli() {
  const g = new GLBBuilder();
  const p = new Part(g);
  const body = p.mat("#3a5d80", "metal", 0.42, 0.40);
  body.addRoundedBox(0, 0.48, 0, 1.06, 0.42, 2.22, 0.25);
  body.addRoundedBox(0, 0.85, -0.10, 0.94, 0.38, 1.12, 0.28);
  p.mat("#8eb0cc", "metal", 0.18, 0.35).addRoundedBox(0, 0.85, 0.46, 0.84, 0.26, 0.04);
  p.mat("#cfd6de", "metal", 0.28, 0.88).addRoundedBox(0, 0.46, 1.12, 0.92, 0.16, 0.04);
  for (const sx of [-1, 1]) {
    p.mat("#fff2b2", "honey", 0.15, 0.1, "#ffe066", 0.95).addEllipsoid(sx * 0.35, 0.50, 1.13, 0.085, 0.085, 0.04, 12, 8);
  }
  for (const [wx, wz] of [[0.54, 0.68], [-0.54, 0.68], [0.54, -0.68], [-0.54, -0.68]]) {
    p.mat("#1e2024", "leather", 0.85).addCylinder(wx, 0.22, wz, 0.22, 0.22, 0.15, 16, "x");
    p.mat("#b8c0c8", "metal", 0.32, 0.85).addCylinder(wx, 0.22, wz, 0.11, 0.11, 0.17, 14, "x");
  }
  // Big brother in Adidas tracksuit + flat cap crouching on the hood!
  p.mat("#22242a", "cloth", 0.82).addEllipsoid(0, 0.90, 0.64, 0.19, 0.19, 0.15, 14, 10);
  p.mat("#d8ae8e", "skin", 0.72).addEllipsoid(0, 1.15, 0.66, 0.11, 0.125, 0.115, 14, 10);
  p.mat("#2a2c32", "cloth", 0.82).addEllipsoid(0, 1.24, 0.68, 0.13, 0.055, 0.145, 12, 8);
  // Rolled banners on roof
  p.mat("#e6c44c", "cloth", 0.65).addCylinder(0, 1.12, -0.15, 0.09, 0.09, 0.96, 14, "x");

  const nCar = g.addNode("ZhiguliBody", { mesh: p.build() });
  const nRoot = g.addNode("ZhiguliRoot", { children: [nCar] });
  g.addAnimation("Idle", [sampleTrack(nCar, "translation", 0.8, 10, (u) => [0, Math.sin(u * Math.PI * 4) * 0.025, 0])]);
  return g.toGLB([nRoot]);
}

fs.mkdirSync(outDir, { recursive: true });
const outputs = [
  ["johnny_narkoman.glb", buildJohnny()],
  ["sibagat.glb", buildSibagat()],
  ["traktor_zakirov.glb", buildTraktorZakirov()],
  ["sun_hui_liao.glb", buildSunHuiLiao()],
  ["latfullin_nechisty.glb", buildLatfullin()],
  ["serzhant_agliev.glb", buildAgliev()],
  ["antokha_vasilevsky.glb", buildAntokha()],
  ["bio_pigeon.glb", buildBioPigeon()],
  ["sanitar.glb", buildSanitar()],
  ["zhiguli.glb", buildZhiguli()],
];
for (const [name, buf] of outputs) {
  fs.writeFileSync(path.join(outDir, name), buf);
  console.log(`Generated sculpted ${name}: ${buf.length} bytes`);
}
