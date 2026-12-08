import { describe, expect, it } from 'bun:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three';
import { createCameraDirector } from '../src/interaction/cameraDirector';
import { createLandmarkRaycaster } from '../src/interaction/raycaster';
import { createSnowSystem } from '../src/scene/snowSystem';
import { createSoundscape } from '../src/interaction/soundscape';

class TestCanvas extends EventTarget {
  style = { cursor: '', touchAction: '' };
  ownerDocument = new EventTarget();
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
  get element() { return this as unknown as HTMLCanvasElement; }
  pointer(type: string, x: number, y: number, isPrimary = true) {
    this.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, pointerId: isPrimary ? 1 : 2, isPrimary }));
  }
}

describe('landmark camera direction', () => {
  it('glides from the current pose, supports interruption, and smoothly resets', () => {
    const camera = new PerspectiveCamera(38, 1.6, 0.1, 200);
    const director = createCameraDirector(camera, new TestCanvas().element);
    const start = camera.position.clone();
    director.focus('bakery');
    expect(camera.position.distanceTo(start)).toBe(0);
    director.update(0.1);
    expect(camera.position.distanceTo(start)).toBeGreaterThan(0);
    expect(camera.position.distanceTo(start)).toBeLessThan(3);
    for (let i = 0; i < 40; i++) director.update(0.1);
    expect(director.controls.target.distanceTo(new Vector3(0, 5, -3.2))).toBeLessThan(0.01);
    director.focus('pond');
    director.update(0.2);
    const interrupted = camera.position.clone();
    director.focus('square');
    expect(camera.position.distanceTo(interrupted)).toBe(0);
    director.reset();
    expect(camera.position.distanceTo(interrupted)).toBe(0);
    for (let i = 0; i < 40; i++) director.update(0.1);
    expect(camera.position.distanceTo(start)).toBeLessThan(0.01);
    director.dispose();
  });

  it('moves during the tour and hands control back on manual interaction', () => {
    const camera = new PerspectiveCamera(38, 0.5, 0.1, 300);
    let manual = 0;
    const director = createCameraDirector(camera, new TestCanvas().element, () => manual++);
    director.setTour(true);
    const start = camera.position.clone();
    for (let i = 0; i < 100; i++) director.update(0.1);
    expect(camera.position.distanceTo(start)).toBeGreaterThan(1);
    director.controls.dispatchEvent({ type: 'start' });
    const stopped = camera.position.clone();
    director.update(0.1);
    expect(manual).toBe(1);
    expect(camera.position.distanceTo(stopped)).toBeLessThan(0.001);
    director.dispose();
  });
});

describe('canvas landmark selection', () => {
  it('highlights without mutating shared materials, rejects drags, and cleans up', () => {
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const group = new Group();
    const material = new MeshStandardMaterial();
    const mesh = new Mesh(new BoxGeometry(), material);
    group.add(mesh);
    group.updateMatrixWorld(true);
    const canvas = new TestCanvas();
    const selected: string[] = [];
    const picking = createLandmarkRaycaster(camera, canvas.element, [{ id: 'bakery', object: group }], id => selected.push(id));
    canvas.pointer('pointermove', 50, 50);
    picking.update();
    expect(picking.getTelemetry().hoveredLandmark).toBe('bakery');
    expect(material.emissiveIntensity).toBe(1);
    expect(material.emissive.getHex()).toBe(0);
    expect(mesh.material).not.toBe(material);
    canvas.pointer('pointerdown', 50, 50);
    canvas.pointer('pointerup', 50, 50);
    expect(selected).toEqual(['bakery']);
    canvas.pointer('pointerdown', 50, 50);
    canvas.pointer('pointermove', 70, 50);
    canvas.pointer('pointerup', 50, 50);
    expect(selected).toHaveLength(1);
    canvas.pointer('pointerdown', 50, 50);
    canvas.pointer('pointercancel', 50, 50);
    canvas.pointer('pointerup', 50, 50);
    expect(selected).toHaveLength(1);
    canvas.pointer('pointerdown', 50, 50);
    canvas.pointer('pointerdown', 50, 50, false);
    canvas.pointer('pointerup', 50, 50);
    expect(selected).toHaveLength(1);
    mesh.position.x = 20;
    canvas.pointer('pointerdown', 50, 50);
    canvas.pointer('pointerup', 50, 50);
    expect(selected).toHaveLength(1);
    picking.dispose();
    expect(mesh.material).toBe(material);
    canvas.pointer('pointerdown', 50, 50);
    canvas.pointer('pointerup', 50, 50);
    expect(selected).toHaveLength(1);
    mesh.geometry.dispose();
    material.dispose();
  });
});

describe('snow and sound interaction defaults', () => {
  it('swells the visible blizzard then settles continuously to calm', () => {
    const snow = createSnowSystem();
    expect(snow.getTelemetry().snowEnergy).toBe(0);
    for (let i = 0; i < 5; i++) snow.update(0.1, i / 10, 1);
    const peak = snow.getTelemetry().snowEnergy;
    expect(peak).toBeGreaterThan(0.5);
    snow.update(0.1, 0.6, 0);
    expect(snow.getTelemetry().snowEnergy).toBeLessThan(peak);
    expect(snow.getTelemetry().snowEnergy).toBeGreaterThan(0.1);
    for (let i = 0; i < 200; i++) snow.update(0.1, 0.7 + i / 10, 0);
    expect(snow.getTelemetry().snowEnergy).toBeLessThan(0.01);
    snow.dispose();
  });

  it('does not create WebAudio or synthesize notes before the first enable', () => {
    const sound = createSoundscape();
    sound.playLandmark('train');
    sound.update(20);
    expect(sound.getTelemetry().audioNodeCount).toBe(0);
    sound.dispose();
  });
});
