"use strict";
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const rootDir = path.resolve(__dirname, "../..");
const outDir = path.join(rootDir, "client-godot/art/heroes");
const portraitPath = path.join(rootDir, "assets/portraits/kapitan_khalyapov.jpg");

// ---------------------------------------------------------------------------
// Minimal PNG encoder (RGBA 8-bit, zero dependencies)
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
  const tag = Buffer.from(type, "ascii");
  const body = Buffer.concat([tag, data]);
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Deterministic noise + 2D canvas drawing helpers
// ---------------------------------------------------------------------------
function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y) {
  return valueNoise(x, y) * 0.55 + valueNoise(x * 2.1 + 17, y * 2.1 + 31) * 0.3 + valueNoise(x * 4.3 + 5, y * 4.3 + 11) * 0.15;
}

class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
  }
  set(x, y, r, g, b, a = 255) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return;
    const i = (yi * this.w + xi) * 4;
    if (a >= 255) {
      this.buf[i] = r; this.buf[i + 1] = g; this.buf[i + 2] = b; this.buf[i + 3] = 255;
    } else {
      const k = a / 255, ik = 1 - k;
      this.buf[i] = Math.round(this.buf[i] * ik + r * k);
      this.buf[i + 1] = Math.round(this.buf[i + 1] * ik + g * k);
      this.buf[i + 2] = Math.round(this.buf[i + 2] * ik + b * k);
      this.buf[i + 3] = 255;
    }
  }
  fillRect(x, y, w, h, col) {
    const [r, g, b, a = 255] = col;
    const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w)), y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++)
        this.set(xx, yy, r, g, b, a);
  }
  strokeRect(x, y, w, h, t, col) {
    this.fillRect(x, y, w, t, col);
    this.fillRect(x, y + h - t, w, t, col);
    this.fillRect(x, y, t, h, col);
    this.fillRect(x + w - t, y, t, h, col);
  }
  drawLine(x0, y0, x1, y1, width, col) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      this.fillRect(x - width / 2, y - width / 2, width, width, col);
    }
  }
  addRust(x, y, w, h, density = 0.62, edgeBias = true) {
    const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w)), y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const u = (xx - x) / Math.max(1, w), v = (yy - y) / Math.max(1, h);
        const edge = edgeBias ? Math.max(0, 1 - Math.min(u, 1 - u, v, 1 - v) * 4.5) : 0;
        const n = fbm(xx * 0.045, yy * 0.045);
        const score = n + edge * 0.34;
        if (score > density) {
          const strength = Math.min(1, (score - density) * 3.8);
          const deep = score > density + 0.14;
          const r = deep ? 112 : 158;
          const g = deep ? 56 : 92;
          const b = deep ? 32 : 52;
          this.set(xx, yy, r, g, b, Math.round(strength * 225));
        } else if (n < 0.38) {
          // Subtle grime / paint aging
          this.set(xx, yy, 162, 148, 128, Math.round((0.38 - n) * 95));
        }
      }
    }
  }
}

// 5x7 Cyrillic bitmap font for "ЛИАЗ"
const GLYPHS = {
  "Л": [
    "01111",
    "01001",
    "01001",
    "01001",
    "01001",
    "01001",
    "11001",
  ],
  "И": [
    "10001",
    "10011",
    "10101",
    "10101",
    "11001",
    "10001",
    "10001",
  ],
  "А": [
    "00100",
    "01010",
    "10001",
    "10001",
    "11111",
    "10001",
    "10001",
  ],
  "З": [
    "01110",
    "10001",
    "00001",
    "00110",
    "00001",
    "10001",
    "01110",
  ],
};

function drawBitmapText(canvas, text, x, y, scale, col) {
  let cx = x;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (g) {
      for (let r = 0; r < g.length; r++) {
        for (let c = 0; c < g[r].length; c++) {
          if (g[r][c] === "1") {
            canvas.fillRect(cx + c * scale, y + r * scale, scale, scale, col);
          }
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawGlassWindow(c, x, y, w, h, withWiper = false) {
  // Black rubber seal
  c.fillRect(x, y, w, h, [28, 30, 34]);
  const pad = Math.max(3, Math.round(Math.min(w, h) * 0.08));
  const gx = x + pad, gy = y + pad, gw = w - pad * 2, gh = h - pad * 2;
  // Gradient glass with subtle reflection
  for (let yy = 0; yy < gh; yy++) {
    const t = yy / Math.max(1, gh - 1);
    const r = Math.round(48 + (1 - t) * 42);
    const g = Math.round(58 + (1 - t) * 48);
    const b = Math.round(74 + (1 - t) * 56);
    for (let xx = 0; xx < gw; xx++) {
      let rr = r, gg = g, bb = b;
      const diag = (xx / gw) * 0.7 + (yy / gh) * 0.5;
      if (diag > 0.25 && diag < 0.36) { rr += 28; gg += 32; bb += 36; }
      else if (diag > 0.42 && diag < 0.47) { rr += 18; gg += 22; bb += 26; }
      c.set(gx + xx, gy + yy, Math.min(255, rr), Math.min(255, gg), Math.min(255, bb));
    }
  }
  if (withWiper) {
    c.drawLine(gx + gw * 0.32, gy + gh - 3, gx + gw * 0.68, gy + gh * 0.42, 4, [24, 24, 26]);
    c.drawLine(gx + gw * 0.48, gy + gh * 0.66, gx + gw * 0.80, gy + gh * 0.32, 3, [34, 34, 38]);
  }
}

// ---------------------------------------------------------------------------
// Build the 1024x1024 atlas texture for both Bus + Captain Khalyapov clothing
// UV layout (4x2 panels, each 256x512 or sub-blocks):
//  [0..512,   0..512]   Bus FRONT (+Z)
//  [512..1024,0..512]   Bus SIDE (left & right)
//  [0..512,   512..768] Bus REAR (-Z)
//  [512..1024,512..768] Bus ROOF (+Y)
//  [0..256,   768..1024] Khalyapov T-shirt (with blue bus icon + navy collar/cuffs)
//  [256..512, 768..1024] Khalyapov Adidas Tracksuit Pants (navy + twin white stripes)
//  [512..768, 768..1024] Skin + Bald Head base + Shoes + Satchel leather
//  [768..1024,768..1024] Wheel tire/rim + Rusty bumper metal + Black steering rubber
// ---------------------------------------------------------------------------
function buildAtlasPNG() {
  const c = new Canvas(1024, 1024);
  const cream = [228, 220, 204];
  const blue = [68, 118, 168];
  const darkBlue = [48, 86, 128];
  const bumperRust = [116, 94, 74];

  // 1. BUS FRONT [0..512, 0..512]
  c.fillRect(0, 0, 512, 512, cream);
  // Blue horizontal stripe below windshield
  c.fillRect(0, 316, 512, 58, blue);
  c.fillRect(0, 312, 512, 5, darkBlue);
  c.fillRect(0, 374, 512, 5, darkBlue);
  // Lower rusty apron
  c.fillRect(0, 464, 512, 48, bumperRust);
  // Apply rust to painted body BEFORE drawing glass, sign, and lamps!
  c.addRust(0, 0, 512, 512, 0.65, true);
  // Destination sign box ("ЛИАЗ")
  c.fillRect(108, 36, 296, 78, [24, 24, 26]);
  c.strokeRect(104, 32, 304, 86, 5, [76, 68, 60]);
  drawBitmapText(c, "ЛИАЗ", 142, 47, 8, [242, 236, 224]);
  // Orange roof corner markers
  c.fillRect(28, 44, 42, 30, [224, 146, 46]);
  c.fillRect(442, 44, 42, 30, [224, 146, 46]);
  // Split front windshield
  drawGlassWindow(c, 34, 130, 216, 174, true);
  drawGlassWindow(c, 262, 130, 216, 174, true);
  // Grille & headlight bezels
  c.fillRect(156, 392, 200, 62, [58, 56, 54]);
  for (let gx = 168; gx < 346; gx += 18) c.fillRect(gx, 398, 9, 50, [34, 34, 36]);
  // Headlight housings
  c.fillRect(42, 394, 92, 56, [44, 42, 40]);
  c.fillRect(50, 402, 76, 40, [252, 212, 108]);
  c.fillRect(378, 394, 92, 56, [44, 42, 40]);
  c.fillRect(386, 402, 76, 40, [252, 212, 108]);

  // 2. BUS SIDE [512..1024, 0..512]
  c.fillRect(512, 0, 512, 512, cream);
  // Blue middle stripe
  c.fillRect(512, 316, 512, 58, blue);
  c.fillRect(512, 312, 512, 5, darkBlue);
  c.fillRect(512, 374, 512, 5, darkBlue);
  // Rust on painted side panels BEFORE windows!
  c.addRust(512, 0, 512, 512, 0.64, true);
  // 4 side passenger windows
  for (let i = 0; i < 4; i++) {
    drawGlassWindow(c, 534 + i * 120, 128, 106, 166, false);
  }
  // Door vertical seam near front
  c.fillRect(650, 124, 4, 348, [72, 66, 60]);
  // Wheel arch dark recesses painted along bottom
  c.fillRect(574, 420, 118, 92, [38, 34, 32]);
  c.fillRect(838, 420, 118, 92, [38, 34, 32]);

  // 3. BUS REAR [0..512, 512..768]
  c.fillRect(0, 512, 512, 256, cream);
  c.fillRect(0, 668, 512, 32, blue);
  c.addRust(0, 512, 512, 256, 0.65, true);
  drawGlassWindow(c, 48, 540, 196, 112, false);
  drawGlassWindow(c, 268, 540, 196, 112, false);
  // Red taillights
  c.fillRect(34, 712, 68, 28, [196, 46, 38]);
  c.fillRect(410, 712, 68, 28, [196, 46, 38]);
  // License plate
  c.fillRect(194, 716, 124, 28, [232, 228, 214]);
  c.strokeRect(194, 716, 124, 28, 3, [40, 40, 42]);
  c.fillRect(210, 725, 92, 10, [38, 38, 42]);

  // 4. BUS ROOF [512..1024, 512..768]
  c.fillRect(512, 512, 512, 256, [222, 214, 198]);
  // Roof ribs & hatch
  c.strokeRect(680, 570, 176, 140, 6, [156, 142, 124]);
  c.fillRect(686, 576, 164, 128, [206, 198, 182]);
  c.addRust(512, 512, 512, 256, 0.58, true);

  // 5. KHALYAPOV T-SHIRT [0..256, 768..1024]
  c.fillRect(0, 768, 256, 256, [226, 218, 206]);
  // Subtle cloth shading folds
  for (let y = 768; y < 1024; y++) {
    for (let x = 0; x < 256; x++) {
      const f = fbm(x * 0.05, y * 0.05);
      if (f < 0.45) c.set(x, y, 184, 174, 160, Math.round((0.45 - f) * 140));
    }
  }
  // Navy ringer collar band along top edge
  c.fillRect(0, 768, 256, 28, [44, 58, 86]);
  // Navy sleeve cuff band along bottom edge
  c.fillRect(0, 1002, 256, 22, [44, 58, 86]);
  // Small dark blue BUS emblem on left chest (center-right of shirt front)
  const bx = 152, by = 842;
  c.fillRect(bx, by, 38, 32, [46, 68, 102]);
  c.fillRect(bx + 5, by + 5, 12, 12, [226, 218, 206]);
  c.fillRect(bx + 21, by + 5, 12, 12, [226, 218, 206]);
  c.fillRect(bx + 6, by + 23, 6, 5, [226, 218, 206]);
  c.fillRect(bx + 26, by + 23, 6, 5, [226, 218, 206]);
  c.fillRect(bx + 5, by + 32, 8, 6, [46, 68, 102]);
  c.fillRect(bx + 25, by + 32, 8, 6, [46, 68, 102]);

  // 6. TRACKSUIT PANTS (navy + twin white stripes) [256..512, 768..1024]
  c.fillRect(256, 768, 256, 256, [38, 44, 62]);
  for (let y = 768; y < 1024; y++) {
    for (let x = 256; x < 512; x++) {
      const f = fbm(x * 0.06, y * 0.06);
      if (f > 0.55) c.set(x, y, 56, 64, 86, Math.round((f - 0.55) * 120));
    }
  }
  // Twin white Adidas stripes running vertically along outer seam (u around 0.5 of panel)
  c.fillRect(366, 768, 14, 256, [232, 230, 224]);
  c.fillRect(390, 768, 14, 256, [232, 230, 224]);

  // 7. SKIN / LEATHER / SHOES SWATCHES [512..768, 768..1024]
  // Top-left [512..640, 768..896]: Warm tanned skin matching portrait face seamlessly
  c.fillRect(512, 768, 128, 128, [202, 138, 108]);
  for (let y = 768; y < 896; y++) {
    for (let x = 512; x < 640; x++) {
      const f = fbm(x * 0.08, y * 0.08);
      c.set(x, y, f > 0.5 ? 218 : 176, f > 0.5 ? 154 : 114, f > 0.5 ? 122 : 88, 40);
    }
  }
  // Top-right [640..768, 768..896]: Dark charcoal conductor satchel & strap
  c.fillRect(640, 768, 128, 128, [42, 40, 42]);
  c.strokeRect(648, 776, 112, 112, 4, [66, 62, 60]);
  // Bottom-left [512..640, 896..1024]: Weathered brown-grey sneakers
  c.fillRect(512, 896, 128, 128, [104, 86, 70]);
  c.fillRect(512, 994, 128, 30, [212, 206, 194]); // sneaker sole
  // Bottom-right [640..768, 896..1024]: Dark navy sleeve/collar accent
  c.fillRect(640, 896, 128, 128, [44, 58, 86]);

  // 8. WHEELS & RUSTY METAL [768..1024, 768..1024]
  // Top-left [768..896, 768..896]: Wheel face (rubber tire + steel rim + spokes)
  const wcx = 832, wcy = 832;
  c.fillRect(768, 768, 128, 128, [34, 34, 36]);
  for (let y = 768; y < 896; y++) {
    for (let x = 768; x < 896; x++) {
      const dx = x - wcx, dy = y - wcy, r = Math.hypot(dx, dy);
      if (r < 58 && r >= 34) {
        c.set(x, y, 40, 38, 38); // tire sidewall
      } else if (r < 34 && r >= 28) {
        c.set(x, y, 126, 118, 108); // rim outer ring
      } else if (r < 28 && r >= 11) {
        const ang = Math.atan2(dy, dx);
        const hole = Math.sin(ang * 6) > 0.45 && r > 15 && r < 24;
        c.set(x, y, hole ? 48 : 106, hole ? 44 : 100, hole ? 42 : 94);
      } else if (r < 11) {
        c.set(x, y, 82, 76, 70); // center hub
      }
    }
  }
  // Top-right [896..1024, 768..896]: Tire tread
  c.fillRect(896, 768, 128, 128, [34, 33, 34]);
  for (let y = 768; y < 1024; y += 16) c.fillRect(896, y, 128, 6, [48, 46, 46]);
  // Bottom-left [768..896, 896..1024]: Rusty bumper / mirror steel
  c.fillRect(768, 896, 128, 128, [96, 82, 70]);
  c.addRust(768, 896, 128, 128, 0.52, false);
  // Bottom-right [896..1024, 896..1024]: Steering wheel dark rubber
  c.fillRect(896, 896, 128, 128, [46, 42, 40]);

  return encodePNG(1024, 1024, c.buf);
}

// ---------------------------------------------------------------------------
// 3D Geometry Builder (positions, normals, uvs, indices)
// ---------------------------------------------------------------------------
class MeshBuilder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.idx = [];
  }
  addVertex(x, y, z, nx, ny, nz, u, v) {
    const len = Math.hypot(nx, ny, nz) || 1;
    const i = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nrm.push(nx / len, ny / len, nz / len);
    this.uv.push(u, v);
    return i;
  }
  addTri(a, b, c) {
    this.idx.push(a, b, c);
  }
  addQuad(p0, p1, p2, p3, n, uvRect) {
    const [u0, v0, u1, v1] = uvRect;
    const a = this.addVertex(p0[0], p0[1], p0[2], n[0], n[1], n[2], u0, v1);
    const b = this.addVertex(p1[0], p1[1], p1[2], n[0], n[1], n[2], u1, v1);
    const c = this.addVertex(p2[0], p2[1], p2[2], n[0], n[1], n[2], u1, v0);
    const d = this.addVertex(p3[0], p3[1], p3[2], n[0], n[1], n[2], u0, v0);
    this.addTri(a, b, c);
    this.addTri(a, c, d);
  }
  // Box with per-face UV rects: { front, back, left, right, top, bottom }
  // +Z is front, -Z is back, +X is left, -X is right, +Y is top
  addBox(cx, cy, cz, sx, sy, sz, uvs, taperTopZ = 0, taperTopX = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const tx = hx - taperTopX, tz = hz - taperTopZ;
    const v = (x, y, z) => [cx + x, cy + y, cz + z];
    const f = uvs.front || uvs.all;
    const bk = uvs.back || uvs.all;
    const lf = uvs.left || uvs.side || uvs.all;
    const rt = uvs.right || uvs.side || uvs.all;
    const tp = uvs.top || uvs.all;
    const bt = uvs.bottom || uvs.all;
    // Front (+Z): looking at +Z from outside, left is +X, right is -X
    this.addQuad(v(-hx, -hy, hz), v(hx, -hy, hz), v(tx, hy, tz), v(-tx, hy, tz), [0, taperTopZ / sy, 1], f);
    // Back (-Z)
    this.addQuad(v(hx, -hy, -hz), v(-hx, -hy, -hz), v(-tx, hy, -tz), v(tx, hy, -tz), [0, taperTopZ / sy, -1], bk);
    // Left (+X)
    this.addQuad(v(hx, -hy, hz), v(hx, -hy, -hz), v(tx, hy, -tz), v(tx, hy, tz), [1, taperTopX / sy, 0], lf);
    // Right (-X)
    this.addQuad(v(-hx, -hy, -hz), v(-hx, -hy, hz), v(-tx, hy, tz), v(-tx, hy, -tz), [-1, taperTopX / sy, 0], rt);
    // Top (+Y)
    this.addQuad(v(-tx, hy, tz), v(tx, hy, tz), v(tx, hy, -tz), v(-tx, hy, -tz), [0, 1, 0], tp);
    // Bottom (-Y)
    this.addQuad(v(-hx, -hy, -hz), v(hx, -hy, -hz), v(hx, -hy, hz), v(-hx, -hy, hz), [0, -1, 0], bt);
  }
  // Cylinder along arbitrary axis ('x', 'y', or 'z')
  addCylinder(cx, cy, cz, r0, r1, len, segs, axis, sideUV, capUV) {
    const [su0, sv0, su1, sv1] = sideUV;
    const [cu0, cv0, cu1, cv1] = capUV || sideUV;
    const half = len / 2;
    const mapPt = (a, b, c) =>
      axis === "x" ? [cx + c, cy + a, cz + b] :
      axis === "z" ? [cx + a, cy + b, cz + c] :
      [cx + a, cy + c, cz + b];
    const mapNrm = (a, b, c) =>
      axis === "x" ? [c, a, b] :
      axis === "z" ? [a, b, c] :
      [a, c, b];
    const ring0 = [], ring1 = [];
    for (let i = 0; i <= segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const u = su0 + (i / segs) * (su1 - su0);
      const p0 = mapPt(ca * r0, sa * r0, -half);
      const p1 = mapPt(ca * r1, sa * r1, half);
      const n = mapNrm(ca, sa, 0);
      ring0.push(this.addVertex(p0[0], p0[1], p0[2], n[0], n[1], n[2], u, sv1));
      ring1.push(this.addVertex(p1[0], p1[1], p1[2], n[0], n[1], n[2], u, sv0));
    }
    for (let i = 0; i < segs; i++) {
      if (axis === "y") {
        this.addTri(ring0[i], ring1[i], ring1[i + 1]);
        this.addTri(ring0[i], ring1[i + 1], ring0[i + 1]);
      } else {
        this.addTri(ring0[i], ring0[i + 1], ring1[i + 1]);
        this.addTri(ring0[i], ring1[i + 1], ring1[i]);
      }
    }
    // End caps
    for (const end of [-1, 1]) {
      const r = end < 0 ? r0 : r1;
      const cc = mapPt(0, 0, end * half);
      const cn = mapNrm(0, 0, end);
      const midU = (cu0 + cu1) * 0.5, midV = (cv0 + cv1) * 0.5;
      const radU = (cu1 - cu0) * 0.48, radV = (cv1 - cv0) * 0.48;
      const center = this.addVertex(cc[0], cc[1], cc[2], cn[0], cn[1], cn[2], midU, midV);
      const capRing = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const pt = mapPt(ca * r, sa * r, end * half);
        capRing.push(this.addVertex(pt[0], pt[1], pt[2], cn[0], cn[1], cn[2], midU + ca * radU, midV + sa * radV));
      }
      for (let i = 0; i < segs; i++) {
        const flip = (axis === "y") ? (end > 0) : (end < 0);
        if (flip) this.addTri(center, capRing[i + 1], capRing[i]);
        else this.addTri(center, capRing[i], capRing[i + 1]);
      }
    }
  }
  // Ellipsoid / sphere
  addEllipsoid(cx, cy, cz, rx, ry, rz, segs, rings, uvRect) {
    const [u0, v0, u1, v1] = uvRect;
    const grid = [];
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      const row = [];
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const nx = sp * Math.sin(th), ny = cp, nz = sp * Math.cos(th);
        const u = u0 + (s / segs) * (u1 - u0);
        const v = v0 + (r / rings) * (v1 - v0);
        row.push(this.addVertex(cx + nx * rx, cy + ny * ry, cz + nz * rz, nx / rx, ny / ry, nz / rz, u, v));
      }
      grid.push(row);
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = grid[r][s], b = grid[r + 1][s], c = grid[r + 1][s + 1], d = grid[r][s + 1];
        this.addTri(a, b, c);
        this.addTri(a, c, d);
      }
    }
  }
  // Torus (for steering wheel rim!) in XY plane tilted by tiltX
  addTorus(cx, cy, cz, majorR, minorR, segs, tubeSegs, tiltX, uvRect) {
    const [u0, v0, u1, v1] = uvRect;
    const ct = Math.cos(tiltX), st = Math.sin(tiltX);
    const rot = (x, y, z) => [x, y * ct - z * st, y * st + z * ct];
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
        const [px, py, pz] = rot(lx, ly, lz);
        const [nx, ny, nz] = rot(cb * ca, cb * sa, sb);
        row.push(this.addVertex(
          cx + px, cy + py, cz + pz, nx, ny, nz,
          u0 + (i / segs) * (u1 - u0), v0 + (j / tubeSegs) * (v1 - v0),
        ));
      }
      grid.push(row);
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < tubeSegs; j++) {
        const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
        this.addTri(a, b, c);
        this.addTri(a, c, d);
      }
    }
  }
  // Limb capsule/tapered cylinder between two 3D points
  addLimb(p0, p1, r0, r1, segs, uvRect) {
    const [u0, v0, u1, v1] = uvRect;
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ax = dx / len, ay = dy / len, az = dz / len;
    // Pick orthonormal basis perpendicular to axis
    const ref = Math.abs(ay) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let bx = ay * ref[2] - az * ref[1];
    let by = az * ref[0] - ax * ref[2];
    let bz = ax * ref[1] - ay * ref[0];
    const bl = Math.hypot(bx, by, bz) || 1;
    bx /= bl; by /= bl; bz /= bl;
    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    const rings = [
      { t: 0, r: r0 },
      { t: 0.35, r: r0 * 0.72 + r1 * 0.28 },
      { t: 0.7, r: r0 * 0.28 + r1 * 0.72 },
      { t: 1, r: r1 },
    ];
    const grid = [];
    for (const rg of rings) {
      const row = [];
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const nx = bx * ca + cx * sa, ny = by * ca + cy * sa, nz = bz * ca + cz * sa;
        const px = p0[0] + dx * rg.t + nx * rg.r;
        const py = p0[1] + dy * rg.t + ny * rg.r;
        const pz = p0[2] + dz * rg.t + nz * rg.r;
        row.push(this.addVertex(px, py, pz, nx, ny, nz, u0 + (i / segs) * (u1 - u0), v0 + rg.t * (v1 - v0)));
      }
      grid.push(row);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      for (let i = 0; i < segs; i++) {
        // Outward-facing CCW winding for right-handed (a, b, c) frame
        this.addTri(grid[r][i], grid[r][i + 1], grid[r + 1][i + 1]);
        this.addTri(grid[r][i], grid[r + 1][i + 1], grid[r + 1][i]);
      }
    }
    // End spheres (use solid center of uvRect to avoid stripe seams on joints)
    const su = (u0 + u1) * 0.5, sv = (v0 + v1) * 0.5;
    const capUV = [u0 + (u1 - u0) * 0.12, sv - 0.01, u0 + (u1 - u0) * 0.25, sv + 0.01];
    this.addEllipsoid(p0[0], p0[1], p0[2], r0, r0, r0, segs, 6, capUV);
    this.addEllipsoid(p1[0], p1[1], p1[2], r1, r1, r1, segs, 6, capUV);
  }
}

// UV region helpers for our 1024x1024 atlas
const uvBox = (x, y, w, h) => [x / 1024, y / 1024, (x + w) / 1024, (y + h) / 1024];
const UV = {
  busFront: uvBox(4, 4, 504, 504),
  busSide: uvBox(516, 4, 504, 504),
  busRear: uvBox(4, 516, 504, 248),
  busRoof: uvBox(516, 516, 504, 248),
  shirt: uvBox(8, 776, 240, 240),
  shirtPlain: uvBox(18, 820, 80, 140),
  shirtNavy: uvBox(648, 904, 112, 112),
  pants: uvBox(264, 776, 240, 240),
  skin: uvBox(520, 776, 112, 112),
  satchel: uvBox(648, 776, 112, 112),
  shoe: uvBox(520, 904, 112, 112),
  wheelFace: uvBox(768, 768, 128, 128),
  wheelTread: uvBox(900, 772, 120, 120),
  rustMetal: uvBox(774, 902, 116, 116),
  steeringRubber: uvBox(902, 902, 116, 116),
};

// ---------------------------------------------------------------------------
// Construct Bus + Khalyapov meshes
// ---------------------------------------------------------------------------
function buildBusChassisMeshes() {
  const body = new MeshBuilder();
  // Main LIAZ bus body: width 1.18, height 0.94 (y: 0.28..1.22), length 1.88 (z: -0.94..+0.94)
  body.addBox(0, 0.75, 0, 1.18, 0.94, 1.88, {
    front: UV.busFront,
    back: UV.busRear,
    left: UV.busSide,
    right: UV.busSide,
    top: UV.busRoof,
    bottom: UV.rustMetal,
  }, 0.06, 0.04);
  // Subtle rounded roof crown
  body.addBox(0, 1.24, -0.02, 1.04, 0.07, 1.66, { all: UV.busRoof }, 0.06, 0.06);
  // Chunky rusty front bumper
  body.addBox(0, 0.31, 0.97, 1.24, 0.16, 0.12, { all: UV.rustMetal });
  // Rear rusty bumper
  body.addBox(0, 0.31, -0.96, 1.22, 0.15, 0.10, { all: UV.rustMetal });
  // Wheel arch fenders (4 protruding rusty lips)
  for (const sx of [-1, 1]) {
    for (const sz of [0.54, -0.54]) {
      body.addBox(sx * 0.60, 0.45, sz, 0.07, 0.11, 0.56, { all: UV.rustMetal });
    }
  }
  // Side rearview mirrors (stalks + mirror boxes) on both sides of windshield
  for (const sx of [-1, 1]) {
    body.addLimb([sx * 0.56, 0.92, 0.86], [sx * 0.76, 0.95, 0.92], 0.018, 0.018, 6, UV.rustMetal);
    body.addLimb([sx * 0.56, 0.74, 0.88], [sx * 0.76, 0.76, 0.92], 0.016, 0.016, 6, UV.rustMetal);
    body.addBox(sx * 0.77, 0.86, 0.92, 0.06, 0.24, 0.12, { all: UV.rustMetal });
  }
  // Steering column base mounted on the roof front-center
  body.addCylinder(0, 1.32, 0.56, 0.065, 0.045, 0.22, 10, "y", UV.rustMetal, UV.rustMetal);
  // Exhaust pipe sticking out the rear left
  body.addCylinder(0.38, 0.25, -1.01, 0.04, 0.04, 0.18, 8, "z", UV.rustMetal, UV.steeringRubber);

  // Glowing amber headlights (emissive material!)
  const lights = new MeshBuilder();
  for (const sx of [-1, 1]) {
    lights.addBox(sx * 0.39, 0.46, 0.945, 0.23, 0.13, 0.04, { all: [0.05, 0.05, 0.95, 0.95] });
  }
  // Red taillights (separate emissive material!)
  const tails = new MeshBuilder();
  for (const sx of [-1, 1]) {
    tails.addBox(sx * 0.43, 0.45, -0.945, 0.18, 0.10, 0.04, { all: [0.05, 0.05, 0.95, 0.95] });
  }

  return { body, lights, tails };
}

function buildSteeringWheelMesh() {
  const sw = new MeshBuilder();
  // Tilted steering wheel centered at local origin
  const tilt = 0.58; // tilted toward rider
  sw.addTorus(0, 0, 0, 0.23, 0.036, 18, 8, tilt, UV.steeringRubber);
  // Center horn hub
  sw.addEllipsoid(0, 0, 0, 0.065, 0.065, 0.045, 10, 8, UV.steeringRubber);
  // 3 spokes
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const rot = (x, y, z) => [x, y * ct - z * st, y * st + z * ct];
  for (const ang of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) {
    const p1 = rot(Math.cos(ang) * 0.21, Math.sin(ang) * 0.21, 0);
    sw.addLimb([0, 0, 0], p1, 0.022, 0.02, 6, UV.steeringRubber);
  }
  return sw;
}

function buildWheelMesh() {
  const w = new MeshBuilder();
  // Tire centered at (0,0,0), axis along X (width 0.22, radius 0.26)
  w.addCylinder(0, 0, 0, 0.26, 0.26, 0.22, 16, "x", UV.wheelTread, UV.wheelFace);
  // Slight raised hubcap dome on outer/inner face
  w.addCylinder(0, 0, 0, 0.11, 0.11, 0.25, 12, "x", UV.rustMetal, UV.wheelFace);
  return w;
}

function buildHeadMeshes() {
  const skinMesh = new MeshBuilder();
  const faceMesh = new MeshBuilder();
  // Muscular neck
  skinMesh.addCylinder(0, 0.04, 0, 0.095, 0.105, 0.14, 12, "y", UV.skin, UV.skin);
  // Sculpted bald cranium (slightly elongated tall/wide stylized head)
  const rx = 0.155, ry = 0.195, rz = 0.17;
  const cy = 0.22;
  const segs = 20, rings = 16;
  const grid = [];
  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const row = [];
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * Math.PI * 2; // th=0 is +Z (front of face!)
      const nx = sp * Math.sin(th), ny = cp, nz = sp * Math.cos(th);
      // Slight jaw/chin sculpt: slightly narrower chin, broader brow
      const jaw = ny < -0.15 ? 0.88 : 1.0;
      const px = nx * rx * jaw;
      const py = cy + ny * ry;
      const pz = nz * rz + (ny < -0.35 && nz > 0.3 ? 0.02 : 0);
      row.push({ px, py, pz, nx, ny, nz, th, phi });
    }
    grid.push(row);
  }
  // Map front-facing quads (nz > 0.32 and face vertical range) to portrait face UV!
  // Portrait face crop verified earlier: x=[434..520]/1024, y=[114..210]/1024
  // Note: in portrait, face looks slightly right (+X in screen space);
  // on 3D head looking at +Z from front, +X is viewer's left, -X is viewer's right.
  // So u maps from +X (left cheek -> portrait right) or mirrored cleanly:
  // Wait: in media_1796889655750_ea9d726b.jpg, his right ear is on image left (u=0.415),
  // his left cheek/eyebrow is on image right (u=0.51).
  // When viewing the 3D head from +Z looking toward -Z:
  //   character's right (-X) is on viewer's LEFT -> smaller u (0.436)
  //   character's left (+X) is on viewer's RIGHT -> larger u (0.506)
  // That means higher +X -> higher u! Perfect natural match!
  const uMin = 0.440, uMax = 0.502, vTop = 0.122, vBot = 0.204;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const p0 = grid[r][s], p1 = grid[r + 1][s], p2 = grid[r + 1][s + 1], p3 = grid[r][s + 1];
      const avgNz = (p0.nz + p1.nz + p2.nz + p3.nz) * 0.25;
      const avgNy = (p0.ny + p1.ny + p2.ny + p3.ny) * 0.25;
      const isFace = avgNz > 0.46 && avgNy > -0.70 && avgNy < 0.62;
      const target = isFace ? faceMesh : skinMesh;
      const mapUV = (p) => {
        if (!isFace) return [(UV.skin[0] + UV.skin[2]) * 0.5, (UV.skin[1] + UV.skin[3]) * 0.5];
        const fx = Math.max(-1, Math.min(1, p.nx / 0.72));
        const fy = Math.max(-1, Math.min(1, (p.ny + 0.02) / 0.70));
        const u = uMin + (fx * 0.5 + 0.5) * (uMax - uMin);
        const v = vTop + (0.5 - fy * 0.5) * (vBot - vTop);
        return [u, v];
      };
      const [u0, v0] = mapUV(p0), [u1, v1] = mapUV(p1), [u2, v2] = mapUV(p2), [u3, v3] = mapUV(p3);
      const a = target.addVertex(p0.px, p0.py, p0.pz, p0.nx, p0.ny, p0.nz, u0, v0);
      const b = target.addVertex(p1.px, p1.py, p1.pz, p1.nx, p1.ny, p1.nz, u1, v1);
      const c = target.addVertex(p2.px, p2.py, p2.pz, p2.nx, p2.ny, p2.nz, u2, v2);
      const d = target.addVertex(p3.px, p3.py, p3.pz, p3.nx, p3.ny, p3.nz, u3, v3);
      target.addTri(a, b, c);
      target.addTri(a, c, d);
    }
  }
  // Ears on sides of head
  for (const sx of [-1, 1]) {
    skinMesh.addEllipsoid(sx * 0.155, cy - 0.01, -0.01, 0.032, 0.055, 0.04, 8, 6, UV.skin);
  }
  return { skinMesh, faceMesh };
}

function buildRiderMeshes() {
  // Pelvis mesh (seated hips in dark navy tracksuit)
  const pelvis = new MeshBuilder();
  pelvis.addEllipsoid(0, 0.03, 0, 0.25, 0.14, 0.18, 12, 8, UV.pants);

  // Torso mesh (broad athletic ringer t-shirt + blue bus emblem + crossbody black conductor bag!)
  const torso = new MeshBuilder();
  // Main torso block with front t-shirt UV (including blue bus emblem + navy collar!)
  torso.addBox(0, 0.27, 0.01, 0.44, 0.48, 0.27, {
    front: UV.shirt,
    back: UV.shirtPlain,
    left: UV.shirtPlain,
    right: UV.shirtPlain,
    top: UV.shirtNavy,
    bottom: UV.shirtPlain,
  }, 0.02, -0.04); // broader shoulders at top!
  // Rounded muscular shoulder deltoids (short white sleeves + navy trim)
  for (const sx of [-1, 1]) {
    torso.addEllipsoid(sx * 0.27, 0.44, 0, 0.12, 0.11, 0.12, 10, 8, UV.shirtPlain);
  }
  // Navy collar ring
  torso.addCylinder(0, 0.52, 0.01, 0.135, 0.125, 0.045, 12, "y", UV.shirtNavy, UV.shirtNavy);
  // Black crossbody conductor strap from right shoulder (-X) across chest (+Z) to left hip (+X)
  torso.addLimb([-0.15, 0.51, 0.15], [0.23, 0.05, 0.15], 0.032, 0.032, 6, UV.satchel);
  torso.addLimb([-0.15, 0.51, -0.14], [0.23, 0.05, -0.14], 0.032, 0.032, 6, UV.satchel);
  // Black conductor satchel pouch hanging on left hip (+X)
  torso.addBox(0.30, 0.06, -0.06, 0.12, 0.24, 0.24, { all: UV.satchel });
  torso.addBox(0.31, 0.12, -0.06, 0.13, 0.10, 0.25, { all: UV.satchel });

  // Right arm (grips steering wheel forward-center)
  // Origin at right shoulder (-0.28, 0.44, 0) in torso space
  const armR = new MeshBuilder();
  // Short sleeve + navy cuff
  armR.addLimb([0, 0, 0], [-0.04, -0.11, 0.11], 0.095, 0.088, 10, UV.shirtPlain);
  armR.addLimb([-0.04, -0.11, 0.11], [-0.05, -0.13, 0.13], 0.09, 0.086, 10, UV.shirtNavy);
  // Muscular upper arm skin
  armR.addLimb([-0.05, -0.13, 0.13], [-0.07, -0.22, 0.24], 0.08, 0.072, 10, UV.skin);

  // Right forearm -> gripping top-right of steering wheel squarely!
  const forearmR = new MeshBuilder();
  forearmR.addLimb([0, 0, 0], [0.20, -0.02, 0.30], 0.07, 0.058, 10, UV.skin);
  // Clenched fist gripping the steering wheel rim
  forearmR.addEllipsoid(0.22, -0.02, 0.32, 0.076, 0.068, 0.076, 10, 8, UV.skin);

  // Left arm (boldly extended pointing forward & slightly up!)
  // Origin at left shoulder (+0.28, 0.44, 0)
  const armL = new MeshBuilder();
  armL.addLimb([0, 0, 0], [0.08, 0.03, 0.12], 0.095, 0.088, 10, UV.shirtPlain);
  armL.addLimb([0.08, 0.03, 0.12], [0.10, 0.04, 0.14], 0.09, 0.086, 10, UV.shirtNavy);
  armL.addLimb([0.10, 0.04, 0.14], [0.18, 0.09, 0.27], 0.082, 0.072, 10, UV.skin);

  // Left forearm + pointing hand!
  const forearmL = new MeshBuilder();
  forearmL.addLimb([0, 0, 0], [0.12, 0.12, 0.28], 0.07, 0.056, 10, UV.skin);
  // Hand palm
  forearmL.addEllipsoid(0.14, 0.14, 0.31, 0.062, 0.055, 0.065, 10, 8, UV.skin);
  // Pointing index finger!
  forearmL.addLimb([0.15, 0.15, 0.35], [0.21, 0.21, 0.47], 0.022, 0.016, 8, UV.skin);

  // Left & Right Legs straddling the bus roof cleanly (navy Adidas tracksuit with twin white stripes!)
  const makeThigh = (sx) => {
    const m = new MeshBuilder();
    // Thigh angled smoothly out over the bus roof edge without clipping
    m.addLimb([0, 0, 0], [sx * 0.44, 0.0, 0.24], 0.125, 0.108, 10, UV.pants);
    return m;
  };
  const makeShin = (sx) => {
    const m = new MeshBuilder();
    // Lower leg hanging down just outside the bus upper side edge
    m.addLimb([0, 0, 0], [sx * 0.09, -0.34, -0.04], 0.102, 0.078, 10, UV.pants);
    // Chunky sneaker at the bottom
    m.addBox(sx * 0.10, -0.39, 0.04, 0.14, 0.11, 0.26, { all: UV.shoe });
    return m;
  };

  return {
    pelvis,
    torso,
    head: buildHeadMeshes(),
    armR,
    forearmR,
    armL,
    forearmL,
    thighL: makeThigh(1),
    shinL: makeShin(1),
    thighR: makeThigh(-1),
    shinR: makeShin(-1),
  };
}

// ---------------------------------------------------------------------------
// Quaternion math for keyframe animations
// ---------------------------------------------------------------------------
function eulerToQuat(rx, ry, rz) {
  const cx = Math.cos(rx / 2), sx = Math.sin(rx / 2);
  const cy = Math.cos(ry / 2), sy = Math.sin(ry / 2);
  const cz = Math.cos(rz / 2), sz = Math.sin(rz / 2);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

// ---------------------------------------------------------------------------
// GLB 2.0 Serializer
// ---------------------------------------------------------------------------
class GLBBuilder {
  constructor() {
    this.chunks = [];
    this.byteLen = 0;
    this.bufferViews = [];
    this.accessors = [];
    this.images = [];
    this.textures = [];
    this.materials = [];
    this.meshes = [];
    this.nodes = [];
    this.animations = [];
  }
  addBytes(buf, target) {
    const pad = (4 - (this.byteLen % 4)) % 4;
    if (pad) {
      this.chunks.push(Buffer.alloc(pad));
      this.byteLen += pad;
    }
    const byteOffset = this.byteLen;
    this.chunks.push(buf);
    this.byteLen += buf.length;
    const view = { buffer: 0, byteOffset, byteLength: buf.length };
    if (target) view.target = target;
    this.bufferViews.push(view);
    return this.bufferViews.length - 1;
  }
  addAccessor(typedArray, componentType, type, target, computeMinMax = false) {
    const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const bufferView = this.addBytes(buf, target);
    const count = typedArray.length / (type === "SCALAR" ? 1 : type === "VEC2" ? 2 : type === "VEC3" ? 3 : 4);
    const acc = { bufferView, componentType, count, type };
    if (computeMinMax) {
      const dim = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : 4;
      const min = Array(dim).fill(Infinity), max = Array(dim).fill(-Infinity);
      for (let i = 0; i < typedArray.length; i += dim) {
        for (let k = 0; k < dim; k++) {
          if (typedArray[i + k] < min[k]) min[k] = typedArray[i + k];
          if (typedArray[i + k] > max[k]) max[k] = typedArray[i + k];
        }
      }
      acc.min = min;
      acc.max = max;
    }
    this.accessors.push(acc);
    return this.accessors.length - 1;
  }
  addImage(buf, mimeType) {
    const bufferView = this.addBytes(buf);
    this.images.push({ bufferView, mimeType });
    const src = this.images.length - 1;
    this.textures.push({ source: src, sampler: 0 });
    return this.textures.length - 1;
  }
  addMaterial(mat) {
    this.materials.push(mat);
    return this.materials.length - 1;
  }
  addMesh(name, primitives) {
    const gltfPrims = primitives.map(({ builder, material }) => {
      const pos = this.addAccessor(new Float32Array(builder.pos), 5126, "VEC3", 34962, true);
      const nrm = this.addAccessor(new Float32Array(builder.nrm), 5126, "VEC3", 34962, false);
      const uv = this.addAccessor(new Float32Array(builder.uv), 5126, "VEC2", 34962, false);
      const idx = this.addAccessor(new Uint32Array(builder.idx), 5125, "SCALAR", 34963, false);
      return { attributes: { POSITION: pos, NORMAL: nrm, TEXCOORD_0: uv }, indices: idx, material };
    });
    this.meshes.push({ name, primitives: gltfPrims });
    return this.meshes.length - 1;
  }
  addNode(spec) {
    this.nodes.push(spec);
    return this.nodes.length - 1;
  }
  addAnimation(name, tracks) {
    const samplers = [];
    const channels = [];
    for (const tr of tracks) {
      const input = this.addAccessor(new Float32Array(tr.times), 5126, "SCALAR", undefined, true);
      const type = tr.path === "rotation" ? "VEC4" : "VEC3";
      const output = this.addAccessor(new Float32Array(tr.values), 5126, type, undefined, false);
      const samplerIdx = samplers.length;
      samplers.push({ input, output, interpolation: "LINEAR" });
      channels.push({ sampler: samplerIdx, target: { node: tr.node, path: tr.path } });
    }
    this.animations.push({ name, samplers, channels });
  }
  toGLB() {
    const pad = (4 - (this.byteLen % 4)) % 4;
    if (pad) {
      this.chunks.push(Buffer.alloc(pad));
      this.byteLen += pad;
    }
    const bin = Buffer.concat(this.chunks);
    const json = {
      asset: { version: "2.0", generator: "LifeInArena-Khalyapov-Builder" },
      scene: 0,
      scenes: [{ name: "Scene", nodes: [0] }],
      samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
      textures: this.textures,
      images: this.images,
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: bin.length }],
      animations: this.animations,
    };
    let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
    const jpad = (4 - (jsonBuf.length % 4)) % 4;
    if (jpad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jpad, 0x20)]);

    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); // "glTF"
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);

    const jsonHead = Buffer.alloc(8);
    jsonHead.writeUInt32LE(jsonBuf.length, 0);
    jsonHead.writeUInt32LE(0x4e4f534a, 4); // "JSON"

    const binHead = Buffer.alloc(8);
    binHead.writeUInt32LE(bin.length, 0);
    binHead.writeUInt32LE(0x004e4942, 4); // "BIN\0"

    return Buffer.concat([header, jsonHead, jsonBuf, binHead, bin]);
  }
}

// ---------------------------------------------------------------------------
// Assemble complete GLB (withRider = true for hero, false for standalone bus)
// ---------------------------------------------------------------------------
function buildModel(atlasPNG, portraitJPG, withRider) {
  const g = new GLBBuilder();
  const atlasTex = g.addImage(atlasPNG, "image/png");
  const matAtlas = g.addMaterial({
    name: "LiazAndKhalyapov",
    pbrMetallicRoughness: {
      baseColorTexture: { index: atlasTex },
      metallicFactor: 0.06,
      roughnessFactor: 0.82,
    },
  });
  const matHeadlight = g.addMaterial({
    name: "Headlights",
    pbrMetallicRoughness: { baseColorFactor: [1.0, 0.88, 0.45, 1.0], metallicFactor: 0, roughnessFactor: 0.25 },
    emissiveFactor: [1.0, 0.78, 0.28],
  });
  const matTaillight = g.addMaterial({
    name: "Taillights",
    pbrMetallicRoughness: { baseColorFactor: [0.85, 0.16, 0.12, 1.0], metallicFactor: 0, roughnessFactor: 0.3 },
    emissiveFactor: [0.65, 0.10, 0.08],
  });
  let matFace = matAtlas;
  if (withRider) {
    const faceTex = g.addImage(portraitJPG, "image/jpeg");
    matFace = g.addMaterial({
      name: "KhalyapovFace",
      pbrMetallicRoughness: {
        baseColorTexture: { index: faceTex },
        metallicFactor: 0,
        roughnessFactor: 0.78,
      },
    });
  }

  // Meshes
  const { body, lights, tails } = buildBusChassisMeshes();
  const mBusChassis = g.addMesh("BusChassis", [
    { builder: body, material: matAtlas },
    { builder: lights, material: matHeadlight },
    { builder: tails, material: matTaillight },
  ]);
  const mSteering = g.addMesh("SteeringWheel", [{ builder: buildSteeringWheelMesh(), material: matAtlas }]);
  const mWheel = g.addMesh("Wheel", [{ builder: buildWheelMesh(), material: matAtlas }]);

  // Node tree
  const nRoot = g.addNode({ name: "Root", children: [] });
  const nBusRoot = g.addNode({ name: "BusRoot", children: [] });
  g.nodes[nRoot].children.push(nBusRoot);

  const nBusChassis = g.addNode({ name: "BusChassis", mesh: mBusChassis, translation: [0, 0, 0], rotation: [0, 0, 0, 1], children: [] });
  const nSteering = g.addNode({ name: "SteeringWheel", mesh: mSteering, translation: [0, 1.48, 0.56], rotation: [0, 0, 0, 1] });
  nBusChassis >= 0 && g.nodes[nBusChassis].children.push(nSteering);

  const wheelPositions = [
    ["WheelFL", 0.57, 0.26, 0.54],
    ["WheelFR", -0.57, 0.26, 0.54],
    ["WheelRL", 0.57, 0.26, -0.54],
    ["WheelRR", -0.57, 0.26, -0.54],
  ];
  const wheelNodes = wheelPositions.map(([name, x, y, z]) =>
    g.addNode({ name, mesh: mWheel, translation: [x, y, z], rotation: [0, 0, 0, 1] }),
  );
  g.nodes[nBusRoot].children.push(nBusChassis, ...wheelNodes);

  // Rider nodes (only for hero model)
  let rNodes = null;
  if (withRider) {
    const r = buildRiderMeshes();
    const mPelvis = g.addMesh("Pelvis", [{ builder: r.pelvis, material: matAtlas }]);
    const mTorso = g.addMesh("Torso", [{ builder: r.torso, material: matAtlas }]);
    const mHead = g.addMesh("Head", [
      { builder: r.head.skinMesh, material: matAtlas },
      { builder: r.head.faceMesh, material: matFace },
    ]);
    const mArmR = g.addMesh("ArmR", [{ builder: r.armR, material: matAtlas }]);
    const mForearmR = g.addMesh("ForearmR", [{ builder: r.forearmR, material: matAtlas }]);
    const mArmL = g.addMesh("ArmL", [{ builder: r.armL, material: matAtlas }]);
    const mForearmL = g.addMesh("ForearmL", [{ builder: r.forearmL, material: matAtlas }]);
    const mThighL = g.addMesh("ThighL", [{ builder: r.thighL, material: matAtlas }]);
    const mShinL = g.addMesh("ShinL", [{ builder: r.shinL, material: matAtlas }]);
    const mThighR = g.addMesh("ThighR", [{ builder: r.thighR, material: matAtlas }]);
    const mShinR = g.addMesh("ShinR", [{ builder: r.shinR, material: matAtlas }]);

    const nRiderRoot = g.addNode({ name: "RiderRoot", translation: [0, 1.32, 0.02], rotation: [0, 0, 0, 1], children: [] });
    const nPelvis = g.addNode({ name: "Pelvis", mesh: mPelvis, translation: [0, 0, 0], rotation: [0, 0, 0, 1], children: [] });
    const nTorso = g.addNode({ name: "Torso", mesh: mTorso, translation: [0, 0.08, 0], rotation: [0, 0, 0, 1], children: [] });
    const nHead = g.addNode({ name: "Head", mesh: mHead, translation: [0, 0.54, 0.02], rotation: [0, 0, 0, 1] });
    const nArmR = g.addNode({ name: "ArmR", mesh: mArmR, translation: [-0.28, 0.44, 0], rotation: [0, 0, 0, 1], children: [] });
    const nForearmR = g.addNode({ name: "ForearmR", mesh: mForearmR, translation: [-0.07, -0.22, 0.24], rotation: [0, 0, 0, 1] });
    const nArmL = g.addNode({ name: "ArmL", mesh: mArmL, translation: [0.28, 0.44, 0], rotation: [0, 0, 0, 1], children: [] });
    const nForearmL = g.addNode({ name: "ForearmL", mesh: mForearmL, translation: [0.18, 0.09, 0.27], rotation: [0, 0, 0, 1] });
    const nThighL = g.addNode({ name: "ThighL", mesh: mThighL, translation: [0.15, 0.02, 0.04], rotation: [0, 0, 0, 1], children: [] });
    const nShinL = g.addNode({ name: "ShinL", mesh: mShinL, translation: [0.44, 0.0, 0.24], rotation: [0, 0, 0, 1] });
    const nThighR = g.addNode({ name: "ThighR", mesh: mThighR, translation: [-0.15, 0.02, 0.04], rotation: [0, 0, 0, 1], children: [] });
    const nShinR = g.addNode({ name: "ShinR", mesh: mShinR, translation: [-0.44, 0.0, 0.24], rotation: [0, 0, 0, 1] });

    g.nodes[nRoot].children.push(nRiderRoot);
    g.nodes[nRiderRoot].children.push(nPelvis);
    g.nodes[nPelvis].children.push(nTorso, nThighL, nThighR);
    g.nodes[nTorso].children.push(nHead, nArmR, nArmL);
    g.nodes[nArmR].children.push(nForearmR);
    g.nodes[nArmL].children.push(nForearmL);
    g.nodes[nThighL].children.push(nShinL);
    g.nodes[nThighR].children.push(nShinR);

    rNodes = { nRiderRoot, nPelvis, nTorso, nHead, nArmR, nForearmR, nArmL, nForearmL, nThighL, nShinL, nThighR, nShinR };
  }

  // -------------------------------------------------------------------------
  // Animations (Idle, Running_A, 1H_Melee_Attack_Chop, Spellcast_Shoot, Death_A)
  // -------------------------------------------------------------------------
  const sampleTrack = (node, pathName, duration, steps, fn) => {
    const times = [], values = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * duration;
      times.push(t);
      const val = fn(i / steps);
      values.push(...val);
    }
    return { node, path: pathName, times, values };
  };

  // 1. Idle (1.6s loop): engine rumble + confident rider sway
  {
    const dur = 1.6, steps = 16;
    const tracks = [
      sampleTrack(nBusChassis, "translation", dur, steps, (u) => [0, Math.sin(u * Math.PI * 8) * 0.012, 0]),
      sampleTrack(nBusChassis, "rotation", dur, steps, (u) => eulerToQuat(Math.sin(u * Math.PI * 4) * 0.012, 0, Math.cos(u * Math.PI * 4) * 0.014)),
      sampleTrack(nSteering, "rotation", dur, steps, (u) => eulerToQuat(0, 0, Math.sin(u * Math.PI * 2) * 0.06)),
    ];
    if (rNodes) {
      tracks.push(
        sampleTrack(rNodes.nPelvis, "translation", dur, steps, (u) => [0, Math.sin(u * Math.PI * 8) * 0.012, 0]),
        sampleTrack(rNodes.nTorso, "rotation", dur, steps, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.04, Math.sin(u * Math.PI * 2) * 0.05, 0)),
        sampleTrack(rNodes.nHead, "rotation", dur, steps, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.05, Math.cos(u * Math.PI * 2) * 0.08, 0)),
        sampleTrack(rNodes.nArmL, "rotation", dur, steps, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.08, 0, Math.sin(u * Math.PI * 2) * 0.04)),
      );
    }
    g.addAnimation("Idle", tracks);
  }

  // 2. Running_A (0.6s loop): fast spinning wheels + suspension bounce + steering!
  {
    const dur = 0.6, steps = 16;
    const tracks = [
      sampleTrack(nBusChassis, "translation", dur, steps, (u) => [0, Math.abs(Math.sin(u * Math.PI * 4)) * 0.045, 0]),
      sampleTrack(nBusChassis, "rotation", dur, steps, (u) => eulerToQuat(0.03 + Math.sin(u * Math.PI * 4) * 0.03, 0, Math.sin(u * Math.PI * 2) * 0.035)),
      sampleTrack(nSteering, "rotation", dur, steps, (u) => eulerToQuat(0, 0, Math.sin(u * Math.PI * 2) * 0.28)),
      ...wheelNodes.map((wn) =>
        sampleTrack(wn, "rotation", dur, steps, (u) => eulerToQuat(u * Math.PI * 2, 0, 0)),
      ),
    ];
    if (rNodes) {
      tracks.push(
        sampleTrack(rNodes.nPelvis, "translation", dur, steps, (u) => [0, Math.abs(Math.sin(u * Math.PI * 4)) * 0.045, 0]),
        sampleTrack(rNodes.nTorso, "rotation", dur, steps, (u) => eulerToQuat(0.10 + Math.sin(u * Math.PI * 4) * 0.04, Math.sin(u * Math.PI * 2) * 0.07, Math.sin(u * Math.PI * 2) * 0.04)),
        sampleTrack(rNodes.nArmL, "rotation", dur, steps, (u) => eulerToQuat(-0.08 + Math.sin(u * Math.PI * 4) * 0.08, 0, 0)),
        sampleTrack(rNodes.nArmR, "rotation", dur, steps, (u) => eulerToQuat(0, Math.sin(u * Math.PI * 2) * 0.08, 0)),
      );
    }
    g.addAnimation("Running_A", tracks);
  }

  // 3. 1H_Melee_Attack_Chop (0.65s): aggressive bus ram lunge + Khalyapov punch/command!
  {
    const dur = 0.65, steps = 16;
    const tracks = [
      sampleTrack(nBusChassis, "translation", dur, steps, (u) => {
        const z = u < 0.35 ? -0.14 * (u / 0.35) : u < 0.65 ? -0.14 + 0.56 * ((u - 0.35) / 0.3) : 0.42 * (1 - (u - 0.65) / 0.35);
        const y = u > 0.25 && u < 0.6 ? Math.sin(((u - 0.25) / 0.35) * Math.PI) * 0.14 : 0;
        return [0, y, z];
      }),
      sampleTrack(nBusChassis, "rotation", dur, steps, (u) => {
        const pitch = u < 0.35 ? -0.16 * (u / 0.35) : u < 0.65 ? -0.16 + 0.34 * ((u - 0.35) / 0.3) : 0.18 * (1 - (u - 0.65) / 0.35);
        return eulerToQuat(pitch, 0, 0);
      }),
      ...wheelNodes.map((wn) =>
        sampleTrack(wn, "rotation", dur, steps, (u) => eulerToQuat(u * Math.PI * 3, 0, 0)),
      ),
    ];
    if (rNodes) {
      tracks.push(
        sampleTrack(rNodes.nPelvis, "translation", dur, steps, (u) => {
          const z = u < 0.35 ? -0.14 * (u / 0.35) : u < 0.65 ? -0.14 + 0.56 * ((u - 0.35) / 0.3) : 0.42 * (1 - (u - 0.65) / 0.35);
          const y = u > 0.25 && u < 0.6 ? Math.sin(((u - 0.25) / 0.35) * Math.PI) * 0.14 : 0;
          return [0, y, z];
        }),
        sampleTrack(rNodes.nTorso, "rotation", dur, steps, (u) => {
          const twist = Math.sin(u * Math.PI) * 0.32;
          return eulerToQuat(Math.sin(u * Math.PI) * 0.18, -twist, 0);
        }),
        sampleTrack(rNodes.nArmL, "rotation", dur, steps, (u) => {
          const swing = u < 0.35 ? -0.75 * (u / 0.35) : u < 0.65 ? -0.75 + 1.55 * ((u - 0.35) / 0.3) : 0.8 * (1 - (u - 0.65) / 0.35);
          return eulerToQuat(swing, 0.2 * Math.sin(u * Math.PI), 0);
        }),
      );
    }
    g.addAnimation("1H_Melee_Attack_Chop", tracks);
  }

  // 4. Spellcast_Shoot (0.8s): dramatic bus wheelie hop & ground slam!
  {
    const dur = 0.8, steps = 18;
    const tracks = [
      sampleTrack(nBusChassis, "translation", dur, steps, (u) => {
        const y = u < 0.48 ? Math.sin((u / 0.48) * Math.PI * 0.5) * 0.48 : u < 0.66 ? 0.48 * (1 - (u - 0.48) / 0.18) : Math.sin(((u - 0.66) / 0.34) * Math.PI) * 0.08;
        return [0, y, 0];
      }),
      sampleTrack(nBusChassis, "rotation", dur, steps, (u) => {
        const pitch = u < 0.48 ? -0.44 * Math.sin((u / 0.48) * Math.PI * 0.5) : u < 0.66 ? -0.44 + 0.58 * ((u - 0.48) / 0.18) : 0.14 * (1 - (u - 0.66) / 0.34);
        return eulerToQuat(pitch, 0, 0);
      }),
      ...wheelNodes.map((wn, idx) =>
        sampleTrack(wn, "rotation", dur, steps, (u) => eulerToQuat(u * Math.PI * (idx < 2 ? 4 : 2), 0, 0)),
      ),
    ];
    if (rNodes) {
      tracks.push(
        sampleTrack(rNodes.nPelvis, "translation", dur, steps, (u) => {
          const y = u < 0.48 ? Math.sin((u / 0.48) * Math.PI * 0.5) * 0.48 : u < 0.66 ? 0.48 * (1 - (u - 0.48) / 0.18) : Math.sin(((u - 0.66) / 0.34) * Math.PI) * 0.08;
          return [0, y, 0];
        }),
        sampleTrack(rNodes.nTorso, "rotation", dur, steps, (u) => eulerToQuat(u < 0.48 ? -0.25 * (u / 0.48) : 0.25 * Math.sin(((u - 0.48) / 0.52) * Math.PI), 0, 0)),
        sampleTrack(rNodes.nArmL, "rotation", dur, steps, (u) => eulerToQuat(u < 0.48 ? -0.85 * (u / 0.48) : -0.85 + 1.15 * ((u - 0.48) / 0.52), 0, 0.25 * Math.sin(u * Math.PI))),
      );
    }
    g.addAnimation("Spellcast_Shoot", tracks);
  }

  // 5. Death_A (0.9s): bus tips sideways & crashes to a stop!
  {
    const dur = 0.9, steps = 14;
    const tracks = [
      sampleTrack(nBusChassis, "translation", dur, steps, (u) => [u * 0.18, -u * 0.12, 0]),
      sampleTrack(nBusChassis, "rotation", dur, steps, (u) => eulerToQuat(u * 0.16, 0, -u * 0.85)),
    ];
    if (rNodes) {
      tracks.push(
        sampleTrack(rNodes.nPelvis, "translation", dur, steps, (u) => [u * 0.48, -u * 0.42, 0]),
        sampleTrack(rNodes.nPelvis, "rotation", dur, steps, (u) => eulerToQuat(u * 0.35, 0, -u * 0.95)),
        sampleTrack(rNodes.nTorso, "rotation", dur, steps, (u) => eulerToQuat(u * 0.55, 0, -u * 0.3)),
      );
    }
    g.addAnimation("Death_A", tracks);
  }

  return g.toGLB();
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
fs.mkdirSync(outDir, { recursive: true });
const atlasPNG = buildAtlasPNG();
const portraitJPG = fs.readFileSync(portraitPath);

const heroGLB = buildModel(atlasPNG, portraitJPG, true);
const busGLB = buildModel(atlasPNG, portraitJPG, false);

fs.writeFileSync(path.join(outDir, "kapitan_khalyapov.glb"), heroGLB);
fs.writeFileSync(path.join(outDir, "liaz_bus.glb"), busGLB);
console.log("Generated kapitan_khalyapov.glb:", heroGLB.length, "bytes");
console.log("Generated liaz_bus.glb:", busGLB.length, "bytes");
