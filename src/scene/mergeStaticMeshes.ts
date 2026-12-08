import { Mesh, Object3D } from 'three';
import type { BufferGeometry, Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Rigid multi-part models collapse to one mesh per material; moving subtrees stay independent. */
export function mergeStaticMeshes(root: Object3D, moving: Object3D[] = []): () => void {
  const excluded = new Set<Object3D>();
  moving.forEach(object => object.traverse(child => excluded.add(child)));
  const groups = new Map<string, Mesh[]>();
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  root.traverse(object => {
    if (!(object instanceof Mesh) || excluded.has(object) || Array.isArray(object.material) || (object as { isInstancedMesh?: boolean }).isInstancedMesh) return;
    const key = `${object.material.uuid}:${object.castShadow}:${object.receiveShadow}`;
    const list = groups.get(key);
    if (list) list.push(object);
    else groups.set(key, [object]);
  });
  const merged: BufferGeometry[] = [];
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    if (!geometry) throw new Error(`Cannot merge ${meshes[0].name}: incompatible geometry attributes`);
    const first = meshes[0];
    const item = new Mesh(geometry, first.material as Material);
    item.name = `Merged${first.name}`;
    item.castShadow = first.castShadow;
    item.receiveShadow = first.receiveShadow;
    meshes.forEach(mesh => mesh.removeFromParent());
    root.add(item);
    merged.push(geometry);
  }
  return () => merged.forEach(geometry => geometry.dispose());
}
