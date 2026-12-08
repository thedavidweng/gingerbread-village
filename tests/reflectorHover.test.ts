import { describe, expect, it, spyOn } from 'bun:test';
import { BoxGeometry, CircleGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, ShaderMaterial } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { createLandmarkRaycaster } from '../src/interaction/raycaster';

class TestCanvas extends EventTarget {
  style = { cursor: '', touchAction: '' };
  ownerDocument = new EventTarget();
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
  get element() { return this as unknown as HTMLCanvasElement; }
  pointer(type: string, x: number, y: number, isPrimary = true) {
    this.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, pointerId: isPrimary ? 1 : 2, isPrimary }));
  }
}

describe('reflector hover highlighting', () => {
  it('leaves reflector and shader materials untouched while highlighting standard siblings', () => {
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 5;
    camera.updateMatrixWorld();

    const reflector = new Reflector(new CircleGeometry(0.7, 32), { textureWidth: 64, textureHeight: 64 });
    reflector.position.z = 0.6;
    const reflectorMaterial = reflector.material as ShaderMaterial;
    const reflectorTexture = reflectorMaterial.uniforms.tDiffuse.value;
    const standardMaterial = new MeshStandardMaterial();
    const standard = new Mesh(new BoxGeometry(), standardMaterial);
    const shaderMaterial = new ShaderMaterial();
    const mixedStandardMaterial = new MeshStandardMaterial();
    const mixedMaterials = [shaderMaterial, mixedStandardMaterial];
    const mixed = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), mixedMaterials);
    mixed.position.x = 2;
    const shader = new Mesh(mixed.geometry, shaderMaterial);
    shader.position.x = -2;
    const root = new Group();
    root.add(standard, reflector, mixed, shader);
    root.updateMatrixWorld(true);

    const reflectorClone = spyOn(reflectorMaterial, 'clone');
    const shaderClone = spyOn(shaderMaterial, 'clone');
    const mixedStandardClone = spyOn(mixedStandardMaterial, 'clone');
    const standardClone = spyOn(standardMaterial, 'clone');
    const expectShaderMeshesIntact = () => {
      expect(reflector.material).toBe(reflectorMaterial);
      expect((reflector.material as ShaderMaterial).uniforms.tDiffuse.value).toBe(reflectorTexture);
      expect(mixed.material).toBe(mixedMaterials);
      expect(shader.material).toBe(shaderMaterial);
    };

    const canvas = new TestCanvas();
    const picking = createLandmarkRaycaster(camera, canvas.element, [{ id: 'pond', object: root }], () => {});
    for (let cycle = 0; cycle < 3; cycle += 1) {
      canvas.pointer('pointermove', 50, 50);
      picking.update();
      expect(picking.getTelemetry().hoveredLandmark).toBe('pond');
      expectShaderMeshesIntact();
      expect(standard.material).not.toBe(standardMaterial);
      expect((standard.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(standardMaterial.emissiveIntensity);
      canvas.pointer('pointerleave', 50, 50);
      picking.update();
      expect(picking.getTelemetry().hoveredLandmark).toBe(null);
      expectShaderMeshesIntact();
      expect(standard.material).toBe(standardMaterial);
    }

    expect(reflectorClone.mock.calls).toHaveLength(0);
    expect(shaderClone.mock.calls).toHaveLength(0);
    expect(mixedStandardClone.mock.calls).toHaveLength(0);
    expect(standardClone.mock.calls.length).toBeGreaterThan(0);

    picking.dispose();
    reflector.dispose();
    reflector.geometry.dispose();
    standard.geometry.dispose();
    mixed.geometry.dispose();
    standardMaterial.dispose();
    shaderMaterial.dispose();
    mixedStandardMaterial.dispose();
  });
});
