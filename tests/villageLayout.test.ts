import { describe, expect, it } from 'bun:test';
import {
  BAKERY_POSITION,
  COTTAGE_SLOTS,
  DIORAMA_RADIUS,
  MIN_COTTAGE_SPACING,
  POND_POSITION,
  POND_RADIUS,
  TRAIN_CONTROL_POINTS,
  getSkaterPosition,
  getTerrainHeight,
} from '../src/math/villageLayout';

function horizontalDistance(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

describe('cottage slots', () => {
  it('exposes the fixed layout constants', () => {
    expect(DIORAMA_RADIUS).toBe(18);
    expect(MIN_COTTAGE_SPACING).toBe(4.6);
    expect(POND_RADIUS).toBe(3.4);
  });

  it('provides seven deterministic cottage slots with unique ids', () => {
    expect(COTTAGE_SLOTS).toHaveLength(7);
    expect(new Set(COTTAGE_SLOTS.map((slot) => slot.id)).size).toBe(7);

    for (const slot of COTTAGE_SLOTS) {
      expect(slot.radius).toBe(2.3);
      expect(Number.isFinite(slot.x)).toBe(true);
      expect(Number.isFinite(slot.z)).toBe(true);
      expect(Number.isFinite(slot.rotation)).toBe(true);
      expect(Math.hypot(slot.x, slot.z)).toBeGreaterThanOrEqual(8.8);
      expect(Math.hypot(slot.x, slot.z)).toBeLessThanOrEqual(10.6);
    }
  });

  it('keeps every cottage pair non-overlapping', () => {
    for (let i = 0; i < COTTAGE_SLOTS.length; i += 1) {
      for (let j = i + 1; j < COTTAGE_SLOTS.length; j += 1) {
        expect(horizontalDistance(COTTAGE_SLOTS[i], COTTAGE_SLOTS[j])).toBeGreaterThanOrEqual(
          MIN_COTTAGE_SPACING,
        );
      }
    }
  });

  it('keeps cottage, landmark, and train control footprints inside the island', () => {
    for (const slot of COTTAGE_SLOTS) {
      expect(Math.hypot(slot.x, slot.z) + slot.radius).toBeLessThanOrEqual(DIORAMA_RADIUS);
    }

    expect(Math.hypot(POND_POSITION.x, POND_POSITION.z) + POND_RADIUS).toBeLessThanOrEqual(
      DIORAMA_RADIUS,
    );
    for (const point of TRAIN_CONTROL_POINTS) {
      expect(Math.hypot(point.x, point.z)).toBeLessThanOrEqual(DIORAMA_RADIUS);
    }
  });

  it('keeps cottage footprints out of the bakery and pond footprints', () => {
    for (const slot of COTTAGE_SLOTS) {
      expect(horizontalDistance(slot, BAKERY_POSITION)).toBeGreaterThanOrEqual(slot.radius + 2.3);
      expect(horizontalDistance(slot, POND_POSITION)).toBeGreaterThanOrEqual(
        slot.radius + POND_RADIUS,
      );
    }
  });

  it('places the bakery and pond at their fixed centers', () => {
    expect(BAKERY_POSITION.x).toBe(0);
    expect(BAKERY_POSITION.z).toBe(-3.2);
    expect(POND_POSITION.x).toBeCloseTo(0.4);
    expect(POND_POSITION.z).toBeCloseTo(4.2);
    expect(Number.isFinite(BAKERY_POSITION.y)).toBe(true);
    expect(Number.isFinite(POND_POSITION.y)).toBe(true);
  });
});

describe('terrain', () => {
  it('returns finite low snow heights across the island', () => {
    for (let x = -DIORAMA_RADIUS; x <= DIORAMA_RADIUS; x += 1.5) {
      for (let z = -DIORAMA_RADIUS; z <= DIORAMA_RADIUS; z += 1.5) {
        if (Math.hypot(x, z) > DIORAMA_RADIUS) continue;
        const y = getTerrainHeight(x, z);
        expect(Number.isFinite(y)).toBe(true);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(1.6);
      }
    }
  });

  it('changes smoothly over small distances', () => {
    const base = getTerrainHeight(2.4, -5.2);
    for (const [x, z] of [
      [2.401, -5.2],
      [2.4, -5.199],
      [2.395, -5.195],
    ]) {
      expect(Math.abs(getTerrainHeight(x, z) - base)).toBeLessThan(0.02);
    }
  });
});

describe('train control loop', () => {
  function sampleClosedLoop(t: number) {
    const count = TRAIN_CONTROL_POINTS.length;
    const wrapped = ((t % 1) + 1) % 1;
    const scaled = wrapped * count;
    const index = Math.floor(scaled);
    const fraction = scaled - index;
    const a = TRAIN_CONTROL_POINTS[index % count];
    const b = TRAIN_CONTROL_POINTS[(index + 1) % count];

    return {
      x: a.x + (b.x - a.x) * fraction,
      y: a.y + (b.y - a.y) * fraction,
      z: a.z + (b.z - a.z) * fraction,
    };
  }

  it('has periodic control points in the required annulus', () => {
    expect(TRAIN_CONTROL_POINTS.length).toBeGreaterThanOrEqual(8);

    for (const point of TRAIN_CONTROL_POINTS) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
      expect(Number.isFinite(point.z)).toBe(true);
      const radius = Math.hypot(point.x, point.z);
      expect(radius).toBeGreaterThanOrEqual(12.2);
      expect(radius).toBeLessThanOrEqual(15.2);
    }
  });

  it('samples as a closed loop across the end boundary', () => {
    const start = sampleClosedLoop(0);
    const end = sampleClosedLoop(1);
    expect(end.x).toBeCloseTo(start.x, 10);
    expect(end.y).toBeCloseTo(start.y, 10);
    expect(end.z).toBeCloseTo(start.z, 10);

    for (const t of [-0.37, 0, 0.11, 0.5, 0.93, 1, 1.42]) {
      const point = sampleClosedLoop(t);
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
      expect(Number.isFinite(point.z)).toBe(true);
    }
  });
});

describe('skater path', () => {
  it('stays within the pond for normalized times and phases', () => {
    for (const phase of [0, 0.7, -2.1]) {
      for (let step = 0; step <= 100; step += 1) {
        const point = getSkaterPosition(step / 100, phase);
        expect(Number.isFinite(point.x)).toBe(true);
        expect(Number.isFinite(point.y)).toBe(true);
        expect(Number.isFinite(point.z)).toBe(true);
        expect(horizontalDistance(point, POND_POSITION)).toBeLessThanOrEqual(POND_RADIUS + 1e-9);
      }
    }
  });

  it('forms a closed figure eight rather than a static point', () => {
    const start = getSkaterPosition(0);
    const end = getSkaterPosition(1);
    expect(end.x).toBeCloseTo(start.x, 10);
    expect(end.y).toBeCloseTo(start.y, 10);
    expect(end.z).toBeCloseTo(start.z, 10);

    const samples = Array.from({ length: 101 }, (_, index) => getSkaterPosition(index / 100));
    const xs = samples.map((point) => point.x);
    const zs = samples.map((point) => point.z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3.5);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(1.8);
  });
});
