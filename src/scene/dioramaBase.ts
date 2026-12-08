import {
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { Material } from 'three';
import type { PatisserieMaterials } from '../materials/patisserieMaterials';
import {
  BAKERY_POSITION,
  COTTAGE_SLOTS,
  DIORAMA_RADIUS,
  POND_POSITION,
  POND_RADIUS,
  getTerrainHeight,
} from '../math/villageLayout';

export type DioramaBase = { group: Group; dispose(): void };

const TAU = Math.PI * 2;
const UP = new Vector3(0, 1, 0);
const SNOW_RADIUS = DIORAMA_RADIUS + 0.25;
const EDGE_SNOW_HEIGHT = 0.34;
const PATH_RING_RADIUS = 6.3;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Terrain height with the rim eased down so the snow tucks onto the plinth top. */
export function getSnowSurfaceHeight(x: number, z: number): number {
  const rim = smoothstep(DIORAMA_RADIUS - 1.6, SNOW_RADIUS, Math.hypot(x, z));
  return getTerrainHeight(x, z) * (1 - rim) + EDGE_SNOW_HEIGHT * rim;
}

function surfaceNormal(x: number, z: number): Vector3 {
  const e = 0.15;
  const dx = getSnowSurfaceHeight(x + e, z) - getSnowSurfaceHeight(x - e, z);
  const dz = getSnowSurfaceHeight(x, z + e) - getSnowSurfaceHeight(x, z - e);
  return new Vector3(-dx / (2 * e), 1, -dz / (2 * e)).normalize();
}

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTerrainGeometry(rings: number, segments: number): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const push = (x: number, z: number) => {
    positions.push(x, getSnowSurfaceHeight(x, z), z);
    uvs.push(x / 3.2, z / 3.2);
  };
  push(0, 0);
  for (let ring = 1; ring <= rings; ring++) {
    const r = (ring / rings) * SNOW_RADIUS;
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * TAU;
      push(Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  const at = (ring: number, s: number) => 1 + (ring - 1) * segments + (s % segments);
  for (let s = 0; s < segments; s++) indices.push(0, at(1, s + 1), at(1, s));
  for (let ring = 2; ring <= rings; ring++) {
    for (let s = 0; s < segments; s++) {
      const a = at(ring - 1, s);
      const b = at(ring - 1, s + 1);
      const c = at(ring, s);
      const d = at(ring, s + 1);
      indices.push(a, d, c, a, b, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function createPlinthGeometry(): LatheGeometry {
  const R = DIORAMA_RADIUS;
  const profile = [
    [0, -2.6], [R - 0.9, -2.6], [R - 0.45, -2.52], [R - 0.3, -2.3], [R + 0.35, -2.2],
    [R + 0.62, -2.02], [R + 0.7, -1.8], [R + 0.7, -0.55], [R + 0.55, -0.32],
    [R + 0.42, -0.05], [R + 0.38, 0.18], [R + 0.2, 0.26], [R - 0.8, -0.05], [0, -0.05],
  ].map(([r, y]) => new Vector2(r, y));
  const geometry = new LatheGeometry(profile, 192);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 1.5);
  return geometry;
}

function createNameplateTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot create nameplate: 2D canvas context is unavailable');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 92px system-ui, "Helvetica Neue", Arial, sans-serif';
  ctx.letterSpacing = '22px';
  ctx.fillStyle = 'rgba(255, 236, 190, 0.55)';
  ctx.fillText('BISCUIT HOLLOW', 512, 116);
  ctx.fillStyle = '#3a1d0c';
  ctx.fillText('BISCUIT HOLLOW', 512, 112);
  ctx.font = '500 30px system-ui, "Helvetica Neue", Arial, sans-serif';
  ctx.letterSpacing = '14px';
  ctx.fillText('ALPINE PATISSERIE', 512, 200);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function roundedRect(width: number, height: number, radius: number): Shape {
  const x = -width / 2;
  const y = -height / 2;
  const shape = new Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function signShape(): Shape {
  const shape = new Shape();
  shape.moveTo(-0.62, 0);
  shape.lineTo(0.62, 0);
  shape.lineTo(0.62, 0.42);
  shape.absarc(0, 0.42, 0.62, 0, Math.PI, false);
  shape.lineTo(-0.62, 0);
  return shape;
}

function normalizeCapUVs(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const capGroups = geometry.groups.filter((group) => group.materialIndex === 0);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const group of capGroups) {
    for (let i = group.start; i < group.start + group.count; i += 1) {
      minX = Math.min(minX, position.getX(i));
      maxX = Math.max(maxX, position.getX(i));
      minY = Math.min(minY, position.getY(i));
      maxY = Math.max(maxY, position.getY(i));
    }
  }
  const width = maxX - minX;
  const height = maxY - minY;
  for (const group of capGroups) {
    for (let i = group.start; i < group.start + group.count; i += 1) {
      uv.setXY(i, (position.getX(i) - minX) / width, (position.getY(i) - minY) / height);
    }
  }
  uv.needsUpdate = true;
}

function isPathClear(x: number, z: number): boolean {
  const pond = Math.hypot(x - POND_POSITION.x, z - POND_POSITION.z) > POND_RADIUS + 0.55;
  const bakery = Math.hypot(x - BAKERY_POSITION.x, z - BAKERY_POSITION.z) > 2.6;
  const cottages = COTTAGE_SLOTS.every((slot) => Math.hypot(x - slot.x, z - slot.z) > slot.radius + 0.1);
  return pond && bakery && cottages && Math.hypot(x, z) < DIORAMA_RADIUS - 2.4;
}

function pathCurves(): CatmullRomCurve3[] {
  const point = (x: number, z: number) => new Vector3(x, 0, z);
  const ring = new CatmullRomCurve3(
    Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * TAU;
      const r = PATH_RING_RADIUS + 0.35 * Math.sin(a * 3 + 0.8);
      return point(Math.cos(a) * r, Math.sin(a) * r);
    }),
    true,
  );
  const spokes = COTTAGE_SLOTS.map((slot) => {
    const dist = Math.hypot(slot.x, slot.z);
    const dirX = slot.x / dist;
    const dirZ = slot.z / dist;
    const bend = 0.6;
    const mid = (dist - slot.radius - 0.2 + PATH_RING_RADIUS) / 2;
    return new CatmullRomCurve3([
      point(dirX * (dist - slot.radius - 0.25), dirZ * (dist - slot.radius - 0.25)),
      point(dirX * mid - dirZ * bend, dirZ * mid + dirX * bend),
      point(dirX * PATH_RING_RADIUS, dirZ * PATH_RING_RADIUS),
    ]);
  });
  const bakeryLanes = [-1, 1].map(
    (side) =>
      new CatmullRomCurve3([
        point(side * 0.9, BAKERY_POSITION.z + 2.7),
        point(side * 3.4, 0.2),
        point(side * 5.2 + 0.4, 2.6),
        point(side * 6.4 + 0.4, 4.4),
      ]),
  );
  return [ring, ...spokes, ...bakeryLanes];
}

export function createDioramaBase(materials: PatisserieMaterials): DioramaBase {
  const group = new Group();
  group.name = 'DioramaBase';
  const geometries: BufferGeometry[] = [];
  const ownedMaterials: Material[] = [];
  const instancedMeshes: InstancedMesh[] = [];
  const lights: PointLight[] = [];
  const own = <T extends BufferGeometry>(geometry: T) => {
    geometries.push(geometry);
    return geometry;
  };
  const mesh = (name: string, geometry: BufferGeometry, material: Material, parent: Object3D = group) => {
    const m = new Mesh(geometry, material);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const dummy = new Object3D();
  const instanced = (name: string, geometry: BufferGeometry, material: Material, matrices: Matrix4[]) => {
    const m = new InstancedMesh(geometry, material, matrices.length);
    m.name = name;
    matrices.forEach((matrix, i) => m.setMatrixAt(i, matrix));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    instancedMeshes.push(m);
    return m;
  };

  // Walnut plinth with brass banding.
  mesh('WalnutPlinth', own(createPlinthGeometry()), materials.wood);
  const R = DIORAMA_RADIUS;
  const bands = [
    { y: -0.58, r: R + 0.7, tube: 0.07 },
    { y: -1.78, r: R + 0.7, tube: 0.07 },
    { y: -2.2, r: R + 0.36, tube: 0.05 },
  ];
  for (const [i, band] of bands.entries()) {
    const torus = mesh(`BrassBand${i}`, own(new TorusGeometry(band.r, band.tube, 10, 256)), materials.brass);
    torus.rotation.x = Math.PI / 2;
    torus.position.y = band.y;
  }
  const beadMatrices: Matrix4[] = [];
  for (let i = 0; i < 220; i++) {
    const a = (i / 220) * TAU;
    dummy.position.set(Math.cos(a) * (R + 0.66), -2.03, Math.sin(a) * (R + 0.66));
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    beadMatrices.push(dummy.matrix.clone());
  }
  instanced('BrassBeading', own(new SphereGeometry(0.075, 10, 8)), materials.brass, beadMatrices);

  // Front nameplate, slightly proud of the curved plinth face.
  const nameplate = new Group();
  nameplate.name = 'BrassNameplate';
  nameplate.position.set(0, -1.18, R + 0.72);
  group.add(nameplate);
  const plate = mesh(
    'NameplateBody',
    own(new ExtrudeGeometry(roundedRect(5.2, 0.95, 0.16), { depth: 0.05, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 3 })),
    materials.brass,
    nameplate,
  );
  plate.castShadow = false;
  const nameTexture = createNameplateTexture();
  const lettering = new MeshStandardMaterial({ map: nameTexture, transparent: true, metalness: 0.4, roughness: 0.55, depthWrite: false });
  ownedMaterials.push(lettering);
  const label = mesh('NameplateLettering', own(new PlaneGeometry(4.9, 1.225)), lettering, nameplate);
  label.position.z = 0.095;
  label.castShadow = false;
  for (const side of [-1, 1]) {
    const rivet = mesh(`NameplateRivet${side}`, own(new SphereGeometry(0.06, 10, 8)), materials.brass, nameplate);
    rivet.position.set(side * 2.42, 0, 0.09);
    rivet.scale.z = 0.5;
  }

  // Sculpted snow and its frosted lip spilling over the plinth edge.
  const snow = mesh('SnowTerrain', own(createTerrainGeometry(110, 288)), materials.snow);
  snow.castShadow = false;
  const lip = mesh('FrostedSnowLip', own(new TorusGeometry(SNOW_RADIUS - 0.02, 0.2, 12, 256)), materials.snow);
  lip.rotation.x = Math.PI / 2;
  lip.position.y = EDGE_SNOW_HEIGHT - 0.04;
  lip.scale.z = 0.65;
  const random = mulberry32(0x5eed);
  const dripMatrices: Matrix4[] = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * TAU + (random() - 0.5) * 0.05;
    const length = 0.06 + random() ** 3 * 0.34;
    dummy.position.set(Math.cos(a) * (R + 0.42), 0.2 - length * 0.5, Math.sin(a) * (R + 0.42));
    dummy.rotation.set(0, -a, 0);
    dummy.scale.set(1 + random() * 0.8, (length + 0.12) / 0.4, 0.8);
    dummy.updateMatrix();
    dripMatrices.push(dummy.matrix.clone());
  }
  instanced('FrostingDrips', own(new CapsuleGeometry(0.13, 0.16, 4, 10)), materials.snow, dripMatrices);

  // Gumdrop cobbles sampled along winding lanes; three jewels across each lane.
  const cobbleMatrices: Matrix4[][] = materials.gumdrops.map(() => []);
  const normalTilt = new Quaternion();
  const spin = new Quaternion();
  const tangent = new Vector3();
  const sideways = new Vector3();
  for (const curve of pathCurves()) {
    const steps = Math.floor(curve.getLength() / 0.3);
    for (let i = 0; i <= steps; i++) {
      const t = i / Math.max(steps, 1);
      const p = curve.getPointAt(t);
      curve.getTangentAt(t, tangent);
      sideways.set(-tangent.z, 0, tangent.x).normalize();
      for (let lane = -1; lane <= 1; lane++) {
        if (random() < 0.06) continue;
        const offset = lane * 0.3 + (random() - 0.5) * 0.06;
        const x = p.x + sideways.x * offset + (random() - 0.5) * 0.05;
        const z = p.z + sideways.z * offset + (random() - 0.5) * 0.05;
        if (!isPathClear(x, z)) continue;
        const size = 0.14 + random() * 0.05;
        normalTilt.setFromUnitVectors(UP, surfaceNormal(x, z));
        spin.setFromAxisAngle(UP, random() * TAU);
        dummy.quaternion.copy(normalTilt).multiply(spin);
        dummy.position.set(x, getSnowSurfaceHeight(x, z) - 0.02, z);
        dummy.scale.set(size * (1 + random() * 0.25), size * (0.75 + random() * 0.3), size);
        dummy.updateMatrix();
        cobbleMatrices[Math.floor(random() * cobbleMatrices.length)].push(dummy.matrix.clone());
      }
    }
  }
  const dome = own(new SphereGeometry(1, 16, 10, 0, TAU, 0, Math.PI / 2));
  materials.gumdrops.forEach((material, i) => instanced(`GumdropCobbles${i}`, dome, material, cobbleMatrices[i]));

  // Iced gingerbread welcome signs away from the front sightline.
  const sign = own(new ExtrudeGeometry(signShape(), { depth: 0.12, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3, curveSegments: 24 }));
  normalizeCapUVs(sign);
  const borderPoints = signShape()
    .getSpacedPoints(80)
    .slice(0, -1)
    .map((v) => new Vector3(v.x * 0.84, 0.42 + (v.y - 0.42) * 0.84 + 0.02, 0.17));
  const border = own(new TubeGeometry(new CatmullRomCurve3(borderPoints, true), 160, 0.032, 8, true));
  const post = own(new CylinderGeometry(0.075, 0.085, 1, 16));
  const icingDot = own(new SphereGeometry(0.055, 10, 8));
  [128, 52, 222, 318].forEach((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const x = Math.cos(a) * 16.2;
    const z = Math.sin(a) * 16.2;
    const marker = new Group();
    marker.name = `WelcomeBiscuit${i}`;
    marker.position.set(x, getSnowSurfaceHeight(x, z) + 0.55, z);
    marker.rotation.y = Math.atan2(-x, -z) + Math.PI;
    marker.rotation.z = (random() - 0.5) * 0.12;
    marker.scale.setScalar(0.9);
    group.add(marker);
    mesh('Biscuit', sign, materials.gingerbread, marker);
    mesh('PipedBorder', border, materials.icing, marker);
    for (const dx of [-0.22, 0, 0.22]) mesh('IcingDot', icingDot, materials.icing, marker).position.set(dx, 0.5, 0.19);
    const stake = mesh('PeppermintStake', post, materials.peppermint, marker);
    stake.position.set(0, -0.35, 0.06);
  });

  // Sugar-glass lanterns with piped icing collars.
  const lanternPost = own(new CylinderGeometry(0.06, 0.08, 1.3, 16));
  const lanternBase = own(new CylinderGeometry(0.24, 0.28, 0.12, 6));
  const lanternGlass = own(new CylinderGeometry(0.21, 0.21, 0.42, 6, 1, true));
  const lanternCap = own(new CylinderGeometry(0.02, 0.3, 0.24, 6));
  const lanternFinial = own(new SphereGeometry(0.06, 12, 8));
  const icingCollar = own(new TorusGeometry(0.23, 0.032, 8, 24));
  const glassTints: Array<keyof PatisserieMaterials['candyGlass']> = ['honey', 'amber', 'ruby', 'emerald'];
  const lightTints = ['#ffb84d', '#ff942e', '#ff7a6b', '#7fe0a8'];
  [24, 156, 196, 338].forEach((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const x = Math.cos(a) * 16.9;
    const z = Math.sin(a) * 16.9;
    const lantern = new Group();
    lantern.name = `SugarLantern${i}`;
    lantern.position.set(x, getSnowSurfaceHeight(x, z), z);
    group.add(lantern);
    mesh('Post', lanternPost, materials.peppermint, lantern).position.y = 0.6;
    mesh('Base', lanternBase, materials.chocolate, lantern).position.y = 1.28;
    mesh('Glass', lanternGlass, materials.candyGlass[glassTints[i]], lantern).position.y = 1.55;
    mesh('Cap', lanternCap, materials.wafer, lantern).position.y = 1.88;
    mesh('Finial', lanternFinial, materials.icing, lantern).position.y = 2.03;
    for (const y of [1.35, 1.76]) {
      const collar = mesh('IcingCollar', icingCollar, materials.icing, lantern);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = y;
    }
    const glow = new PointLight(new Color(lightTints[i]), 6, 6, 2);
    glow.name = 'LanternGlow';
    glow.position.y = 1.55;
    lantern.add(glow);
    lights.push(glow);
  });

  return {
    group,
    dispose() {
      group.removeFromParent();
      instancedMeshes.forEach((m) => m.dispose());
      geometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
      nameTexture.dispose();
      lights.forEach((l) => l.dispose());
    },
  };
}
