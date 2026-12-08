import * as THREE from 'three';
import { createCameraDirector } from './interaction/cameraDirector';
import { createLightingMoods } from './scene/lightingMoods';
import { createPatisserieMaterials } from './materials/patisserieMaterials';
import { createDioramaBase } from './scene/dioramaBase';
import { createClocktowerBakery } from './scene/clocktowerBakery';
import { createCottages } from './scene/cottages';
import { createCandyProps } from './scene/candyProps';
import { createSkatingPond } from './scene/skatingPond';
import { createCinnamonExpress } from './scene/cinnamonExpress';
import { createSnowSystem } from './scene/snowSystem';
import { createVillageState, MOOD_IDS } from './state/villageState';
import { MOOD_PRESETS } from './state/moodPresets';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `<header><p>A LITTLE WORLD, BAKED BY HAND</p><h1>Biscuit Hollow</h1></header>
  <nav class="moods" aria-label="Lighting mood">${MOOD_IDS.map((id, i) => `<button type="button" data-mood="${id}" aria-pressed="${i === 0}" title="Shortcut ${i + 1}">${MOOD_PRESETS[id].name}</button>`).join('')}</nav>
  <p class="caption">Drag to wander · Scroll to explore <span>1–4 · Change the light</span></p>`;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.domElement.setAttribute('aria-label', 'Interactive snow-covered Biscuit Hollow diorama');
app.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 200);
const director = createCameraDirector(camera, renderer.domElement);

const materials = createPatisserieMaterials();
const base = createDioramaBase(materials);
scene.add(base.group);
const bakery = createClocktowerBakery(materials);
const cottages = createCottages(materials);
const candyProps = createCandyProps(materials);
const pond = createSkatingPond(materials);
const train = createCinnamonExpress(materials);
const snow = createSnowSystem();
scene.add(bakery.group, cottages.group, candyProps.group, pond.group, train.group, snow.group);
const lighting = createLightingMoods(scene, camera, renderer);
// An explicit map keeps icing's gloss independent of the conservative snow lighting.
materials.icing.envMap = scene.environment;
scene.traverse((object) => {
  if (object instanceof THREE.Light || object.name === 'MoodSkyDome') pond.reflect(object);
});

const state = createVillageState();
const buttons = [...app.querySelectorAll<HTMLButtonElement>('[data-mood]')];
const unsubscribe = state.subscribe((snapshot) => {
  lighting.setMood(snapshot.mood);
  buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mood === snapshot.mood)));
});
function onMoodClick(event: Event) {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-mood]');
  const id = MOOD_IDS.find((id) => id === button?.dataset.mood);
  if (id) state.setMood(id);
}
function onKeyDown(event: KeyboardEvent) {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  if (event.target instanceof Element && event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
  const id = MOOD_IDS[Number(event.key) - 1];
  if (id) state.setMood(id);
}
app.addEventListener('click', onMoodClick);
window.addEventListener('keydown', onKeyDown);
let frameCount = 0;
const gl = renderer.getContext();
const debug = gl.getExtension('WEBGL_debug_renderer_info');
const webglRenderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string : gl.getParameter(gl.RENDERER) as string;
const api = {
  getState: state.getState,
  setMood: state.setMood,
  focusLandmark: state.focusLandmark,
  triggerBlizzard: state.triggerBlizzard,
  toggleTour: state.toggleTour,
  togglePhotoMode: state.togglePhotoMode,
  toggleAudio: state.toggleAudio,
  getTelemetry: () => ({ frameCount, webglRenderer, webglVersion: gl.getParameter(gl.VERSION) as string, ...bakery.getTelemetry(), ...train.getTelemetry(), ...pond.getTelemetry(), ...lighting.getTelemetry() }),
};
declare global {
  interface Window { __BISCUIT_HOLLOW__: typeof api }
}
Object.assign(window, { __BISCUIT_HOLLOW__: api });

let lastTime = performance.now();
let elapsed = 0;
renderer.setAnimationLoop((time) => {
  const dt = Math.min((time - lastTime) / 1000, 0.1);
  elapsed += dt;
  state.update(dt);
  lastTime = time;
  director.update(dt);
  bakery.update(dt, elapsed);
  cottages.update(dt, elapsed);
  candyProps.update(dt, elapsed);
  pond.update(dt, elapsed);
  train.update(dt, elapsed);
  snow.update(dt, elapsed, state.getState().blizzardEnergy);
  lighting.update(dt, elapsed);
  lighting.render();
  frameCount++;
});

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  director.resize(window.innerWidth, window.innerHeight);
  lighting.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    renderer.setAnimationLoop(null);
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKeyDown);
    app.removeEventListener('click', onMoodClick);
    unsubscribe();
    director.dispose();
    base.dispose();
    bakery.dispose();
    cottages.dispose();
    candyProps.dispose();
    pond.dispose();
    train.dispose();
    snow.dispose();
    materials.dispose();
    lighting.dispose();
    renderer.dispose();
    app.replaceChildren();
    Reflect.deleteProperty(window, '__BISCUIT_HOLLOW__');
  });
}
