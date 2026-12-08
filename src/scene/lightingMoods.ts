import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MOOD_PRESETS, interpolateMood } from '../state/moodPresets';
import type { MoodPreset } from '../state/moodPresets';
import type { MoodId } from '../state/villageState';

type LightingTelemetry = {
  transitionProgress: number;
  auroraTime: number;
  auroraOpacity: number;
  bloomStrength: number;
  exposure: number;
  envIntensity: number;
};

type LightingMoods = {
  setMood(id: MoodId): void;
  update(dt: number, elapsed: number): void;
  resize(width: number, height: number): void;
  render(): void;
  dispose(): void;
  getTelemetry(): LightingTelemetry;
};

const TRANSITION_SECONDS = 1.6;

function cloneMood(mood: MoodPreset): MoodPreset {
  return {
    ...mood,
    skyTop: [mood.skyTop[0], mood.skyTop[1], mood.skyTop[2]],
    skyBottom: [mood.skyBottom[0], mood.skyBottom[1], mood.skyBottom[2]],
    keyColor: [mood.keyColor[0], mood.keyColor[1], mood.keyColor[2]],
    rimColor: [mood.rimColor[0], mood.rimColor[1], mood.rimColor[2]],
  };
}

function setLinearColor(color: THREE.Color, rgb: readonly [number, number, number]) {
  color.setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace);
}

function smooth01(value: number): number {
  return value * value * (3 - 2 * value);
}

function createAuroraGeometry(phase: number): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(95, 18, 180, 28);
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const u = x / 95 + 0.5;
    const v = y / 18 + 0.5;
    const lowerWeight = Math.pow(1 - v, 2.4);
    const lowerWave =
      (0.5 + 0.5 * Math.sin(x * 0.075 + phase)) * 2.2 +
      (0.5 + 0.5 * Math.sin(x * 0.17 - phase * 1.6)) * 1.5 +
      (0.5 + 0.5 * Math.sin(x * 0.29 + phase * 0.7)) * 0.8;
    const curvedX = Math.sin((v - 0.5) * Math.PI + phase) * 1.25 * (0.35 + 0.65 * Math.sin(u * Math.PI));
    const curvedZ =
      -5.2 * Math.sin(u * Math.PI) +
      Math.sin(x * 0.07 + phase) * 2.1 +
      Math.sin(v * Math.PI * 2 + phase) * 0.8;

    positions.setXYZ(i, x + curvedX, y - lowerWave * lowerWeight, curvedZ);
  }

  positions.needsUpdate = true;
  geometry.computeBoundingSphere();
  return geometry;
}

export function createLightingMoods(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  renderer: THREE.WebGLRenderer,
): LightingMoods {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const root = new THREE.Group();
  root.name = 'LightingMoods';
  scene.add(root);

  const hemisphere = new THREE.HemisphereLight(0xffffff, 0x40352c, 0.5);
  hemisphere.name = 'MoodHemisphereLight';
  root.add(hemisphere);

  const key = new THREE.DirectionalLight(0xffffff, 2);
  key.name = 'MoodKeyLight';
  key.position.set(-15, 25, 16);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -24;
  key.shadow.camera.right = 24;
  key.shadow.camera.top = 24;
  key.shadow.camera.bottom = -24;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 100;
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.04;
  key.shadow.camera.updateProjectionMatrix();
  root.add(key, key.target);

  const rim = new THREE.DirectionalLight(0xffffff, 0.8);
  rim.name = 'MoodRimLight';
  rim.position.set(15, 10, -20);
  root.add(rim);

  const skyTopColor = new THREE.Color();
  const skyBottomColor = new THREE.Color();
  const skyMaterial = new THREE.ShaderMaterial({
    name: 'MoodSkyMaterial',
    uniforms: {
      uSkyTop: { value: skyTopColor },
      uSkyBottom: { value: skyBottomColor },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;

      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyTop;
      uniform vec3 uSkyBottom;
      varying vec3 vWorldPosition;

      void main() {
        float heightMix = smoothstep(-24.0, 72.0, vWorldPosition.y);
        vec3 color = mix(uSkyBottom, uSkyTop, heightMix);
        float horizonLift = exp(-abs(vWorldPosition.y - 2.0) * 0.035) * 0.1;
        color += uSkyBottom * horizonLift;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  });
  const skyGeometry = new THREE.SphereGeometry(95, 64, 32);
  const sky = new THREE.Mesh(skyGeometry, skyMaterial);
  sky.name = 'MoodSkyDome';
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  root.add(sky);

  const auroraMaterial = new THREE.ShaderMaterial({
    name: 'AuroraCurtainMaterial',
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vFold;

      void main() {
        vUv = uv;
        vec3 p = position;
        float fold =
          sin(p.x * 0.16 + uTime * 0.45 + p.z * 0.04) +
          0.55 * sin(p.x * 0.31 - uTime * 0.28 + uv.y * 3.0);
        p.z += fold * (0.65 + 0.85 * uv.y);
        p.x += sin(uv.y * 4.0 + uTime * 0.22 + p.z * 0.03) * 0.35;
        p.y += sin(p.x * 0.09 + uTime * 0.33) * 0.25 * (1.0 - uv.y);
        vFold = fold;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vFold;

      void main() {
        float x = vUv.x;
        float y = vUv.y;
        float drift = uTime * 0.035;
        float coarse = pow(0.5 + 0.5 * sin((x + drift) * 31.0 + sin(x * 9.0 + uTime * 0.13) * 2.0), 3.0);
        float middle = pow(0.5 + 0.5 * sin((x - drift * 1.7) * 97.0 + sin(x * 23.0 - uTime * 0.21) * 2.8 + y * 1.5), 5.0);
        float fine = pow(0.5 + 0.5 * sin((x + drift * 2.3) * 173.0 + y * 10.0 + sin(x * 41.0 + uTime * 0.37) * 1.8), 8.0);
        float rays = coarse * 0.34 + middle * 0.48 + fine * 0.7;
        rays *= 0.92 + vFold * 0.06;

        float edgeFade =
          smoothstep(0.0, 0.06, x) *
          (1.0 - smoothstep(0.94, 1.0, x)) *
          smoothstep(0.0, 0.1, y) *
          (1.0 - smoothstep(0.86, 1.0, y));
        float lowerBrightness = mix(0.78, 0.42, pow(y, 0.8));
        float alpha = clamp(uOpacity * edgeFade * rays * lowerBrightness, 0.0, 0.85);

        vec3 emerald = vec3(0.02, 0.82, 0.32);
        vec3 teal = vec3(0.02, 0.6, 0.62);
        vec3 violet = vec3(0.42, 0.12, 0.85);
        vec3 magenta = vec3(0.7, 0.1, 0.62);
        vec3 color = mix(emerald, teal, smoothstep(0.2, 0.55, y));
        color = mix(color, violet, smoothstep(0.5, 0.82, y));
        color = mix(color, magenta, smoothstep(0.82, 1.0, y));
        color *= 0.7 + rays * 0.3;
        gl_FragColor = vec4(color, alpha);
      }
    `,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });

  const auroraGeometries: THREE.PlaneGeometry[] = [];
  const auroraGroup = new THREE.Group();
  auroraGroup.name = 'AuroraCurtains';
  const curtainLayouts = [
    { x: -20, y: 3.5, z: -30, phase: 0, rotation: -0.05 },
    { x: -26, y: 4.5, z: -38, phase: 1.9, rotation: -0.07 },
    { x: -32, y: 5.5, z: -46, phase: 3.8, rotation: -0.09 },
  ];
  for (const [index, layout] of curtainLayouts.entries()) {
    const geometry = createAuroraGeometry(layout.phase);
    auroraGeometries.push(geometry);
    const curtain = new THREE.Mesh(geometry, auroraMaterial);
    curtain.name = `AuroraCurtain${index + 1}`;
    curtain.position.set(layout.x, layout.y, layout.z);
    // Face the hero camera so the curtains span the sky behind the island.
    curtain.rotation.set(0, Math.atan2(25, 33), layout.rotation);
    curtain.scale.y = 0.34;
    curtain.renderOrder = 10 + index;
    auroraGroup.add(curtain);
  }
  root.add(auroraGroup);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnvironment = new RoomEnvironment();
  const environmentTarget = pmrem.fromScene(roomEnvironment, 0.04);
  roomEnvironment.dispose();
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.06;

  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(size, 0.45, 0.5, 1.05);
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  const backgroundColor = new THREE.Color();
  scene.background = backgroundColor;

  let currentMood = cloneMood(MOOD_PRESETS.twilight);
  let fromMood = cloneMood(currentMood);
  let targetMood = MOOD_PRESETS.twilight;
  let activeMood: MoodId = 'twilight';
  let transitionProgress = 1;
  let auroraTime = 0;

  const applyMood = (mood: MoodPreset) => {
    setLinearColor(skyTopColor, mood.skyTop);
    setLinearColor(skyBottomColor, mood.skyBottom);
    setLinearColor(backgroundColor, mood.skyBottom);
    setLinearColor(hemisphere.color, mood.skyTop);
    setLinearColor(hemisphere.groundColor, mood.skyBottom);
    setLinearColor(key.color, mood.keyColor);
    setLinearColor(rim.color, mood.rimColor);

    hemisphere.intensity = mood.hemisphereIntensity;
    key.intensity = mood.keyIntensity;
    rim.intensity = mood.rimIntensity;
    bloomPass.strength = mood.bloomStrength;
    bloomPass.radius = mood.bloomRadius;
    bloomPass.threshold = mood.bloomThreshold;
    renderer.toneMappingExposure = mood.exposure;
    scene.environmentIntensity = mood.envIntensity;
    auroraMaterial.uniforms.uOpacity.value = mood.auroraOpacity;
  };

  applyMood(currentMood);

  return {
    setMood(id: MoodId) {
      const nextMood = MOOD_PRESETS[id];
      if (!nextMood || id === activeMood) return;
      fromMood = cloneMood(currentMood);
      targetMood = nextMood;
      activeMood = id;
      transitionProgress = 0;
    },

    update(dt: number, elapsed: number) {
      const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
      auroraTime = Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : auroraTime + step;
      auroraMaterial.uniforms.uTime.value = auroraTime;

      if (transitionProgress < 1) {
        transitionProgress = Math.min(1, transitionProgress + step / TRANSITION_SECONDS);
        const eased = smooth01(transitionProgress);
        currentMood =
          transitionProgress === 1 ? cloneMood(targetMood) : interpolateMood(fromMood, targetMood, eased);
        applyMood(currentMood);
      }
    },

    resize(width: number, height: number) {
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      composer.setSize(width, height);
    },

    render() {
      // Keep the backdrop around the viewer even beyond the portrait fit distance.
      sky.position.copy(camera.position);
      composer.render();
    },

    dispose() {
      scene.remove(root);
      skyGeometry.dispose();
      skyMaterial.dispose();
      for (const geometry of auroraGeometries) geometry.dispose();
      auroraMaterial.dispose();
      key.shadow.dispose();
      for (const pass of composer.passes) pass.dispose();
      composer.dispose();
      if (scene.environment === environmentTarget.texture) scene.environment = null;
      if (scene.background === backgroundColor) scene.background = null;
      environmentTarget.dispose();
      pmrem.dispose();
    },

    getTelemetry() {
      return {
        transitionProgress,
        auroraTime,
        auroraOpacity: currentMood.auroraOpacity,
        bloomStrength: currentMood.bloomStrength,
        exposure: currentMood.exposure,
        envIntensity: currentMood.envIntensity,
      };
    },
  };
}
