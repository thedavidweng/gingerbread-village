import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  NormalBlending,
  Points,
  ShaderMaterial,
} from 'three';

const COUNT = 1000;
const CALM_COUNT = 220;
const HALF_EXTENT = 19;
const HEIGHT = 23;
const TAU = Math.PI * 2;

const ICING = new Color(0xfff8ee);
const GINGERBREAD = new Color(0xa65e2e);
const PEPPERMINT = new Color(0xd92638);

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function halton(index: number, base: number): number {
  let result = 0;
  let fraction = 1 / base;
  while (index > 0) {
    result += fraction * (index % base);
    index = Math.floor(index / base);
    fraction /= base;
  }
  return result;
}

function hash01(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function wrapRange(value: number, min: number, max: number): number {
  const width = max - min;
  return ((((value - min) % width) + width) % width) + min;
}

export type SnowSystem = {
  group: Group;
  update(dt: number, elapsed: number, blizzardEnergy: number): void;
  getTelemetry(): { snowEnergy: number; snowParticleCount: number };
  dispose(): void;
};

export function createSnowSystem(): SnowSystem {
  const group = new Group();
  group.name = 'SnowSystem';

  const positions = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  const seeds = new Float32Array(COUNT);
  const tints = new Float32Array(COUNT * 3);
  const fallSpeeds = new Float32Array(COUNT);
  const tint = new Color();

  for (let i = 0; i < COUNT; i++) {
    const seed = i + 1;
    positions[i * 3] = (halton(seed, 3) * 2 - 1) * HALF_EXTENT;
    positions[i * 3 + 1] = halton(seed, 2) * HEIGHT;
    positions[i * 3 + 2] = (halton(seed, 5) * 2 - 1) * HALF_EXTENT;

    const sizeSeed = hash01(seed, 1);
    const tintSeed = hash01(seed, 2);
    const speedSeed = hash01(seed, 3);
    seeds[i] = hash01(seed, 4);
    sizes[i] = 0.11 + sizeSeed * 0.11;
    fallSpeeds[i] = 0.42 + speedSeed * 0.58;

    tint.copy(ICING);
    tint.lerp(GINGERBREAD, 0.035 + hash01(seed, 5) * 0.075);
    if (tintSeed > 0.965) tint.lerp(PEPPERMINT, 0.22 + hash01(seed, 6) * 0.16);
    tints[i * 3] = tint.r;
    tints[i * 3 + 1] = tint.g;
    tints[i * 3 + 2] = tint.b;
  }

  const geometry = new BufferGeometry();
  const positionAttribute = new BufferAttribute(positions, 3);
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
  geometry.setAttribute('aSeed', new BufferAttribute(seeds, 1));
  geometry.setAttribute('aTint', new BufferAttribute(tints, 3));
  geometry.setDrawRange(0, CALM_COUNT);
  geometry.computeBoundingSphere();

  const material = new ShaderMaterial({
    name: 'PowderedSugarSnowMaterial',
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uSizeScale: { value: 900 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSizeScale;
      attribute float aSize;
      attribute float aSeed;
      attribute vec3 aTint;
      varying vec3 vTint;
      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float edgeDistance = min(19.0 - abs(position.x), 19.0 - abs(position.z));
        float edgeFade = smoothstep(0.0, 1.6, edgeDistance);
        float heightFade = smoothstep(0.0, 1.2, position.y) * (1.0 - smoothstep(21.7, 23.0, position.y));
        float shimmer = 0.92 + 0.08 * sin(uTime * 2.8 + aSeed * 41.0);
        float depth = max(1.0, -mvPosition.z);
        gl_PointSize = clamp(aSize * uSizeScale * shimmer * (1.0 + uIntensity * 0.32) / depth, 1.0, 18.0);
        vTint = aTint;
        vAlpha = edgeFade * heightFade * (0.48 + uIntensity * 0.34);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float radius = length(centered) * 2.0;
        float softEdge = smoothstep(1.0, 0.08, radius);
        float core = smoothstep(0.72, 0.0, radius);
        float alpha = softEdge * (0.5 + core * 0.5) * vAlpha;
        if (alpha < 0.01) discard;
        vec3 sugar = mix(vTint, vec3(1.0, 0.985, 0.94), core * 0.42);
        gl_FragColor = vec4(sugar, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: NormalBlending,
    toneMapped: false,
  });

  const points = new Points(geometry, material);
  points.name = 'SnowfallParticles';
  points.frustumCulled = false;
  group.add(points);

  let disposed = false;
  let snowEnergy = 0;
  let snowParticleCount = CALM_COUNT;

  function update(dt: number, elapsed: number, blizzardEnergy: number): void {
    if (disposed || !Number.isFinite(dt) || dt <= 0) return;
    const targetEnergy = clamp01(Number.isFinite(blizzardEnergy) ? blizzardEnergy : 0);
    if (targetEnergy > snowEnergy) {
      snowEnergy = Math.min(targetEnergy, snowEnergy + dt / 0.17);
    } else {
      snowEnergy = Math.max(targetEnergy, snowEnergy - dt / 3);
    }
    const energy = snowEnergy;
    snowParticleCount = Math.round(CALM_COUNT + (COUNT - CALM_COUNT) * energy);
    geometry.setDrawRange(0, snowParticleCount);
    material.uniforms.uTime.value = elapsed;
    material.uniforms.uIntensity.value = energy;

    const windX = 0.08 + energy * 1.35;
    const windZ = -0.025 + energy * 0.46;
    const turbulence = 0.1 + energy * 0.95;
    const fallBoost = 0.82 + energy * 2.75;

    for (let i = 0; i < COUNT; i++) {
      const offset = i * 3;
      let x = positions[offset];
      let y = positions[offset + 1];
      let z = positions[offset + 2];
      const seed = seeds[i];
      const phase = elapsed * (0.52 + seed * 0.72) + seed * TAU * 8;
      const radius = Math.max(2.5, Math.hypot(x, z));
      const swirl = energy * (1.0 + seed * 1.6);
      const orbitX = (-z / radius) * swirl;
      const orbitZ = (x / radius) * swirl;
      const gustX = Math.sin(phase + y * 0.19) * turbulence;
      const gustZ = Math.cos(phase * 0.83 + y * 0.17) * turbulence * 0.75;

      x += (windX + orbitX + gustX) * dt;
      z += (windZ + orbitZ + gustZ) * dt;
      y -= fallSpeeds[i] * fallBoost * dt;

      positions[offset] = wrapRange(x, -HALF_EXTENT, HALF_EXTENT);
      positions[offset + 1] = wrapRange(y, 0, HEIGHT);
      positions[offset + 2] = wrapRange(z, -HALF_EXTENT, HALF_EXTENT);
    }
    positionAttribute.needsUpdate = true;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    geometry.dispose();
    material.dispose();
  }

  return {
    group,
    update,
    getTelemetry: () => ({ snowEnergy, snowParticleCount }),
    dispose,
  };
}
