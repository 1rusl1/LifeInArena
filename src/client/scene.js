import * as T from "three";
import { animationNames, modelClip } from "./model-clips.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
const SCALE = 80,
  TAU = 2 * Math.PI;
const colors = [
  "#62dbbf",
  "#72a8ff",
  "#e1b45d",
  "#d789bf",
  "#b0ce70",
  "#d88968",
];
const materialCache = new Map(),
  geos = new Map(),
  models = new Map();
const loader = new GLTFLoader();
function mat(color, metal = 0) {
  const key = color + "|" + metal;
  if (!materialCache.has(key))
    materialCache.set(
      key,
      new T.MeshStandardMaterial({
        color,
        roughness: 0.8 - metal * 0.52,
        metalness: metal,
        flatShading: true,
      }),
    );
  return materialCache.get(key);
}
function geometry(shape) {
  if (!geos.has(shape))
    geos.set(
      shape,
      shape === "box"
        ? new T.BoxGeometry(1, 1, 1)
        : shape === "orb"
          ? new T.IcosahedronGeometry(0.5, 1)
          : shape === "rock"
            ? new T.IcosahedronGeometry(0.5, 0)
            : shape === "cone"
              ? new T.ConeGeometry(0.5, 1, 6)
              : shape === "cyl"
                ? new T.CylinderGeometry(0.5, 0.5, 1, 12)
                : new T.OctahedronGeometry(0.5),
    );
  return geos.get(shape);
}
function piece(group, shape, color, x, y, z, w, h, d, metal = 0) {
  const m = new T.Mesh(geometry(shape), mat(color, metal));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}
function beam(g, color, a, b, r) {
  const v = new T.Vector3().subVectors(b, a);
  const m = piece(g, "cyl", color, 0, 0, 0, r, v.length(), r);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
  return m;
}
const v = (x, y, z) => new T.Vector3(x, y, z);
function seedRand(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function bake(group) {
  group.updateWorldMatrix(true, true);
  const buckets = new Map();
  for (const mesh of group.children) {
    if (!mesh.isMesh) continue;
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    if (!buckets.has(mesh.material)) buckets.set(mesh.material, []);
    buckets.get(mesh.material).push(g.index ? g.toNonIndexed() : g);
  }
  group.clear();
  for (const [m, gs] of buckets) {
    const merged = mergeGeometries(gs, false);
    const mesh = new T.Mesh(merged, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    for (const g of gs) g.dispose();
  }
}
function floorTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const a = c.getContext("2d"),
    rnd = seedRand(190);
  a.fillStyle = "#404948";
  a.fillRect(0, 0, 1024, 1024);
  for (let y = -1; y < 17; y++) {
    let start = (y % 2) * 35;
    for (let x = -1; x < 14; x++) {
      const left = x * 85 + start,
        top = y * 65,
        t = (rnd() * 25) | 0;
      a.fillStyle = `rgb(${90 + t},${103 + t},${99 + t})`;
      a.beginPath();
      a.roundRect(left + 2, top + 2, 81, 61, 3 + rnd() * 3);
      a.fill();
      a.strokeStyle = "rgba(195,201,181,.21)";
      a.beginPath();
      a.moveTo(left + 7, top + 4);
      a.lineTo(left + 76, top + 4);
      a.stroke();
      for (let j = 0; j < 21; j++) {
        a.fillStyle = `rgba(29,39,34,${rnd() * 0.18})`;
        a.fillRect(
          left + rnd() * 83,
          top + rnd() * 63,
          2 + rnd() * 7,
          1 + rnd() * 3,
        );
      }
      if (rnd() < 0.17) {
        a.strokeStyle = "#606b61";
        a.beginPath();
        a.moveTo(left + 1, top + 31);
        a.lineTo(left + 20, top + 34);
        a.lineTo(left + 32, top + 40);
        a.stroke();
      }
    }
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(13, 13);
  t.anisotropy = 4;
  return t;
}
function sealTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.translate(256, 256);
  const ring = (r, col, w) => {
    g.beginPath();
    g.strokeStyle = col;
    g.lineWidth = w;
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
  };
  g.fillStyle = "rgba(22,48,46,.58)";
  g.beginPath();
  g.arc(0, 0, 246, 0, TAU);
  g.fill();
  ring(246, "#a89159", 4);
  ring(238, "#589685", 2);
  ring(207, "#b4975b", 3);
  ring(199, "#5e9688", 2);
  ring(125, "#a38c55", 3);
  for (let i = 0; i < 32; i++) {
    g.save();
    g.rotate((i * TAU) / 32);
    g.strokeStyle = i % 4 ? "#a1a182" : "#72c8ae";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-5, -219);
    g.lineTo(-2, -231);
    g.lineTo(3, -224);
    g.lineTo(6, -234);
    g.stroke();
    g.restore();
  }
  for (let i = 0; i < 8; i++) {
    g.save();
    g.rotate((i * TAU) / 8);
    g.beginPath();
    g.moveTo(0, -195);
    g.lineTo(37, -60);
    g.lineTo(0, -89);
    g.lineTo(-34, -63);
    g.closePath();
    g.fillStyle = i % 2 ? "#42776d" : "#7e825d";
    g.fill();
    g.strokeStyle = "#b9a36a";
    g.lineWidth = 2;
    g.stroke();
    g.restore();
  }
  ring(48, "#aa955d", 3);
  g.beginPath();
  g.moveTo(0, -38);
  g.lineTo(23, 0);
  g.lineTo(0, 38);
  g.lineTo(-23, 0);
  g.closePath();
  g.fillStyle = "#60ad94";
  g.fill();
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"),
    r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  r.addColorStop(0, "#fff");
  r.addColorStop(0.15, "#ffecbd");
  r.addColorStop(0.4, "rgba(255,230,175,.3)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
}
const procedural = new Map();
function form(kind) {
  if (procedural.has(kind)) return procedural.get(kind).clone();
  const g = new T.Group();
  const p = (s, c, x, y, z, w, h, d) => piece(g, s, c, x, y, z, w, h, d);
  const ln = (a, b, r, c) => beam(g, c, v(...a), v(...b), r);
  if (kind === "chargeWarning" || kind === "charge") {
    const color = kind === "chargeWarning" ? "#ffa259" : "#df5f43";
    p("box", color, 0, 0.1, 0, 2.4, 0.14, 0.26);
    for (const sign of [-1, 1])
      ln([1.3, 0.1, 0], [0.55, 0.1, sign * 0.62], 0.15, color);
  } else if (kind === "echo" || kind === "whirlwind") {
    const r = kind === "echo" ? 170 / SCALE : 300 / SCALE;
    for (let i = 0; i < 20; i++) {
      const a = (i * TAU) / 20,
        b = ((i + 1) * TAU) / 20;
      ln(
        [r * Math.cos(a), 0.1, r * Math.sin(a)],
        [r * Math.cos(b), 0.1, r * Math.sin(b)],
        0.06,
        "#f18c61",
      );
    }
  } else if (kind === "pulse" || kind === "pulseRune") {
    p("cyl", "#497961", 0, 0.12, 0, 1.4, 0.16, 1.4);
    p(
      "orb",
      kind === "pulse" ? "#8bdf95" : "#b4ef86",
      0,
      0.6,
      0,
      0.86,
      0.55,
      0.86,
    );
  } else if (kind === "barrel" || kind === "powder") {
    p(
      "cyl",
      kind === "powder" ? "#914b38" : "#7f5736",
      0,
      0.42,
      0,
      0.65,
      0.85,
      0.65,
    );
    for (const y of [0.18, 0.66])
      p("cyl", "#4c5150", 0, y, 0, 0.69, 0.07, 0.69);
    p("cyl", "#ad8251", 0, 0.87, 0, 0.57, 0.04, 0.57);
  } else if (kind === "crate" || kind === "tomb" || kind === "platform") {
    const stone = kind !== "crate";
    p("box", stone ? "#5d6c68" : "#8c6842", 0, 0.35, 0, 1.08, 0.7, 0.84);
    p("box", stone ? "#9b9d88" : "#c29962", 0, 0.75, 0, 1.14, 0.11, 0.93);
    if (kind === "tomb") p("crystal", "#70978a", 0, 1.24, 0, 0.48, 1, 0.48);
  } else if (
    ["ice", "crystal", "rift", "rock", "ward", "portal"].includes(kind)
  ) {
    const color = {
      ice: "#86ccdf",
      crystal: "#9477ca",
      rift: "#8c539f",
      rock: "#879189",
      ward: "#c9935e",
      portal: "#5cd2c2",
    }[kind];
    p("cyl", "#566664", 0, 0.12, 0, 1.3, 0.24, 1.3);
    p(kind === "rock" ? "rock" : "crystal", color, 0, 0.82, 0, 0.84, 1.6, 0.89);
    p("crystal", color, 0.46, 0.38, 0.12, 0.43, 0.72, 0.44).rotation.z = -0.42;
  } else if (kind === "arachnid") {
    p("orb", "#5f4663", 0, 0.56, -0.1, 0.95, 0.62, 1.3);
    p("rock", "#39847d", 0, 0.78, -0.47, 0.72, 0.72, 1);
    p("orb", "#494657", 0, 0.51, 0.5, 0.75, 0.48, 0.54);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const z = -0.62 + i * 0.32;
        ln(
          [s * 0.26, 0.48, z],
          [s * (0.65 + i * 0.04), 0.78, z - 0.15],
          0.14,
          "#5f6572",
        );
        ln(
          [s * (0.65 + i * 0.04), 0.78, z - 0.15],
          [s * (1.05 + i * 0.02), 0.06, z + 0.12],
          0.09,
          "#415754",
        );
      }
      p("orb", "#f2a35a", s * 0.18, 0.59, 0.78, 0.13, 0.11, 0.08);
      p("cone", "#ded6ac", s * 0.23, 0.37, 0.73, 0.11, 0.27, 0.12).rotation.z =
        Math.PI;
    }
    for (let i = 0; i < 3; i++)
      p(
        "crystal",
        "#84d1bb",
        (i - 1) * 0.21,
        0.97,
        -0.44,
        0.2,
        0.6,
        0.23,
      ).rotation.z = (i - 1) * -0.42;
  } else if (kind === "beast" || kind === "hydra") {
    const hyd = kind === "hydra",
      col = hyd ? "#518c7c" : "#977452";
    p("orb", col, 0, 0.7, -0.05, 0.86, 1, 1.58);
    for (const s of [-1, 1])
      for (const z of [-0.53, 0.39]) {
        ln([s * 0.3, 0.69, z], [s * 0.38, 0.17, z + 0.1], 0.22, col);
        p("rock", "#454749", s * 0.38, 0.14, z + 0.14, 0.3, 0.2, 0.35);
      }
    for (let n = 0; n < (hyd ? 3 : 1); n++) {
      const x = hyd ? (n - 1) * 0.42 : 0;
      ln([0, 0.9, 0.42], [x, 1.13 + Math.abs(x), 0.87], hyd ? 0.31 : 0.55, col);
      p("rock", col, x, 1.16 + Math.abs(x), 0.99, 0.53, 0.45, 0.6);
      for (const s of [-1, 1]) {
        p(
          "orb",
          "#ffc46f",
          x + s * 0.16,
          1.23 + Math.abs(x),
          1.18,
          0.08,
          0.08,
          0.08,
        );
        p(
          "cone",
          "#e0cf9a",
          x + s * 0.16,
          1.4 + Math.abs(x),
          0.96,
          0.14,
          0.4,
          0.15,
        );
      }
    }
    ln([0, 0.76, -0.55], [0.2, 0.9, -1.55], 0.22, col);
    for (let n = 0; n < 4; n++)
      p(
        "cone",
        hyd ? "#d7c58d" : "#805644",
        0,
        1.12,
        -0.64 + n * 0.25,
        0.27,
        0.48 - n * 0.06,
        0.24,
      );
  } else if (kind === "golem" || kind === "treant" || kind === "champion") {
    const stone = kind === "golem",
      wood = kind === "treant",
      col = stone ? "#547575" : wood ? "#71543b" : "#59697c",
      gold = stone ? "#96c5a5" : wood ? "#699758" : "#daa74d";
    p("rock", col, 0, 1.1, 0, 1.03, 1.2, 0.7);
    p("rock", col, 0, 1.97, 0.03, 0.64, 0.65, 0.59);
    for (const s of [-1, 1]) {
      p("rock", col, s * 0.33, 0.38, 0, 0.5, 0.7, 0.5);
      p("rock", gold, s * 0.62, 1.48, 0, 0.57, 0.62, 0.75);
      p("rock", col, s * 0.73, 1.01, 0.04, 0.47, 0.77, 0.53);
      p("orb", "#9fe8c4", s * 0.15, 2.01, 0.28, 0.13, 0.08, 0.08);
    }
    p("crystal", gold, 0, 1.39, 0.38, 0.28, 0.46, 0.12);
    if (wood)
      for (let i = 0; i < 5; i++)
        p(
          "rock",
          "#4e765a",
          Math.sin(i) * 0.45,
          2.19,
          Math.cos(i) * 0.32,
          0.81,
          0.62,
          0.8,
        );
  } else if (kind === "blade") {
    p("box", "#c2d3d5", 0, 0.7, 0, 0.19, 0.95, 0.09).rotation.z = -0.42;
    p("box", "#c9a453", 0.19, 0.28, 0, 0.47, 0.1, 0.13);
  } else if (kind === "potion") {
    p("orb", "#57ad9e", 0, 0.34, 0, 0.52, 0.56, 0.52);
    p("cyl", "#bda575", 0, 0.67, 0, 0.22, 0.21, 0.22);
  } else if (kind === "relic") {
    p("crystal", "#7ac1c4", 0, 0.63, 0, 0.46, 0.9, 0.4);
    p("cyl", "#aa8141", 0, 0.13, 0, 0.58, 0.12, 0.58);
  } else {
    p("box", "#815335", 0, 0.3, 0, 0.74, 0.5, 0.51);
    for (const s of [-1, 1])
      p("box", "#cb9f50", s * 0.24, 0.31, 0, 0.09, 0.55, 0.55);
    p("box", "#dcb66c", 0, 0.35, 0.27, 0.15, 0.13, 0.05);
  }
  bake(g);
  procedural.set(kind, g);
  return g.clone();
}
async function model(file, external = false) {
  const key = (external ? "/mods/" : "/assets/models/") + file;
  if (!models.has(key))
    models.set(
      key,
      loader.loadAsync(key).then((g) => {
        g.scene.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        return g;
      }),
    );
  return models.get(key);
}
function visibleGear(m, file) {
  const hide =
    /^(1H_Sword_Offhand|Round_Shield|Rectangle_Shield|Spike_Shield|2H_Sword|1H_Axe_Offhand|2H_Axe|Mug|Spellbook|Spellbook_open|1H_Wand|1H_Crossbow|2H_Crossbow|Throwable)$/;
  m.traverse((n) => {
    if (hide.test(n.name)) n.visible = false;
  });
}
function decorateHero(root, look, playerColor) {
  const accent = look?.accent || "#8d886a";
  // The colored plate is part of the silhouette, separate from the ground ring.
  piece(root, "rock", playerColor, 0.39, 1.24, 0.3, 0.29, 0.24, 0.14, 0.25);
  switch (look?.detail) {
    case "satchel":
      piece(root, "box", accent, -0.43, 0.84, 0.14, 0.31, 0.4, 0.2);
      piece(root, "box", "#e7d2ab", -0.43, 0.86, 0.26, 0.21, 0.27, 0.05);
      break;
    case "mantle":
    case "coat":
      piece(root, "box", accent, 0, 0.85, -0.31, 0.64, look.detail === "coat" ? 0.82 : 1.04, 0.16);
      break;
    case "horns":
    case "fins":
      for (const side of [-1, 1]) {
        const spike = piece(root, "cone", accent, side * 0.33, 1.79, 0.02, 0.18, 0.47, 0.17);
        spike.rotation.z = side * (look.detail === "fins" ? 0.84 : 0.43);
      }
      break;
    case "banner":
      piece(root, "cyl", accent, -0.48, 1.11, -0.37, 0.08, 1.95, 0.08);
      piece(root, "box", accent, -0.23, 1.86, -0.37, 0.47, 0.47, 0.09);
      break;
    case "knives":
    case "quiver":
      for (const side of [-1, 1]) {
        const blade = piece(root, "cyl", accent, side * 0.29, 1.27, -0.39, 0.16, 0.91, 0.17, 0.25);
        blade.rotation.z = side * 0.39;
      }
      break;
    case "bow":
      for (const side of [-1, 1]) {
        const limb = piece(root, "box", accent, 0.51, 0.97 + side * 0.31, -0.21, 0.11, 0.64, 0.13);
        limb.rotation.z = side * 0.39;
      }
      break;
    case "mask":
      piece(root, "rock", accent, 0, 1.49, 0.42, 0.36, 0.33, 0.13);
      break;
    case "crystal":
    case "flame":
    case "relic":
      piece(root, "cyl", accent, -0.55, 0.93, 0.17, 0.09, 1.65, 0.09, 0.15);
      piece(root, look.detail === "relic" ? "orb" : "rock", accent, -0.55, 1.83, 0.17, 0.29, 0.44, 0.29, 0.34);
      break;
  }
}
class Arena3D {
  constructor(canvas, catalog) {
    this.catalog = catalog;
    this.canvas = canvas;
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.scene = new T.Scene();
    this.scene.background = new T.Color("#243844");
    this.scene.fog = new T.FogExp2("#334954", 0.014);
    this.camera = new T.PerspectiveCamera(42, 1, 0.1, 220);
    this.focus = v(-0.65, 0, -12.5);
    this.zoom = 19;
    this.views = new Map();
    this.beams = new Map();
    this.effects = [];
    this.flames = [];
    this.ray = new T.Raycaster();
    this.plane = new T.Plane(v(0, 1, 0), 0);
    this.mode = "menu";
    this.last = performance.now();
    this.time = 0;
    this.menuActors = [];
    this.labels = document.querySelector("#labels");
    this.labelContext = this.labels.getContext("2d");
    this.labelPoint = new T.Vector3();
    this.glow = glowTexture();
    this.initWorld();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.demo();
    requestAnimationFrame((t) => this.loop(t));
  }
  resize() {
    const w = this.canvas.clientWidth || 1,
      h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const density = this.renderer.getPixelRatio();
    this.labels.width = Math.round(w * density);
    this.labels.height = Math.round(h * density);
    this.labelContext.setTransform(density, 0, 0, density, 0, 0);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  initWorld() {
    const s = this.scene;
    s.add(new T.HemisphereLight("#d1e4e6", "#534a39", 2.45));
    const sun = new T.DirectionalLight("#ffdfaa", 3.3);
    sun.position.set(-23, 42, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -43,
      right: 43,
      top: 45,
      bottom: -45,
      near: 0.1,
      far: 115,
    });
    sun.shadow.normalBias = 0.035;
    sun.shadow.bias = -0.00015;
    sun.target.position.set(0, 0, -8);
    s.add(sun, sun.target);
    const rim = new T.DirectionalLight("#87c9e5", 1.8);
    rim.position.set(3, 10, -25);
    s.add(rim);
    const floor = new T.Mesh(
      new T.PlaneGeometry(125, 125),
      new T.MeshStandardMaterial({
        map: floorTexture(),
        color: "#a8a894",
        roughness: 1,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    const seal = new T.Mesh(
      new T.PlaneGeometry(10.3, 10.3),
      new T.MeshBasicMaterial({
        map: sealTexture(),
        transparent: true,
        opacity: 0.91,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    seal.rotation.x = -Math.PI / 2;
    seal.position.set(-0.65, 0.018, -12.5);
    s.add(seal);
    const southernSeal = seal.clone();
    southernSeal.position.set(0, 0.026, 33.75);
    southernSeal.scale.setScalar(1.3);
    s.add(southernSeal);
    const g = new T.Group(),
      rnd = seedRand(3903);
    const stone = ["#626c6a", "#75817b", "#6c7975", "#879086", "#576763"];
    const st = () => stone[Math.floor(rnd() * stone.length)];
    const gx = (shape, c, x, y, z, w, h, d, m = 0) =>
      piece(g, shape, c, x, y, z, w, h, d, m);
    const pillar = (x, z, height = 3) => {
      gx("box", "#434f4d", x, 0.18, z, 1.35, 0.36, 1.35);
      gx("box", "#74817c", x, 0.46, z, 1.08, 0.24, 1.08);
      gx("box", st(), x, height * 0.51, z, 0.84, height - 0.7, 0.84);
      gx("box", "#655c48", x, height - 0.55, z, 0.97, 0.16, 0.97);
      gx("box", "#a39d84", x, height - 0.28, z, 1.13, 0.37, 1.13);
      gx("box", "#555a52", x, height - 0.03, z, 1.21, 0.17, 1.21);
    };
    const fire = (x, y, z, color = 0xffad5c) => {
      const a = new T.Sprite(
        new T.SpriteMaterial({
          map: this.glow,
          color,
          transparent: true,
          opacity: 0.86,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      );
      a.position.set(x, y, z);
      a.scale.set(1.7, 2.3, 1);
      s.add(a);
      this.flames.push({ a, y, n: rnd() * TAU });
      gx("cone", "#f5b560", x, y - 0.08, z, 0.27, 0.63, 0.27);
    };
    const torch = (x, z) => {
      gx("cyl", "#535c57", x, 0.58, z, 0.63, 1.15, 0.63);
      gx("cyl", "#947753", x, 1.12, z, 0.88, 0.18, 0.88);
      gx("cone", "#584635", x, 1.34, z, 0.91, 0.35, 0.91).rotation.z = Math.PI;
      fire(x, 1.66, z);
    };
    for (const z of [-34, 11])
      for (let x = -23; x <= 23; x += 2) {
        if (Math.abs(x) < 3) continue;
        for (let row = 0; row < 3; row++)
          gx(
            "box",
            st(),
            x + (row % 2) * 0.07,
            row * 0.51 + 0.27,
            z,
            1.97,
            0.49,
            1.07,
          );
        if (((x + 23) / 2) % 3 === 0) pillar(x, z, 2.8 + rnd() * 0.4);
        else gx("box", "#8a9386", x, 1.68, z, 2.04, 0.23, 1.22);
      }
    for (const x of [-24, 24])
      for (let z = -33; z < 12; z += 2) {
        if (Math.abs(z + 12) < 3) continue;
        gx("box", st(), x, 0.79, z, 1, 1.58, 1.97);
        if ((z + 33) % 6 === 0) pillar(x, z, 2.9);
      }
    for (const [x, z, r] of [
      [0, -34, 0],
      [0, 11, 0],
      [-24, -12, Math.PI / 2],
      [24, -12, Math.PI / 2],
    ]) {
      const gate = new T.Group();
      for (const side of [-1, 1]) {
        piece(gate, "box", "#4b5c5a", side * 2.85, 2.45, 0, 1.2, 4.9, 1.8);
        piece(gate, "box", "#95896a", side * 2.85, 4.47, 0, 1.42, 0.24, 1.94);
        piece(gate, "cone", "#60716d", side * 2.85, 5.48, 0, 1.32, 1.36, 1.32);
        for (let z0 = 0; z0 < 2; z0++)
          piece(
            gate,
            "box",
            "#767e6f",
            side * (1.95 - z0 * 0.65),
            4.13 + z0 * 0.46,
            0,
            0.91,
            0.72,
            1.63,
          );
      }
      piece(gate, "box", "#a99a78", 0, 5.06, 0, 1.38, 0.73, 1.8);
      gate.rotation.y = r;
      gate.position.set(x, 0, z);
      s.add(gate);
      const dx = r ? 0 : 1,
        dz = r ? 1 : 0;
      for (const sign of [-1, 1]) torch(x + sign * dx * 4, z + sign * dz * 4);
    }
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const x = sign * (6 + i * 2.7),
          z = -29 - rnd() * 1.7;
        gx("box", "#535e59", x, 0.63, z, 2.72, 1.26, 3.8);
        gx("box", "#707971", x, 1.38, z - 0.7, 2.74, 0.35, 2.45);
        gx("box", "#869185", x, 1.73, z - 1.42, 2.73, 0.35, 1.2);
      }
      for (let i = 0; i < 6; i++) {
        const x = sign * (23 + rnd() * 6),
          z = -25 + i * 5.7;
        gx("cyl", "#514432", x, 3, z, 0.43, 6, 0.43);
        for (let l = 0; l < 3; l++)
          gx(
            "cone",
            ["#344942", "#405a4f", "#4b6759"][l],
            x,
            2.7 + l * 1.1,
            z,
            3.5 - l * 0.61,
            3.7 - l * 0.55,
            3.5 - l * 0.61,
          );
      }
    }
    for (let i = 0; i < 85; i++) {
      const a = rnd() * TAU,
        d = 39 + rnd() * 19,
        x = Math.cos(a) * d,
        z = -10 + Math.sin(a) * d,
        h = 3 + rnd() * 7;
      gx(
        "rock",
        i % 3 ? "#495a59" : "#5d6a64",
        x,
        h * 0.22 - 1,
        z,
        4 + rnd() * 7,
        h,
        4 + rnd() * 8,
      ).rotation.y = rnd() * 6;
      if (i % 4 === 0) gx("cone", "#324c45", x, h * 0.65, z, 2.8, 5.3, 2.8);
    }
    for (let i = 0; i < 7; i++) {
      const x = -18 + i * 6,
        z = -28;
      gx("cyl", "#736951", x, 3.3, z, 0.16, 6.6, 0.16);
      gx("box", "#af9868", x, 5.9, z, 1.28, 0.12, 0.11);
      const banner = gx(
        "box",
        i % 2 ? "#32675f" : "#783f40",
        x,
        4.72,
        z,
        0.97,
        2.3,
        0.07,
      );
      banner.rotation.z = (rnd() - 0.5) * 0.045;
      gx("crystal", "#b3a477", x, 4.9, z + 0.07, 0.4, 0.65, 0.05);
    }
    for (const [x, z] of [
      [-5, -16],
      [4, -16],
      [-6, -9],
      [5, -9],
    ]) {
      gx("cyl", "#686b59", x, 0.12, z, 0.65, 0.23, 0.65);
      gx("crystal", "#68b8a6", x, 0.56, z, 0.42, 0.8, 0.42);
    }
    for (let i = 0; i < 100; i++) {
      const x = rnd() * 48 - 24,
        z = rnd() * 45 - 34;
      if (Math.abs(x) < 17 && z > -24 && z < 5) continue;
      gx(
        "rock",
        st(),
        x,
        0.1,
        z,
        0.12 + rnd() * 0.65,
        0.1 + rnd() * 0.32,
        0.23 + rnd() * 0.57,
      );
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU,
        x = 13.2 * Math.cos(a),
        z = 33.75 + 13.2 * Math.sin(a);
      if (i % 4 !== 0) pillar(x, z, 2.7);
    }
    bake(g);
    s.add(g);
  }
  async avatar(type, category, detail = true, player) {
    const d = this.catalog.models[category]?.[type] ||
      this.catalog.models.creeps[type] || { prefab: "champion" };
    const root = new T.Group();
    const multiplier = d.scale || 1;
    const placeholder = form(
      d.prefab || (category === "items" ? "chest" : "champion"),
    );
    root.add(placeholder);
    let mixer = null,
      actions = {};
    const rig = {
      root,
      phase: 0,
      play(key, fast = false) {
        if (!mixer) {
          this.anim = key;
          return;
        }
        if (!actions[key] || (this.anim === key && !fast)) return;
        const old = actions[this.anim];
        if (old !== actions[key]) old?.fadeOut(0.12);
        const a = actions[key];
        a.reset().fadeIn(0.12).play();
        if (["attack", "cast", "death"].includes(key)) {
          a.setLoop(T.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        this.anim = key;
      },
      tick(dt) {
        mixer?.update(dt);
        if (!mixer) {
          this.phase += dt * (this.anim === "walk" ? 12 : 4);
          const walking = this.anim === "walk",
            attacking = this.anim === "attack" || this.anim === "cast";
          placeholder.position.y = walking
            ? 0.065 * Math.abs(Math.sin(this.phase))
            : Math.sin(this.phase) * 0.012;
          placeholder.rotation.x = attacking
            ? -0.22 * Math.max(0, Math.sin(this.phase * 2))
            : 0;
          placeholder.rotation.z =
            this.anim === "death"
              ? 0.95
              : walking
                ? 0.045 * Math.sin(this.phase)
                : 0;
        }
      },
      dispose() {
        if (mixer) {
          mixer.stopAllAction();
          const body = mixer.getRoot();
          mixer.uncacheRoot(body);
          body.traverse((n) => {
            if (n.isSkinnedMesh) n.skeleton?.dispose();
          });
        }
      },
    };
    if (
      d.file &&
      detail &&
      /^(?!\/)[\p{L}\p{N}_. /-]+\.(?:glb|gltf)$/iu.test(d.file) &&
      !d.file.includes("..")
    ) {
      try {
        const source = await model(d.file, d.external);
        const body = clone(source.scene);
        if (!d.external) visibleGear(body, d.file);
        const bounds = new T.Box3().setFromObject(body);
        const height = Math.max(0.1, bounds.max.y - bounds.min.y);
        body.scale.setScalar(
          ((category === "items" ? 0.8 : 2.05) * multiplier) / height,
        );
        body.rotation.y += ((d.yaw || 0) * Math.PI) / 180;
        root.remove(placeholder);
        root.add(body);
        mixer = new T.AnimationMixer(body);
        for (const action of Object.keys(animationNames)) {
          const clip = modelClip(source.animations, action, d.animations);
          if (clip) actions[action] = mixer.clipAction(clip);
        }
        rig.play("idle");
      } catch {
        root.scale.setScalar(multiplier);
      }
    } else root.scale.setScalar(multiplier);
    if (category === "heroes" && (d.look || Number.isInteger(player))) {
      const accessories = new T.Group();
      decorateHero(accessories, d.look, Number.isInteger(player) ? colors[player % 6] : "#dcbf83");
      const height = new T.Box3().setFromObject(root).getSize(new T.Vector3()).y;
      if (height > 0) accessories.scale.setScalar(height / (2.05 * root.scale.y));
      root.add(accessories);
    }
    return rig;
  }
  async demo() {
    const ids = ["H01Z", "H00F", "H004", "H013"];
    const defs = [
      "Knight.glb",
      "Rogue_Hooded.glb",
      "Mage.glb",
      "Barbarian.glb",
    ];
    for (let i = 0; i < 4; i++) {
      const custom = "menu_" + i;
      this.catalog.models.heroes[custom] = { file: defs[i] };
      const rig = await this.avatar(custom, "heroes");
      rig.root.position.set(
        ...[
          [-0.15, 0.02, -12.1],
          [2.25, 0.02, -13.7],
          [-2.15, 0.02, -14.5],
          [1.75, 0.02, -15.8],
        ][i],
      );
      rig.root.rotation.y = [0.6, 0.28, 0.85, 0.85][i];
      rig.root.scale.multiplyScalar(1.23);
      rig.root.visible = this.mode !== "game";
      this.scene.add(rig.root);
      this.menuActors.push(rig);
    }
  }
  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    for (const a of this.menuActors) a.root.visible = mode !== "game";
    if (mode !== "game") {
      if (this.safeZone) this.safeZone.visible = false;
      for (const item of this.views.values()) {
        this.scene.remove(item.root);
        item.rig?.dispose();
        item.circle?.geometry.dispose();
        item.circle?.material.dispose();
      }
      this.views.clear();
      this.syncBeams([]);
      this.labelContext.clearRect(0, 0, this.labels.width, this.labels.height);
      this.state = null;
    }
  }
  async add(u, heroIds) {
    const loot = !!u.loot,
      hero = heroIds.has(u.id);
    const cat = loot ? "items" : hero ? "heroes" : u.boss ? "bosses" : "creeps";
    const holder = new T.Group();
    this.scene.add(holder);
    holder.position.set(u.x / SCALE, 0, -u.y / SCALE);
    if (u.form && !this.catalog.models[cat]?.[u.t]?.external) {
      const prop = form(u.form);
      prop.scale.setScalar(u.size || 1);
      prop.rotation.y =
        ((["charge", "chargeWarning"].includes(u.form) ? 1 : -1) *
          (u.f || 0) *
          Math.PI) /
        180;
      holder.add(prop);
      this.views.set(u.id, {
        root: holder,
        x: holder.position.x,
        z: holder.position.z,
        u,
      });
      return;
    }
    const fallback = form(
      loot ? "relic" : this.catalog.models[cat]?.[u.t]?.prefab || "champion",
    );
    holder.add(fallback);
    const v0 = { root: holder, x: holder.position.x, z: holder.position.z, u };
    this.views.set(u.id, v0);
    const detail =
      hero ||
      u.boss ||
      this.catalog.models[cat]?.[u.t]?.external ||
      [...this.views.values()].filter((view) => !view.u.form && !view.u.loot)
        .length <= 24;
    const rig = await this.avatar(u.t, cat, detail, u.p);
    if (!this.views.has(u.id) || this.views.get(u.id) !== v0) {
      rig.dispose();
      return;
    }
    holder.remove(fallback);
    holder.add(rig.root);
    v0.rig = rig;
    const size = loot ? 1 : hero ? 1.1 : u.boss ? 1.35 : 0.8;
    rig.root.scale.multiplyScalar(
      size * Math.max(0.35, Math.min(2.4, u.size || 1)),
    );
    if (!loot) {
      const circle = new T.Mesh(
        new T.RingGeometry(hero ? 0.55 : 0.35, hero ? 0.6 : 0.39, 30),
        new T.MeshBasicMaterial({
          color: hero ? colors[u.p % 6] : u.boss ? "#ff8b67" : "#ad5757",
          side: T.DoubleSide,
          transparent: true,
          opacity: hero ? 0.85 : 0.5,
          depthWrite: false,
        }),
      );
      circle.rotation.x = -Math.PI / 2;
      circle.position.y = 0.045;
      holder.add(circle);
      v0.circle = circle;
    }
  }
  update(state, index) {
    this.state = state;
    this.index = index;
    this.setMode("game");
    const heroes = new Set(state.players.map((p) => p.uid));
    const entities = [
        ...state.units,
        ...(state.props || []),
        ...(state.portals || []).map((p, i) => ({
          ...p,
          id: -i - 1,
          form: p.closed ? "rock" : "portal",
          size: 1.55,
        })),
        ...state.loot.map((x) => ({ ...x, loot: true })),
      ],
      seen = new Set();
    for (const u of entities) {
      seen.add(u.id);
      let view = this.views.get(u.id);
      if (!view) {
        this.add(u, heroes);
        view = this.views.get(u.id);
      }
      view.x = u.x / SCALE;
      view.z = -u.y / SCALE;
      view.u = u;
      if (u.belly && view.rig && !view.belly) {
        view.belly = view.rig.root.getObjectByName("Belly") ||
          piece(view.rig.root, "orb", "#95475e", 0, 0.92, 0.28, 0.48, 0.43, 0.31);
        view.bellyBase = view.belly.scale.clone();
      }
      if (view.belly) view.belly.scale.copy(view.bellyBase).multiplyScalar(u.belly || 1);
      if (u.friendAura && !view.friendAura) {
        view.friendAura = new T.Mesh(new T.RingGeometry(700 / SCALE - 0.08, 700 / SCALE, 64),
          new T.MeshBasicMaterial({ color: "#63516f", transparent: true, opacity: 0.32, depthWrite: false }));
        view.friendAura.rotation.x = -Math.PI / 2;
        view.friendAura.position.y = 0.06;
        view.root.add(view.friendAura);
      }
      if (view.friendAura) view.friendAura.visible = !!u.friendAura && !u.dead;
      if (view.circle && u.t === "H00M") view.circle.material.color.set(u.motherGuard ? "#ffd970" : colors[u.p % 6]);
      if (u.spinning && !view.whirlwind) {
        view.whirlwind = form("whirlwind");
        view.root.add(view.whirlwind);
      }
      if (view.whirlwind) view.whirlwind.visible = !!u.spinning;
      if (u.locked && !view.iceMarker) {
        view.iceMarker = piece(
          view.root,
          "cyl",
          "#64ffff",
          0,
          0.06,
          0,
          1.65,
          0.09,
          1.65,
        );
      }
      if (view.iceMarker) view.iceMarker.visible = !!u.locked;
      view.rig?.play(
        u.dead
          ? "death"
          : u.a === "walk"
            ? "walk"
            : u.a === "attack"
              ? "attack"
              : u.a === "cast"
                ? "cast"
                : "idle",
        view.seq !== undefined &&
          u.seq !== view.seq &&
          ["attack", "cast"].includes(u.a),
      );
      view.seq = u.seq;
    }
    for (const [id, view] of this.views)
      if (!seen.has(id)) {
        this.scene.remove(view.root);
        view.rig?.dispose();
        view.friendAura?.geometry.dispose();
        view.friendAura?.material.dispose();
        view.circle?.geometry.dispose();
        view.circle?.material.dispose();
        this.views.delete(id);
      }
    this.syncBeams(state.erebRay ? state.beams.concat(state.erebRay) : state.beams || []);
    const zone = state.safeZone;
    if (zone && !this.safeZone) {
      this.safeZone = new T.Mesh(
        new T.PlaneGeometry(1, 1),
        new T.MeshBasicMaterial({
          color: 0x50c985,
          transparent: true,
          opacity: 0.27,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      this.safeZone.rotation.x = -Math.PI / 2;
      this.scene.add(this.safeZone);
    }
    if (this.safeZone) {
      this.safeZone.visible = !!zone;
      if (zone) {
        this.safeZone.position.set(
          (zone.x1 + zone.x2) / (2 * SCALE),
          0.12,
          -(zone.y1 + zone.y2) / (2 * SCALE),
        );
        this.safeZone.scale.set(
          (zone.x2 - zone.x1) / SCALE,
          (zone.y2 - zone.y1) / SCALE,
          1,
        );
      }
    }
    for (const fx of state.fx.slice(-24)) {
      if (fx.kind === "bolt") {
        const tgt = state.units.find((u) => u.id === fx.target);
        if (tgt) this.effect("bolt", fx.x, fx.y, fx.color, tgt, fx.tint);
      } else if (fx.kind === "spell" || fx.kind === "death")
        this.effect(fx.kind, fx.x, fx.y, fx.color, undefined, fx.tint);
    }
  }
  syncBeams(beams) {
    const visible = new Set();
    for (const l of beams) {
      visible.add(l.id);
      let mesh = this.beams.get(l.id);
      if (!mesh) {
        mesh = new T.Mesh(
          new T.CylinderGeometry(0.065, 0.065, 1, 6),
          new T.MeshBasicMaterial({ transparent: true, depthWrite: false }),
        );
        this.beams.set(l.id, mesh);
        this.scene.add(mesh);
      }
      const a = v(l.x / SCALE, (l.z || 0) / SCALE + 0.15, -l.y / SCALE),
        b = v(l.tx / SCALE, (l.tz || 0) / SCALE + 0.15, -l.ty / SCALE);
      const delta = b.clone().sub(a);
      mesh.position.copy(a).lerp(b, 0.5);
      mesh.scale.y = delta.length();
      if (mesh.scale.y > 0.001)
        mesh.quaternion.setFromUnitVectors(v(0, 1, 0), delta.normalize());
      mesh.material.color.setRGB(...l.color);
      mesh.material.opacity = Math.min(1, l.alpha);
    }
    for (const [id, mesh] of this.beams)
      if (!visible.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.beams.delete(id);
      }
  }
  effect(kind, x, y, color, target, tint) {
    if (this.effects.length > 65) return;
    let mesh;
    const col = tint || (
      kind === "click"
        ? "#9aeac4"
        : kind === "bolt"
          ? "#ffe3a2"
          : color === "heal"
            ? "#8aefae"
            : kind === "death"
              ? "#d78b6a"
              : color === "motherHeal" ? "#70e291" : color === "ponoAura" ? "#9bc53d" : "#82cae1");
    if (kind === "bolt") {
      mesh = new T.Mesh(geometry("orb"), mat(col));
      mesh.scale.setScalar(0.17);
    } else {
      mesh = new T.Mesh(
        new T.RingGeometry(0.87, 1, 32),
        new T.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          side: T.DoubleSide,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
    }
    mesh.position.set(x / SCALE, kind === "bolt" ? 0.9 : 0.11, -y / SCALE);
    this.scene.add(mesh);
    this.effects.push({
      mesh,
      kind,
      age: 0,
      len: kind === "bolt" ? 0.25 : 0.55,
      from: mesh.position.clone(),
      to: target ? v(target.x / SCALE, 0.8, -target.y / SCALE) : null,
    });
  }
  projectUnit(u) {
    const view = this.views.get(u.id);
    if (!view) return null;
    const point = view.root.position.clone().project(this.camera);
    if (point.z > 1 || point.z < -1) return null;
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + (point.x + 1) * rect.width / 2,
      y: rect.top + (1 - point.y) * rect.height / 2,
    };
  }
  aim(cx, cy) {
    const b = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new T.Vector2(
        ((cx - b.left) / b.width) * 2 - 1,
        (-(cy - b.top) / b.height) * 2 + 1,
      ),
      this.camera,
    );
    const point = v(0, 0, 0);
    this.ray.ray.intersectPlane(this.plane, point);
    let nearest = 0,
      min = 1.25;
    for (const [id, a] of this.views) {
      if (a.u?.dead) continue;
      const pos = a.root.position,
        flat = Math.hypot(point.x - pos.x, point.z - pos.z);
      const mid = pos.clone();
      mid.y += a.u?.loot ? 0.4 : 0.85;
      const screen = this.ray.ray.distanceToPoint(mid);
      if (Math.min(screen * 1.35, flat) < min) {
        nearest = id;
        min = Math.min(screen * 1.35, flat);
      }
    }
    return { x: point.x * SCALE, y: -point.z * SCALE, target: nearest };
  }
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.09, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    const menu = this.mode !== "game";
    if (menu) {
      const s = Math.sin(this.time * 0.09) * 0.75;
      this.camera.fov = 38;
      this.camera.position.set(7.5 + s, 4.1, -3.6);
      this.camera.lookAt(-2.75, 0.95, -11.8);
      for (const a of this.menuActors) a.tick(dt);
    } else {
      const me = this.state?.players[this.index],
        actor = this.views.get(this.followId || me?.uid);
      if (actor) {
        this.focus.lerp(v(actor.x, 0, actor.z), 1 - Math.exp(-dt * 7));
      }
      this.camera.fov = 42;
      const z = this.zoom;
      this.camera.position.copy(this.focus).add(v(0, z * 0.92, z * 0.79));
      this.camera.lookAt(this.focus);
      for (const a of this.views.values()) {
        a.root.position.lerp(
          v(a.x, (a.u.z || 0) / SCALE, a.z),
          1 - Math.exp(-dt * 16),
        );
        if (a.circle && a.u.p === this.index) {
          a.circle.material.color.set(a.u.motherGuard ? "#ffd970" : this.selected?.has(a.u.id) ? "#9de2b5" : colors[this.index % 6]);
          a.circle.material.opacity = this.selected?.has(a.u.id) ? 1 : 0.5;
        }
        if (a.rig) {
          a.rig.tick(dt);
          if (a.u.loot) a.rig.root.rotation.y = this.time * 0.8;
          else
            a.rig.root.rotation.y =
              ((a.u.f || 0) * Math.PI) / 180 + Math.PI / 2;
        }
      }
    }
    this.camera.updateProjectionMatrix();
    for (const f of this.flames)
      f.a.material.opacity = 0.65 + 0.23 * Math.sin(this.time * 5 + f.n);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const a = this.effects[i];
      a.age += dt;
      const t = a.age / a.len;
      if (t >= 1) {
        this.scene.remove(a.mesh);
        if (a.kind !== "bolt") {
          a.mesh.geometry.dispose();
          a.mesh.material.dispose();
        }
        this.effects.splice(i, 1);
      } else if (a.to) a.mesh.position.lerpVectors(a.from, a.to, t);
      else {
        a.mesh.scale.setScalar(0.3 + t * 1.7);
        a.mesh.material.opacity = 1 - t;
      }
    }
    if (!menu && this.state && Math.floor(this.time * 14) !== this.labelFrame) {
      this.labelFrame = Math.floor(this.time * 14);
      const w = this.canvas.clientWidth,
        h = this.canvas.clientHeight;
      const ctx = this.labelContext;
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = "center";
      for (const a of this.views.values()) {
        const u = a.u;
        if (u.loot || u.dead || !u.m) continue;
        const hovered = this.hoveredId === u.id;
        const mine = this.state.players.find((p) => p.uid === u.id);
        if (!this.showAllBars && !hovered && !mine && !u.boss && !u.mark && u.h >= u.m && !this.selected?.has(u.id)) continue;
        const pos = this.labelPoint.copy(a.root.position);
        pos.y += u.boss ? 2.7 : u.p < 8 ? 2.4 : 1.55;
        pos.project(this.camera);
        if (Math.abs(pos.x) > 1 || Math.abs(pos.y) > 0.94 || pos.z > 1)
          continue;
        const col = mine ? colors[u.p % 6] : u.boss ? "#eda66e" : "#d8766d";
        const x = Math.round((pos.x * 0.5 + 0.5) * w);
        const y = Math.round((-pos.y * 0.5 + 0.5) * h);
        const width = mine ? 48 : 28, height = mine ? 5 : 4;
        const left = x - width / 2;
        ctx.fillStyle = "#1b251d";
        ctx.fillRect(left, y - height, width, height);
        ctx.fillStyle = "#251f1d";
        ctx.fillRect(left + 1, y - height + 1, width - 2, height - 2);
        ctx.fillStyle = col;
        ctx.fillRect(left + 1, y - height + 1, (width - 2) * Math.max(0, Math.min(1, u.h / u.m)), height - 2);
        if (u.mark) {
          ctx.font = "600 15px Inter, sans-serif";
          ctx.fillStyle = "#ceee9b";
          ctx.fillText("☎ " + u.mark, x, y - height - 2);
        }
        const name = hovered && (mine?.name || u.control?.name);
        if (name) {
          ctx.font = "600 10px Inter, sans-serif";
          ctx.fillStyle = "#fff";
          ctx.strokeStyle = "#17201b";
          ctx.lineWidth = 2;
          const baseline = y - height - (u.mark ? 18 : 2);
          ctx.strokeText(name, x, baseline);
          ctx.fillText(name, x, baseline);
        }
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
class Arena2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.zoom = 19;
    this.mode = "menu";
    this.state = null;
    this.cx = 0;
    this.cy = 1000;
    this.paint();
  }
  setMode(m) {
    this.mode = m;
  }
  update(s, i) {
    this.state = s;
    this.index = i;
    this.mode = "game";
  }
  effect() {}
  projectUnit(u) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2 + (u.x - this.cx) * this.scale,
      y: rect.top + rect.height / 2 - (u.y - this.cy) * this.scale,
    };
  }
  aim(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    const a = {
      x: this.cx + (x - rect.left - rect.width / 2) / this.scale,
      y: this.cy - (y - rect.top - rect.height / 2) / this.scale,
    };
    let best = 85;
    for (const u of [
      ...this.state.units,
      ...this.state.loot,
      ...(this.state.props || []),
    ]) {
      const d = Math.hypot(u.x - a.x, u.y - a.y);
      if (d < best) {
        best = d;
        a.target = u.id;
      }
    }
    return a;
  }
  paint() {
    requestAnimationFrame(() => this.paint());
    const c = this.canvas,
      a = this.ctx;
    if (!a) return;
    c.width = c.clientWidth;
    c.height = c.clientHeight;
    this.scale = c.height / (this.zoom * 100);
    a.fillStyle = "#263c3a";
    a.fillRect(0, 0, c.width, c.height);
    const s = this.state;
    if (!s || this.mode !== "game") return;
    const me = s.units.find(
      (u) => u.id === (this.followId || s.players[this.index]?.uid),
    );
    if (me) {
      this.cx = me.x;
      this.cy = me.y;
    }
    a.strokeStyle = "#41504c";
    for (let i = -1; i < 30; i++) {
      const x = i * 75 - ((this.cx * this.scale) % 75),
        y = i * 75 + ((this.cy * this.scale) % 75);
      a.beginPath();
      a.moveTo(x, 0);
      a.lineTo(x, c.height);
      a.moveTo(0, y);
      a.lineTo(c.width, y);
      a.stroke();
    }
    if (s.safeZone) {
      const z = s.safeZone;
      a.fillStyle = "rgba(65,195,126,0.28)";
      a.fillRect(
        c.width / 2 + (z.x1 - this.cx) * this.scale,
        c.height / 2 - (z.y2 - this.cy) * this.scale,
        (z.x2 - z.x1) * this.scale,
        (z.y2 - z.y1) * this.scale,
      );
    }
    for (const l of s.erebRay ? s.beams.concat(s.erebRay) : s.beams || []) {
      a.strokeStyle =
        "rgba(" +
        l.color.map((k) => Math.round(255 * k)).join(",") +
        "," +
        l.alpha +
        ")";
      a.lineWidth = 3;
      a.beginPath();
      a.moveTo(
        c.width / 2 + (l.x - this.cx) * this.scale,
        c.height / 2 - (l.y - this.cy) * this.scale,
      );
      a.lineTo(
        c.width / 2 + (l.tx - this.cx) * this.scale,
        c.height / 2 - (l.ty - this.cy) * this.scale,
      );
      a.stroke();
      a.lineWidth = 1;
    }
    for (const u of [
      ...s.units,
      ...s.loot,
      ...(s.props || []),
      ...(s.portals || []),
    ]) {
      const x = c.width / 2 + (u.x - this.cx) * this.scale,
        y = c.height / 2 - (u.y - this.cy) * this.scale;
      if (u.spinning || u.form === "echo" || u.form === "whirlwind") {
        a.strokeStyle = "#f18c61";
        a.beginPath();
        a.arc(x, y, (u.form === "echo" ? 170 : 300) * this.scale, 0, TAU);
        a.stroke();
      }
      if (u.form === "charge" || u.form === "chargeWarning") {
        const angle = (u.f * Math.PI) / 180;
        const extent = 160 * this.scale;
        a.strokeStyle = "#ffa259";
        a.beginPath();
        a.moveTo(x, y);
        a.lineTo(x + Math.cos(angle) * extent, y - Math.sin(angle) * extent);
        a.stroke();
      }
      a.fillStyle =
        u.form === "ice"
          ? u.locked
            ? "#64ffff"
            : "#b5d7e3"
          : u.dead
            ? "#666"
            : u.p === undefined
              ? "#e7c576"
              : u.p < 8
                ? colors[u.p % 6]
                : "#b36a66";
      a.beginPath();
      a.arc(x, y, u.boss ? 18 : u.p < 8 ? 12 : 8, 0, TAU);
      a.fill();
      if (this.selected?.has(u.id)) {
        a.strokeStyle = "#9de2b5";
        a.lineWidth = 2;
        a.stroke();
        a.lineWidth = 1;
      }
      const player = s.players.find((p) => p.uid === u.id);
      if (!u.dead && u.m && (this.showAllBars || this.hoveredId === u.id || player || u.boss || u.mark || u.h < u.m || this.selected?.has(u.id))) {
        a.fillStyle = "#101818";
        a.fillRect(x - 12, y - 17, 24, 3);
        a.fillStyle = "#7ed6a4";
        a.fillRect(x - 12, y - 17, (24 * u.h) / u.m, 3);
        const name = player?.name || u.control?.name;
        if (u.mark || (name && this.hoveredId === u.id)) {
          a.fillStyle = "#f4efd9";
          a.font = "11px Inter, sans-serif";
          a.textAlign = "center";
          a.fillText(u.mark ? "☎ " + u.mark : name, x, y - 22);
        }
      }
    }
  }
}
export function createScene(canvas, catalog) {
  try {
    return new Arena3D(canvas, catalog);
  } catch (err) {
    console.warn("2D renderer", err);
    const alt = canvas.cloneNode();
    canvas.replaceWith(alt);
    return new Arena2D(alt);
  }
}
