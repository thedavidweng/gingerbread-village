import { Color, Mesh, Raycaster, ShaderMaterial, Vector2, type Camera, type Material, type Object3D } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { LandmarkId } from '../state/villageState';

const HIGHLIGHT_COLOR = new Color(0xffd78a);
const HIGHLIGHT_MIX = 0.42;
const HIGHLIGHT_INTENSITY_BOOST = 0.45;
const CLICK_SLOP_PIXELS = 5;

type Landmark = {
  id: LandmarkId;
  object: Object3D;
};

type HighlightRecord = {
  mesh: Mesh;
  original: Material | Material[];
  clones: Material[];
};

function effectivelyVisible(object: Object3D): boolean {
  for (let current: Object3D | null = object; current; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}

function meshCanRender(mesh: Mesh): boolean {
  if (!effectivelyVisible(mesh)) return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials.some((material) => material.visible);
}

function cloneHighlightMaterial(material: Material): Material {
  const clone = material.clone();
  const emissiveMaterial = clone as Material & { emissive?: unknown; emissiveIntensity?: number };
  if (emissiveMaterial.emissive instanceof Color) {
    emissiveMaterial.emissive.lerp(HIGHLIGHT_COLOR, HIGHLIGHT_MIX);
    emissiveMaterial.emissiveIntensity = (emissiveMaterial.emissiveIntensity ?? 1) + HIGHLIGHT_INTENSITY_BOOST;
  }
  return clone;
}

export function createLandmarkRaycaster(
  camera: Camera,
  canvas: HTMLCanvasElement,
  landmarks: ReadonlyArray<Landmark>,
  onSelect: (id: LandmarkId) => void,
) {
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const owners = new Map<Object3D, LandmarkId>();
  const landmarkById = new Map<LandmarkId, Object3D[]>();
  const roots: Object3D[] = [];

  for (const landmark of landmarks) {
    owners.set(landmark.object, landmark.id);
    if (!landmarkById.has(landmark.id)) landmarkById.set(landmark.id, []);
    landmarkById.get(landmark.id)!.push(landmark.object);
    if (!roots.includes(landmark.object)) roots.push(landmark.object);
  }

  const originalCursor = canvas.style.cursor ?? '';
  const highlights: HighlightRecord[] = [];
  let hoveredLandmark: LandmarkId | null = null;
  let pointerInside = false;
  let pointerDown: { x: number; y: number; id: number; exceeded: boolean } | null = null;
  let disposed = false;

  function clearHighlight(): void {
    for (const record of highlights) {
      record.mesh.material = record.original;
      for (const clone of record.clones) clone.dispose();
    }
    highlights.length = 0;
  }

  function applyHighlight(root: Object3D): void {
    root.traverse((object) => {
      if (!(object instanceof Mesh) || !meshCanRender(object)) return;
      const original = object.material;
      // Shader uniforms can own live render targets, which material.clone() duplicates.
      if (object instanceof Reflector || (Array.isArray(original) ? original : [original]).some(material => material instanceof ShaderMaterial)) return;
      if (Array.isArray(original)) {
        const clones = original.map(cloneHighlightMaterial);
        object.material = clones;
        highlights.push({ mesh: object, original, clones });
      } else {
        const clone = cloneHighlightMaterial(original);
        object.material = clone;
        highlights.push({ mesh: object, original, clones: [clone] });
      }
    });
  }

  function setHovered(id: LandmarkId | null): void {
    if (id === hoveredLandmark) return;
    clearHighlight();
    hoveredLandmark = id;
    if (id !== null) {
      landmarkById.get(id)!.forEach(applyHighlight);
    }
    canvas.style.cursor = id === null ? originalCursor : 'pointer';
  }

  function ownerFor(object: Object3D): LandmarkId | null {
    for (let current: Object3D | null = object; current; current = current.parent) {
      const owner = owners.get(current);
      if (owner !== undefined) return owner;
    }
    return null;
  }

  function pick(): LandmarkId | null {
    camera.updateMatrixWorld();
    for (const root of roots) root.updateWorldMatrix(true, true);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(roots, true);
    for (const hit of hits) {
      if (!(hit.object instanceof Mesh) || !meshCanRender(hit.object)) continue;
      const owner = ownerFor(hit.object);
      if (owner !== null) return owner;
    }
    return null;
  }

  function canvasRect(): { left: number; top: number; width: number; height: number } {
    return canvas.getBoundingClientRect();
  }

  function updatePointer(event: PointerEvent): void {
    const rect = canvasRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    pointerInside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
    pointer.set((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
  }

  function onPointerMove(event: PointerEvent): void {
    updatePointer(event);
    if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > CLICK_SLOP_PIXELS) {
      pointerDown.exceeded = true;
    }
  }

  function onPointerDown(event: PointerEvent): void {
    if (!event.isPrimary) {
      pointerDown = null;
      return;
    }
    updatePointer(event);
    pointerDown = event.button === 0 && pointerInside
      ? { x: event.clientX, y: event.clientY, id: event.pointerId, exceeded: false }
      : null;
  }

  function onPointerUp(event: PointerEvent): void {
    updatePointer(event);
    if (event.button !== 0) return;
    const down = pointerDown;
    pointerDown = null;
    if (!down || event.pointerId !== down.id || !pointerInside) return;
    const movement = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    if (down.exceeded || movement > CLICK_SLOP_PIXELS) return;
    const selected = pick();
    if (selected !== null) onSelect(selected);
  }

  function onPointerCancel(): void {
    pointerDown = null;
  }

  function onPointerLeave(): void {
    pointerInside = false;
    pointerDown = null;
    setHovered(null);
  }

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);

  return {
    update(): void {
      if (disposed) return;
      setHovered(pointerInside ? pick() : null);
    },

    getTelemetry(): { hoveredLandmark: LandmarkId | null } {
      return { hoveredLandmark };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      clearHighlight();
      hoveredLandmark = null;
      canvas.style.cursor = originalCursor;
    },
  };
}
