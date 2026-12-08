import {
  BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CubicBezierCurve3,
  CurvePath,
  CylinderGeometry,
  Group,
  InstancedMesh,
  LineCurve3,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import type { Material } from 'three';
import type { PatisserieMaterials } from '../materials/patisserieMaterials';
import { getSnowSurfaceHeight } from './dioramaBase';
import { batchStaticMeshes } from './batchStaticMeshes';

export type CandyProps = {
  group: Group;
  update(dt: number, elapsed: number): void;
  dispose(): void;
};

const TAU = Math.PI * 2;
const UP = new Vector3(0, 1, 0);
const LAMP_RADIUS = 6;

function polar(degrees: number, radius: number): { x: number; z: number } {
  const angle = (degrees * Math.PI) / 180;
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius };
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

function createCandyCaneGeometry(): TubeGeometry {
  const path = new CurvePath<Vector3>();
  path.add(new LineCurve3(new Vector3(0, 0, 0), new Vector3(0, 2.28, 0)));
  path.add(
    new CubicBezierCurve3(
      new Vector3(0, 2.28, 0),
      new Vector3(0, 2.88, 0),
      new Vector3(0, 3.04, 0.7),
      new Vector3(0, 2.5, 0.72),
    ),
  );
  return new TubeGeometry(path, 88, 0.105, 14, false);
}

function createConeSpiralGeometry(turns: number, tubeRadius: number, radialOffset: number): TubeGeometry {
  const steps = Math.ceil(turns * 28);
  const points: Vector3[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = t * turns * TAU;
    const radius = (1 - t) * 0.9 + 0.045 + radialOffset;
    points.push(new Vector3(Math.cos(angle) * radius, -0.47 + t * 0.94, Math.sin(angle) * radius));
  }
  return new TubeGeometry(new CatmullRomCurve3(points), steps, tubeRadius, 8, false);
}

function createFlatSpiralGeometry(): TubeGeometry {
  const points: Vector3[] = [];
  const steps = 116;
  const turns = 4.35;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = t * turns * TAU;
    const radius = 0.035 + t * 0.35;
    points.push(new Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0));
  }
  return new TubeGeometry(new CatmullRomCurve3(points), steps, 0.024, 8, false);
}

function catenaryDrop(t: number, tension = 1.75): number {
  const x = 2 * tension * (t - 0.5);
  return (Math.cosh(tension) - Math.cosh(x)) / (Math.cosh(tension) - 1);
}

function quadratic(a: number, control: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * control + t * t * b;
}

function garlandPoint(
  a: Vector3,
  b: Vector3,
  controlX: number,
  controlZ: number,
  sag: number,
  t: number,
): Vector3 {
  const x = quadratic(a.x, controlX, b.x, t);
  const z = quadratic(a.z, controlZ, b.z, t);
  const endY = a.y + (b.y - a.y) * t;
  return new Vector3(x, endY - sag * catenaryDrop(t), z);
}

export function createCandyProps(materials: PatisserieMaterials): CandyProps {
  const group = new Group();
  group.name = 'CandyProps';
  const geometries: BufferGeometry[] = [];
  const ownedMaterials: Material[] = [];
  const instancedMeshes: InstancedMesh[] = [];
  const random = mulberry32(0xca77d1);
  const dummy = new Object3D();

  const own = <T extends BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const mesh = (name: string, geometry: BufferGeometry, material: Material, parent: Object3D = group): Mesh => {
    const item = new Mesh(geometry, material);
    item.name = name;
    item.castShadow = true;
    item.receiveShadow = true;
    parent.add(item);
    return item;
  };
  const instanced = (name: string, geometry: BufferGeometry, material: Material, matrices: Matrix4[]): InstancedMesh | null => {
    if (matrices.length === 0) return null;
    const item = new InstancedMesh(geometry, material, matrices.length);
    item.name = name;
    matrices.forEach((matrix, index) => item.setMatrixAt(index, matrix));
    item.instanceMatrix.needsUpdate = true;
    item.computeBoundingSphere();
    item.castShadow = true;
    item.receiveShadow = true;
    group.add(item);
    instancedMeshes.push(item);
    return item;
  };
  const matrixAt = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rotationY = 0): Matrix4 => {
    dummy.position.set(x, y, z);
    dummy.quaternion.setFromAxisAngle(UP, rotationY);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };
  const matrixBetween = (start: Vector3, end: Vector3): Matrix4 => {
    const direction = end.clone().sub(start);
    const length = direction.length();
    dummy.position.copy(start).lerp(end, 0.5);
    dummy.quaternion.setFromUnitVectors(UP, direction.normalize());
    dummy.scale.set(1, length, 1);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  const mintIcing = new MeshPhysicalMaterial({
    name: 'MintPipedIcing',
    color: 0xa9dcc2,
    map: materials.icing.map,
    bumpMap: materials.icing.bumpMap,
    bumpScale: 0.014,
    roughnessMap: materials.icing.roughnessMap,
    roughness: 0.2,
    clearcoat: 0.78,
    clearcoatRoughness: 0.13,
  });
  const deepMint = new MeshPhysicalMaterial({
    name: 'DeepMintMeringue',
    color: 0x397d66,
    map: materials.icing.map,
    bumpMap: materials.icing.bumpMap,
    bumpScale: 0.018,
    roughnessMap: materials.icing.roughnessMap,
    roughness: 0.36,
    clearcoat: 0.38,
    clearcoatRoughness: 0.24,
  });
  const bulbMaterials = [
    { base: 0.85, amplitude: 1.25, speed: 2.1, phase: 0.2, material: new MeshStandardMaterial({ name: 'CreamFairyBulb', color: 0xfff0c9, emissive: 0xffc979, emissiveIntensity: 1.1, roughness: 0.24, toneMapped: false }) },
    { base: 0.75, amplitude: 1.35, speed: 2.7, phase: 2.1, material: new MeshStandardMaterial({ name: 'HoneyFairyBulb', color: 0xffc766, emissive: 0xff9f32, emissiveIntensity: 1.0, roughness: 0.26, toneMapped: false }) },
    { base: 0.65, amplitude: 1.1, speed: 3.3, phase: 4.0, material: new MeshStandardMaterial({ name: 'RubyFairyBulb', color: 0xff8d7e, emissive: 0xe84855, emissiveIntensity: 0.9, roughness: 0.28, toneMapped: false }) },
  ];
  ownedMaterials.push(mintIcing, deepMint, ...bulbMaterials.map(({ material }) => material));

  // Six hooked candy-cane lampposts ring the plaza at radius six.
  const candyCaneGeometry = own(createCandyCaneGeometry());
  const lampBaseGeometry = own(new CylinderGeometry(0.28, 0.37, 0.18, 14));
  const lampCollarGeometry = own(new TorusGeometry(0.13, 0.026, 8, 24));
  const hookTipGeometry = own(new SphereGeometry(0.12, 12, 8));
  const chainGeometry = own(new CylinderGeometry(0.018, 0.018, 0.32, 8));
  const lanternGlassGeometry = own(new CylinderGeometry(0.18, 0.22, 0.42, 6, 1, true));
  const lanternCapGeometry = own(new ConeGeometry(0.29, 0.22, 6));
  const lanternBaseGeometry = own(new CylinderGeometry(0.17, 0.23, 0.1, 6));
  const lanternRibGeometry = own(new CylinderGeometry(0.016, 0.016, 0.46, 6));
  const lanternRingGeometry = own(new TorusGeometry(0.2, 0.018, 6, 24));
  const lampAngles = [45, 105, 150, 210, 255, 315];
  const lampPositions = lampAngles.map((degrees) => ({ degrees, ...polar(degrees, LAMP_RADIUS) }));

  lampPositions.forEach((position, index) => {
    const baseY = getSnowSurfaceHeight(position.x, position.z);
    const lamp = new Group();
    lamp.name = `HookedCandyCaneLamp${index + 1}`;
    lamp.position.set(position.x, baseY, position.z);
    lamp.rotation.y = Math.atan2(-position.x, -position.z);
    group.add(lamp);

    mesh('PeppermintCane', candyCaneGeometry, materials.peppermint, lamp);
    mesh('GingerbreadLampFoot', lampBaseGeometry, materials.gingerbread, lamp).position.y = 0.04;
    mesh('HookedTip', hookTipGeometry, materials.peppermint, lamp).position.set(0, 2.5, 0.72);
    for (const y of [0.38, 1.12, 1.86]) {
      const collar = mesh('PipedIcingCollar', lampCollarGeometry, materials.icing, lamp);
      collar.position.y = y;
      collar.rotation.x = Math.PI / 2;
    }

    const lantern = new Group();
    lantern.name = 'SugarGlassLantern';
    lantern.position.set(0, 0, 0.72);
    lamp.add(lantern);
    mesh('ChocolateHangingChain', chainGeometry, materials.chocolate, lantern).position.y = 2.32;
    mesh('LanternBase', lanternBaseGeometry, materials.chocolate, lantern).position.y = 1.72;
    const glass = mesh('WarmSugarGlass', lanternGlassGeometry, materials.candyGlass[index % 2 === 0 ? 'honey' : 'amber'], lantern);
    glass.position.y = 1.93;
    glass.castShadow = false;
    mesh('WaferLanternCap', lanternCapGeometry, materials.wafer, lantern).position.y = 2.2;
    for (const y of [1.73, 2.13]) {
      const ring = mesh('IcingLanternRing', lanternRingGeometry, materials.icing, lantern);
      ring.position.y = y;
      ring.rotation.x = Math.PI / 2;
    }
    for (let rib = 0; rib < 6; rib += 1) {
      const angle = (rib / 6) * TAU;
      const item = mesh('ChocolateLanternRib', lanternRibGeometry, materials.chocolate, lantern);
      item.position.set(Math.cos(angle) * 0.2, 1.93, Math.sin(angle) * 0.2);
    }
  });

  // Three bowed catenary garlands join the side and rear hooks, never crossing the bakery.
  const bulbGeometry = own(new SphereGeometry(0.058, 12, 8));
  const socketGeometry = own(new CylinderGeometry(0.026, 0.03, 0.055, 8));
  const hookTips = lampPositions.map((position) => {
    const inwardLength = Math.hypot(position.x, position.z);
    const x = position.x - (position.x / inwardLength) * 0.72;
    const z = position.z - (position.z / inwardLength) * 0.72;
    return new Vector3(x, getSnowSurfaceHeight(position.x, position.z) + 2.48, z);
  });
  const garlands = [
    { a: 0, b: 1, controlRadius: 7.2, sag: 0.52, bulbs: 13 },
    { a: 2, b: 3, controlRadius: 9.2, sag: 0.72, bulbs: 15 },
    { a: 4, b: 5, controlRadius: 7.2, sag: 0.52, bulbs: 13 },
  ];
  const bulbMatrices = bulbMaterials.map(() => [] as Matrix4[]);
  const socketMatrices: Matrix4[] = [];
  garlands.forEach((garland, garlandIndex) => {
    const a = hookTips[garland.a];
    const b = hookTips[garland.b];
    const sumX = a.x + b.x;
    const sumZ = a.z + b.z;
    const sumLength = Math.hypot(sumX, sumZ);
    const controlX = (sumX / sumLength) * garland.controlRadius;
    const controlZ = (sumZ / sumLength) * garland.controlRadius;
    const cablePoints = Array.from({ length: 49 }, (_, index) =>
      garlandPoint(a, b, controlX, controlZ, garland.sag, index / 48),
    );
    const cableGeometry = own(new TubeGeometry(new CatmullRomCurve3(cablePoints), 72, 0.016, 6, false));
    const cable = mesh(`SaggingFairyLightGarland${garlandIndex + 1}`, cableGeometry, materials.chocolate);
    cable.castShadow = false;

    for (let bulb = 0; bulb < garland.bulbs; bulb += 1) {
      const t = (bulb + 1) / (garland.bulbs + 1);
      const point = garlandPoint(a, b, controlX, controlZ, garland.sag, t);
      socketMatrices.push(matrixAt(point.x, point.y - 0.018, point.z, 1, 1, 1));
      const scale = 0.9 + random() * 0.28;
      bulbMatrices[(bulb + garlandIndex) % bulbMatrices.length].push(
        matrixAt(point.x, point.y - 0.095, point.z, scale, scale * 1.22, scale, random() * TAU),
      );
    }
  });
  instanced('FairyLightSockets', socketGeometry, materials.chocolate, socketMatrices);
  bulbMatrices.forEach((matrices, index) => {
    instanced(`TwinklingFairyBulbs${index + 1}`, bulbGeometry, bulbMaterials[index].material, matrices);
  });

  // Tiered meringue evergreens cluster around the outer back and side rim.
  const trunkGeometry = own(new CylinderGeometry(0.14, 0.19, 0.72, 10));
  const tierGeometry = own(new ConeGeometry(1, 1, 28, 1));
  const pipedSpiralGeometry = own(createConeSpiralGeometry(4.2, 0.034, 0.018));
  const snowRibbonGeometry = own(createConeSpiralGeometry(2.15, 0.026, 0.055));
  const topDollopGeometry = own(new SphereGeometry(0.13, 12, 8));
  const spiralMaterials = [materials.icing, mintIcing, materials.chocolate];
  const treeLayouts = [
    { degrees: -166, radius: 16.6, scale: 1.04 },
    { degrees: -146, radius: 16.15, scale: 0.9 },
    { degrees: -126, radius: 16.75, scale: 1.0 },
    { degrees: -106, radius: 16.25, scale: 0.88 },
    { degrees: -86, radius: 16.55, scale: 0.98 },
    { degrees: -72, radius: 16.85, scale: 0.84 },
    { degrees: 72, radius: 16.85, scale: 0.86 },
    { degrees: 86, radius: 16.55, scale: 1.0 },
    { degrees: 106, radius: 16.25, scale: 0.9 },
    { degrees: 126, radius: 16.75, scale: 1.02 },
    { degrees: 146, radius: 16.15, scale: 0.92 },
    { degrees: 166, radius: 16.6, scale: 1.06 },
    { degrees: 180, radius: 16.45, scale: 1.1 },
  ];
  const tiers = [
    { y: 0.82, radius: 1.02, height: 0.84 },
    { y: 1.37, radius: 0.76, height: 0.74 },
    { y: 1.84, radius: 0.5, height: 0.64 },
  ];
  treeLayouts.forEach((layout, treeIndex) => {
    const { x, z } = polar(layout.degrees, layout.radius);
    const tree = new Group();
    tree.name = `MeringueEvergreen${treeIndex + 1}`;
    tree.position.set(x, getSnowSurfaceHeight(x, z) - 0.03, z);
    tree.rotation.y = (treeIndex * 0.73) % TAU;
    tree.scale.setScalar(layout.scale);
    group.add(tree);

    mesh('GingerbreadTreeTrunk', trunkGeometry, materials.gingerbread, tree).position.y = 0.3;
    tiers.forEach((tier, tierIndex) => {
      const cone = mesh('TieredMeringueCone', tierGeometry, deepMint, tree);
      cone.position.y = tier.y;
      cone.scale.set(tier.radius, tier.height, tier.radius);
      const spiral = mesh('PipedIcingSpiral', pipedSpiralGeometry, spiralMaterials[tierIndex], tree);
      spiral.position.y = tier.y;
      spiral.rotation.y = tierIndex * 0.52;
      spiral.scale.set(tier.radius, tier.height, tier.radius);
      const ribbon = mesh('SnowRibbon', snowRibbonGeometry, materials.snow, tree);
      ribbon.position.y = tier.y + 0.015;
      ribbon.rotation.y = tierIndex * 0.52 + 0.35;
      ribbon.scale.set(tier.radius, tier.height, tier.radius);
    });
    mesh('CreamTopDollop', topDollopGeometry, materials.icing, tree).position.y = 2.22;
  });

  // Peppermint lollipop medallions stand between the trees on chocolate sticks.
  const stickGeometry = own(new CylinderGeometry(0.045, 0.055, 1.34, 10));
  const diskGeometry = own(new CylinderGeometry(0.48, 0.48, 0.1, 36));
  const diskRimGeometry = own(new TorusGeometry(0.48, 0.036, 8, 48));
  const diskSpiralGeometry = own(createFlatSpiralGeometry());
  const lollipopAngles = [-170, -142, -116, -91, -64, 64, 91, 116, 142, 170];
  lollipopAngles.forEach((degrees, index) => {
    const radius = 15.75 + (index % 3) * 0.42;
    const { x, z } = polar(degrees, radius);
    const lollipop = new Group();
    lollipop.name = `PeppermintLollipop${index + 1}`;
    lollipop.position.set(x, getSnowSurfaceHeight(x, z), z);
    lollipop.rotation.y = Math.atan2(-x, -z);
    lollipop.scale.setScalar(0.86 + (index % 4) * 0.06);
    group.add(lollipop);
    mesh('ChocolateLollipopStick', stickGeometry, materials.chocolate, lollipop).position.y = 0.64;
    const disk = mesh('PeppermintLollipopDisk', diskGeometry, materials.peppermint, lollipop);
    disk.position.y = 1.48;
    disk.rotation.x = Math.PI / 2;
    mesh('IcingLollipopRim', diskRimGeometry, materials.icing, lollipop).position.y = 1.48;
    const spiral = mesh('PipedLollipopSpiral', diskSpiralGeometry, materials.icing, lollipop);
    spiral.position.set(0, 1.48, 0.064);
  });

  // Short pretzel-stick fence runs follow the perimeter in separated hand-built sections.
  const pretzelStickGeometry = own(new CylinderGeometry(0.046, 0.052, 1, 10));
  const saltCrystalGeometry = own(new SphereGeometry(0.026, 7, 5));
  const postMatrices: Matrix4[] = [];
  const railMatrices: Matrix4[] = [];
  const saltMatrices: Matrix4[] = [];
  const fenceAngles = [-178, -154, -130, -106, -82, -58, 58, 82, 106, 130, 154, 178];
  for (const degrees of fenceAngles) {
    const center = polar(degrees, 17.15);
    const angle = (degrees * Math.PI) / 180;
    const tangentX = Math.cos(angle);
    const tangentZ = -Math.sin(angle);
    const halfLength = 0.58 + random() * 0.14;
    const ends = [-1, 1].map((side) => {
      const x = center.x + tangentX * halfLength * side;
      const z = center.z + tangentZ * halfLength * side;
      return { x, z, ground: getSnowSurfaceHeight(x, z) };
    });
    const postHeight = 0.64 + random() * 0.12;
    for (const end of ends) {
      postMatrices.push(matrixAt(end.x, end.ground + postHeight / 2 - 0.025, end.z, 1, postHeight, 1, random() * TAU));
    }
    for (const railHeight of [0.28, 0.53]) {
      const start = new Vector3(ends[0].x, ends[0].ground + railHeight + (random() - 0.5) * 0.035, ends[0].z);
      const end = new Vector3(ends[1].x, ends[1].ground + railHeight + (random() - 0.5) * 0.035, ends[1].z);
      railMatrices.push(matrixBetween(start, end));
      if (railHeight > 0.5) {
        for (let crystal = 0; crystal < 3; crystal += 1) {
          const t = 0.2 + crystal * 0.3 + (random() - 0.5) * 0.08;
          const x = start.x + (end.x - start.x) * t;
          const y = start.y + (end.y - start.y) * t + 0.045;
          const z = start.z + (end.z - start.z) * t;
          const size = 0.75 + random() * 0.6;
          saltMatrices.push(matrixAt(x, y, z, size, size, size, random() * TAU));
        }
      }
    }
  }
  instanced('PretzelFencePosts', pretzelStickGeometry, materials.gingerbread, postMatrices);
  instanced('PretzelFenceRails', pretzelStickGeometry, materials.gingerbread, railMatrices);
  instanced('PretzelSaltCrystals', saltCrystalGeometry, materials.snow, saltMatrices);

  // Jewel gumdrop shrubs nestle around the perimeter plantings, each capped with sugar snow.
  const gumdropGeometry = own(new SphereGeometry(1, 16, 9, 0, TAU, 0, Math.PI / 2));
  const gumdropMatrices = materials.gumdrops.map(() => [] as Matrix4[]);
  const sugarCapMatrices: Matrix4[] = [];
  const shrubAngles = [-160, -134, -110, -86, -68, 68, 86, 110, 134, 160, 180];
  const jewelIndices = [0, 2, 3];
  shrubAngles.forEach((degrees, clusterIndex) => {
    const radius = 15.9 + (clusterIndex % 3) * 0.3;
    const center = polar(degrees, radius);
    const count = 5 + (clusterIndex % 2);
    for (let index = 0; index < count; index += 1) {
      const spreadAngle = random() * TAU;
      const spread = random() * 0.34;
      const x = center.x + Math.cos(spreadAngle) * spread;
      const z = center.z + Math.sin(spreadAngle) * spread;
      const size = 0.17 + random() * 0.15;
      const ground = getSnowSurfaceHeight(x, z);
      const squash = 0.68 + random() * 0.28;
      gumdropMatrices[jewelIndices[(index + clusterIndex) % jewelIndices.length]].push(
        matrixAt(x, ground - 0.025, z, size * 1.12, size * squash, size * 1.12, random() * TAU),
      );
      sugarCapMatrices.push(
        matrixAt(x, ground + size * squash * 0.52, z, size * 0.72, size * 0.18, size * 0.72, random() * TAU),
      );
    }
  });
  gumdropMatrices.forEach((matrices, index) => {
    instanced(`JewelGumdropShrubs${index + 1}`, gumdropGeometry, materials.gumdrops[index], matrices);
  });
  instanced('SugarSnowCaps', gumdropGeometry, materials.snow, sugarCapMatrices);

  const disposeBatches = batchStaticMeshes(group);
  let internalElapsed = 0;
  let disposed = false;

  return {
    group,

    update(dt: number, elapsed: number) {
      if (Number.isFinite(dt) && dt > 0) internalElapsed += dt;
      const time = Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : internalElapsed;
      for (const pool of bulbMaterials) {
        const wave = 0.5 + 0.5 * Math.sin(time * pool.speed + pool.phase);
        const shimmer = 0.5 + 0.5 * Math.sin(time * pool.speed * 2.37 + pool.phase * 1.7);
        pool.material.emissiveIntensity = pool.base + pool.amplitude * wave * wave + shimmer * 0.18;
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      disposeBatches();
      for (const item of instancedMeshes) item.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
    },
  };
}
