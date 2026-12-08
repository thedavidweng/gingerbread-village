import * as THREE from 'three';
import { createCameraDirector } from './interaction/cameraDirector';
import { createLandmarkRaycaster } from './interaction/raycaster';
import { createSoundscape } from './interaction/soundscape';
import { createHud } from './ui/hud';
import { createLightingMoods } from './scene/lightingMoods';
import { createPatisserieMaterials } from './materials/patisserieMaterials';
import { createDioramaBase } from './scene/dioramaBase';
import { createClocktowerBakery } from './scene/clocktowerBakery';
import { createCottages } from './scene/cottages';
import { createCandyProps } from './scene/candyProps';
import { createSkatingPond } from './scene/skatingPond';
import { createCinnamonExpress } from './scene/cinnamonExpress';
import { createSnowSystem } from './scene/snowSystem';
import { createVillageState, LANDMARK_IDS, MOOD_IDS, type LandmarkId } from './state/villageState';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const state = createVillageState();
const sound = createSoundscape();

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
const director = createCameraDirector(camera, renderer.domElement, () => {
  if (state.getState().tourActive) state.toggleTour();
});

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

const reactionCounts = { bakery: 0, train: 0, pond: 0, square: 0 };
function focusLandmark(id: LandmarkId) {
  if (!LANDMARK_IDS.includes(id)) return;
  if (state.getState().tourActive) state.toggleTour();
  state.focusLandmark(id);
  director.focus(id);
  if (id !== 'overview') {
    ({ bakery, train, pond, square: cottages })[id].react();
    reactionCounts[id]++;
    sound.playLandmark(id);
  }
}
const actions = {
  setMood: state.setMood,
  focusLandmark,
  triggerBlizzard: state.triggerBlizzard,
  toggleTour: state.toggleTour,
  togglePhotoMode: state.togglePhotoMode,
  toggleAudio: state.toggleAudio,
};
const hud = createHud(app, actions);
const picking = createLandmarkRaycaster(camera, renderer.domElement, [
  { id: 'bakery', object: bakery.group },
  ...train.group.children.filter(object => object.name === 'GingerbreadPeppermintLocomotive' || object.name.startsWith('CandyCarriage')).map(object => ({ id: 'train' as const, object })),
  { id: 'pond', object: pond.group },
  { id: 'square', object: cottages.group },
], focusLandmark);
let previous = state.getState();
hud.update(previous);
const unsubscribe = state.subscribe((snapshot) => {
  if (snapshot.mood !== previous.mood) lighting.setMood(snapshot.mood);
  if (snapshot.tourActive !== previous.tourActive) director.setTour(snapshot.tourActive);
  if (snapshot.audioEnabled !== previous.audioEnabled) {
    void sound.setEnabled(snapshot.audioEnabled).catch(() => {
      if (state.getState().audioEnabled) state.toggleAudio();
    });
  }
  if (snapshot.photoMode && !previous.photoMode && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  if (snapshot.mood !== previous.mood || snapshot.activeLandmark !== previous.activeLandmark || snapshot.tourActive !== previous.tourActive || snapshot.audioEnabled !== previous.audioEnabled || snapshot.photoMode !== previous.photoMode) hud.update(snapshot);
  previous = snapshot;
});
function onKeyDown(event: KeyboardEvent) {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  if (event.target instanceof Element && event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
  const id = MOOD_IDS[Number(event.key) - 1];
  if (id) state.setMood(id);
  switch (event.key.toLowerCase()) {
    case ' ':
      if (event.target instanceof Element && event.target.closest('button, summary')) return;
      event.preventDefault();
      state.triggerBlizzard();
      break;
    case 't': state.toggleTour(); break;
    case 'h': state.togglePhotoMode(); break;
    case 'm': state.toggleAudio(); break;
    case 'r': focusLandmark('overview'); break;
  }
}
window.addEventListener('keydown', onKeyDown);
let frameCount = 0;
const gl = renderer.getContext();
const debug = gl.getExtension('WEBGL_debug_renderer_info');
const webglRenderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string : gl.getParameter(gl.RENDERER) as string;
const api = {
  getState: state.getState,
  ...actions,
  getTelemetry: () => ({ frameCount, webglRenderer, webglVersion: gl.getParameter(gl.VERSION) as string, reactionCounts: { ...reactionCounts }, ...director.getTelemetry(), ...picking.getTelemetry(), ...snow.getTelemetry(), ...sound.getTelemetry(), ...bakery.getTelemetry(), ...train.getTelemetry(), ...pond.getTelemetry(), ...lighting.getTelemetry() }),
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
  picking.update();
  sound.update(dt);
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
    unsubscribe();
    hud.dispose();
    picking.dispose();
    sound.dispose();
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
