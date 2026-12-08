import { describe, expect, it } from 'bun:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCameraDirector } from '../src/interaction/cameraDirector';

const PLINTH_RADIUS = 18.77;
const RIM_STEPS = 720;
const FIT_LIMIT = 1 / 1.15 + 0.0015;

type CameraDirector = ReturnType<typeof createCameraDirector>;

function fakeCanvas(): HTMLCanvasElement {
  const ownerDocument = {
    addEventListener() {},
    removeEventListener() {},
  };
  return {
    style: {},
    ownerDocument,
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    releasePointerCapture() {},
    getRootNode: () => ownerDocument,
  } as unknown as HTMLCanvasElement;
}

function createDirector(width: number, height: number) {
  const camera = new PerspectiveCamera(38, width / height, 0.1, 200);
  const director = createCameraDirector(camera, fakeCanvas());
  return { camera, director };
}

function settle(director: CameraDirector): void {
  for (let frame = 0; frame < 90; frame += 1) {
    director.update(1 / 60);
  }
}

function projectedRimExtent(camera: PerspectiveCamera): { horizontal: number; vertical: number } {
  camera.updateMatrixWorld();
  const point = new Vector3();
  let horizontal = 0;
  let vertical = 0;

  for (let step = 0; step < RIM_STEPS; step += 1) {
    const angle = (step / RIM_STEPS) * Math.PI * 2;
    const x = Math.cos(angle) * PLINTH_RADIUS;
    const z = Math.sin(angle) * PLINTH_RADIUS;
    for (let yStep = 0; yStep <= 8; yStep += 1) {
      const y = -2.6 + (yStep / 8) * (3 - -2.6);
      const projected = point.set(x, y, z).project(camera);
      horizontal = Math.max(horizontal, Math.abs(projected.x));
      vertical = Math.max(vertical, Math.abs(projected.y));
    }
  }

  return { horizontal, vertical };
}

function expectPlinthFits(camera: PerspectiveCamera, director: CameraDirector): void {
  const distance = camera.position.distanceTo(director.controls.target);
  const extent = projectedRimExtent(camera);
  expect(distance).toBeGreaterThan(110);
  expect(director.controls.maxDistance).toBeGreaterThanOrEqual(distance);
  expect(camera.far).toBeGreaterThan(director.controls.maxDistance + PLINTH_RADIUS);
  expect(extent.horizontal).toBeLessThanOrEqual(FIT_LIMIT);
  expect(extent.vertical).toBeLessThanOrEqual(FIT_LIMIT);
}

describe('camera director plinth fitting', () => {
  it('keeps the cold portrait fit outside the old clamp after repeated updates', () => {
    const { camera, director } = createDirector(320, 844);
    expect(director.controls).toBeInstanceOf(OrbitControls);

    settle(director);

    expectPlinthFits(camera, director);
    director.dispose();
  });

  it('keeps the plinth fitted after landscape resizes to portrait', () => {
    const { camera, director } = createDirector(1280, 720);
    settle(director);
    expect(director.controls.minDistance).toBe(25);
    expect(director.controls.maxDistance).toBe(110);

    director.resize(320, 844);
    settle(director);

    expectPlinthFits(camera, director);
    director.dispose();
  });

  it('keeps the reset portrait fit outside the clamp after repeated updates', () => {
    const { camera, director } = createDirector(320, 844);

    director.reset();
    settle(director);

    expectPlinthFits(camera, director);
    director.dispose();
  });
});
