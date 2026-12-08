import { Group, InstancedMesh, Matrix4, Mesh, Object3D } from 'three';

/** Repeated baked decorations share one draw call; moving subtrees remain independent. */
export function batchStaticMeshes(root: Group, moving: Object3D[] = []): () => void {
  const excluded = new Set<Object3D>();
  moving.forEach(object => object.traverse(child => excluded.add(child)));
  const batches = new Map<string, Mesh[]>();
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  root.traverse(object => {
    if (!(object instanceof Mesh) || object instanceof InstancedMesh || excluded.has(object) || Array.isArray(object.material)) return;
    const key = `${object.geometry.uuid}:${object.material.uuid}:${object.castShadow}:${object.receiveShadow}`;
    const batch = batches.get(key);
    if (batch) batch.push(object);
    else batches.set(key, [object]);
  });
  const instances: InstancedMesh[] = [];
  const matrix = new Matrix4();
  for (const meshes of batches.values()) {
    if (meshes.length < 2) continue;
    const first = meshes[0];
    const instance = new InstancedMesh(first.geometry, first.material, meshes.length);
    instance.name = `Batched${first.name}`;
    instance.castShadow = first.castShadow;
    instance.receiveShadow = first.receiveShadow;
    meshes.forEach((mesh, index) => {
      matrix.multiplyMatrices(inverse, mesh.matrixWorld);
      instance.setMatrixAt(index, matrix);
      mesh.removeFromParent();
    });
    instance.instanceMatrix.needsUpdate = true;
    instance.computeBoundingSphere();
    root.add(instance);
    instances.push(instance);
  }
  return () => instances.forEach(instance => instance.dispose());
}
