export const DIORAMA_RADIUS = 18;
export const MIN_COTTAGE_SPACING = 4.6;
export const POND_RADIUS = 3.4;

type Point3D = {
  readonly x: number;
  readonly y: number;
  readonly z: number;
};

type CottageSlot = {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly rotation: number;
  readonly radius: 2.3;
};

const freezePoint = (x: number, y: number, z: number): Point3D => Object.freeze({ x, y, z });

export const COTTAGE_SLOTS: readonly CottageSlot[] = Object.freeze(
  [
    { id: 'cottage-1', x: 9, z: 0, rotation: 3.142 },
    { id: 'cottage-2', x: 7.212, z: 7.212, rotation: -2.356 },
    { id: 'cottage-3', x: -6.576, z: 6.576, rotation: -0.785 },
    { id: 'cottage-4', x: -10.6, z: 0, rotation: 0 },
    { id: 'cottage-5', x: -6.364, z: -6.364, rotation: 0.785 },
    { id: 'cottage-6', x: 0, z: -10.4, rotation: 1.571 },
    { id: 'cottage-7', x: 6.788, z: -6.788, rotation: 2.356 },
  ].map((slot) => Object.freeze({ ...slot, radius: 2.3 as const })),
);

export const BAKERY_POSITION = freezePoint(0, getTerrainHeight(0, -3.2), -3.2);
export const POND_POSITION = freezePoint(0.4, getTerrainHeight(0.4, 4.2), 4.2);

const TRAIN_POINT_COUNT = 16;
const round3 = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const TRAIN_CONTROL_POINTS: readonly Point3D[] = Object.freeze(
  Array.from({ length: TRAIN_POINT_COUNT }, (_, index) => {
    const angle = (index / TRAIN_POINT_COUNT) * Math.PI * 2;
    const radius = 13.65 + 0.55 * Math.sin(angle * 2 + 0.7) + 0.25 * Math.cos(angle * 3 - 0.4);
    const x = round3(radius * Math.cos(angle));
    const z = round3(radius * Math.sin(angle));
    return freezePoint(x, getTerrainHeight(x, z) + 0.12, z);
  }),
);

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getTerrainHeight(x: number, z: number): number {
  const radius = Math.hypot(x, z);
  const rollingSnow =
    0.22 * Math.sin(x * 0.43 + 1.1) * Math.cos(z * 0.31 - 0.6) +
    0.14 * Math.sin((x + z) * 0.57) +
    0.09 * Math.cos((x - z) * 0.74);
  const edgeDrift = 0.34 * smoothstep(10.5, 16.5, radius);

  return 0.52 + rollingSnow + edgeDrift;
}

export function getSkaterPosition(t: number, phase = 0): Point3D {
  const angle = t * Math.PI * 2 + phase;
  return {
    x: POND_POSITION.x + 2.2 * Math.sin(angle),
    y: POND_POSITION.y,
    z: POND_POSITION.z + 1.35 * Math.sin(angle * 2),
  };
}
