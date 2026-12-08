import { describe, expect, it } from 'bun:test';
import { BufferGeometry, Material, Mesh, MeshPhysicalMaterial, Points, Raycaster, Vector3 } from 'three';
import type { PatisserieMaterials } from '../src/materials/patisserieMaterials';
import { POND_POSITION, POND_RADIUS, getTerrainHeight } from '../src/math/villageLayout';
import { createSkatingPond } from '../src/scene/skatingPond';
import { createCinnamonExpress, createTrainCurve } from '../src/scene/cinnamonExpress';
import { createSnowSystem } from '../src/scene/snowSystem';
import { Reflector } from 'three/addons/objects/Reflector.js';

function materials(): PatisserieMaterials {
  const make = () => new MeshPhysicalMaterial();
  return {
    gingerbread: make(), icing: make(), peppermint: make(), wafer: make(),
    chocolate: make(), snow: make(), wood: make(), brass: make(),
    candyGlass: { honey: make(), amber: make(), ruby: make(), emerald: make() },
    gumdrops: Array.from({ length: 6 }, make),
    dispose() {},
  };
}

function sharedMaterialDisposals(shared: PatisserieMaterials) {
  let count = 0;
  Object.values(shared)
    .flatMap(value => value instanceof Material ? [value] : Array.isArray(value) ? value : typeof value === 'object' ? Object.values(value) : [])
    .forEach(material => material.addEventListener('dispose', () => count++));
  return () => count;
}

describe('skating pond', () => {
  it('glides skaters along the figure eight on ice above the terrain', () => {
    const shared = materials();
    const disposals = sharedMaterialDisposals(shared);
    const pond = createSkatingPond(shared);
    const ice = pond.group.getObjectByName('ReflectiveSugarGlassIce')!;
    const target = (ice as Reflector).getRenderTarget();
    expect([target.width, target.height]).toEqual([256, 256]);
    for (let step = 0; step <= 16; step++) {
      const angle = (step / 16) * Math.PI * 2;
      expect(ice.position.y).toBeGreaterThan(getTerrainHeight(POND_POSITION.x + Math.cos(angle) * POND_RADIUS, POND_POSITION.z + Math.sin(angle) * POND_RADIUS));
    }
    expect(pond.group.children.filter(child => child.name.startsWith('IcedGingerbreadSkater'))).toHaveLength(3);
    const seen: { x: number; z: number }[] = [];
    for (let elapsed = 0; elapsed <= 24; elapsed += 0.5) {
      pond.update(0.5, elapsed);
      const { x, y, z } = pond.getTelemetry().skaterPos;
      expect(Math.hypot(x - POND_POSITION.x, z - POND_POSITION.z)).toBeLessThan(POND_RADIUS);
      expect(y).toBeGreaterThanOrEqual(ice.position.y);
      seen.push({ x, z });
    }
    expect(Math.hypot(seen[1].x - seen[0].x, seen[1].z - seen[0].z)).toBeGreaterThan(0.1);
    expect(Math.max(...seen.map(p => p.x)) - Math.min(...seen.map(p => p.x))).toBeGreaterThan(3.5);
    pond.dispose();
    expect(pond.group.parent).toBeNull();
    expect(disposals()).toBe(0);
  });
});

describe('cinnamon express', () => {
  it('runs an elevated closed loop clear of the plaza', () => {
    const curve = createTrainCurve();
    const start = curve.getPointAt(0);
    const end = curve.getPointAt(1);
    expect(start.distanceTo(end)).toBeLessThan(1e-6);
    for (let step = 0; step < 200; step++) {
      const point = curve.getPointAt(step / 200);
      expect(Math.hypot(point.x, point.z)).toBeGreaterThan(12);
      expect(point.y - getTerrainHeight(point.x, point.z)).toBeGreaterThan(1.6);
    }
  });

  it('hits the upward wafer deck top around the whole loop including the seam', () => {
    const train = createCinnamonExpress(materials());
    try {
      const deck = train.group.getObjectByName('WaferTrestleDeck') as Mesh;
      train.group.updateMatrixWorld(true);
      const positions = deck.geometry.getAttribute('position');
      const vertex = (row: number, offset: number) => new Vector3(
        positions.getX(row * 4 + offset),
        positions.getY(row * 4 + offset),
        positions.getZ(row * 4 + offset),
      );
      const raycaster = new Raycaster();
      const down = new Vector3(0, -1, 0);
      for (let segment = 0; segment < 360; segment += 1) {
        const left0 = vertex(segment, 0);
        const right0 = vertex(segment, 1);
        const left1 = vertex(segment + 1, 0);
        const right1 = vertex(segment + 1, 1);
        for (const triangle of [[left0, left1, right0], [right0, left1, right1]]) {
          const centroid = triangle[0].clone().add(triangle[1]).add(triangle[2]).multiplyScalar(1 / 3);
          raycaster.set(new Vector3(centroid.x, centroid.y + 1, centroid.z), down);
          const hit = raycaster.intersectObject(deck, false)[0];
          if (!hit) throw new Error(`no WaferTrestleDeck hit at segment ${segment}`);
          expect(Math.abs(hit.point.y - centroid.y)).toBeLessThanOrEqual(1e-5);
          expect(hit.face!.normal.y).toBeGreaterThan(0.9);
        }
      }
    } finally {
      train.dispose();
    }
  });

  it('advances the locomotive and two carriages while steam rises and fades', () => {
    const shared = materials();
    const disposals = sharedMaterialDisposals(shared);
    const train = createCinnamonExpress(shared);
    const locomotive = train.group.getObjectByName('GingerbreadPeppermintLocomotive')!;
    const carriages = train.group.children.filter(child => child.name.startsWith('CandyCarriage'));
    expect(carriages).toHaveLength(2);
    expect(locomotive.getObjectByName('GlowingHeadlamp')).toBeDefined();
    const wheel = locomotive.getObjectByName('PeppermintCandyWheel')!.parent!;
    const progress = train.getTelemetry().trainProgress;
    const position = locomotive.position.clone();
    const wheelAngle = wheel.rotation.x;
    train.update(0.5, 0.5);
    expect(train.getTelemetry().trainProgress).toBeGreaterThan(progress);
    expect(locomotive.position.distanceTo(position)).toBeGreaterThan(0.5);
    expect(wheel.rotation.x).not.toBe(wheelAngle);
    expect(locomotive.position.distanceTo(carriages[0].position)).toBeGreaterThan(1.2);
    expect(carriages[0].position.distanceTo(carriages[1].position)).toBeGreaterThan(1.2);

    const puffs = train.group.children.filter((child): child is Mesh => child.name.startsWith('MarshmallowSteamPuff'));
    const puff = puffs.find(item => item.visible)!;
    const height = puff.position.y;
    train.update(0.2, 0.7);
    expect(puff.position.y).toBeGreaterThan(height);
    for (let elapsed = 0.7; elapsed < 70; elapsed += 0.1) train.update(0.1, elapsed);
    expect(train.getTelemetry().trainProgress).toBeGreaterThan(1);
    expect(puffs.some(item => item.visible)).toBe(true);
    expect(puffs.filter(item => item.visible).every(item => (item.material as MeshPhysicalMaterial).opacity <= 0.62)).toBe(true);

    const before = train.getTelemetry().trainProgress;
    train.update(1, 71);
    const normal = train.getTelemetry().trainProgress - before;
    train.react();
    const boosted = train.getTelemetry().trainProgress;
    train.update(1, 72);
    expect(train.getTelemetry().trainProgress - boosted).toBeGreaterThan(normal);
    train.dispose();
    expect(disposals()).toBe(0);
  });
});

describe('snow system', () => {
  it('drifts within the diorama volume and thickens with blizzard energy', () => {
    const snow = createSnowSystem();
    const points = snow.group.getObjectByName('SnowfallParticles') as Points<BufferGeometry>;
    const positions = points.geometry.getAttribute('position');
    const firstY = positions.getY(0);
    snow.update(0.1, 0.1, 0);
    const calm = points.geometry.drawRange.count;
    expect(positions.getY(0)).not.toBe(firstY);
    snow.update(0.1, 0.2, 1);
    expect(points.geometry.drawRange.count).toBeGreaterThan(calm * 3);
    for (let elapsed = 0.3; elapsed < 30; elapsed += 0.1) snow.update(0.1, elapsed, 1);
    for (let index = 0; index < positions.count; index++) {
      expect(Math.abs(positions.getX(index))).toBeLessThanOrEqual(19);
      expect(Math.abs(positions.getZ(index))).toBeLessThanOrEqual(19);
      expect(positions.getY(index)).toBeGreaterThanOrEqual(0);
      expect(positions.getY(index)).toBeLessThanOrEqual(23);
    }
    let disposed = 0;
    points.geometry.addEventListener('dispose', () => disposed++);
    snow.dispose();
    expect(disposed).toBe(1);
  });
});
