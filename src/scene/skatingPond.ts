import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Material, Object3D } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { PatisserieMaterials } from '../materials/patisserieMaterials';
import { POND_POSITION, POND_RADIUS, getSkaterPosition, getTerrainHeight } from '../math/villageLayout';
import { batchStaticMeshes } from './batchStaticMeshes';
import { mergeStaticMeshes } from './mergeStaticMeshes';

export const REFLECTION_LAYER = 1;

export type SkatingPond = {
  group: Group;
  update(dt: number, elapsed: number): void;
  getTelemetry(): { skaterPos: { x: number; y: number; z: number } };
  react(): void;
  reflect(object: Object3D): void;
  dispose(): void;
};

type Skater = {
  root: Group;
  arms: Group[];
  legs: Group[];
  scarfTail: Mesh;
  phase: number;
  spin: number;
  spinVelocity: number;
};

const TAU = Math.PI * 2;
const LAP_SECONDS = 24;
const SKATER_SCALE = 0.62;

export function createSkatingPond(materials: PatisserieMaterials): SkatingPond {
  const group = new Group();
  group.name = 'SugarGlassSkatingPond';
  const geometries: BufferGeometry[] = [];
  const ownedMaterials: Material[] = [];
  const own = <T extends BufferGeometry>(geometry: T): T => (geometries.push(geometry), geometry);
  const ownMaterial = <T extends Material>(material: T): T => (ownedMaterials.push(material), material);
  const mesh = (name: string, geometry: BufferGeometry, material: Material, parent: Object3D = group): Mesh => {
    const item = new Mesh(geometry, material);
    item.name = name;
    item.castShadow = true;
    item.receiveShadow = true;
    parent.add(item);
    return item;
  };

  let terrainMax = -Infinity;
  for (let ring = 0; ring <= 8; ring += 1) {
    const radius = (ring / 8) * POND_RADIUS;
    const steps = Math.max(1, ring * 12);
    for (let step = 0; step < steps; step += 1) {
      const angle = (step / steps) * TAU;
      terrainMax = Math.max(terrainMax, getTerrainHeight(POND_POSITION.x + Math.cos(angle) * radius, POND_POSITION.z + Math.sin(angle) * radius));
    }
  }
  const iceY = terrainMax + 0.08;

  const ice = new Reflector(own(new CircleGeometry(POND_RADIUS, 96)), {
    textureWidth: 512,
    textureHeight: 512,
    color: 0x9fc4d8,
    clipBias: 0.003,
  });
  ice.name = 'ReflectiveSugarGlassIce';
  ice.rotation.x = -Math.PI / 2;
  ice.position.set(POND_POSITION.x, iceY, POND_POSITION.z);
  group.add(ice);
  const renderReflection = ice.onBeforeRender;
  // The mirror re-renders the scene, so it only draws objects opted into REFLECTION_LAYER.
  ice.onBeforeRender = (renderer, scene, camera, geometry, material, groupInfo) => {
    ice.getReflectionCamera(camera).layers.set(REFLECTION_LAYER);
    renderReflection.call(ice, renderer, scene, camera, geometry, material, groupInfo);
  };

  const frost = mesh('FrostedIceEdge', own(new RingGeometry(POND_RADIUS * 0.72, POND_RADIUS, 96, 1)), ownMaterial(new MeshPhysicalMaterial({
    color: 0xe8f4ff,
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  })));
  frost.rotation.x = -Math.PI / 2;
  frost.position.set(POND_POSITION.x, iceY + 0.004, POND_POSITION.z);
  frost.castShadow = false;

  const rim = mesh('IcingPondRim', own(new TorusGeometry(POND_RADIUS + 0.06, 0.13, 12, 120)), materials.icing);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(POND_POSITION.x, iceY + 0.02, POND_POSITION.z);
  const bankGeometry = own(new SphereGeometry(1, 16, 10));
  for (let index = 0; index < 22; index += 1) {
    const angle = (index / 22) * TAU + Math.sin(index * 2.3) * 0.08;
    const radius = POND_RADIUS + 0.32 + Math.sin(index * 1.7) * 0.08;
    const bank = mesh('FrostedSnowBank', bankGeometry, materials.snow);
    bank.position.set(POND_POSITION.x + Math.cos(angle) * radius, iceY - 0.06, POND_POSITION.z + Math.sin(angle) * radius);
    bank.scale.set(0.5 + (index % 3) * 0.08, 0.2 + (index % 4) * 0.035, 0.38);
    bank.rotation.y = -angle;
  }

  const bladeMaterial = ownMaterial(new MeshStandardMaterial({ color: 0xdfe8f0, metalness: 0.9, roughness: 0.22 }));
  const torso = own(new CylinderGeometry(0.22, 0.29, 0.56, 18));
  const head = own(new SphereGeometry(0.25, 20, 14));
  const limb = own(new CylinderGeometry(0.06, 0.07, 0.42, 10));
  const mitten = own(new SphereGeometry(0.075, 10, 8));
  const boot = own(new BoxGeometry(0.16, 0.1, 0.3));
  const blade = own(new BoxGeometry(0.035, 0.035, 0.46));
  const dot = own(new SphereGeometry(1, 10, 8));
  const scarfBand = own(new TorusGeometry(0.2, 0.05, 8, 24));
  const scarfEnd = own(new BoxGeometry(0.12, 0.3, 0.05));
  const scarves = [materials.gumdrops[0], materials.gumdrops[4], materials.gumdrops[3]];

  const skaters: Skater[] = scarves.map((scarf, index) => {
    const root = new Group();
    root.name = `IcedGingerbreadSkater${index + 1}`;
    root.scale.setScalar(SKATER_SCALE);
    group.add(root);
    mesh('CookieTorso', torso, materials.gingerbread, root).position.y = 0.86;
    mesh('CookieHead', head, materials.gingerbread, root).position.y = 1.36;
    const arms: Group[] = [];
    const legs: Group[] = [];
    for (const side of [-1, 1]) {
      const arm = new Group();
      arm.position.set(side * 0.27, 1.04, 0);
      arm.rotation.z = side * 0.55;
      root.add(arm);
      mesh('CookieArm', limb, materials.gingerbread, arm).position.y = -0.2;
      mesh('IcingMitten', mitten, materials.icing, arm).position.y = -0.43;
      arms.push(arm);

      const leg = new Group();
      leg.position.set(side * 0.12, 0.6, 0);
      root.add(leg);
      mesh('CookieLeg', limb, materials.gingerbread, leg).position.y = -0.22;
      mesh('ChocolateBoot', boot, materials.chocolate, leg).position.set(0, -0.44, 0.05);
      mesh('SilverSkateBlade', blade, bladeMaterial, leg).position.set(0, -0.51, 0.06);
      legs.push(leg);

      const eye = mesh('IcingEye', dot, materials.icing, root);
      eye.position.set(side * 0.085, 1.41, 0.215);
      eye.scale.setScalar(0.045);
      const pupil = mesh('ChocolatePupil', dot, materials.chocolate, root);
      pupil.position.set(side * 0.085, 1.41, 0.252);
      pupil.scale.setScalar(0.02);
    }
    const smile = mesh('IcingSmile', own(new TorusGeometry(0.09, 0.016, 6, 16, Math.PI)), materials.icing, root);
    smile.position.set(0, 1.3, 0.225);
    smile.rotation.z = Math.PI;
    for (let button = 0; button < 3; button += 1) {
      const item = mesh('GumdropButton', dot, materials.gumdrops[(index + button + 1) % materials.gumdrops.length], root);
      item.position.set(0, 1.0 - button * 0.15, 0.255 - button * 0.012);
      item.scale.setScalar(0.04);
    }
    const band = mesh('KnitScarf', scarfBand, scarf, root);
    band.position.y = 1.14;
    band.rotation.x = Math.PI / 2;
    const scarfTail = mesh('KnitScarfTail', scarfEnd, scarf, root);
    scarfTail.position.set(0.12, 1.0, -0.19);
    scarfTail.rotation.z = -0.25;
    return { root, arms, legs, scarfTail, phase: (index / scarves.length) * TAU, spin: 0, spinVelocity: 0 };
  });

  const disposeMerges = skaters.flatMap((skater) => [
    mergeStaticMeshes(skater.root, [...skater.arms, ...skater.legs, skater.scarfTail]),
    ...[...skater.arms, ...skater.legs].map((limb) => mergeStaticMeshes(limb)),
  ]);
  const disposeBatches = batchStaticMeshes(group, [ice, ...skaters.map((skater) => skater.root)]);
  const reflect = (object: Object3D) => object.traverse((child) => child.layers.enable(REFLECTION_LAYER));
  skaters.forEach((skater) => reflect(skater.root));
  reflect(rim);
  const ahead = new Vector3();
  let disposed = false;

  function update(dt: number, elapsed: number): void {
    if (disposed) return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const lap = elapsed / LAP_SECONDS;
    for (const skater of skaters) {
      const point = getSkaterPosition(lap, skater.phase);
      const next = getSkaterPosition(lap + 0.004, skater.phase);
      ahead.set(next.x - point.x, 0, next.z - point.z);
      const stride = elapsed * 4.2 + skater.phase;
      skater.spin += skater.spinVelocity * step;
      skater.spinVelocity *= Math.exp(-1.6 * step);
      skater.root.position.set(point.x, iceY + 0.02 + Math.abs(Math.sin(stride)) * 0.015, point.z);
      skater.root.rotation.set(0, Math.atan2(ahead.x, ahead.z) + skater.spin, 0);
      skater.root.rotateZ(Math.sin(stride) * 0.06);
      skater.arms[0].rotation.x = Math.sin(stride) * 0.5;
      skater.arms[1].rotation.x = -Math.sin(stride) * 0.5;
      skater.legs[0].rotation.x = -Math.sin(stride) * 0.32;
      skater.legs[1].rotation.x = Math.sin(stride) * 0.32;
      skater.scarfTail.rotation.x = 0.35 + Math.sin(elapsed * 7 + skater.phase) * 0.2;
    }
  }

  update(0, 0);

  return {
    group,
    update,
    getTelemetry() {
      const { x, y, z } = skaters[0].root.position;
      return { skaterPos: { x, y, z } };
    },
    reflect,
    react() {
      if (disposed) return;
      skaters.forEach((skater, index) => { skater.spinVelocity += 9 + index; });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      disposeBatches();
      disposeMerges.forEach((disposeMerge) => disposeMerge());
      ice.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
    },
  };
}
