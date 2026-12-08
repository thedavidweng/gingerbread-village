import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Material } from 'three';
import type { PatisserieMaterials } from '../materials/patisserieMaterials';
import { COTTAGE_SLOTS, getTerrainHeight } from '../math/villageLayout';
import { batchStaticMeshes } from './batchStaticMeshes';

export type Cottages = {
  group: Group;
  update(dt: number, elapsed: number): void;
  react(): void;
  dispose(): void;
};

type GeometrySet = {
  box: BoxGeometry;
  cylinder: CylinderGeometry;
  sphere: SphereGeometry;
  cone: ConeGeometry;
  torus: TorusGeometry;
  gableCap: ExtrudeGeometry;
  door: ExtrudeGeometry;
};

type SmokePuff = {
  mesh: Mesh<SphereGeometry, MeshStandardMaterial>;
  base: Vector3;
  phase: number;
  speed: number;
  driftX: number;
  driftZ: number;
  squash: Vector3;
};

type Context = {
  materials: PatisserieMaterials;
  geo: GeometrySet;
  smokePuffs: SmokePuff[];
  smokeMaterial: MeshStandardMaterial;
  ownedMaterials: Set<Material>;
};

type ShellSpec = {
  width: number;
  depth: number;
  wallHeight: number;
  roofRise: number;
  overhang?: number;
  x?: number;
  y?: number;
  z?: number;
  rotationY?: number;
  rotationZ?: number;
  roofMaterial?: Material;
  scallops?: boolean;
  timber?: boolean;
};

type ShellInfo = {
  group: Group;
  width: number;
  depth: number;
  wallHeight: number;
  roofRise: number;
  overhang: number;
  ridgeY: number;
  eaveY: number;
  frontZ: number;
};

type CandyKey = keyof PatisserieMaterials['candyGlass'];

const TAU = Math.PI * 2;
const UP = new Vector3(0, 1, 0);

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
  if (!Number.isFinite(width) || !Number.isFinite(height) || width === 0 || height === 0) return;
  for (const group of capGroups) {
    for (let i = group.start; i < group.start + group.count; i += 1) {
      uv.setXY(i, (position.getX(i) - minX) / width, (position.getY(i) - minY) / height);
    }
  }
  uv.needsUpdate = true;
}

function triangleCapShape(): Shape {
  const shape = new Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0.5, 0);
  shape.lineTo(0, 1);
  shape.lineTo(-0.5, 0);
  return shape;
}

function doorShape(): Shape {
  const shape = new Shape();
  shape.moveTo(-0.5, -0.5);
  shape.lineTo(0.5, -0.5);
  shape.lineTo(0.5, 0.15);
  shape.absarc(0, 0.15, 0.5, 0, Math.PI, false);
  shape.lineTo(-0.5, -0.5);
  return shape;
}

function addMesh(
  parent: Object3D,
  name: string,
  geometry: BufferGeometry,
  material: Material,
  position: readonly [number, number, number],
  scale: readonly [number, number, number],
  rotation: readonly [number, number, number] = [0, 0, 0],
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(position[0], position[1], position[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function beamBetween(
  parent: Object3D,
  name: string,
  geometry: CylinderGeometry,
  material: Material,
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  radius: number,
): Mesh {
  const a = new Vector3(start[0], start[1], start[2]);
  const b = new Vector3(end[0], end[1], end[2]);
  const direction = b.clone().sub(a);
  const length = direction.length();
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(radius, length, radius);
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, direction.normalize()));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function buildGableShell(ctx: Context, parent: Object3D, spec: ShellSpec): ShellInfo {
  const { materials, geo } = ctx;
  const width = spec.width;
  const depth = spec.depth;
  const wallHeight = spec.wallHeight;
  const roofRise = spec.roofRise;
  const overhang = spec.overhang ?? 0.18;
  const shell = new Group();
  shell.name = 'GingerbreadGableShell';
  shell.position.set(spec.x ?? 0, spec.y ?? 0, spec.z ?? 0);
  shell.rotation.set(0, spec.rotationY ?? 0, spec.rotationZ ?? 0);
  parent.add(shell);

  addMesh(shell, 'PorousGingerbreadWalls', geo.box, materials.gingerbread, [0, wallHeight / 2, 0], [width, wallHeight, depth]);
  for (const side of [-1, 1]) {
    addMesh(
      shell,
      side > 0 ? 'FrontGingerbreadGable' : 'BackGingerbreadGable',
      geo.gableCap,
      materials.gingerbread,
      [0, wallHeight, side * (depth / 2 + 0.015)],
      [width, roofRise, 1],
    );
  }

  const run = width / 2 + overhang;
  const eaveY = wallHeight - 0.1;
  const ridgeY = wallHeight + roofRise;
  const vertical = ridgeY - eaveY;
  const angle = Math.atan2(vertical, run);
  const slopeLength = Math.hypot(run, vertical);
  const roofDepth = depth + overhang * 1.75;
  const roofMaterial = spec.roofMaterial ?? materials.chocolate;
  for (const side of [-1, 1]) {
    addMesh(
      shell,
      side > 0 ? 'RightChocolateRoof' : 'LeftChocolateRoof',
      geo.box,
      roofMaterial,
      [side * run * 0.5, (ridgeY + eaveY) / 2, 0],
      [slopeLength, 0.15, roofDepth],
      [0, 0, -side * angle],
    );

    const snowT = 0.24;
    addMesh(
      shell,
      'ModestSnowRoofCap',
      geo.box,
      materials.snow,
      [side * run * snowT, ridgeY + (eaveY - ridgeY) * snowT + 0.095, 0],
      [slopeLength * 0.44, 0.045, roofDepth * 0.76],
      [0, 0, -side * angle],
    );
  }
  addMesh(shell, 'SoftRidgeSnow', geo.box, materials.snow, [0, ridgeY + 0.085, 0], [0.24, 0.12, roofDepth * 0.92]);

  for (const zSide of [-1, 1]) {
    const z = zSide * (depth / 2 + 0.09);
    for (const xSide of [-1, 1]) {
      beamBetween(
        shell,
        'ThickIcingGablePipe',
        geo.cylinder,
        materials.icing,
        [xSide * (width / 2 + overhang * 0.42), eaveY + 0.02, z],
        [0, ridgeY + 0.035, z],
        0.042,
      );
      for (let beadIndex = 1; beadIndex <= 4; beadIndex += 1) {
        const t = beadIndex / 5;
        addMesh(
          shell,
          'ScallopedGableIcing',
          geo.sphere,
          materials.icing,
          [xSide * (width / 2 + overhang * 0.42) * (1 - t), eaveY + 0.02 + (ridgeY - eaveY) * t - 0.045, z + zSide * 0.012],
          [0.075, 0.045, 0.055],
        );
      }
    }
  }

  if (spec.scallops !== false) {
    const scallopCount = Math.max(5, Math.floor(depth / 0.27));
    for (const xSide of [-1, 1]) {
      for (let i = 0; i < scallopCount; i += 1) {
        const z = -depth / 2 - overhang * 0.55 + (i / (scallopCount - 1)) * (depth + overhang * 1.1);
        addMesh(
          shell,
          'ScallopedEaveIcing',
          geo.sphere,
          materials.icing,
          [xSide * (run + 0.01), eaveY - 0.055, z],
          [0.082, 0.045, 0.075],
        );
      }
    }
  }

  if (spec.timber !== false) {
    const z = depth / 2 + 0.055;
    for (const x of [-width * 0.41, width * 0.41]) {
      addMesh(shell, 'DarkTimberPost', geo.box, materials.wood, [x, wallHeight * 0.5, z], [0.085, wallHeight * 0.9, 0.07]);
    }
    for (const y of [0.18, wallHeight - 0.12]) {
      addMesh(shell, 'DarkTimberBeam', geo.box, materials.wood, [0, y, z], [width * 0.86, 0.08, 0.07]);
    }
    const braceLength = Math.min(width * 0.48, wallHeight * 0.72);
    for (const side of [-1, 1]) {
      addMesh(
        shell,
        'DiagonalTimberBrace',
        geo.box,
        materials.wood,
        [side * width * 0.22, wallHeight * 0.52, z + 0.005],
        [braceLength, 0.07, 0.06],
        [0, 0, side * 0.54],
      );
    }
  }

  return { group: shell, width, depth, wallHeight, roofRise, overhang, ridgeY, eaveY, frontZ: depth / 2 };
}

function addWindow(
  ctx: Context,
  parent: Object3D,
  name: string,
  position: readonly [number, number, number],
  width: number,
  height: number,
  glass: CandyKey,
  rotationY = 0,
  diagonalLattice = false,
): Group {
  const { materials, geo } = ctx;
  const windowGroup = new Group();
  windowGroup.name = name;
  windowGroup.position.set(position[0], position[1], position[2]);
  windowGroup.rotation.y = rotationY;
  parent.add(windowGroup);

  addMesh(windowGroup, 'WarmStainedSugarGlass', geo.box, materials.candyGlass[glass], [0, 0, 0], [width, height, 0.04]);
  const frameZ = 0.035;
  addMesh(windowGroup, 'ChocolateWindowFrameTop', geo.box, materials.chocolate, [0, height / 2 + 0.035, frameZ], [width + 0.16, 0.075, 0.07]);
  addMesh(windowGroup, 'ChocolateWindowFrameBottom', geo.box, materials.chocolate, [0, -height / 2 - 0.035, frameZ], [width + 0.16, 0.075, 0.07]);
  addMesh(windowGroup, 'ChocolateWindowFrameLeft', geo.box, materials.chocolate, [-width / 2 - 0.035, 0, frameZ], [0.075, height + 0.12, 0.07]);
  addMesh(windowGroup, 'ChocolateWindowFrameRight', geo.box, materials.chocolate, [width / 2 + 0.035, 0, frameZ], [0.075, height + 0.12, 0.07]);

  const z = 0.07;
  beamBetween(windowGroup, 'PipedIcingLatticeVertical', geo.cylinder, materials.icing, [0, -height / 2, z], [0, height / 2, z], 0.017);
  beamBetween(windowGroup, 'PipedIcingLatticeHorizontal', geo.cylinder, materials.icing, [-width / 2, 0, z], [width / 2, 0, z], 0.017);
  if (diagonalLattice) {
    beamBetween(windowGroup, 'PipedIcingLatticeDiagonal', geo.cylinder, materials.icing, [-width / 2, -height / 2, z], [width / 2, height / 2, z], 0.013);
    beamBetween(windowGroup, 'PipedIcingLatticeDiagonal', geo.cylinder, materials.icing, [-width / 2, height / 2, z], [width / 2, -height / 2, z], 0.013);
  }
  addMesh(windowGroup, 'IcingWindowSill', geo.box, materials.icing, [0, -height / 2 - 0.095, 0.04], [width + 0.24, 0.07, 0.12]);
  return windowGroup;
}

function addDoor(
  ctx: Context,
  parent: Object3D,
  position: readonly [number, number, number],
  rotationY: number,
  glass: CandyKey,
  wide = false,
): Group {
  const { materials, geo } = ctx;
  const doorGroup = new Group();
  doorGroup.name = 'LitCandyDoorway';
  doorGroup.position.set(position[0], position[1], position[2]);
  doorGroup.rotation.y = rotationY;
  parent.add(doorGroup);

  const width = wide ? 0.78 : 0.66;
  addMesh(doorGroup, 'ArchedChocolateDoor', geo.door, materials.chocolate, [0, 0.66, 0], [width, 1.16, 1]);
  addMesh(doorGroup, 'IcingDoorLintel', geo.box, materials.icing, [0, 1.42, 0.045], [width + 0.28, 0.09, 0.1]);
  for (const side of [-1, 1]) {
    addMesh(doorGroup, 'PeppermintDoorPost', geo.cylinder, materials.peppermint, [side * (width / 2 + 0.09), 0.67, 0.035], [0.055, 1.32, 0.055]);
    addMesh(doorGroup, 'IcingDoorStep', geo.sphere, materials.icing, [side * (width / 2 + 0.09), 0.03, 0.05], [0.085, 0.045, 0.07]);
  }
  addMesh(doorGroup, 'BrassDoorKnob', geo.sphere, materials.brass, [width * 0.24, 0.67, 0.07], [0.045, 0.045, 0.035]);
  addWindow(ctx, doorGroup, 'DoorFanlightWindow', [0, 1.14, 0.065], 0.26, 0.2, glass, 0, true);

  return doorGroup;
}

function addChimney(
  ctx: Context,
  parent: Object3D,
  cottageIndex: number,
  position: readonly [number, number, number],
  height: number,
  crooked = 0,
): void {
  const { materials, geo } = ctx;
  const chimney = new Group();
  chimney.name = 'GingerbreadChimney';
  chimney.position.set(position[0], position[1], position[2]);
  chimney.rotation.z = crooked;
  parent.add(chimney);
  addMesh(chimney, 'ChimneyGingerbreadStack', geo.box, materials.gingerbread, [0, height / 2, 0], [0.34, height, 0.34]);
  addMesh(chimney, 'ChocolateChimneyBand', geo.box, materials.chocolate, [0, height * 0.68, 0], [0.39, 0.09, 0.39]);
  addMesh(chimney, 'IcingChimneyRim', geo.box, materials.icing, [0, height + 0.035, 0], [0.45, 0.09, 0.45]);
  addMesh(chimney, 'SnowChimneyCap', geo.box, materials.snow, [0, height + 0.105, 0], [0.38, 0.055, 0.38]);

  const top = new Vector3(position[0], position[1] + height + 0.15, position[2]);
  for (let puffIndex = 0; puffIndex < 5; puffIndex += 1) {
    const material = ctx.smokeMaterial.clone();
    material.transparent = true;
    material.opacity = 0;
    ctx.ownedMaterials.add(material);
    const puff = new Mesh(geo.sphere, material);
    puff.name = `MarshmallowSmokePuff${cottageIndex}-${puffIndex}`;
    puff.castShadow = false;
    puff.receiveShadow = false;
    parent.add(puff);
    const phase = (cottageIndex * 0.173 + puffIndex * 0.197 + 0.041) % 1;
    ctx.smokePuffs.push({
      mesh: puff,
      base: top.clone(),
      phase,
      speed: 0.82 + ((cottageIndex + puffIndex) % 4) * 0.09,
      driftX: (((cottageIndex + puffIndex * 2) % 5) - 2) * 0.035,
      driftZ: (((cottageIndex * 2 + puffIndex) % 5) - 2) * 0.028,
      squash: new Vector3(1 + (puffIndex % 2) * 0.16, 0.78 + ((cottageIndex + puffIndex) % 3) * 0.1, 0.92 + (puffIndex % 3) * 0.08),
    });
  }
}

function addGumdropAccents(ctx: Context, parent: Object3D, points: readonly (readonly [number, number, number])[]): void {
  points.forEach((point, index) => {
    const material = ctx.materials.gumdrops[index % ctx.materials.gumdrops.length] ?? ctx.materials.icing;
    addMesh(parent, 'SugarGumdropAccent', ctx.geo.sphere, material, point, [0.085, 0.065, 0.085]);
  });
}

function addFrontSteps(ctx: Context, parent: Object3D, z: number, width: number): void {
  addMesh(parent, 'WaferDoorstep', ctx.geo.box, ctx.materials.wafer, [0, 0.055, z], [width, 0.11, 0.34]);
  addMesh(parent, 'IcingStepEdge', ctx.geo.box, ctx.materials.icing, [0, 0.12, z + 0.15], [width + 0.08, 0.045, 0.055]);
}

function buildAFrame(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [0, 0.02, 0], [2.28, 0.16, 2.02]);
  addMesh(root, 'AFrameGingerbreadCore', geo.box, materials.gingerbread, [0, 1.02, 0], [1.55, 1.85, 1.68]);
  for (const side of [-1, 1]) {
    addMesh(root, 'AFrameTriangularGingerbreadEnd', geo.gableCap, materials.gingerbread, [0, 0.2, side * 0.88], [2.08, 3.65, 1]);
  }

  const eaveY = 0.25;
  const ridgeY = 4.12;
  const run = 1.34;
  const angle = Math.atan2(ridgeY - eaveY, run);
  const slope = Math.hypot(run, ridgeY - eaveY);
  for (const side of [-1, 1]) {
    addMesh(root, 'SteepAFrameRoofSlab', geo.box, materials.chocolate, [side * run * 0.5, (ridgeY + eaveY) / 2, 0], [slope, 0.16, 2.42], [0, 0, -side * angle]);
    addMesh(root, 'AFrameSnowShoulder', geo.box, materials.snow, [side * run * 0.18, ridgeY + (eaveY - ridgeY) * 0.18 + 0.09, 0], [slope * 0.34, 0.05, 2.0], [0, 0, -side * angle]);
    beamBetween(root, 'AFrameEaveChocolateBeam', geo.cylinder, materials.wood, [side * run, eaveY, -1.16], [side * run, eaveY, 1.16], 0.06);
    for (let i = 0; i < 8; i += 1) {
      const z = -1.08 + (i / 7) * 2.16;
      addMesh(root, 'AFrameScallopedEave', geo.sphere, materials.icing, [side * (run + 0.01), eaveY - 0.05, z], [0.08, 0.045, 0.075]);
    }
  }
  addMesh(root, 'AFrameRidgeSnow', geo.box, materials.snow, [0, ridgeY + 0.08, 0], [0.24, 0.13, 2.22]);
  for (const zSide of [-1, 1]) {
    const z = zSide * 0.98;
    beamBetween(root, 'AFrameGableIcingLeft', geo.cylinder, materials.icing, [-1.0, 0.28, z], [0, 3.92, z], 0.045);
    beamBetween(root, 'AFrameGableIcingRight', geo.cylinder, materials.icing, [1.0, 0.28, z], [0, 3.92, z], 0.045);
  }

  addDoor(ctx, root, [0, 0.02, 1.03], 0, 'honey');
  addWindow(ctx, root, 'AFrameFrontWindowLeft', [-0.58, 1.38, 1.04], 0.38, 0.42, 'amber', 0, true);
  addWindow(ctx, root, 'AFrameFrontWindowRight', [0.58, 1.38, 1.04], 0.38, 0.42, 'ruby', 0, true);
  addWindow(ctx, root, 'AFrameLoftWindow', [0, 2.55, 1.04], 0.42, 0.38, 'honey', 0, true);
  addFrontSteps(ctx, root, 1.25, 0.9);
  addGumdropAccents(ctx, root, [[-0.92, 0.22, 1.0], [0.92, 0.22, 1.0], [0, 3.93, 0.98]]);
  addChimney(ctx, root, 0, [0.67, 2.0, -0.34], 1.18);
}

function buildCrookedAnnex(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [-0.08, 0.01, 0.02], [2.18, 0.14, 1.88]);
  const main = buildGableShell(ctx, root, { width: 1.88, depth: 1.68, wallHeight: 1.78, roofRise: 0.84, overhang: 0.16, x: -0.24, z: 0.04 });
  const upper = new Group();
  upper.name = 'CrookedUpperBakeryAnnex';
  upper.position.set(0.42, 1.47, -0.18);
  upper.rotation.set(0, -0.13, 0.085);
  root.add(upper);
  buildGableShell(ctx, upper, { width: 1.08, depth: 1.08, wallHeight: 0.92, roofRise: 0.52, overhang: 0.12, scallops: true, timber: true });

  addDoor(ctx, main.group, [-0.2, 0.02, main.frontZ + 0.08], 0, 'amber', true);
  addWindow(ctx, main.group, 'BakeryAnnexShopWindow', [0.43, 0.94, main.frontZ + 0.08], 0.6, 0.5, 'honey', 0, true);
  addWindow(ctx, main.group, 'BakeryAnnexSmallWindow', [-0.67, 1.05, main.frontZ + 0.08], 0.34, 0.4, 'emerald');
  addWindow(ctx, upper, 'CrookedAnnexWindow', [0, 0.52, 0.62], 0.35, 0.34, 'ruby', 0, true);
  addFrontSteps(ctx, main.group, main.frontZ + 0.31, 0.92);

  beamBetween(main.group, 'BakeryIcingAwningPipe', geo.cylinder, materials.icing, [-0.82, 1.45, main.frontZ + 0.17], [0.82, 1.45, main.frontZ + 0.17], 0.045);
  for (let i = 0; i < 7; i += 1) {
    const x = -0.72 + (i / 6) * 1.44;
    addMesh(main.group, 'BakeryAwningScallop', geo.sphere, materials.icing, [x, 1.39, main.frontZ + 0.18], [0.09, 0.055, 0.06]);
  }
  addGumdropAccents(ctx, root, [[-1.0, 0.18, 0.92], [0.86, 0.18, 0.88], [0.4, 2.55, 0.42]]);
  addChimney(ctx, root, 1, [-0.72, 2.25, -0.34], 1.22, -0.06);
}

function buildTurretHouse(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [-0.1, 0.01, 0], [2.2, 0.14, 1.9]);
  const main = buildGableShell(ctx, root, { width: 1.62, depth: 1.72, wallHeight: 1.72, roofRise: 0.86, overhang: 0.15, x: -0.35, z: 0 });

  const turretX = 0.88;
  const turretZ = 0.2;
  addMesh(root, 'RoundGingerbreadTurret', geo.cylinder, materials.gingerbread, [turretX, 1.23, turretZ], [0.52, 2.46, 0.52]);
  for (const y of [0.3, 1.28, 2.34]) {
    addMesh(root, 'TurretDarkTimberBand', geo.cylinder, materials.wood, [turretX, y, turretZ], [0.55, 0.075, 0.55]);
  }
  addMesh(root, 'TurretChocolateConicalRoof', geo.cone, materials.chocolate, [turretX, 3.05, turretZ], [0.68, 1.22, 0.68]);
  addMesh(root, 'TurretSnowCap', geo.cone, materials.snow, [turretX, 3.33, turretZ], [0.42, 0.62, 0.42]);
  addMesh(root, 'TurretIcingFinial', geo.sphere, materials.icing, [turretX, 3.72, turretZ], [0.1, 0.12, 0.1]);
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * TAU;
    addMesh(root, 'TurretScallopedEave', geo.sphere, materials.icing, [turretX + Math.cos(a) * 0.58, 2.46, turretZ + Math.sin(a) * 0.58], [0.07, 0.045, 0.07]);
  }

  addDoor(ctx, main.group, [-0.18, 0.02, main.frontZ + 0.08], 0, 'honey');
  addWindow(ctx, main.group, 'TurretHouseFrontWindow', [-0.66, 1.0, main.frontZ + 0.08], 0.36, 0.42, 'emerald', 0, true);
  addWindow(ctx, root, 'TurretLowerSugarWindow', [turretX, 1.0, turretZ + 0.54], 0.3, 0.46, 'amber', 0, true);
  addWindow(ctx, root, 'TurretUpperSugarWindow', [turretX, 1.9, turretZ + 0.54], 0.28, 0.36, 'ruby', 0, true);
  addFrontSteps(ctx, main.group, main.frontZ + 0.31, 0.82);
  addGumdropAccents(ctx, root, [[-1.08, 0.17, 0.82], [1.24, 0.17, 0.78], [turretX, 3.83, turretZ]]);
  addChimney(ctx, root, 2, [-0.82, 2.15, -0.28], 1.24);
}

function buildAlpineChalet(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [0, 0.01, 0], [2.42, 0.14, 1.82]);
  const shell = buildGableShell(ctx, root, { width: 2.28, depth: 1.62, wallHeight: 1.9, roofRise: 0.92, overhang: 0.2 });
  const frontZ = shell.frontZ + 0.09;

  addDoor(ctx, shell.group, [0, 0.02, frontZ], 0, 'amber', true);
  addWindow(ctx, shell.group, 'ChaletWindowLeft', [-0.68, 0.9, frontZ], 0.42, 0.44, 'honey', 0, true);
  addWindow(ctx, shell.group, 'ChaletWindowRight', [0.68, 0.9, frontZ], 0.42, 0.44, 'ruby', 0, true);
  addWindow(ctx, shell.group, 'ChaletBalconyWindow', [0, 1.56, frontZ], 0.5, 0.32, 'emerald', 0, false);

  addMesh(shell.group, 'ChaletBalconySlab', geo.box, materials.wood, [0, 1.29, shell.frontZ + 0.32], [1.55, 0.1, 0.42]);
  for (const x of [-0.68, -0.34, 0, 0.34, 0.68]) {
    addMesh(shell.group, 'ChaletBalconyRailPost', geo.box, materials.wood, [x, 1.52, shell.frontZ + 0.49], [0.055, 0.42, 0.055]);
  }
  addMesh(shell.group, 'ChaletBalconyRail', geo.box, materials.wood, [0, 1.72, shell.frontZ + 0.49], [1.52, 0.06, 0.06]);
  for (let i = 0; i < 7; i += 1) {
    const x = -0.66 + (i / 6) * 1.32;
    addMesh(shell.group, 'ChaletBalconyIcingLoop', geo.torus, materials.icing, [x, 1.49, shell.frontZ + 0.5], [0.07, 0.07, 0.07], [Math.PI / 2, 0, 0]);
  }
  addFrontSteps(ctx, shell.group, shell.frontZ + 0.34, 0.95);
  addGumdropAccents(ctx, root, [[-1.05, 0.17, 0.83], [1.05, 0.17, 0.83], [-0.82, 2.28, 0.76], [0.82, 2.28, 0.76]]);
  addChimney(ctx, root, 3, [0.74, 2.22, -0.34], 1.25);
}

function buildSquatCabin(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [0, 0.01, 0], [2.32, 0.14, 1.88]);
  const shell = buildGableShell(ctx, root, { width: 2.12, depth: 1.7, wallHeight: 1.68, roofRise: 0.92, overhang: 0.18 });
  const z = shell.frontZ + 0.09;

  for (const y of [0.34, 0.72, 1.1, 1.42]) {
    addMesh(shell.group, 'CabinHorizontalChocolateLog', geo.cylinder, materials.chocolate, [0, y, z + 0.02], [0.055, shell.width * 0.47, 0.055], [0, 0, Math.PI / 2]);
  }
  addDoor(ctx, shell.group, [-0.34, 0.02, z], 0, 'honey');
  addWindow(ctx, shell.group, 'SquatCabinWindow', [0.52, 0.82, z], 0.48, 0.4, 'amber', 0, true);
  addWindow(ctx, shell.group, 'SquatCabinSideWindow', [-shell.width / 2 - 0.04, 0.86, 0.05], 0.36, 0.34, 'emerald', -Math.PI / 2, false);
  addFrontSteps(ctx, shell.group, shell.frontZ + 0.32, 0.82);
  addGumdropAccents(ctx, root, [[-1.02, 0.17, 0.83], [1.02, 0.17, 0.83], [0, 2.22, 0.82]]);
  addChimney(ctx, root, 4, [-0.68, 1.95, -0.32], 1.22, 0.04);
}

function buildTallTownhouse(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [0, 0.01, 0], [1.78, 0.14, 1.86]);
  const shell = buildGableShell(ctx, root, { width: 1.52, depth: 1.66, wallHeight: 3.05, roofRise: 0.74, overhang: 0.13 });
  const z = shell.frontZ + 0.085;

  addDoor(ctx, shell.group, [0, 0.02, z], 0, 'ruby');
  addWindow(ctx, shell.group, 'TownhouseFirstWindowLeft', [-0.42, 1.0, z], 0.32, 0.42, 'honey', 0, true);
  addWindow(ctx, shell.group, 'TownhouseFirstWindowRight', [0.42, 1.0, z], 0.32, 0.42, 'emerald', 0, true);
  addWindow(ctx, shell.group, 'TownhouseSecondWindowLeft', [-0.42, 1.82, z], 0.32, 0.42, 'amber', 0, true);
  addWindow(ctx, shell.group, 'TownhouseSecondWindowRight', [0.42, 1.82, z], 0.32, 0.42, 'ruby', 0, true);
  addWindow(ctx, shell.group, 'TownhouseAtticWindow', [0, 2.62, z], 0.4, 0.36, 'honey', 0, true);

  const steps: readonly [number, number, number][] = [
    [0.58, 3.17, 0.23],
    [0.36, 3.39, 0.25],
    [0.17, 3.6, 0.27],
  ];
  for (const side of [-1, 1]) {
    for (const [x, y, w] of steps) {
      addMesh(shell.group, 'SteppedGingerbreadGable', geo.box, materials.gingerbread, [side * x, y, shell.frontZ + 0.07], [w, 0.2, 0.16]);
      addMesh(shell.group, 'SteppedGableIcingCap', geo.box, materials.icing, [side * x, y + 0.12, shell.frontZ + 0.08], [w + 0.05, 0.055, 0.18]);
    }
  }
  beamBetween(shell.group, 'TownhouseIcingSpine', geo.cylinder, materials.icing, [0, 3.08, shell.frontZ + 0.13], [0, 3.82, shell.frontZ + 0.13], 0.043);
  addFrontSteps(ctx, shell.group, shell.frontZ + 0.31, 0.78);
  addGumdropAccents(ctx, root, [[-0.73, 0.17, 0.82], [0.73, 0.17, 0.82], [0, 3.94, 0.82]]);
  addChimney(ctx, root, 5, [0.48, 3.38, -0.28], 1.08);
}

function buildDormerCottage(ctx: Context, root: Group): void {
  const { materials, geo } = ctx;
  addMesh(root, 'WaferFoundation', geo.box, materials.wafer, [0, 0.01, 0], [2.18, 0.14, 1.86]);
  const shell = buildGableShell(ctx, root, { width: 1.96, depth: 1.68, wallHeight: 1.8, roofRise: 0.98, overhang: 0.17 });
  const z = shell.frontZ + 0.085;

  addDoor(ctx, shell.group, [0, 0.02, z], 0, 'emerald');
  addWindow(ctx, shell.group, 'DormerCottageWindowLeft', [-0.58, 0.9, z], 0.4, 0.42, 'honey', 0, true);
  addWindow(ctx, shell.group, 'DormerCottageWindowRight', [0.58, 0.9, z], 0.4, 0.42, 'amber', 0, true);

  for (const side of [-1, 1]) {
    const dormer = new Group();
    dormer.name = 'IcedRoofDormer';
    dormer.position.set(side * 0.52, 2.03, 0.2);
    dormer.rotation.y = side * Math.PI * 0.5;
    shell.group.add(dormer);
    addMesh(dormer, 'DormerGingerbreadWall', geo.box, materials.gingerbread, [0, 0.22, 0], [0.46, 0.44, 0.38]);
    addMesh(dormer, 'DormerGableCap', geo.gableCap, materials.gingerbread, [0, 0.44, 0.2], [0.48, 0.28, 0.65]);
    addMesh(dormer, 'DormerChocolateRoofLeft', geo.box, materials.chocolate, [-0.14, 0.6, 0], [0.38, 0.065, 0.46], [0, 0, 0.62]);
    addMesh(dormer, 'DormerChocolateRoofRight', geo.box, materials.chocolate, [0.14, 0.6, 0], [0.38, 0.065, 0.46], [0, 0, -0.62]);
    addMesh(dormer, 'DormerSnowCap', geo.box, materials.snow, [0, 0.74, 0], [0.16, 0.055, 0.42]);
    addWindow(ctx, dormer, 'DormerSugarWindow', [0, 0.22, 0.22], 0.24, 0.24, side < 0 ? 'ruby' : 'emerald', 0, true);
    beamBetween(dormer, 'DormerIcingPipe', geo.cylinder, materials.icing, [-0.24, 0.45, 0.24], [0, 0.73, 0.24], 0.025);
    beamBetween(dormer, 'DormerIcingPipe', geo.cylinder, materials.icing, [0.24, 0.45, 0.24], [0, 0.73, 0.24], 0.025);
  }

  addFrontSteps(ctx, shell.group, shell.frontZ + 0.31, 0.84);
  addGumdropAccents(ctx, root, [[-0.98, 0.17, 0.83], [0.98, 0.17, 0.83], [-0.52, 2.72, 0.24], [0.52, 2.72, 0.24]]);
  addChimney(ctx, root, 6, [0.72, 2.2, -0.33], 1.28);
}

export function createCottages(materials: PatisserieMaterials): Cottages {
  const group = new Group();
  group.name = 'Cottages';
  const geometries = new Set<BufferGeometry>();
  const ownedMaterials = new Set<Material>();
  const windowLevels = new Map<MeshStandardMaterial, number>();
  const windowGlass = (material: typeof materials.candyGlass.honey) => {
    const glass = material.clone();
    ownedMaterials.add(glass);
    windowLevels.set(glass, glass.emissiveIntensity);
    return glass;
  };
  materials = {
    ...materials,
    candyGlass: {
      honey: windowGlass(materials.candyGlass.honey),
      amber: windowGlass(materials.candyGlass.amber),
      ruby: windowGlass(materials.candyGlass.ruby),
      emerald: windowGlass(materials.candyGlass.emerald),
    },
  };
  const smokePuffs: SmokePuff[] = [];
  const own = <T extends BufferGeometry>(geometry: T): T => {
    geometries.add(geometry);
    return geometry;
  };

  const gableCap = own(
    new ExtrudeGeometry(triangleCapShape(), {
      depth: 0.12,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    }),
  );
  gableCap.translate(0, 0, -0.06);
  normalizeCapUVs(gableCap);
  const door = own(
    new ExtrudeGeometry(doorShape(), {
      depth: 0.07,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2,
      curveSegments: 18,
    }),
  );
  door.translate(0, 0, -0.035);
  normalizeCapUVs(door);

  const geo: GeometrySet = {
    box: own(new BoxGeometry(1, 1, 1)),
    cylinder: own(new CylinderGeometry(1, 1, 1, 14)),
    sphere: own(new SphereGeometry(1, 14, 10)),
    cone: own(new ConeGeometry(1, 1, 18)),
    torus: own(new TorusGeometry(1, 0.12, 8, 24)),
    gableCap,
    door,
  };

  const smokeMaterial = new MeshStandardMaterial({
    color: 0xfff4df,
    roughness: 0.92,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  ownedMaterials.add(smokeMaterial);
  const ctx: Context = { materials, geo, smokePuffs, smokeMaterial, ownedMaterials };
  const builders = [
    buildAFrame,
    buildCrookedAnnex,
    buildTurretHouse,
    buildAlpineChalet,
    buildSquatCabin,
    buildTallTownhouse,
    buildDormerCottage,
  ] as const;
  const names = [
    'AFrameCottage',
    'CrookedBakeryAnnex',
    'TurretHouse',
    'AlpineChalet',
    'SquatCabin',
    'TallTownhouse',
    'DormerCottage',
  ] as const;
  const rearFacades = [
    { x: 0, z: -0.98 },
    { x: -0.24, z: -0.88 },
    { x: -0.35, z: -0.94 },
    { x: 0, z: -0.89 },
    { x: 0, z: -0.93 },
    { x: 0, z: -0.91 },
    { x: 0, z: -0.92 },
  ];

  for (let index = 0; index < 7; index += 1) {
    const slot = COTTAGE_SLOTS[index];
    if (!slot) continue;
    const cottage = new Group();
    cottage.name = names[index];
    cottage.position.set(slot.x, getTerrainHeight(slot.x, slot.z), slot.z);
    cottage.rotation.y = Math.atan2(-slot.x, -slot.z);
    group.add(cottage);
    builders[index](ctx, cottage);
    const rear = rearFacades[index];
    for (const side of [-1, 1]) {
      addWindow(ctx, cottage, 'RearStainedSugarWindow', [rear.x + side * 0.4, 1.08, rear.z], 0.36, 0.5, 'honey', Math.PI, true);
    }
  }

  const disposeBatches = group.children.map(cottage => batchStaticMeshes(cottage as Group, smokePuffs.map(puff => puff.mesh)));
  const windows: { mesh: Mesh<BufferGeometry, MeshStandardMaterial>; base: number }[] = [];
  group.traverse(object => {
    if (!(object instanceof Mesh) || !windowLevels.has(object.material)) return;
    windows.push({ mesh: object, base: windowLevels.get(object.material)! });
  });
  let surge = 0;
  let surgeTravel = 0;
  const updateWindows = () => {
    for (const [material, base] of windowLevels) material.emissiveIntensity = base * (1 + surge * 1.6);
    // Hover temporarily replaces materials, so animate the displayed glass too.
    for (const { mesh, base } of windows) mesh.material.emissiveIntensity = base * (1 + surge * 1.6);
  };
  const updateSmoke = (dt: number, elapsed: number): void => {
    surge = Math.max(0, surge - dt * 0.72);
    updateWindows();
    surgeTravel += dt * surge * 0.42;
    for (const puff of smokePuffs) {
      const cycle = (puff.phase + elapsed * 0.115 * puff.speed + surgeTravel * puff.speed) % 1;
      const lift = 1.35 + surge * 0.9;
      const sway = Math.sin((cycle * 2.4 + puff.phase) * TAU) * 0.08 * cycle;
      puff.mesh.position.set(
        puff.base.x + puff.driftX * cycle + sway,
        puff.base.y + cycle * lift,
        puff.base.z + puff.driftZ * cycle + Math.cos((cycle * 1.7 + puff.phase) * TAU) * 0.055 * cycle,
      );
      const radius = (0.105 + cycle * 0.29) * (1 + surge * 0.22);
      puff.mesh.scale.set(radius * puff.squash.x, radius * puff.squash.y, radius * puff.squash.z);
      const fadeIn = Math.min(1, cycle / 0.14);
      const fadeOut = 1 - Math.max(0, (cycle - 0.52) / 0.48);
      puff.mesh.material.opacity = Math.min(0.82, (0.5 + surge * 0.24) * fadeIn * fadeOut);
    }
  };
  updateSmoke(0, 0);

  let disposed = false;
  return {
    group,
    update(dt: number, elapsed: number): void {
      if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(elapsed)) return;
      updateSmoke(dt, elapsed);
    },
    react(): void {
      surge = 1;
      updateWindows();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      disposeBatches.forEach(dispose => dispose());
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
    },
  };
}
