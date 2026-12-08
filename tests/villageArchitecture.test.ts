import { describe, expect, it } from 'bun:test';
import { BoxGeometry, BufferGeometry, Group, InstancedMesh, Material, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, TubeGeometry, Vector3 } from 'three';
import type { PatisserieMaterials } from '../src/materials/patisserieMaterials';
import { BAKERY_POSITION, COTTAGE_SLOTS } from '../src/math/villageLayout';
import { createClocktowerBakery } from '../src/scene/clocktowerBakery';
import { createCottages } from '../src/scene/cottages';
import { createCandyProps } from '../src/scene/candyProps';
import { batchStaticMeshes } from '../src/scene/batchStaticMeshes';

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

// Canvas artwork is checked in WebGL2; this stub only permits headless scene assembly.
function canvasStub() {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const gradient = { addColorStop() {} };
  const context = {
    clearRect() {}, fillRect() {}, fillText() {}, strokeText() {},
    beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {},
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  } });
  return () => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  };
}

function meshes(root: Group) {
  const result: Mesh[] = [];
  root.traverse(object => { if (object instanceof Mesh) result.push(object); });
  return result;
}

describe('clocktower bakery', () => {
  it('places the hero at its layout center and rotates actual sails continuously', () => {
    const restore = canvasStub();
    const bakery = createClocktowerBakery(materials());
    try {
      expect(bakery.group.position.toArray()).toEqual([BAKERY_POSITION.x, BAKERY_POSITION.y, BAKERY_POSITION.z]);
      const rotor = bakery.group.getObjectByName('FrostedWaferWindmillRotorAxisZ')!;
      expect(rotor.children.filter(child => child.name.startsWith('FrostedWaferSail'))).toHaveLength(4);
      bakery.update(0.25, 0.25);
      const first = bakery.getTelemetry().windmillAngle;
      bakery.update(0.25, 0.5);
      expect(bakery.getTelemetry().windmillAngle).toBeGreaterThan(first);
      expect(rotor.rotation.z).toBe(bakery.getTelemetry().windmillAngle);
      const normalDelta = bakery.getTelemetry().windmillAngle - first;
      bakery.react();
      bakery.update(0.25, 0.75);
      expect(bakery.getTelemetry().windmillAngle - first - normalDelta).toBeGreaterThan(normalDelta);
    } finally { bakery.dispose(); restore(); }
  });
});

describe('cottages', () => {
  it('surges owned window glass with smoke, decays smoothly, and retriggers while highlighted', () => {
    const shared = materials();
    const cottages = createCottages(shared);
    try {
      const windows = meshes(cottages.group).filter(mesh => mesh.name.includes('WarmStainedSugarGlass'));
      expect(windows.length).toBeGreaterThan(7);
      const window = windows[0];
      const original = window.material as MeshStandardMaterial;
      const baseline = original.emissiveIntensity;
      let disposed = 0;
      original.addEventListener('dispose', () => disposed++);
      const highlighted = original.clone();
      window.material = highlighted;
      const puff = meshes(cottages.group).find(mesh => mesh.name.startsWith('MarshmallowSmoke'))!;
      const calmScale = puff.scale.x;
      cottages.react();
      expect(original.emissiveIntensity).toBeGreaterThan(baseline * 2);
      expect(highlighted.emissiveIntensity).toBe(original.emissiveIntensity);
      cottages.update(0, 0);
      expect(puff.scale.x).toBeGreaterThan(calmScale);
      const peak = highlighted.emissiveIntensity;
      cottages.update(0.5, 0.5);
      expect(highlighted.emissiveIntensity).toBeLessThan(peak);
      expect(highlighted.emissiveIntensity).toBeGreaterThan(baseline);
      cottages.react();
      expect(highlighted.emissiveIntensity).toBe(peak);
      cottages.update(2, 2.5);
      expect(original.emissiveIntensity).toBe(baseline);
      expect(highlighted.emissiveIntensity).toBe(baseline);
      expect(Object.values(shared.candyGlass).every(glass => glass.emissiveIntensity === 1)).toBe(true);
      window.material = original;
      highlighted.dispose();
      cottages.dispose();
      expect(disposed).toBe(1);
    } finally { cottages.dispose(); }
  });

  it('builds seven distinct profiles inside the non-overlapping layout footprints', () => {
    const cottages = createCottages(materials());
    try {
      expect(cottages.group.children).toHaveLength(COTTAGE_SLOTS.length);
      expect(new Set(cottages.group.children.map(child => child.name)).size).toBe(7);
      cottages.group.updateMatrixWorld(true);
      cottages.group.children.forEach((cottage, index) => {
        const slot = COTTAGE_SLOTS[index];
        expect(cottage.position.x).toBe(slot.x);
        expect(cottage.position.z).toBe(slot.z);
        const inverse = cottage.matrixWorld.clone().invert();
        let maxRadius = 0;
        cottage.traverse(object => {
          if (!(object instanceof Mesh) || object.name.startsWith('MarshmallowSmoke')) return;
          const positions = object.geometry.getAttribute('position');
          const transform = new Matrix4().multiplyMatrices(inverse, object.matrixWorld);
          const point = new Vector3();
          const instanceMatrix = new Matrix4();
          const world = new Matrix4();
          const count = object instanceof InstancedMesh ? object.count : 1;
          for (let instance = 0; instance < count; instance++) {
            if (object instanceof InstancedMesh) {
              object.getMatrixAt(instance, instanceMatrix);
              world.multiplyMatrices(transform, instanceMatrix);
            } else world.copy(transform);
            for (let vertex = 0; vertex < positions.count; vertex++) {
              point.fromBufferAttribute(positions, vertex).applyMatrix4(world);
              maxRadius = Math.max(maxRadius, Math.hypot(point.x, point.z));
            }
          }
        });
        expect(maxRadius).toBeLessThanOrEqual(slot.radius);
        expect(cottage.getObjectByName('RearStainedSugarWindow')).toBeDefined();
        expect(cottage.getObjectByName('GingerbreadChimney')).toBeDefined();
        expect(meshes(cottage as Group).some(mesh => mesh.name.startsWith('BatchedThickIcing') || mesh.name.startsWith('BatchedPipedIcing') || mesh.name.startsWith('BatchedAFrameGable'))).toBe(true);
      });
    } finally { cottages.dispose(); }
  });

  it('raises marshmallow puffs and fades them across the chimney cycle', () => {
    const cottages = createCottages(materials());
    try {
      const puffs = meshes(cottages.group).filter(mesh => mesh.name.startsWith('MarshmallowSmoke'));
      expect(puffs).toHaveLength(35);
      const first = puffs[0];
      const y = first.position.y;
      const opacity = (first.material as MeshStandardMaterial).opacity;
      cottages.update(0.1, 0.1);
      expect(first.position.y).toBeGreaterThan(y);
      expect((first.material as MeshStandardMaterial).opacity).not.toBe(opacity);
      cottages.update(0.1, 60);
      expect(puffs.every(puff => Number.isFinite(puff.position.y))).toBe(true);
    } finally { cottages.dispose(); }
  });
});

describe('candy streetscape', () => {
  it('has six hooked lamps, three sagging garlands and twinkling fairy bulbs', () => {
    const props = createCandyProps(materials());
    try {
      expect(props.group.children.filter(child => child.name.startsWith('HookedCandyCaneLamp'))).toHaveLength(6);
      const garlands = meshes(props.group).filter(mesh => mesh.name.startsWith('SaggingFairyLightGarland'));
      expect(garlands).toHaveLength(3);
      for (const mesh of garlands) {
        const path = (mesh.geometry as TubeGeometry).parameters.path;
        expect(path.getPoint(0.5).y).toBeLessThan((path.getPoint(0).y + path.getPoint(1).y) / 2);
      }
      const bulb = props.group.getObjectByName('TwinklingFairyBulbs1') as Mesh;
      const material = bulb.material as MeshStandardMaterial;
      props.update(0.1, 0.1);
      const first = material.emissiveIntensity;
      props.update(0.1, 0.2);
      expect(material.emissiveIntensity).not.toBe(first);
      props.group.updateMatrixWorld(true);
      const point = new Vector3();
      const matrix = new Matrix4();
      for (const mesh of meshes(props.group)) {
        const positions = mesh.geometry.getAttribute('position');
        const instances = mesh instanceof InstancedMesh ? mesh.count : 1;
        for (let instance = 0; instance < instances; instance++) {
          if (mesh instanceof InstancedMesh) {
            mesh.getMatrixAt(instance, matrix);
            matrix.premultiply(mesh.matrixWorld);
          } else matrix.copy(mesh.matrixWorld);
          for (let vertex = 0; vertex < positions.count; vertex++) {
            point.fromBufferAttribute(positions, vertex).applyMatrix4(matrix);
            expect(point.z > 8 && Math.abs(point.x) < 5).toBe(false);
          }
        }
      }
    } finally { props.dispose(); }
  });
});

describe('architecture resource ownership', () => {
  it('batches static decorations at their world transforms but leaves moving subtrees alone', () => {
    const root = new Group();
    root.position.set(3, 2, -4);
    root.rotation.y = 0.6;
    const geometry = new BoxGeometry();
    const material = new MeshPhysicalMaterial();
    const staticMeshes = [new Mesh(geometry, material), new Mesh(geometry, material)];
    staticMeshes[0].position.set(1, 2, 3);
    staticMeshes[1].position.set(-2, 1, 4);
    staticMeshes[1].rotation.z = 0.7;
    staticMeshes[1].scale.set(2, 1, 0.5);
    const rotor = new Group();
    const sail = new Mesh(geometry, material);
    rotor.add(sail);
    root.add(...staticMeshes, rotor);
    root.updateMatrixWorld(true);
    const expected = staticMeshes.map(mesh => mesh.matrixWorld.clone());
    const dispose = batchStaticMeshes(root, [rotor]);
    const batch = root.children.find(child => child instanceof InstancedMesh) as InstancedMesh;
    expect(batch.count).toBe(2);
    expect(sail.parent).toBe(rotor);
    root.updateMatrixWorld(true);
    expected.forEach((world, index) => {
      const actual = new Matrix4();
      batch.getMatrixAt(index, actual);
      actual.premultiply(batch.matrixWorld);
      actual.elements.forEach((value, element) => expect(value).toBeCloseTo(world.elements[element], 5));
    });
    dispose();
    geometry.dispose();
    material.dispose();
  });

  it('disposes all owned geometry and instances without disposing shared materials', () => {
    const restore = canvasStub();
    const shared = materials();
    const modules = [createClocktowerBakery(shared), createCottages(shared), createCandyProps(shared)];
    const parent = new Group();
    let sharedDisposals = 0;
    const materialList = Object.values(shared).flatMap(value =>
      value instanceof Material ? [value] : Array.isArray(value) ? value : typeof value === 'object' ? Object.values(value) : []);
    materialList.forEach(material => material.addEventListener('dispose', () => sharedDisposals++));
    try {
      for (const module of modules) {
        parent.add(module.group);
        const geometry = new Set<BufferGeometry>();
        const instances: InstancedMesh[] = [];
        for (const mesh of meshes(module.group)) {
          geometry.add(mesh.geometry);
          if (mesh instanceof InstancedMesh) instances.push(mesh);
        }
        let geometryDisposals = 0;
        let instanceDisposals = 0;
        geometry.forEach(item => item.addEventListener('dispose', () => geometryDisposals++));
        instances.forEach(item => item.addEventListener('dispose', () => instanceDisposals++));
        module.dispose();
        expect(module.group.parent).toBeNull();
        expect(geometryDisposals).toBe(geometry.size);
        expect(instanceDisposals).toBe(instances.length);
      }
      expect(sharedDisposals).toBe(0);
    } finally { restore(); }
  });
});
