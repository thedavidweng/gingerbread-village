import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { Material } from 'three';
import type { PatisserieMaterials } from '../materials/patisserieMaterials';
import { BAKERY_POSITION } from '../math/villageLayout';
import { batchStaticMeshes } from './batchStaticMeshes';

export type ClocktowerBakery = {
  group: Group;
  update(dt: number, elapsed: number): void;
  dispose(): void;
  getTelemetry(): { windmillAngle: number };
  react(): void;
};

const TAU = Math.PI * 2;

function gableShape(width: number, shoulderHeight: number, height: number): Shape {
  const half = width / 2;
  const shape = new Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  shape.lineTo(half, shoulderHeight);
  shape.lineTo(0, height);
  shape.lineTo(-half, shoulderHeight);
  shape.lineTo(-half, 0);
  return shape;
}

function archShape(width: number, height: number): Shape {
  const half = width / 2;
  const shape = new Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  shape.lineTo(half, height - half);
  shape.absarc(0, height - half, half, 0, Math.PI, false);
  shape.lineTo(-half, 0);
  return shape;
}

function normalizeUVsToBounds(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < position.count; i += 1) {
    minX = Math.min(minX, position.getX(i));
    maxX = Math.max(maxX, position.getX(i));
    minY = Math.min(minY, position.getY(i));
    maxY = Math.max(maxY, position.getY(i));
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 0 || height <= 0) return;
  for (let i = 0; i < position.count; i += 1) {
    uv.setXY(i, (position.getX(i) - minX) / width, (position.getY(i) - minY) / height);
  }
  uv.needsUpdate = true;
}

function normalizeExtrudeCapUVs(geometry: ExtrudeGeometry): void {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const capGroups = geometry.groups.filter((group) => group.materialIndex === 0);
  if (capGroups.length === 0) return;
  const vertexIndex = (index: number) => (geometry.index ? geometry.index.getX(index) : index);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const group of capGroups) {
    for (let i = group.start; i < group.start + group.count; i += 1) {
      const vertex = vertexIndex(i);
      minX = Math.min(minX, position.getX(vertex));
      maxX = Math.max(maxX, position.getX(vertex));
      minY = Math.min(minY, position.getY(vertex));
      maxY = Math.max(maxY, position.getY(vertex));
    }
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  for (const group of capGroups) {
    for (let i = group.start; i < group.start + group.count; i += 1) {
      const vertex = vertexIndex(i);
      uv.setXY(vertex, (position.getX(vertex) - minX) / width, (position.getY(vertex) - minY) / height);
    }
  }
  uv.needsUpdate = true;
}

function createCanvasTexture(
  name: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): CanvasTexture {
  if (typeof document === 'undefined') {
    throw new Error(`Cannot create ${name}: document is unavailable`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(`Cannot create ${name}: 2D canvas context is unavailable`);
  const fallback = ctx as unknown as Record<string, unknown>;
  for (const method of ['clearRect', 'fillRect', 'beginPath', 'arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'fillText', 'strokeText']) {
    if (typeof fallback[method] !== 'function') fallback[method] = () => undefined;
  }
  for (const method of ['createRadialGradient', 'createLinearGradient']) {
    if (typeof fallback[method] !== 'function') fallback[method] = () => ({ addColorStop: () => undefined });
  }
  draw(ctx, width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createSignTexture(): CanvasTexture {
  return createCanvasTexture('patisserie sign', 1024, 192, (ctx, width, height) => {
    ctx.clearRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 96px Georgia, "Times New Roman", serif';
    ctx.shadowColor = 'rgba(255, 219, 143, 0.95)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#fff0c8';
    ctx.fillText('PATISSERIE', width / 2, height / 2 + 3);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(92, 38, 12, 0.75)';
    ctx.lineWidth = 3;
    ctx.strokeText('PATISSERIE', width / 2, height / 2 + 3);
  });
}

function createClockTexture(): CanvasTexture {
  return createCanvasTexture('clock dial', 512, 512, (ctx, width, height) => {
    const cx = width / 2;
    const cy = height / 2;
    const radius = width * 0.46;
    const glow = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius);
    glow.addColorStop(0, '#fff7cf');
    glow.addColorStop(0.72, '#ffd67c');
    glow.addColorStop(1, '#b96b25');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#5b270e';
    ctx.lineWidth = 13;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 246, 196, 0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.82, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#2a1309';
    for (let hour = 0; hour < 12; hour += 1) {
      const angle = (hour / 12) * TAU;
      const inner = radius * (hour % 3 === 0 ? 0.66 : 0.72);
      const outer = radius * 0.82;
      ctx.lineWidth = hour % 3 === 0 ? 12 : 7;
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(angle) * inner, cy - Math.cos(angle) * inner);
      ctx.lineTo(cx + Math.sin(angle) * outer, cy - Math.cos(angle) * outer);
      ctx.strokeStyle = '#2a1309';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, TAU);
    ctx.fill();
  });
}

function createWindowTexture(): CanvasTexture {
  return createCanvasTexture('stained glass shop windows', 512, 640, (ctx, width, height) => {
    const colors = ['#ffbc4f', '#e84e43', '#ffc95e', '#48b783', '#ff8e35', '#c7354d'];
    ctx.fillStyle = '#2a1309';
    ctx.fillRect(0, 0, width, height);
    const cols = 3;
    const rows = 4;
    const gap = 16;
    const cellW = width / cols;
    const cellH = height / rows;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const x = col * cellW + gap / 2;
        const y = row * cellH + gap / 2;
        const gradient = ctx.createLinearGradient(x, y, x + cellW, y + cellH);
        gradient.addColorStop(0, '#fff0a8');
        gradient.addColorStop(0.35, colors[(row * cols + col) % colors.length]);
        gradient.addColorStop(1, '#7f2f16');
        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, cellW - gap, cellH - gap);
      }
    }
    ctx.strokeStyle = '#211007';
    ctx.lineWidth = 16;
    for (let col = 0; col <= cols; col += 1) {
      ctx.beginPath();
      ctx.moveTo(col * cellW, 0);
      ctx.lineTo(col * cellW, height);
      ctx.stroke();
    }
    for (let row = 0; row <= rows; row += 1) {
      ctx.beginPath();
      ctx.moveTo(0, row * cellH);
      ctx.lineTo(width, row * cellH);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 245, 188, 0.5)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(width * 0.16, height * 0.1);
    ctx.lineTo(width * 0.72, height * 0.86);
    ctx.stroke();
  });
}

function scallopedPoints(start: Vector3, end: Vector3, scallops: number, amplitude: number): Vector3[] {
  const direction = end.clone().sub(start);
  const perpendicular = new Vector3(-direction.y, direction.x, 0).normalize();
  const steps = Math.max(8, scallops * 5);
  const points: Vector3[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const point = start.clone().lerp(end, t);
    point.addScaledVector(perpendicular, Math.sin(t * scallops * Math.PI) * amplitude);
    points.push(point);
  }
  return points;
}

function archOutlinePoints(shape: Shape, z: number): Vector3[] {
  const points = shape.getSpacedPoints(72);
  if (points.length > 1 && points[0].distanceTo(points[points.length - 1]) < 1e-5) points.pop();
  return points.map((point) => new Vector3(point.x, point.y, z));
}

export function createClocktowerBakery(materials: PatisserieMaterials): ClocktowerBakery {
  const group = new Group();
  group.name = 'ClocktowerBakery';
  group.position.set(BAKERY_POSITION.x, BAKERY_POSITION.y, BAKERY_POSITION.z);

  const geometries: BufferGeometry[] = [];
  const ownedMaterials: Material[] = [];
  const ownedTextures: CanvasTexture[] = [];
  const lights: PointLight[] = [];
  const own = <T extends BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const ownMaterial = <T extends Material>(material: T): T => {
    ownedMaterials.push(material);
    return material;
  };
  const mesh = (name: string, geometry: BufferGeometry, material: Material, parent: Object3D = group): Mesh => {
    const item = new Mesh(geometry, material);
    item.name = name;
    item.castShadow = true;
    item.receiveShadow = true;
    parent.add(item);
    return item;
  };

  const unitBox = own(new BoxGeometry(1, 1, 1));
  const unitPlane = own(new PlaneGeometry(1, 1));
  const unitSphere = own(new SphereGeometry(1, 12, 8));
  const unitCylinder = own(new CylinderGeometry(1, 1, 1, 16));
  const ringTreat = own(new TorusGeometry(1, 0.28, 8, 20));

  const box = (
    name: string,
    size: [number, number, number],
    position: [number, number, number],
    material: Material,
    rotationZ = 0,
    parent: Object3D = group,
  ): Mesh => {
    const item = mesh(name, unitBox, material, parent);
    item.scale.set(size[0], size[1], size[2]);
    item.position.set(position[0], position[1], position[2]);
    item.rotation.z = rotationZ;
    return item;
  };

  const pipe = (name: string, points: Vector3[], radius: number, closed = false, parent: Object3D = group): Mesh => {
    const curve = new CatmullRomCurve3(points, closed);
    const geometry = own(new TubeGeometry(curve, Math.max(24, points.length * 3), radius, 8, closed));
    return mesh(name, geometry, materials.icing, parent);
  };

  const signTexture = createSignTexture();
  const clockTexture = createClockTexture();
  const windowTexture = createWindowTexture();
  ownedTextures.push(signTexture, clockTexture, windowTexture);

  const signMaterial = ownMaterial(
    new MeshBasicMaterial({ map: signTexture, transparent: true, depthWrite: false, side: DoubleSide }),
  );
  const clockMaterial = ownMaterial(
    new MeshStandardMaterial({
      map: clockTexture,
      emissive: 0xffb650,
      emissiveMap: clockTexture,
      emissiveIntensity: 1.25,
      roughness: 0.34,
    }),
  );
  const stainedGlassMaterial = ownMaterial(
    new MeshStandardMaterial({
      map: windowTexture,
      // White keeps the painted pane colours from being tinted twice below the bloom threshold.
      emissive: 0xffffff,
      emissiveMap: windowTexture,
      emissiveIntensity: 3.2,
      transparent: true,
      opacity: 0.86,
      roughness: 0.18,
      side: DoubleSide,
    }),
  );
  const warmWindowMaterial = ownMaterial(
    new MeshStandardMaterial({
      color: 0xffbe55,
      emissive: 0xff8f24,
      emissiveIntensity: 3.2,
      roughness: 0.25,
      side: DoubleSide,
    }),
  );
  const auraMaterial = ownMaterial(
    new MeshBasicMaterial({
      color: 0xffc44f,
      transparent: true,
      opacity: 0.22,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    }),
  );

  box('GingerbreadFoundation', [4.08, 0.22, 3.04], [0, 0.04, 0], materials.chocolate);
  box('BroadGingerbreadBase4x3', [4, 2.82, 3], [0, 1.43, 0], materials.gingerbread);

  const facadeGeometry = own(
    new ExtrudeGeometry(gableShape(4, 2.9, 4.55), {
      depth: 0.16,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
      curveSegments: 16,
    }),
  );
  normalizeExtrudeCapUVs(facadeGeometry);
  const frontFacade = mesh('PorousGingerbreadGableFront', facadeGeometry, materials.gingerbread);
  frontFacade.position.set(0, 0.02, 1.34);
  const backFacade = mesh('PorousGingerbreadGableBack', facadeGeometry, materials.gingerbread);
  backFacade.position.set(0, 0.02, -1.34);
  backFacade.rotation.y = Math.PI;

  for (const x of [-1.9, 1.9]) {
    box('ChocolateCornerTimber', [0.16, 2.75, 0.11], [x, 1.43, 1.54], materials.chocolate);
    box('ChocolateRearCornerTimber', [0.16, 2.75, 0.11], [x, 1.43, -1.54], materials.chocolate);
  }
  for (const y of [0.27, 2.78]) {
    box('ChocolateFacadeBeam', [3.85, 0.13, 0.12], [0, y, 1.55], materials.chocolate);
  }
  for (const side of [-1, 1]) {
    box('ChocolateDiagonalTimber', [0.96, 0.11, 0.1], [side * 1.55, 2.15, 1.56], materials.chocolate, side * 0.52);
    box('ChocolateDiagonalTimber', [0.96, 0.11, 0.1], [side * 0.48, 2.15, 1.56], materials.chocolate, -side * 0.52);
  }

  const halfSpan = 1.98;
  const roofRise = 1.62;
  const roofAngle = Math.atan2(roofRise, halfSpan);
  const slopeLength = Math.hypot(halfSpan, roofRise) + 0.02;
  const roofY = 2.9 + roofRise / 2;
  box('LeftChocolateRoofSlab', [slopeLength, 0.18, 3.0], [-halfSpan / 2, roofY, 0], materials.chocolate, roofAngle);
  box('RightChocolateRoofSlab', [slopeLength, 0.18, 3.0], [halfSpan / 2, roofY, 0], materials.chocolate, -roofAngle);
  box('LeftRoofSnow', [slopeLength * 0.96, 0.075, 3.0], [-halfSpan / 2 - 0.04, roofY + 0.13, 0], materials.snow, roofAngle);
  box('RightRoofSnow', [slopeLength * 0.96, 0.075, 3.0], [halfSpan / 2 + 0.04, roofY + 0.13, 0], materials.snow, -roofAngle);
  const ridgeIcing = mesh('CreamyRidgeIcing', unitCylinder, materials.icing);
  ridgeIcing.position.set(0, 4.57, 0);
  ridgeIcing.scale.set(0.075, 3.12, 0.075);
  ridgeIcing.rotation.x = Math.PI / 2;

  for (const z of [1.535, -1.535]) {
    pipe('ScallopedGableIcing', scallopedPoints(new Vector3(-1.98, 2.91, z), new Vector3(0, 4.52, z), 7, 0.045), 0.045);
    pipe('ScallopedGableIcing', scallopedPoints(new Vector3(1.98, 2.91, z), new Vector3(0, 4.52, z), 7, 0.045), 0.045);
    pipe('ScallopedEaveIcing', scallopedPoints(new Vector3(-1.98, 2.9, z), new Vector3(1.98, 2.9, z), 9, 0.055), 0.04);
  }

  const signBoard = box('ChocolatePatisserieSignBoard', [2.48, 0.48, 0.13], [0, 2.36, 1.56], materials.chocolate);
  signBoard.castShadow = true;
  const signFace = mesh('ReadablePatisserieSign', own(new PlaneGeometry(2.28, 0.39)), signMaterial);
  signFace.position.set(0, 2.36, 1.635);
  signFace.castShadow = false;
  for (let i = 0; i < 14; i += 1) {
    const x = -1.12 + (i / 13) * 2.24;
    for (const y of [2.15, 2.57]) {
      const bead = mesh('IcedSignBead', unitSphere, materials.icing);
      bead.position.set(x, y, 1.64);
      bead.scale.set(0.04, 0.04, 0.025);
    }
  }

  const doorGeometry = own(new ShapeGeometry(archShape(0.82, 1.55), 24));
  normalizeUVsToBounds(doorGeometry);
  const door = mesh('ChocolateArchedShopDoor', doorGeometry, materials.chocolate);
  door.position.set(0, 0.18, 1.535);
  const doorOutlineShape = archShape(0.9, 1.62);
  const doorOutline = pipe('IcedDoorOutline', archOutlinePoints(doorOutlineShape, 0), 0.032, true);
  doorOutline.position.set(0, 0.14, 1.57);
  box('DoorCenterTimber', [0.07, 1.17, 0.035], [0, 0.87, 1.56], materials.gingerbread);
  const knob = mesh('BrassDoorKnob', unitSphere, materials.brass);
  knob.position.set(0.25, 0.91, 1.61);
  knob.scale.setScalar(0.055);
  const doorWindow = mesh('WarmDoorWindow', unitPlane, warmWindowMaterial);
  doorWindow.position.set(0, 1.26, 1.565);
  doorWindow.scale.set(0.34, 0.28, 1);
  doorWindow.castShadow = false;

  const shopWindowGeometry = own(new ShapeGeometry(archShape(0.82, 1.05), 24));
  normalizeUVsToBounds(shopWindowGeometry);
  for (const side of [-1, 1]) {
    const x = side * 1.12;
    const backing = mesh('ChocolateWindowFrame', shopWindowGeometry, materials.chocolate);
    backing.position.set(x, 0.69, 1.525);
    backing.scale.set(1.16, 1.12, 1);
    const glass = mesh('WarmStainedGlassShopWindow', shopWindowGeometry, stainedGlassMaterial);
    glass.position.set(x, 0.73, 1.56);
    glass.castShadow = false;
    box('WindowVerticalMullion', [0.045, 0.82, 0.028], [x, 1.12, 1.585], materials.chocolate);
    box('WindowHorizontalMullion', [0.62, 0.045, 0.028], [x, 1.16, 1.585], materials.chocolate);
    const sill = box('IcedWindowSill', [0.98, 0.1, 0.17], [x, 0.64, 1.59], materials.icing);
    sill.rotation.x = -0.08;

    const treats: Array<[BufferGeometry, Material, number, number, number, [number, number, number]]> = [
      [ringTreat, materials.gingerbread, -0.2, 0.98, 1.545, [0.085, 0.085, 0.085]],
      [unitSphere, materials.gumdrops[side < 0 ? 0 : 2], 0.16, 0.93, 1.545, [0.07, 0.055, 0.035]],
      [unitSphere, materials.gumdrops[side < 0 ? 4 : 1], 0.02, 1.16, 1.545, [0.055, 0.07, 0.035]],
      [unitCylinder, materials.wafer, 0.22, 1.18, 1.545, [0.07, 0.035, 0.07]],
    ];
    for (const [geometry, material, dx, y, z, scale] of treats) {
      const treat = mesh('BakedTreatVisibleInShop', geometry, material);
      treat.position.set(x + dx, y, z);
      treat.scale.set(scale[0], scale[1], scale[2]);
      if (geometry === unitCylinder) treat.rotation.x = Math.PI / 2;
    }
  }

  for (const side of [-1, 1]) {
    for (const z of [-0.7, 0.7]) {
      const window = new Group();
      window.name = 'BakerySideWindow';
      window.position.set(side * 2.035, 0.8, z);
      window.rotation.y = side * Math.PI / 2;
      group.add(window);
      mesh('SideStainedSugarGlass', shopWindowGeometry, stainedGlassMaterial, window).castShadow = false;
      pipe('SideWindowIcingFrame', archOutlinePoints(archShape(0.9, 1.12), 0.035), 0.04, true, window);
      box('SideWindowMullion', [0.045, 0.92, 0.05], [0, 0.46, 0.06], materials.chocolate, 0, window);
      box('SideWindowSill', [1.02, 0.1, 0.16], [0, -0.02, 0.06], materials.icing, 0, window);
    }
  }

  box('ClocktowerBakedPlinth', [1.74, 0.76, 1.68], [0, 3.72, 0.65], materials.gingerbread);
  box('ClocktowerLowerStory', [1.55, 1.34, 1.6], [0, 4.72, 0.65], materials.gingerbread);
  box('ClocktowerMiddleStory', [1.42, 1.34, 1.52], [0, 5.98, 0.65], materials.gingerbread);
  box('ClocktowerClockStory', [1.55, 1.48, 1.6], [0, 7.38, 0.65], materials.gingerbread);
  for (const [y, width, depth] of [
    [4.1, 1.78, 1.7],
    [5.38, 1.6, 1.6],
    [6.65, 1.56, 1.58],
    [8.13, 1.76, 1.72],
  ] as Array<[number, number, number]>) {
    box('CreamyIcedTowerBeam', [width, 0.1, depth], [0, y, 0.65], materials.icing);
  }
  for (const x of [-0.68, 0.68]) {
    box('TowerChocolateCorner', [0.11, 3.92, 0.08], [x, 6.02, 1.47], materials.chocolate);
  }
  for (const y of [4.72, 5.98]) {
    for (const x of [-0.43, 0.43]) {
      const frame = box('TowerWindowChocolateFrame', [0.3, 0.44, 0.05], [x, y, 1.47], materials.chocolate);
      frame.castShadow = false;
      const pane = mesh('WarmTowerWindow', unitPlane, warmWindowMaterial);
      pane.position.set(x, y, 1.505);
      pane.scale.set(0.2, 0.32, 1);
      pane.castShadow = false;
    }
  }
  for (const y of [4.1, 5.38, 6.65]) {
    pipe(
      'OrnamentalTowerScallopPiping',
      scallopedPoints(new Vector3(-0.72, y + 0.07, 1.52), new Vector3(0.72, y + 0.07, 1.52), 5, 0.035),
      0.026,
    );
  }

  const rotor = new Group();
  rotor.name = 'FrostedWaferWindmillRotorAxisZ';
  rotor.position.set(0, 5.67, 1.68);
  group.add(rotor);
  const sailGeometry = own(new PlaneGeometry(0.34, 1.02, 1, 4));
  for (let i = 0; i < 4; i += 1) {
    const blade = new Group();
    blade.name = `FrostedWaferSail${i + 1}`;
    blade.rotation.z = (i / 4) * TAU;
    rotor.add(blade);
    const sail = mesh('FrostedWaferSailPanel', sailGeometry, materials.wafer, blade);
    sail.position.set(0, 0.62, 0);
    sail.castShadow = false;
    for (const x of [-0.15, 0.15]) {
      box('IcedSailEdge', [0.035, 1.03, 0.026], [x, 0.62, 0.018], materials.icing, 0, blade);
    }
    for (const y of [0.28, 0.62, 0.96]) {
      box('WaferSailCrossbar', [0.34, 0.032, 0.026], [0, y, 0.019], materials.icing, 0, blade);
    }
  }
  const hub = mesh('IcedWindmillHub', unitCylinder, materials.icing, rotor);
  hub.scale.set(0.16, 0.18, 0.16);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.06;
  const hubCandy = mesh('BrassWindmillHubCap', unitSphere, materials.brass, rotor);
  hubCandy.scale.set(0.11, 0.11, 0.06);
  hubCandy.position.z = 0.16;

  const clockCenterY = 7.42;
  const clockFace = mesh('GlowingCircularClockDial', own(new CircleGeometry(0.58, 48)), clockMaterial);
  clockFace.position.set(0, clockCenterY, 1.535);
  clockFace.castShadow = false;
  const outerRing = mesh('IcedClockDialRing', own(new TorusGeometry(0.61, 0.045, 10, 48)), materials.icing);
  outerRing.position.set(0, clockCenterY, 1.57);
  const brassRing = mesh('BrassClockDialRing', own(new TorusGeometry(0.67, 0.025, 8, 48)), materials.brass);
  brassRing.position.set(0, clockCenterY, 1.565);
  for (let hour = 0; hour < 12; hour += 1) {
    const angle = (hour / 12) * TAU;
    const tick = box(
      'DarkClockHourTick',
      [hour % 3 === 0 ? 0.04 : 0.026, hour % 3 === 0 ? 0.115 : 0.085, 0.018],
      [Math.sin(angle) * 0.47, clockCenterY + Math.cos(angle) * 0.47, 1.61],
      materials.chocolate,
      -angle,
    );
    tick.castShadow = false;
  }
  const hourHand = new Group();
  hourHand.name = 'DarkClockHourHand';
  hourHand.position.set(0, clockCenterY, 1.625);
  hourHand.rotation.z = -0.82;
  group.add(hourHand);
  box('DarkClockHourHandBar', [0.052, 0.3, 0.022], [0, 0.13, 0], materials.chocolate, 0, hourHand);
  const minuteHand = new Group();
  minuteHand.name = 'DarkClockMinuteHand';
  minuteHand.position.set(0, clockCenterY, 1.63);
  minuteHand.rotation.z = 0.54;
  group.add(minuteHand);
  box('DarkClockMinuteHandBar', [0.036, 0.43, 0.022], [0, 0.19, 0], materials.chocolate, 0, minuteHand);
  const handPin = mesh('DarkClockHandPin', unitSphere, materials.chocolate);
  handPin.position.set(0, clockCenterY, 1.645);
  handPin.scale.set(0.06, 0.06, 0.025);

  box('BellPavilionIcedPlatform', [1.78, 0.16, 1.72], [0, 8.23, 0.65], materials.icing);
  for (const x of [-0.66, 0.66]) {
    for (const z of [0.04, 1.26]) {
      box('ChocolateBellPavilionPost', [0.13, 0.98, 0.13], [x, 8.76, z], materials.chocolate);
      const postCap = mesh('IcedBellPostCap', unitSphere, materials.icing);
      postCap.position.set(x, 9.27, z);
      postCap.scale.set(0.09, 0.055, 0.09);
    }
  }
  for (const z of [1.3, 0]) {
    const archPoints: Vector3[] = [];
    for (let i = 0; i <= 24; i += 1) {
      const angle = Math.PI - (i / 24) * Math.PI;
      archPoints.push(new Vector3(Math.cos(angle) * 0.66, 8.78 + Math.sin(angle) * 0.42, z));
    }
    pipe('IcedBellPavilionArch', archPoints, 0.035);
  }

  const bellProfile = [
    new Vector2(0.05, 0),
    new Vector2(0.18, 0.03),
    new Vector2(0.2, 0.12),
    new Vector2(0.18, 0.32),
    new Vector2(0.27, 0.47),
    new Vector2(0.34, 0.54),
    new Vector2(0.28, 0.58),
    new Vector2(0.04, 0.6),
  ];
  const bell = mesh('GoldenBell', own(new LatheGeometry(bellProfile, 32)), materials.brass);
  bell.position.set(0, 8.43, 0.65);
  const clapper = mesh('BellChocolateClapper', unitSphere, materials.chocolate);
  clapper.position.set(0, 8.48, 0.65);
  clapper.scale.setScalar(0.08);
  const aura = mesh('GoldenBellAura', own(new SphereGeometry(1, 32, 20)), auraMaterial);
  aura.position.set(0, 8.82, 0.65);
  aura.scale.set(0.53, 0.62, 0.53);
  aura.castShadow = false;
  aura.receiveShadow = false;

  const pavilionRoof = mesh('ChocolateBellPavilionRoof', own(new ConeGeometry(1.04, 0.95, 4, 1)), materials.chocolate);
  pavilionRoof.position.set(0, 9.79, 0.65);
  pavilionRoof.rotation.y = Math.PI / 4;
  const pavilionSnow = mesh('BellPavilionRoofSnow', own(new ConeGeometry(0.9, 0.52, 4, 1)), materials.snow);
  pavilionSnow.position.set(0, 9.91, 0.65);
  pavilionSnow.rotation.y = Math.PI / 4;
  const spireStem = mesh('WaferClocktowerSpireStem', unitCylinder, materials.wafer);
  spireStem.position.set(0, 10.43, 0.65);
  spireStem.scale.set(0.07, 0.52, 0.07);
  const spireTip = mesh('IcedClocktowerSpireTip', own(new ConeGeometry(0.13, 0.38, 16)), materials.icing);
  spireTip.position.set(0, 10.81, 0.65);
  const finial = mesh('GoldenSpireFinial', unitSphere, materials.brass);
  finial.position.set(0, 10.91, 0.65);
  finial.scale.setScalar(0.075);

  const shopGlow = new PointLight(0xff9d3c, 3.2, 4.4, 2);
  shopGlow.name = 'WarmShopWindowGlow';
  shopGlow.position.set(0, 1.3, 1.9);
  group.add(shopGlow);
  const bellGlow = new PointLight(0xffbd45, 2.8, 3.8, 2);
  bellGlow.name = 'GoldenBellGlow';
  bellGlow.position.set(0, 8.82, 1.0);
  group.add(bellGlow);
  lights.push(shopGlow, bellGlow);

  const disposeBatches = batchStaticMeshes(group, [rotor, hourHand, minuteHand, bell, aura]);
  let windmillAngle = 0;
  let spinBoost = 0;
  let bellPulse = 0;
  let disposed = false;

  function update(dt: number, elapsed: number): void {
    if (disposed) return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    spinBoost = Math.max(0, spinBoost - step * 1.8);
    bellPulse = Math.max(0, bellPulse - step * 1.15);
    windmillAngle += step * (0.82 + spinBoost * 3.8);
    rotor.rotation.z = windmillAngle;

    const breath = 0.5 + 0.5 * Math.sin(elapsed * 2.35);
    const pulse = breath * 0.16 + bellPulse * 0.42;
    aura.scale.set(0.53 + pulse * 0.22, 0.62 + pulse * 0.3, 0.53 + pulse * 0.22);
    auraMaterial.opacity = 0.17 + breath * 0.09 + bellPulse * 0.24;
    bellGlow.intensity = 2.3 + breath * 0.9 + bellPulse * 5.2;
    bell.rotation.y = Math.sin(elapsed * 1.4) * 0.055 + Math.sin(elapsed * 9.0) * bellPulse * 0.11;
    minuteHand.rotation.z = 0.54 - elapsed * 0.0016;
    hourHand.rotation.z = -0.82 - elapsed * 0.00013;
  }

  return {
    group,
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      disposeBatches();
      for (const geometry of geometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      for (const texture of ownedTextures) texture.dispose();
      for (const light of lights) light.dispose();
    },
    getTelemetry() {
      return { windmillAngle };
    },
    react() {
      if (disposed) return;
      spinBoost = Math.min(4, spinBoost + 1.8);
      bellPulse = 1;
    },
  };
}
