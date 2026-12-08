import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import type { Material, Object3D } from 'three';
import type { PatisserieMaterials } from '../materials/patisserieMaterials';
import { TRAIN_CONTROL_POINTS, getTerrainHeight } from '../math/villageLayout';
import { batchStaticMeshes } from './batchStaticMeshes';
import { mergeStaticMeshes } from './mergeStaticMeshes';

export type CinnamonExpress = {
  group: Group;
  update(dt: number, elapsed: number): void;
  getTelemetry(): { trainProgress: number };
  react(): void;
  dispose(): void;
};

const TAU = Math.PI * 2;
const LAP_SECONDS = 55;
const DECK_LIFT = 1.8;
const BRIDGE_RISE = 0.6;
const RAIL_GAUGE = 0.34;
const RAIL_TOP = 0.1;
const SAMPLES = 360;
const SUPPORTS = 30;
const TIES = 220;
const PUFFS = 22;
const UP = new Vector3(0, 1, 0);

export function createTrainCurve(): CatmullRomCurve3 {
  const points = TRAIN_CONTROL_POINTS.map((point) => {
    const angle = Math.atan2(point.z, point.x);
    const rise = BRIDGE_RISE * Math.max(0, Math.cos(angle - Math.PI / 4)) ** 2;
    return new Vector3(point.x, point.y + DECK_LIFT + rise, point.z);
  });
  return new CatmullRomCurve3(points, true, 'centripetal');
}

function deckGeometry(curve: CatmullRomCurve3, halfWidth: number, thickness: number): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const point = new Vector3();
  const tangent = new Vector3();
  const side = new Vector3();
  for (let i = 0; i <= SAMPLES; i += 1) {
    const u = (i % SAMPLES) / SAMPLES;
    curve.getPointAt(u, point);
    curve.getTangentAt(u, tangent);
    side.crossVectors(tangent, UP).normalize().multiplyScalar(halfWidth);
    for (const [s, y] of [[-1, 0], [1, 0], [-1, -thickness], [1, -thickness]] as const) {
      positions.push(point.x + side.x * s, point.y + y, point.z + side.z * s);
      uvs.push(i / 12, s < 0 ? 0 : 1);
    }
  }
  for (let i = 0; i < SAMPLES; i += 1) {
    const a = i * 4;
    const b = a + 4;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createCinnamonExpress(materials: PatisserieMaterials): CinnamonExpress {
  const group = new Group();
  group.name = 'CinnamonExpress';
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

  const curve = createTrainCurve();
  const length = curve.getLength();
  const point = new Vector3();
  const tangent = new Vector3();
  const side = new Vector3();
  const frame = (u: number) => {
    curve.getPointAt(((u % 1) + 1) % 1, point);
    curve.getTangentAt(((u % 1) + 1) % 1, tangent);
    side.crossVectors(tangent, UP).normalize();
  };

  // Track: wafer deck, twin piped-icing rails, chocolate ties.
  mesh('WaferTrestleDeck', own(deckGeometry(curve, 0.5, 0.12)), materials.wafer);
  for (const s of [-1, 1]) {
    const railPoints: Vector3[] = [];
    const archPoints: Vector3[] = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      frame(i / SAMPLES);
      railPoints.push(point.clone().addScaledVector(side, s * RAIL_GAUGE).setY(point.y + 0.075));
      const archT = ((i / SAMPLES) * SUPPORTS) % 1;
      const archY = point.y - 0.16 - 0.5 * (1 - Math.sin(Math.PI * archT));
      archPoints.push(point.clone().addScaledVector(side, s * 0.47).setY(archY));
    }
    mesh('FrostingRail', own(new TubeGeometry(new CatmullRomCurve3(railPoints, true), SAMPLES * 2, 0.032, 6, true)), materials.icing);
    mesh('FrostingArchScallop', own(new TubeGeometry(new CatmullRomCurve3(archPoints, true, 'catmullrom', 0.2), SAMPLES * 3, 0.045, 6, true)), materials.icing);
  }
  const tie = own(new BoxGeometry(0.92, 0.05, 0.14));
  for (let i = 0; i < TIES; i += 1) {
    frame(i / TIES);
    const item = mesh('ChocolateRailTie', tie, materials.chocolate);
    item.position.copy(point).setY(point.y + 0.025);
    item.lookAt(point.x + tangent.x, point.y + 0.025, point.z + tangent.z);
  }
  const pillar = own(new CylinderGeometry(1, 1.15, 1, 12));
  const cap = own(new SphereGeometry(1, 12, 8));
  for (let i = 0; i < SUPPORTS; i += 1) {
    frame(i / SUPPORTS);
    for (const s of [-1, 1]) {
      const x = point.x + side.x * s * 0.47;
      const z = point.z + side.z * s * 0.47;
      const ground = getTerrainHeight(x, z) - 0.15;
      const top = point.y - 0.62;
      const column = mesh('GingerbreadTrestlePillar', pillar, materials.gingerbread);
      column.position.set(x, (ground + top) / 2, z);
      column.scale.set(0.085, top - ground, 0.085);
      const knob = mesh('IcingPillarCap', cap, materials.icing);
      knob.position.set(x, top, z);
      knob.scale.setScalar(0.11);
    }
  }

  // Shared rolling-stock parts.
  const unitBox = own(new BoxGeometry(1, 1, 1));
  const unitSphere = own(new SphereGeometry(1, 16, 12));
  const wheelGeometry = own(new CylinderGeometry(1, 1, 1, 20).rotateZ(Math.PI / 2));
  const box = (name: string, size: [number, number, number], at: [number, number, number], material: Material, parent: Object3D) => {
    const item = mesh(name, unitBox, material, parent);
    item.scale.set(...size);
    item.position.set(...at);
    return item;
  };
  const wheels: { pivot: Group; radius: number }[] = [];
  const wheel = (parent: Object3D, x: number, z: number, radius: number) => {
    const pivot = new Group();
    pivot.position.set(x, radius, z);
    parent.add(pivot);
    const disc = mesh('PeppermintCandyWheel', wheelGeometry, materials.peppermint, pivot);
    disc.scale.set(0.06, radius, radius);
    const hub = mesh('BrassWheelHub', wheelGeometry, materials.brass, pivot);
    hub.scale.set(0.08, radius * 0.3, radius * 0.3);
    hub.position.x = Math.sign(x) * 0.012;
    disc.castShadow = false;
    hub.castShadow = false;
    wheels.push({ pivot, radius });
  };

  const headlampMaterial = ownMaterial(new MeshStandardMaterial({ color: 0xfff1c2, emissive: 0xffc35c, emissiveIntensity: 4.5, roughness: 0.2 }));
  const beamMaterial = ownMaterial(new MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.13, blending: AdditiveBlending, depthWrite: false }));

  const locomotive = new Group();
  locomotive.name = 'GingerbreadPeppermintLocomotive';
  group.add(locomotive);
  box('ChocolateChassis', [0.56, 0.12, 1.6], [0, 0.3, 0], materials.chocolate, locomotive);
  for (const z of [0.5, 0.06, -0.4]) for (const x of [-0.3, 0.3]) wheel(locomotive, x, z, 0.17);
  const boiler = mesh('GingerbreadBoiler', own(new CylinderGeometry(0.27, 0.27, 0.95, 24).rotateX(Math.PI / 2)), materials.gingerbread, locomotive);
  boiler.position.set(0, 0.62, 0.3);
  const band = own(new TorusGeometry(0.275, 0.032, 8, 28));
  for (const z of [-0.08, 0.3, 0.68]) mesh('PeppermintBoilerBand', band, materials.peppermint, locomotive).position.set(0, 0.62, z);
  const smokebox = mesh('ChocolateSmokebox', own(new CylinderGeometry(0.285, 0.285, 0.1, 24).rotateX(Math.PI / 2)), materials.chocolate, locomotive);
  smokebox.position.set(0, 0.62, 0.8);
  const chimney = mesh('PeppermintChimney', own(new CylinderGeometry(0.075, 0.085, 0.4, 16)), materials.peppermint, locomotive);
  chimney.position.set(0, 1.04, 0.56);
  const funnel = mesh('ChocolateChimneyCrown', own(new CylinderGeometry(0.135, 0.08, 0.13, 16)), materials.chocolate, locomotive);
  funnel.position.set(0, 1.3, 0.56);
  const dome = mesh('BrassSteamDome', unitSphere, materials.brass, locomotive);
  dome.position.set(0, 0.9, 0.12);
  dome.scale.set(0.11, 0.1, 0.11);
  box('GingerbreadCab', [0.62, 0.62, 0.56], [0, 0.66, -0.45], materials.gingerbread, locomotive);
  box('IcingCabRoof', [0.74, 0.08, 0.7], [0, 1.01, -0.45], materials.icing, locomotive);
  for (const x of [-0.315, 0.315]) box('HoneyCabWindow', [0.02, 0.22, 0.28], [x, 0.78, -0.45], materials.candyGlass.honey, locomotive);
  box('HoneyCabFrontWindow', [0.4, 0.18, 0.02], [0, 0.82, -0.165], materials.candyGlass.amber, locomotive);
  const catcher = mesh('PeppermintCowcatcher', own(new ConeGeometry(0.3, 0.3, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4)), materials.peppermint, locomotive);
  catcher.position.set(0, 0.2, 0.92);
  catcher.scale.y = 0.6;
  const lampHousing = mesh('BrassHeadlampHousing', own(new CylinderGeometry(0.11, 0.12, 0.12, 16).rotateX(Math.PI / 2)), materials.brass, locomotive);
  lampHousing.position.set(0, 0.98, 0.79);
  const headlamp = mesh('GlowingHeadlamp', unitSphere, headlampMaterial, locomotive);
  headlamp.position.set(0, 0.98, 0.85);
  headlamp.scale.setScalar(0.085);
  headlamp.castShadow = false;
  const beam = mesh('HeadlampGlowBeam', own(new ConeGeometry(0.5, 2.2, 24, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 1.1)), beamMaterial, locomotive);
  beam.position.set(0, 0.98, 0.86);
  beam.castShadow = false;
  beam.receiveShadow = false;
  const rods = [-1, 1].map((s) => {
    const rod = box('BrassConnectingRod', [0.03, 0.035, 0.95], [s * 0.37, 0.17, 0.05], materials.brass, locomotive);
    rod.castShadow = false;
    return rod;
  });

  const carriages = [materials.gumdrops[0], materials.gumdrops[3]].map((paint, index) => {
    const carriage = new Group();
    carriage.name = `CandyCarriage${index + 1}`;
    group.add(carriage);
    box('ChocolateCarriageChassis', [0.54, 0.1, 1.15], [0, 0.27, 0], materials.chocolate, carriage);
    for (const z of [0.38, -0.38]) for (const x of [-0.29, 0.29]) wheel(carriage, x, z, 0.13);
    box('CandyCarriageBody', [0.6, 0.48, 1.08], [0, 0.56, 0], paint, carriage);
    for (const y of [0.36, 0.77]) box('IcingCarriageStripe', [0.63, 0.05, 1.11], [0, y, 0], materials.icing, carriage);
    const roof = mesh('IcingCarriageRoof', own(new CylinderGeometry(0.37, 0.37, 1.2, 18, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2)), materials.icing, carriage);
    roof.position.y = 0.79;
    roof.scale.y = 0.45;
    for (const z of [-0.32, 0, 0.32]) for (const x of [-0.305, 0.305]) {
      box('StainedSugarCarriageWindow', [0.02, 0.2, 0.2], [x, 0.58, z], index === 0 ? materials.candyGlass.honey : materials.candyGlass.amber, carriage);
    }
    box('BrassCoupler', [0.08, 0.06, 0.2], [0, 0.27, 0.66], materials.brass, carriage);
    return carriage;
  });

  const cars: { object: Group; offset: number }[] = [
    { object: locomotive, offset: 0 },
    { object: carriages[0], offset: 1.6 / length },
    { object: carriages[1], offset: 2.95 / length },
  ];

  const steamGeometry = own(new SphereGeometry(1, 14, 10));
  const puffs = Array.from({ length: PUFFS }, (_, index) => {
    const material = ownMaterial(new MeshStandardMaterial({ color: 0xfffaf2, emissive: 0x3a3430, roughness: 0.95, transparent: true, opacity: 0, depthWrite: false }));
    const puff = mesh(`MarshmallowSteamPuff${index + 1}`, steamGeometry, material);
    puff.castShadow = false;
    puff.visible = false;
    return { mesh: puff, material, age: 0, life: 1, velocity: new Vector3() };
  });

  const disposeMerges = [locomotive, ...carriages].map((car) =>
    mergeStaticMeshes(car, [...rods, ...wheels.filter((item) => item.pivot.parent === car).map((item) => item.pivot)]));
  const disposeBatches = batchStaticMeshes(group, [locomotive, ...carriages, ...puffs.map((puff) => puff.mesh)]);

  let trainProgress = 0.08;
  let boost = 0;
  let wheelAngle = 0;
  let spawnClock = 0;
  let nextPuff = 0;
  let disposed = false;
  const chimneyTop = new Vector3();
  const look = new Vector3();

  function placeCars(): void {
    for (const car of cars) {
      frame(trainProgress - car.offset);
      car.object.position.copy(point).setY(point.y + RAIL_TOP);
      look.copy(car.object.position).add(tangent);
      car.object.lookAt(look);
    }
  }

  function emitPuff(): void {
    const puff = puffs[nextPuff];
    nextPuff = (nextPuff + 1) % PUFFS;
    locomotive.updateMatrixWorld(true);
    chimneyTop.set(0, 1.4, 0.56);
    locomotive.localToWorld(chimneyTop);
    group.worldToLocal(chimneyTop);
    puff.mesh.position.copy(chimneyTop);
    frame(trainProgress);
    const jitter = Math.sin(nextPuff * 12.9898) * 0.5;
    puff.velocity.set(-tangent.x * 0.35 + side.x * jitter * 0.12, 1.15 + boost * 0.5, -tangent.z * 0.35 + side.z * jitter * 0.12);
    puff.age = 0;
    puff.life = 2.2 + 0.4 * Math.abs(jitter);
    puff.mesh.visible = true;
  }

  function update(dt: number, elapsed: number): void {
    if (disposed) return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    boost = Math.max(0, boost - step * 0.4);
    const advance = (step / LAP_SECONDS) * (1 + boost * 1.6);
    trainProgress += advance;
    placeCars();

    wheelAngle += (advance * length) / 0.15;
    for (const { pivot, radius } of wheels) pivot.rotation.x = (wheelAngle * 0.15) / radius;
    rods.forEach((rod, index) => {
      const crank = wheelAngle + index * Math.PI / 2;
      rod.position.y = 0.17 + Math.sin(crank) * 0.07;
      rod.position.z = 0.05 + Math.cos(crank) * 0.07;
    });
    headlampMaterial.emissiveIntensity = 4.2 + Math.sin(elapsed * 3.1) * 0.25 + boost * 1.5;

    spawnClock += step;
    const interval = boost > 0.05 ? 0.12 : 0.3;
    while (spawnClock >= interval) {
      spawnClock -= interval;
      emitPuff();
    }
    for (const puff of puffs) {
      if (!puff.mesh.visible) continue;
      puff.age += step;
      const t = puff.age / puff.life;
      if (t >= 1) {
        puff.mesh.visible = false;
        continue;
      }
      puff.mesh.position.addScaledVector(puff.velocity, step);
      puff.velocity.multiplyScalar(Math.exp(-0.9 * step));
      puff.mesh.scale.setScalar(0.12 + 0.5 * Math.sqrt(t));
      puff.material.opacity = 0.62 * Math.min(1, t * 8) * (1 - t) ** 1.4;
    }
  }

  update(0, 0);

  return {
    group,
    update,
    getTelemetry: () => ({ trainProgress }),
    react() {
      if (disposed) return;
      boost = Math.min(2, boost + 1.2);
      for (let i = 0; i < 6; i += 1) emitPuff();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      disposeBatches();
      disposeMerges.forEach((disposeMerge) => disposeMerge());
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
    },
  };
}
