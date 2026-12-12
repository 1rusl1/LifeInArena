"use strict";
const fs = require("node:fs");
const path = require("node:path");

const rootDir = path.resolve(__dirname, "../..");
const outDir = path.join(rootDir, "client-godot/art/heroes");

// ---------------------------------------------------------------------------
// Minimal GLB builder (zero dependencies, PBR metallic-roughness materials,
// hierarchical nodes, and TRS keyframe animations)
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

function hexToRgba(hex, a = 1) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const srgb = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [srgb(r), srgb(g), srgb(b), a];
}

class MeshBuf {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.idx = [];
  }
  addTri(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const base = this.pos.length / 3;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
    }
    this.idx.push(base, base + 1, base + 2);
  }
  addQuad(a, b, c, d) {
    this.addTri(a, b, c);
    this.addTri(a, c, d);
  }
  addBox(cx, cy, cz, sx, sy, sz) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); // +Z
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]); // -Z
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); // +X
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); // -X
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); // +Y
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); // -Y
  }
  addCylinder(cx, cy, cz, rTop, rBot, h, segs = 12, axis = "y") {
    const hy = h * 0.5;
    const pt = (r, a, y) => {
      const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      if (axis === "x") return [cx + y, cy + ca, cz + sa];
      if (axis === "z") return [cx + ca, cy + sa, cz + y];
      return [cx + ca, cy + y, cz + sa];
    };
    const topC = pt(0, 0, hy), botC = pt(0, 0, -hy);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const t0 = pt(rTop, a0, hy), t1 = pt(rTop, a1, hy);
      const b0 = pt(rBot, a0, -hy), b1 = pt(rBot, a1, -hy);
      if (rTop > 1e-4 && rBot > 1e-4) this.addQuad(b0, b1, t1, t0);
      else if (rBot > 1e-4) this.addTri(b0, b1, t0);
      else this.addTri(b0, t1, t0);
      if (rTop > 1e-4) this.addTri(topC, t0, t1);
      if (rBot > 1e-4) this.addTri(botC, b1, b0);
    }
  }
  addSphere(cx, cy, cz, rx, ry, rz, lat = 7, lon = 10) {
    const ring = (j, i) => {
      const th = (j / lat) * Math.PI;
      const ph = (i / lon) * Math.PI * 2;
      return [
        cx + Math.sin(th) * Math.cos(ph) * rx,
        cy + Math.cos(th) * ry,
        cz + Math.sin(th) * Math.sin(ph) * rz,
      ];
    };
    for (let j = 0; j < lat; j++) {
      for (let i = 0; i < lon; i++) {
        const p00 = ring(j, i), p10 = ring(j + 1, i), p11 = ring(j + 1, i + 1), p01 = ring(j, i + 1);
        if (j === 0) this.addTri(p00, p11, p10);
        else if (j === lat - 1) this.addTri(p00, p01, p10);
        else this.addQuad(p00, p01, p11, p10);
      }
    }
  }
}

class GLBBuilder {
  constructor() {
    this.materials = [];
    this.matMap = new Map();
    this.meshes = [];
    this.nodes = [];
    this.animations = [];
    this.binChunks = [];
    this.binLen = 0;
    this.bufferViews = [];
    this.accessors = [];
  }
  material(hex, roughness = 0.72, metallic = 0.08, emissiveHex = null, emissiveStrength = 1.0) {
    const key = `${hex}|${roughness}|${metallic}|${emissiveHex || ""}|${emissiveStrength}`;
    if (this.matMap.has(key)) return this.matMap.get(key);
    const mat = {
      pbrMetallicRoughness: {
        baseColorFactor: hexToRgba(hex, 1),
        roughnessFactor: roughness,
        metallicFactor: metallic,
      },
      doubleSided: false,
    };
    if (emissiveHex) {
      const e = hexToRgba(emissiveHex, 1);
      mat.emissiveFactor = [
        Math.min(1, e[0] * emissiveStrength),
        Math.min(1, e[1] * emissiveStrength),
        Math.min(1, e[2] * emissiveStrength),
      ];
    }
    const idx = this.materials.length;
    this.materials.push(mat);
    this.matMap.set(key, idx);
    return idx;
  }
  pushBin(buf, target) {
    const pad = (4 - (this.binLen % 4)) % 4;
    if (pad) {
      this.binChunks.push(Buffer.alloc(pad));
      this.binLen += pad;
    }
    const byteOffset = this.binLen;
    this.binChunks.push(buf);
    this.binLen += buf.length;
    const bv = { buffer: 0, byteOffset, byteLength: buf.length };
    if (target) bv.target = target;
    const idx = this.bufferViews.length;
    this.bufferViews.push(bv);
    return idx;
  }
  addAccessor(typed, componentType, type, target, computeMinMax = false) {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bv = this.pushBin(buf, target);
    const comps = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : 4;
    const count = typed.length / comps;
    const acc = { bufferView: bv, componentType, count, type };
    if (computeMinMax && count > 0) {
      const min = Array(comps).fill(Infinity);
      const max = Array(comps).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < comps; c++) {
          const v = typed[i * comps + c];
          if (v < min[c]) min[c] = v;
          if (v > max[c]) max[c] = v;
        }
      }
      acc.min = min;
      acc.max = max;
    }
    const idx = this.accessors.length;
    this.accessors.push(acc);
    return idx;
  }
  addMesh(primitivesList) {
    const primitives = [];
    for (const { buf, mat } of primitivesList) {
      if (!buf.idx.length) continue;
      const posAcc = this.addAccessor(new Float32Array(buf.pos), 5126, "VEC3", 34962, true);
      const norAcc = this.addAccessor(new Float32Array(buf.nor), 5126, "VEC3", 34962, false);
      const idxAcc = this.addAccessor(new Uint32Array(buf.idx), 5125, "SCALAR", 34963, false);
      primitives.push({ attributes: { POSITION: posAcc, NORMAL: norAcc }, indices: idxAcc, material: mat });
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
    const channels = [];
    const samplers = [];
    for (const tr of tracks) {
      const inAcc = this.addAccessor(new Float32Array(tr.times), 5126, "SCALAR", undefined, true);
      const outType = tr.path === "rotation" ? "VEC4" : "VEC3";
      const outAcc = this.addAccessor(new Float32Array(tr.values), 5126, outType, undefined, false);
      const sIdx = samplers.length;
      samplers.push({ input: inAcc, output: outAcc, interpolation: "LINEAR" });
      channels.push({ sampler: sIdx, target: { node: tr.node, path: tr.path } });
    }
    this.animations.push({ name, channels, samplers });
  }
  toGLB(rootNodes) {
    const pad = (4 - (this.binLen % 4)) % 4;
    if (pad) {
      this.binChunks.push(Buffer.alloc(pad));
      this.binLen += pad;
    }
    const bin = Buffer.concat(this.binChunks);
    const gltf = {
      asset: { version: "2.0", generator: "lia-hero-builder" },
      scene: 0,
      scenes: [{ nodes: rootNodes }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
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
  const times = [];
  const values = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    times.push(u * dur);
    values.push(...fn(u));
  }
  return { node, path: pathName, times, values };
}

// Helper: make a mesh from { mat: MeshBuf } collector
class Part {
  constructor(g) {
    this.g = g;
    this.map = new Map();
  }
  buf(hex, rough = 0.72, metal = 0.08, em = null, emStr = 1.0) {
    const m = this.g.material(hex, rough, metal, em, emStr);
    if (!this.map.has(m)) this.map.set(m, new MeshBuf());
    return this.map.get(m);
  }
  build() {
    const list = [];
    for (const [mat, buf] of this.map.entries()) list.push({ mat, buf });
    return this.g.addMesh(list);
  }
}

// Standard humanoid rig builder with customizable parts & 5 clips
function buildHumanoid(spec) {
  const g = new GLBBuilder();
  const scaleH = spec.heightScale || 1.0;

  const pTorso = new Part(g);
  const pHead = new Part(g);
  const pArmL = new Part(g);
  const pArmR = new Part(g);
  const pLegL = new Part(g);
  const pLegR = new Part(g);

  spec.buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR });

  const hipY = (spec.hipY || 0.78) * scaleH;
  const shoulderY = (spec.shoulderY || 0.52) * scaleH;
  const shoulderX = spec.shoulderX || 0.28;
  const hipX = spec.hipX || 0.13;

  const nHead = g.addNode("Head", { t: [0, (spec.headY || 0.64) * scaleH, 0], mesh: pHead.build() });
  const nArmL = g.addNode("ArmL", { t: [shoulderX, shoulderY, 0], mesh: pArmL.build() });
  const nArmR = g.addNode("ArmR", { t: [-shoulderX, shoulderY, 0], mesh: pArmR.build() });
  const nTorso = g.addNode("Torso", { t: [0, 0, 0], mesh: pTorso.build(), children: [nHead, nArmL, nArmR] });
  const nLegL = g.addNode("LegL", { t: [hipX, 0, 0], mesh: pLegL.build() });
  const nLegR = g.addNode("LegR", { t: [-hipX, 0, 0], mesh: pLegR.build() });
  const nPelvis = g.addNode("Pelvis", { t: [0, hipY, 0], children: [nTorso, nLegL, nLegR] });
  const nRoot = g.addNode("HeroRoot", { children: [nPelvis] });

  // 1. Idle
  g.addAnimation("Idle", [
    sampleTrack(nPelvis, "translation", 1.6, 12, (u) => [0, hipY + Math.sin(u * Math.PI * 2) * 0.025, 0]),
    sampleTrack(nTorso, "rotation", 1.6, 12, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.04, 0, 0)),
    sampleTrack(nArmL, "rotation", 1.6, 12, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.08, 0, 0.12)),
    sampleTrack(nArmR, "rotation", 1.6, 12, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.08, 0, -0.12)),
  ]);
  // 2. Running_A
  g.addAnimation("Running_A", [
    sampleTrack(nPelvis, "translation", 0.7, 12, (u) => [0, hipY + Math.abs(Math.sin(u * Math.PI * 2)) * 0.07, 0]),
    sampleTrack(nTorso, "rotation", 0.7, 12, (u) => eulerToQuat(0.16, Math.sin(u * Math.PI * 2) * 0.12, 0)),
    sampleTrack(nLegL, "rotation", 0.7, 12, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.65, 0, 0)),
    sampleTrack(nLegR, "rotation", 0.7, 12, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.65, 0, 0)),
    sampleTrack(nArmL, "rotation", 0.7, 12, (u) => eulerToQuat(-Math.sin(u * Math.PI * 2) * 0.58, 0, 0.15)),
    sampleTrack(nArmR, "rotation", 0.7, 12, (u) => eulerToQuat(Math.sin(u * Math.PI * 2) * 0.58, 0, -0.15)),
  ]);
  // 3. 1H_Melee_Attack_Chop
  g.addAnimation("1H_Melee_Attack_Chop", [
    sampleTrack(nTorso, "rotation", 0.55, 10, (u) => eulerToQuat(Math.sin(u * Math.PI) * 0.28, -Math.sin(u * Math.PI) * 0.35, 0)),
    sampleTrack(nArmR, "rotation", 0.55, 10, (u) => {
      const a = u < 0.35 ? -1.4 * (u / 0.35) : -1.4 + 2.5 * ((u - 0.35) / 0.65);
      return eulerToQuat(a, 0, -0.2);
    }),
    sampleTrack(nArmL, "rotation", 0.55, 10, (u) => eulerToQuat(-0.4 * Math.sin(u * Math.PI), 0, 0.3)),
  ]);
  // 4. Spellcast_Shoot
  g.addAnimation("Spellcast_Shoot", [
    sampleTrack(nPelvis, "translation", 0.75, 12, (u) => [0, hipY + Math.sin(u * Math.PI) * 0.14, 0]),
    sampleTrack(nArmL, "rotation", 0.75, 12, (u) => eulerToQuat(-1.35 * Math.sin(u * Math.PI), 0, 0.35 * Math.sin(u * Math.PI))),
    sampleTrack(nArmR, "rotation", 0.75, 12, (u) => eulerToQuat(-1.35 * Math.sin(u * Math.PI), 0, -0.35 * Math.sin(u * Math.PI))),
    sampleTrack(nHead, "rotation", 0.75, 12, (u) => eulerToQuat(-0.22 * Math.sin(u * Math.PI), 0, 0)),
  ]);
  // 5. Death_A
  g.addAnimation("Death_A", [
    sampleTrack(nPelvis, "translation", 0.85, 10, (u) => [0, hipY * (1 - u * 0.82), -u * 0.45]),
    sampleTrack(nPelvis, "rotation", 0.85, 10, (u) => eulerToQuat(-u * 1.48, 0, u * 0.15)),
    sampleTrack(nArmL, "rotation", 0.85, 10, (u) => eulerToQuat(0, 0, u * 0.85)),
    sampleTrack(nArmR, "rotation", 0.85, 10, (u) => eulerToQuat(0, 0, -u * 0.85)),
  ]);

  return g.toGLB([nRoot]);
}

// ---------------------------------------------------------------------------
// 1. Джонни Наркоман — spiky yellow hair, orange torn tank, jeans, glowing green/purple daggers
// ---------------------------------------------------------------------------
function buildJohnny() {
  return buildHumanoid({
    hipY: 0.76, shoulderY: 0.50, shoulderX: 0.25, headY: 0.64,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Torn orange tank + leather strap & belt
      pTorso.buf("#d85e1e", 0.78).addBox(0, 0.30, 0, 0.36, 0.48, 0.22);
      pTorso.buf("#5c3a22", 0.72).addBox(0, 0.05, 0, 0.38, 0.08, 0.24); // belt
      pTorso.buf("#b5b8be", 0.35, 0.7).addBox(0, 0.05, 0.125, 0.08, 0.07, 0.03); // buckle
      pTorso.buf("#5c3a22", 0.72).addBox(0.06, 0.31, 0.115, 0.07, 0.48, 0.03); // diagonal strap
      // Skin head + manic eyes + grin + spiky yellow hair
      pHead.buf("#e6b695", 0.7).addSphere(0, 0.13, 0, 0.15, 0.17, 0.15);
      pHead.buf("#ffffff", 0.3).addSphere(0.055, 0.15, 0.13, 0.04, 0.04, 0.03);
      pHead.buf("#ffffff", 0.3).addSphere(-0.055, 0.15, 0.13, 0.04, 0.04, 0.03);
      pHead.buf("#1c1614", 0.2).addSphere(0.055, 0.15, 0.155, 0.015, 0.015, 0.015);
      pHead.buf("#1c1614", 0.2).addSphere(-0.055, 0.15, 0.155, 0.015, 0.015, 0.015);
      pHead.buf("#ffffff", 0.3).addBox(0, 0.06, 0.135, 0.11, 0.04, 0.03); // grin
      const hair = pHead.buf("#f2c835", 0.55);
      for (const [hx, hy, hz, r] of [[0, 0.34, 0, 0.07], [0.10, 0.31, -0.02, 0.06], [-0.10, 0.31, -0.02, 0.06], [0, 0.31, -0.10, 0.06], [0.06, 0.32, 0.06, 0.05], [-0.06, 0.32, 0.06, 0.05]])
        hair.addCylinder(hx, hy, hz, 0.01, r, 0.20, 6);
      // Arms with steel gauntlets & glowing daggers (left purple, right green)
      for (const [part, glow, sx] of [[pArmL, "#a84bf2", 1], [pArmR, "#5cf25e", -1]]) {
        part.buf("#e6b695", 0.7).addCylinder(0, -0.16, 0, 0.055, 0.05, 0.34, 8);
        part.buf("#5e646e", 0.4, 0.75).addBox(0, -0.35, 0.02, 0.11, 0.14, 0.12); // gauntlet
        part.buf("#e6b695", 0.7).addCylinder(0, -0.32, 0.10, 0.022, 0.024, 0.12, 6, "z"); // raised finger
        part.buf("#cfd6df", 0.25, 0.85, glow, 0.45).addCylinder(0, -0.42, 0.26, 0.01, 0.06, 0.42, 6, "z"); // glowing blade
      }
      // Jeans + brown boots
      for (const leg of [pLegL, pLegR]) {
        leg.buf("#3c648f", 0.82).addCylinder(0, -0.26, 0, 0.085, 0.07, 0.52, 8);
        leg.buf("#593a24", 0.78).addBox(0, -0.62, 0.04, 0.13, 0.22, 0.22);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// 2. Сибагат — straitjacket with leather straps, dark curly hair, wide grin
// ---------------------------------------------------------------------------
function buildSibagat() {
  return buildHumanoid({
    hipY: 0.78, shoulderY: 0.52, shoulderX: 0.26, headY: 0.66,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Dirty off-white straitjacket + coat tails + leather straps
      pTorso.buf("#cfc2ae", 0.88).addBox(0, 0.30, 0, 0.42, 0.56, 0.26);
      pTorso.buf("#c4b59d", 0.88).addBox(0, -0.04, 0, 0.44, 0.22, 0.28); // coat skirt
      pTorso.buf("#4a3324", 0.72).addBox(0, 0.42, 0, 0.44, 0.06, 0.28); // upper strap
      pTorso.buf("#4a3324", 0.72).addBox(0, 0.22, 0, 0.44, 0.06, 0.28); // lower strap
      pTorso.buf("#b89c5e", 0.35, 0.7).addBox(0.08, 0.42, 0.145, 0.07, 0.06, 0.02);
      pTorso.buf("#b89c5e", 0.35, 0.7).addBox(-0.08, 0.22, 0.145, 0.07, 0.06, 0.02);
      // Head + dark curly hair + wide smile
      pHead.buf("#dfb294", 0.7).addSphere(0, 0.13, 0, 0.14, 0.16, 0.14);
      pHead.buf("#221b18", 0.85).addSphere(0, 0.22, -0.02, 0.155, 0.12, 0.155);
      pHead.buf("#ffffff", 0.3).addBox(0, 0.06, 0.13, 0.09, 0.035, 0.02);
      // Straitjacket sleeves + labor book in right hand
      for (const part of [pArmL, pArmR]) {
        part.buf("#cfc2ae", 0.88).addCylinder(0, -0.20, 0.05, 0.075, 0.065, 0.42, 8);
        part.buf("#4a3324", 0.72).addBox(0, -0.34, 0.05, 0.14, 0.06, 0.14);
      }
      // Red/burgundy трудовая книжка in right hand
      pArmR.buf("#8f2930", 0.65).addBox(0, -0.44, 0.14, 0.14, 0.20, 0.05);
      pArmR.buf("#e6c367", 0.35, 0.7).addBox(0, -0.42, 0.17, 0.08, 0.06, 0.01);
      // Brown trousers + dark boots
      for (const leg of [pLegL, pLegR]) {
        leg.buf("#5c4330", 0.85).addCylinder(0, -0.28, 0, 0.09, 0.08, 0.56, 8);
        leg.buf("#2e241e", 0.8).addBox(0, -0.64, 0.04, 0.13, 0.20, 0.22);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// 3. Трактор Закиров — green-white-red tractor, tyubeteyka cap, exhaust, 4 ear-wheels!
// ---------------------------------------------------------------------------
function buildTraktorZakirov() {
  const g = new GLBBuilder();
  const pBody = new Part(g);
  const pWheelFL = new Part(g), pWheelFR = new Part(g), pWheelBL = new Part(g), pWheelBR = new Part(g);

  // Hood (green front) + Tatarstan stripe (white + red)
  pBody.buf("#2f7a44", 0.55, 0.25).addBox(0, 0.62, 0.32, 0.62, 0.52, 0.90);
  pBody.buf("#f2efe6", 0.6).addBox(0, 0.42, 0.05, 0.78, 0.09, 1.38);
  pBody.buf("#c93832", 0.55, 0.2).addBox(0, 0.32, 0.05, 0.78, 0.14, 1.38);
  // Front radiator grille + headlights
  pBody.buf("#3a3e42", 0.45, 0.7).addBox(0, 0.58, 0.78, 0.48, 0.36, 0.05);
  pBody.buf("#fff09c", 0.2, 0.2, "#ffd95e", 0.9).addSphere(0.32, 0.74, 0.68, 0.09, 0.09, 0.08);
  pBody.buf("#fff09c", 0.2, 0.2, "#ffd95e", 0.9).addSphere(-0.32, 0.74, 0.68, 0.09, 0.09, 0.08);
  // Cab + friendly face + green gold-embroidered tyubeteyka
  pBody.buf("#27683a", 0.55, 0.25).addBox(0, 1.02, -0.24, 0.78, 0.70, 0.64);
  pBody.buf("#e6b593", 0.7).addSphere(0, 1.06, 0.04, 0.30, 0.28, 0.22); // face in windshield
  pBody.buf("#2b1e16", 0.5).addSphere(0.11, 1.12, 0.23, 0.035, 0.035, 0.02);
  pBody.buf("#2b1e16", 0.5).addSphere(-0.11, 1.12, 0.23, 0.035, 0.035, 0.02);
  pBody.buf("#d49474", 0.7).addSphere(0, 1.03, 0.25, 0.06, 0.045, 0.05); // nose
  // Tyubeteyka (green cap with gold ornament band)
  pBody.buf("#1f5c35", 0.75).addCylinder(0, 1.46, -0.10, 0.27, 0.31, 0.24, 12);
  pBody.buf("#e3c15b", 0.35, 0.65).addCylinder(0, 1.38, -0.10, 0.315, 0.315, 0.06, 12);
  // Vertical diesel exhaust pipe on right side
  pBody.buf("#4a4f54", 0.4, 0.8).addCylinder(-0.46, 1.15, -0.18, 0.065, 0.075, 0.85, 8);
  pBody.buf("#26282a", 0.6, 0.5).addCylinder(-0.46, 1.58, -0.18, 0.05, 0.065, 0.12, 8);

  // 4 Ear-shaped wheels (warm skin tone with sculpted inner ear conch!)
  const makeEarWheel = (part, r, w) => {
    part.buf("#e0a686", 0.72).addCylinder(0, 0, 0, r, r, w, 14, "x");
    part.buf("#c48466", 0.78).addCylinder(0, 0, 0, r * 0.62, r * 0.62, w + 0.03, 12, "x");
    part.buf("#9e6248", 0.82).addCylinder(0, 0, 0, r * 0.28, r * 0.28, w + 0.05, 10, "x");
  };
  makeEarWheel(pWheelFL, 0.28, 0.22);
  makeEarWheel(pWheelFR, 0.28, 0.22);
  makeEarWheel(pWheelBL, 0.44, 0.28);
  makeEarWheel(pWheelBR, 0.44, 0.28);

  const nWFL = g.addNode("WheelFL", { t: [0.46, 0.28, 0.50], mesh: pWheelFL.build() });
  const nWFR = g.addNode("WheelFR", { t: [-0.46, 0.28, 0.50], mesh: pWheelFR.build() });
  const nWBL = g.addNode("WheelBL", { t: [0.54, 0.44, -0.34], mesh: pWheelBL.build() });
  const nWBR = g.addNode("WheelBR", { t: [-0.54, 0.44, -0.34], mesh: pWheelBR.build() });
  const nChassis = g.addNode("Chassis", { t: [0, 0, 0], mesh: pBody.build(), children: [nWFL, nWFR, nWBL, nWBR] });
  const nRoot = g.addNode("HeroRoot", { children: [nChassis] });

  const wheels = [nWFL, nWFR, nWBL, nWBR];
  g.addAnimation("Idle", [
    sampleTrack(nChassis, "translation", 1.2, 10, (u) => [0, Math.sin(u * Math.PI * 4) * 0.02, 0]),
  ]);
  g.addAnimation("Running_A", [
    sampleTrack(nChassis, "translation", 0.6, 10, (u) => [0, Math.abs(Math.sin(u * Math.PI * 2)) * 0.05, 0]),
    ...wheels.map((w) => sampleTrack(w, "rotation", 0.6, 10, (u) => eulerToQuat(u * Math.PI * 2, 0, 0))),
  ]);
  g.addAnimation("1H_Melee_Attack_Chop", [
    sampleTrack(nChassis, "rotation", 0.5, 10, (u) => eulerToQuat(Math.sin(u * Math.PI) * 0.22, 0, 0)),
    sampleTrack(nChassis, "translation", 0.5, 10, (u) => [0, Math.sin(u * Math.PI) * 0.10, Math.sin(u * Math.PI) * 0.22]),
  ]);
  g.addAnimation("Spellcast_Shoot", [
    sampleTrack(nChassis, "translation", 0.7, 12, (u) => [0, Math.sin(u * Math.PI) * 0.22, 0]),
    sampleTrack(nChassis, "rotation", 0.7, 12, (u) => eulerToQuat(-0.28 * Math.sin(u * Math.PI), 0, 0)),
  ]);
  g.addAnimation("Death_A", [
    sampleTrack(nChassis, "rotation", 0.85, 10, (u) => eulerToQuat(0.12 * u, 0, -u * 0.95)),
    sampleTrack(nChassis, "translation", 0.85, 10, (u) => [u * 0.22, -u * 0.10, 0]),
  ]);

  return g.toGLB([nRoot]);
}

// ---------------------------------------------------------------------------
// 4. Сунь Хуй Ляо — red martial robe, sake gourd, acoustic guitar on back, fiery fists!
// ---------------------------------------------------------------------------
function buildSunHuiLiao() {
  return buildHumanoid({
    hipY: 0.78, shoulderY: 0.52, shoulderX: 0.28, headY: 0.66,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Red martial tunic with gold trim + rope belt + sake gourd
      pTorso.buf("#b52d26", 0.78).addBox(0, 0.30, 0, 0.40, 0.54, 0.24);
      pTorso.buf("#e6b74c", 0.45, 0.4).addBox(0, 0.34, 0.125, 0.14, 0.42, 0.02); // trim
      pTorso.buf("#8f6840", 0.8).addBox(0, 0.05, 0, 0.43, 0.08, 0.27); // rope belt
      pTorso.buf("#cfa26a", 0.65).addSphere(0.24, -0.02, 0.12, 0.10, 0.13, 0.10); // sake gourd
      // Acoustic guitar strapped on back!
      pTorso.buf("#9e6232", 0.6).addSphere(-0.04, 0.24, -0.20, 0.18, 0.22, 0.07);
      pTorso.buf("#4a2d18", 0.7).addBox(-0.12, 0.58, -0.20, 0.07, 0.48, 0.04); // guitar neck
      pTorso.buf("#24170f", 0.6).addCylinder(-0.04, 0.25, -0.27, 0.06, 0.06, 0.02, 10, "z"); // sound hole
      // Head + dark hair + smile
      pHead.buf("#e0b191", 0.7).addSphere(0, 0.13, 0, 0.145, 0.16, 0.145);
      pHead.buf("#241d19", 0.8).addSphere(0, 0.21, -0.02, 0.155, 0.11, 0.155);
      // Arms + glowing fiery fists!
      for (const part of [pArmL, pArmR]) {
        part.buf("#b52d26", 0.78).addCylinder(0, -0.12, 0, 0.07, 0.065, 0.24, 8);
        part.buf("#e0b191", 0.7).addCylinder(0, -0.28, 0, 0.055, 0.05, 0.18, 8);
        part.buf("#ff8c1a", 0.2, 0.1, "#ff5500", 1.0).addSphere(0, -0.40, 0.04, 0.11, 0.11, 0.11); // fiery fist
      }
      // Dark martial arts trousers + boots
      for (const leg of [pLegL, pLegR]) {
        leg.buf("#3a2422", 0.85).addCylinder(0, -0.28, 0, 0.10, 0.08, 0.56, 8);
        leg.buf("#4f3322", 0.8).addBox(0, -0.64, 0.04, 0.14, 0.20, 0.22);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// 5. Латфуллин Нечистый — tall lanky muddy suit, dark sunglasses, iconic black bag!
// ---------------------------------------------------------------------------
function buildLatfullin() {
  return buildHumanoid({
    heightScale: 1.06, hipY: 0.82, shoulderY: 0.54, shoulderX: 0.25, headY: 0.68,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Muddy brown suit jacket + dirty shirt & tie
      pTorso.buf("#6e563c", 0.88).addBox(0, 0.30, 0, 0.38, 0.58, 0.22);
      pTorso.buf("#b8a890", 0.85).addBox(0, 0.38, 0.112, 0.12, 0.36, 0.02); // dirty shirt
      pTorso.buf("#4a3a2a", 0.85).addBox(0, 0.34, 0.125, 0.045, 0.34, 0.015); // tie
      // Head + dark sunglasses + messy hair
      pHead.buf("#bfa080", 0.75).addSphere(0, 0.14, 0, 0.135, 0.165, 0.135);
      pHead.buf("#18181c", 0.2, 0.5).addBox(0, 0.16, 0.125, 0.22, 0.07, 0.05); // sunglasses
      pHead.buf("#30261e", 0.9).addSphere(0, 0.24, -0.02, 0.14, 0.08, 0.14);
      // Arms + iconic black bag in right hand!
      for (const part of [pArmL, pArmR]) {
        part.buf("#6e563c", 0.88).addCylinder(0, -0.22, 0, 0.06, 0.055, 0.44, 8);
      }
      // Чёрный пакет
      pArmR.buf("#1c1c20", 0.38, 0.2).addBox(0, -0.60, 0.06, 0.26, 0.34, 0.16);
      pArmR.buf("#2a2a30", 0.45, 0.2).addBox(0, -0.42, 0.06, 0.18, 0.06, 0.04); // handle
      // Muddy trousers + boots
      for (const leg of [pLegL, pLegR]) {
        leg.buf("#5c4732", 0.9).addCylinder(0, -0.30, 0, 0.085, 0.075, 0.62, 8);
        leg.buf("#3a2b1e", 0.85).addBox(0, -0.68, 0.04, 0.13, 0.18, 0.24);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// 6. Сержант Аглиев — padded olive jacket, sXe-16 exo-frame, tanker helmet, honey barrel + sprayer!
// ---------------------------------------------------------------------------
function buildAgliev() {
  return buildHumanoid({
    heightScale: 1.04, hipY: 0.76, shoulderY: 0.52, shoulderX: 0.34, headY: 0.68,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Stocky olive padded jacket + sXe-16 steel harness & pauldrons
      pTorso.buf("#5c6b3a", 0.82).addBox(0, 0.30, 0, 0.52, 0.56, 0.34);
      pTorso.buf("#c9b68a", 0.65).addBox(0, 0.42, 0.18, 0.22, 0.08, 0.02); // sXe-16 chest patch
      pTorso.buf("#6e757a", 0.4, 0.8).addBox(0.30, 0.50, 0, 0.18, 0.16, 0.26); // L pauldron
      pTorso.buf("#6e757a", 0.4, 0.8).addBox(-0.30, 0.50, 0, 0.18, 0.16, 0.26); // R pauldron
      // Giant wooden Bashkir honey barrel on back!
      pTorso.buf("#9e6b38", 0.75).addCylinder(0, 0.44, -0.30, 0.20, 0.20, 0.52, 12, "x");
      pTorso.buf("#52575c", 0.4, 0.8).addCylinder(0, 0.44, -0.30, 0.215, 0.215, 0.06, 12, "x");
      pTorso.buf("#f2b824", 0.2, 0.1, "#e6a014", 0.5).addSphere(0, 0.26, -0.30, 0.08, 0.10, 0.08); // dripping honey
      // Head + tanker helmet + goggles
      pHead.buf("#e6b996", 0.7).addSphere(0, 0.13, 0, 0.16, 0.165, 0.155);
      pHead.buf("#5c5e42", 0.8).addSphere(0, 0.18, -0.02, 0.18, 0.14, 0.175); // tanker helmet
      pHead.buf("#88a0b0", 0.25, 0.7).addBox(0, 0.24, 0.14, 0.22, 0.08, 0.06); // goggles
      // Arms + exo-frames + brass honey sprayer cannon on right arm!
      for (const part of [pArmL, pArmR]) {
        part.buf("#5c6b3a", 0.82).addCylinder(0, -0.20, 0, 0.085, 0.075, 0.40, 8);
        part.buf("#6e757a", 0.4, 0.8).addBox(0, -0.20, -0.08, 0.06, 0.36, 0.06);
      }
      // Honey sprayer cannon
      pArmR.buf("#8f6d3a", 0.35, 0.8).addCylinder(0, -0.38, 0.24, 0.065, 0.08, 0.48, 10, "z");
      pArmR.buf("#ffbf24", 0.2, 0.1, "#ffae00", 0.85).addCylinder(0, -0.38, 0.50, 0.03, 0.055, 0.12, 8, "z");
      // Armored exo-legs
      for (const leg of [pLegL, pLegR]) {
        leg.buf("#4c5738", 0.82).addCylinder(0, -0.28, 0, 0.11, 0.095, 0.56, 8);
        leg.buf("#5e646a", 0.4, 0.8).addBox(0, -0.62, 0.04, 0.16, 0.22, 0.24);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// 7. Антоха Васильевский — pink polo, blue jeans, belt kettlebells, huge spiked barbell club!
// ---------------------------------------------------------------------------
function buildAntokha() {
  return buildHumanoid({
    heightScale: 1.05, hipY: 0.78, shoulderY: 0.52, shoulderX: 0.30, headY: 0.66,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      // Pink polo shirt + collar + belt with 2 iron kettlebells
      pTorso.buf("#d96278", 0.76).addBox(0, 0.30, 0, 0.44, 0.54, 0.26);
      pTorso.buf("#e68597", 0.75).addBox(0, 0.56, 0.06, 0.24, 0.07, 0.18); // collar
      pTorso.buf("#523420", 0.75).addBox(0, 0.04, 0, 0.46, 0.07, 0.28); // belt
      pTorso.buf("#3a3e44", 0.4, 0.85).addSphere(0.26, -0.08, 0.08, 0.09, 0.10, 0.09); // L kettlebell
      pTorso.buf("#3a3e44", 0.4, 0.85).addSphere(-0.26, -0.08, -0.04, 0.09, 0.10, 0.09); // R kettlebell
      // Head + short brown hair
      pHead.buf("#e6b695", 0.7).addSphere(0, 0.13, 0, 0.145, 0.165, 0.145);
      pHead.buf("#755233", 0.8).addSphere(0, 0.22, -0.02, 0.155, 0.10, 0.155);
      // Muscular arms with taped wrists + HUGE spiked barbell-club in right hand!
      for (const part of [pArmL, pArmR]) {
        part.buf("#d96278", 0.76).addCylinder(0, -0.08, 0, 0.08, 0.075, 0.16, 8);
        part.buf("#e6b695", 0.7).addCylinder(0, -0.24, 0, 0.068, 0.06, 0.20, 8);
        part.buf("#d4c4a2", 0.85).addCylinder(0, -0.36, 0, 0.064, 0.06, 0.12, 8); // wrist tape
      }
      // Massive spiked barbell-club!
      pArmR.buf("#6e7680", 0.35, 0.85).addCylinder(0, -0.40, 0.46, 0.032, 0.032, 1.15, 8, "z"); // steel bar
      pArmR.buf("#383d44", 0.4, 0.88).addCylinder(0, -0.40, 0.86, 0.22, 0.22, 0.26, 12, "z"); // weight plates
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        pArmR.buf("#bfc6cf", 0.25, 0.9).addSphere(Math.cos(a) * 0.26, -0.40 + Math.sin(a) * 0.26, 0.86, 0.045, 0.045, 0.045);
      }
      // Blue jeans + rugged work boots
      for (const leg of [pLegL, pLegR]) {
        leg.buf("#365980", 0.82).addCylinder(0, -0.28, 0, 0.095, 0.08, 0.56, 8);
        leg.buf("#694426", 0.78).addBox(0, -0.64, 0.04, 0.14, 0.20, 0.24);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// 8. Био-голубь (summon for Сибагат)
// ---------------------------------------------------------------------------
function buildBioPigeon() {
  const g = new GLBBuilder();
  const pBody = new Part(g), pWingL = new Part(g), pWingR = new Part(g);
  pBody.buf("#8c969e", 0.45, 0.65).addSphere(0, 0.95, 0, 0.18, 0.16, 0.30);
  pBody.buf("#6a737a", 0.4, 0.75).addSphere(0, 1.08, 0.24, 0.11, 0.11, 0.12);
  pBody.buf("#ff3020", 0.2, 0.2, "#ff2211", 1.0).addSphere(0.06, 1.10, 0.32, 0.03, 0.03, 0.03);
  pBody.buf("#ff3020", 0.2, 0.2, "#ff2211", 1.0).addSphere(-0.06, 1.10, 0.32, 0.03, 0.03, 0.03);
  pBody.buf("#d4a240", 0.5, 0.5).addCylinder(0, 1.06, 0.40, 0.01, 0.04, 0.12, 6, "z"); // beak
  pWingL.buf("#7a848c", 0.4, 0.7).addBox(0.28, 0, 0, 0.52, 0.05, 0.28);
  pWingR.buf("#7a848c", 0.4, 0.7).addBox(-0.28, 0, 0, 0.52, 0.05, 0.28);

  const nWL = g.addNode("WingL", { t: [0.14, 0.98, 0], mesh: pWingL.build() });
  const nWR = g.addNode("WingR", { t: [-0.14, 0.98, 0], mesh: pWingR.build() });
  const nBody = g.addNode("Body", { mesh: pBody.build(), children: [nWL, nWR] });
  const nRoot = g.addNode("PigeonRoot", { children: [nBody] });

  const flap = (dur) => [
    sampleTrack(nBody, "translation", dur, 10, (u) => [0, Math.sin(u * Math.PI * 2) * 0.08, 0]),
    sampleTrack(nWL, "rotation", dur, 10, (u) => eulerToQuat(0, 0, Math.sin(u * Math.PI * 2) * 0.65)),
    sampleTrack(nWR, "rotation", dur, 10, (u) => eulerToQuat(0, 0, -Math.sin(u * Math.PI * 2) * 0.65)),
  ];
  g.addAnimation("Idle", flap(0.65));
  g.addAnimation("Running_A", flap(0.40));
  g.addAnimation("1H_Melee_Attack_Chop", flap(0.35));
  g.addAnimation("Spellcast_Shoot", flap(0.35));
  g.addAnimation("Death_A", [sampleTrack(nBody, "translation", 0.6, 8, (u) => [0, -u * 0.9, 0])]);
  return g.toGLB([nRoot]);
}

// ---------------------------------------------------------------------------
// 9. Санитар (summon for Сибагат)
// ---------------------------------------------------------------------------
function buildSanitar() {
  return buildHumanoid({
    heightScale: 0.94, hipY: 0.74, shoulderY: 0.50, shoulderX: 0.27, headY: 0.64,
    buildParts({ pTorso, pHead, pArmL, pArmR, pLegL, pLegR }) {
      pTorso.buf("#cfd4cc", 0.85).addBox(0, 0.28, 0, 0.42, 0.56, 0.24); // stained lab coat
      pTorso.buf("#6e2a2a", 0.85).addBox(0.08, 0.24, 0.125, 0.12, 0.14, 0.01);
      pHead.buf("#a8a698", 0.8).addSphere(0, 0.13, 0, 0.14, 0.155, 0.14);
      pHead.buf("#525860", 0.4, 0.8).addCylinder(0, 0.18, 0, 0.155, 0.155, 0.06, 10); // metal head-brace
      for (const part of [pArmL, pArmR]) part.buf("#cfd4cc", 0.85).addCylinder(0, -0.20, 0, 0.065, 0.06, 0.40, 8);
      // Heavy mallet in right hand
      pArmR.buf("#6b4c32", 0.8).addCylinder(0, -0.38, 0.25, 0.03, 0.03, 0.55, 6, "z");
      pArmR.buf("#4e545c", 0.45, 0.8).addBox(0, -0.38, 0.52, 0.24, 0.14, 0.14);
      for (const leg of [pLegL, pLegR]) leg.buf("#42464a", 0.85).addCylinder(0, -0.26, 0, 0.085, 0.075, 0.52, 8);
    },
  });
}

// ---------------------------------------------------------------------------
// 10. Жигули (prop for Латфуллин's ult "Старший брат")
// ---------------------------------------------------------------------------
function buildZhiguli() {
  const g = new GLBBuilder();
  const p = new Part(g);
  // Classic boxy blue Lada VAZ-2106 body
  p.buf("#3a5a7a", 0.48, 0.35).addBox(0, 0.48, 0, 1.05, 0.42, 2.20);
  p.buf("#33506e", 0.48, 0.35).addBox(0, 0.86, -0.10, 0.96, 0.38, 1.10); // roof cabin
  p.buf("#88a8c4", 0.2, 0.2).addBox(0, 0.86, 0.46, 0.84, 0.28, 0.04); // windshield
  p.buf("#cfd6de", 0.3, 0.85).addBox(0, 0.46, 1.11, 0.92, 0.18, 0.04); // chrome grille
  p.buf("#fff2b2", 0.2, 0.2, "#ffe066", 0.9).addSphere(0.35, 0.50, 1.12, 0.08, 0.08, 0.04);
  p.buf("#fff2b2", 0.2, 0.2, "#ffe066", 0.9).addSphere(-0.35, 0.50, 1.12, 0.08, 0.08, 0.04);
  // Wheels
  for (const [wx, wz] of [[0.54, 0.68], [-0.54, 0.68], [0.54, -0.68], [-0.54, -0.68]]) {
    p.buf("#1e2022", 0.85).addCylinder(wx, 0.22, wz, 0.22, 0.22, 0.14, 12, "x");
  }
  // Big brother in tracksuit + flat cap crouching on the hood!
  p.buf("#22242a", 0.8).addBox(0, 0.90, 0.64, 0.34, 0.34, 0.26);
  p.buf("#e6e6e6", 0.7).addBox(0.18, 0.90, 0.64, 0.03, 0.32, 0.06); // adidas stripes
  p.buf("#e6e6e6", 0.7).addBox(-0.18, 0.90, 0.64, 0.03, 0.32, 0.06);
  p.buf("#d8ae8e", 0.7).addSphere(0, 1.16, 0.66, 0.11, 0.12, 0.11);
  p.buf("#2a2c32", 0.8).addCylinder(0, 1.25, 0.68, 0.13, 0.14, 0.07, 10); // кепка
  // Rolled banners on roof
  p.buf("#e6c44c", 0.6).addCylinder(0, 1.12, -0.15, 0.09, 0.09, 0.95, 10, "x");

  const nCar = g.addNode("ZhiguliBody", { mesh: p.build() });
  const nRoot = g.addNode("ZhiguliRoot", { children: [nCar] });
  g.addAnimation("Idle", [sampleTrack(nCar, "translation", 0.8, 8, (u) => [0, Math.sin(u * Math.PI * 4) * 0.025, 0])]);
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
  console.log(`Generated ${name}: ${buf.length} bytes`);
}
