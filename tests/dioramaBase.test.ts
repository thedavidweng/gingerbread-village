import { describe, expect, it } from 'bun:test';
import { BufferGeometry, ExtrudeGeometry, InstancedMesh, Mesh, MeshPhysicalMaterial, Shape } from 'three';
import type { PatisserieMaterials } from '../src/materials/patisserieMaterials';
import { createDioramaBase } from '../src/scene/dioramaBase';

function installNameplateCanvasStub(): () => void {
  const scope = globalThis as unknown as { document?: unknown };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = {
    textAlign: 'center',
    textBaseline: 'middle',
    font: '',
    letterSpacing: '',
    fillStyle: '',
    fillText() {},
  };
  const canvas = { width: 0, height: 0, getContext: () => context };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement(tag: string) {
        if (tag !== 'canvas') throw new Error(`unexpected element: ${tag}`);
        return canvas;
      },
    },
  });
  return () => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete scope.document;
  };
}

function createMaterials(): PatisserieMaterials {
  const material = () => new MeshPhysicalMaterial();
  return {
    gingerbread: material(),
    icing: material(),
    peppermint: material(),
    wafer: material(),
    chocolate: material(),
    snow: material(),
    wood: material(),
    brass: material(),
    candyGlass: { honey: material(), amber: material(), ruby: material(), emerald: material() },
    gumdrops: Array.from({ length: 6 }, material),
    dispose() {},
  };
}

function sharedMaterials(materials: PatisserieMaterials): MeshPhysicalMaterial[] {
  return [
    materials.gingerbread,
    materials.icing,
    materials.peppermint,
    materials.wafer,
    materials.chocolate,
    materials.snow,
    materials.wood,
    materials.brass,
    ...Object.values(materials.candyGlass),
    ...materials.gumdrops,
  ];
}

function testSignShape(): Shape {
  const shape = new Shape();
  shape.moveTo(-0.62, 0);
  shape.lineTo(0.62, 0);
  shape.lineTo(0.62, 0.42);
  shape.absarc(0, 0.42, 0.62, 0, Math.PI, false);
  shape.lineTo(-0.62, 0);
  return shape;
}

describe('diorama base', () => {
  it('normalizes gingerbread sign cap UVs without changing side UVs', () => {
    const restoreDocument = installNameplateCanvasStub();
    const base = createDioramaBase(createMaterials());
    const reference = new ExtrudeGeometry(testSignShape(), {
      depth: 0.12,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 3,
      curveSegments: 24,
    });

    try {
      const biscuit = base.group.getObjectByName('Biscuit');
      expect(biscuit).toBeInstanceOf(Mesh);
      if (!(biscuit instanceof Mesh)) throw new Error('missing biscuit sign');

      const geometry = biscuit.geometry as BufferGeometry;
      const capGroup = geometry.groups.find((group) => group.materialIndex === 0);
      const sideGroup = geometry.groups.find((group) => group.materialIndex === 1);
      const referenceSideGroup = reference.groups.find((group) => group.materialIndex === 1);
      expect(capGroup).toBeDefined();
      expect(sideGroup).toBeDefined();
      expect(referenceSideGroup).toBeDefined();
      if (!capGroup || !sideGroup || !referenceSideGroup) throw new Error('missing extrusion groups');
      expect(sideGroup.start).toBe(referenceSideGroup.start);
      expect(sideGroup.count).toBe(referenceSideGroup.count);

      const uv = geometry.getAttribute('uv');
      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;
      for (let i = capGroup.start; i < capGroup.start + capGroup.count; i += 1) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
      expect(minU).toBeCloseTo(0, 8);
      expect(maxU).toBeCloseTo(1, 8);
      expect(minV).toBeCloseTo(0, 8);
      expect(maxV).toBeCloseTo(1, 8);

      const referenceUv = reference.getAttribute('uv');
      for (let i = sideGroup.start; i < sideGroup.start + sideGroup.count; i += 1) {
        expect(uv.getX(i)).toBeCloseTo(referenceUv.getX(i), 10);
        expect(uv.getY(i)).toBeCloseTo(referenceUv.getY(i), 10);
      }
    } finally {
      reference.dispose();
      base.dispose();
      restoreDocument();
    }
  });

  it('disposes all eight owned instanced meshes without disposing shared materials', () => {
    const restoreDocument = installNameplateCanvasStub();
    const materials = createMaterials();
    const base = createDioramaBase(materials);
    const instancedMeshes: InstancedMesh[] = [];
    base.group.traverse((object) => {
      if (object instanceof InstancedMesh) instancedMeshes.push(object);
    });
    expect(instancedMeshes).toHaveLength(8);

    const instancedDisposeEvents = new Map(instancedMeshes.map((mesh) => [mesh, 0]));
    for (const mesh of instancedMeshes) {
      mesh.addEventListener('dispose', () => {
        instancedDisposeEvents.set(mesh, instancedDisposeEvents.get(mesh)! + 1);
      });
    }
    let sharedMaterialDisposeEvents = 0;
    for (const material of sharedMaterials(materials)) {
      material.addEventListener('dispose', () => {
        sharedMaterialDisposeEvents += 1;
      });
    }

    base.dispose();
    expect([...instancedDisposeEvents.values()]).toEqual(Array(8).fill(1));
    expect(sharedMaterialDisposeEvents).toBe(0);
    restoreDocument();
  });
});
