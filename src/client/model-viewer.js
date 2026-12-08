import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { animationNames, modelClip } from "./model-clips.js";

const $ = (id) => document.getElementById(id);
const renderer = new T.WebGLRenderer({ canvas: $("preview"), antialias: true });
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(36, 1, 0.01, 150);
scene.background = new T.Color("#24362f");
scene.add(new T.HemisphereLight("#d9ebda", "#544738", 2.4));
const keyLight = new T.DirectionalLight("#ffdbab", 2.1);
keyLight.position.set(3, 5, 4);
scene.add(keyLight, new T.GridHelper(12, 24, "#967c61", "#404e44"));
const stage = new T.Group();
scene.add(stage);
const catalog = await fetch("/api/catalog").then((response) => response.json());
const entries = Object.entries(catalog.models).flatMap(([group, values]) =>
  Object.entries(values).filter(([, config]) => config.file).map(([id, config]) => ({ group, id, config })),
);
entries.sort((a, b) => Number(!!b.config.external) - Number(!!a.config.external));
$("entry").replaceChildren(...entries.map(({ id, group, config }, i) =>
  new Option(`${id} · ${group}${config.external ? " · мод" : ""}`, i),
));
$("action").replaceChildren(...Object.keys(animationNames).map((id) => new Option(id, id)));
const loader = new GLTFLoader();
let mixer;
let source;
let request = 0;
let fit = 1;
function play() {
  if (!mixer) return;
  mixer.stopAllAction();
  const entry = entries[Number($("entry").value)];
  const clip = modelClip(source.animations, $("action").value, entry.config.animations);
  if (clip) mixer.clipAction(clip).reset().play();
}
function transform() {
  const scale = Math.max(0.01, Math.min(16, Number($("scale").value) || 1));
  stage.scale.setScalar(fit * scale);
  stage.rotation.y = T.MathUtils.degToRad(Number($("yaw").value) || 0);
}
function restore() {
  const { config } = entries[Number($("entry").value)];
  $("scale").value = config.scale || 1;
  $("yaw").value = config.yaw || 0;
  transform();
}
async function load() {
  const revision = ++request;
  const { id, config } = entries[Number($("entry").value)];
  const prefix = config.external ? "/mods/" : "/assets/models/";
  $("status").textContent = `Загрузка ${config.file}…`;
  try {
    const next = await loader.loadAsync(prefix + config.file.split("/").map(encodeURIComponent).join("/"));
    if (revision !== request) return;
    mixer?.stopAllAction();
    if (source) {
      mixer?.uncacheRoot(source.scene);
      source.scene.traverse((node) => {
        node.geometry?.dispose();
        if (node.isSkinnedMesh) node.skeleton.dispose();
        for (const material of [].concat(node.material || [])) {
          for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
          material.dispose();
        }
      });
    }
    source = next;
    stage.clear();
    const box = new T.Box3().setFromObject(source.scene);
    const center = box.getCenter(new T.Vector3());
    source.scene.position.sub(new T.Vector3(center.x, box.min.y, center.z));
    fit = 2.2 / Math.max(0.01, box.max.y - box.min.y);
    stage.add(source.scene);
    mixer = new T.AnimationMixer(source.scene);
    restore();
    $("tracks").replaceChildren(...Object.keys(animationNames).flatMap((action) => {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = action;
      dd.textContent = modelClip(source.animations, action, config.animations)?.name || "Дорожка не найдена";
      return [dt, dd];
    }));
    $("clips").replaceChildren(...source.animations.map((clip) => {
      const li = document.createElement("li");
      li.textContent = clip.name;
      return li;
    }));
    $("status").textContent = `${id} · ${config.file}`;
    play();
  } catch (error) {
    if (revision === request) $("status").textContent = `Ошибка загрузки ${config.file}. ${error.message}`;
  }
}
$("entry").onchange = load;
$("action").onchange = play;
$("scale").oninput = transform;
$("yaw").oninput = transform;
$("restore").onclick = restore;
camera.position.set(2.9, 2.5, 4.6);
camera.lookAt(0, 1.05, 0);
new ResizeObserver(() => {
  const { clientWidth, clientHeight } = $("preview");
  renderer.setSize(clientWidth, clientHeight, false);
  camera.aspect = clientWidth / Math.max(1, clientHeight);
  camera.updateProjectionMatrix();
}).observe($("preview"));
let previous = performance.now();
renderer.setAnimationLoop((now) => {
  mixer?.update(Math.min(0.1, (now - previous) / 1000));
  previous = now;
  renderer.render(scene, camera);
});
await load();
