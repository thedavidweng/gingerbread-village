import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPatisserieMaterials } from './materials/patisserieMaterials';
import { createDioramaBase } from './scene/dioramaBase';
import { createVillageState } from './state/villageState';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `<header><p>A LITTLE WORLD, BAKED BY HAND</p><h1>Biscuit Hollow</h1></header>
  <p class="caption">An alpine patisserie in the making <span>Drag to wander · Scroll to explore</span></p>`;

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
scene.background = new THREE.Color('#101a30');
const pmrem = new THREE.PMREMGenerator(renderer);
const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = environment;
scene.environmentIntensity = 0.06;
const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(25, 21, 33);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -0.5, 0);
controls.enableDamping = true;
controls.minDistance = 25;
controls.maxDistance = 80;
controls.maxPolarAngle = Math.PI * 0.47;
controls.update();

scene.add(new THREE.HemisphereLight('#cfdeff', '#625043', 0.55));
const key = new THREE.DirectionalLight('#ffd29a', 2.1);
key.position.set(-15, 25, 16);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24 });
key.shadow.bias = -0.0003;
key.shadow.normalBias = 0.04;
scene.add(key);
const rim = new THREE.DirectionalLight('#719dff', 0.9);
rim.position.set(15, 10, -20);
scene.add(rim);

const materials = createPatisserieMaterials();
const base = createDioramaBase(materials);
scene.add(base.group);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.45, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const state = createVillageState();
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
  getTelemetry: () => ({ frameCount, webglRenderer }),
};
Object.assign(window, { __BISCUIT_HOLLOW__: api });

let lastTime = performance.now();
renderer.setAnimationLoop((time) => {
  state.update(Math.min((time - lastTime) / 1000, 0.1));
  lastTime = time;
  controls.update();
  composer.render();
  frameCount++;
});

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    renderer.setAnimationLoop(null);
    window.removeEventListener('resize', resize);
    controls.dispose();
    base.dispose();
    materials.dispose();
    composer.passes.forEach((pass) => pass.dispose());
    composer.dispose();
    key.shadow.dispose();
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
    app.replaceChildren();
    Reflect.deleteProperty(window, '__BISCUIT_HOLLOW__');
  });
}
