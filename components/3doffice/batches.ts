import type * as T from "three";

/**
 * Share draw calls for the many painted details. The original meshes stay in
 * their joint hierarchies for picking. Only the moving matrices need copying.
 */
export function batchOffice(THREE: typeof T, scene: T.Scene, moving: T.Object3D[]) {
  const dynamic = new Set<T.Object3D>();
  for (const root of moving) root.traverse((node) => dynamic.add(node));
  const groups = new Map<string, T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>[]>();
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshLambertMaterial) ||
        node.material.transparent || node.material.map) return;
    const key = [node.geometry.uuid, node.castShadow, dynamic.has(node)].join(":");
    const list = groups.get(key) ?? [];
    list.push(node);
    groups.set(key, list);
  });
  const paint = new THREE.MeshLambertMaterial();
  const batches: T.InstancedMesh[] = [];
  const updates: (() => void)[] = [];
  for (const parts of groups.values()) {
    if (parts.length < 3) continue;
    const first = parts[0]!;
    const mesh = new THREE.InstancedMesh(first.geometry, paint, parts.length);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = true;
    parts.forEach((part, i) => {
      part.visible = false;
      mesh.setColorAt(i, part.material.color);
      mesh.setMatrixAt(i, part.matrixWorld);
    });
    if (dynamic.has(first)) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      updates.push(() => {
        parts.forEach((part, i) => mesh.setMatrixAt(i, part.matrixWorld));
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
    scene.add(mesh);
    batches.push(mesh);
  }
  return {
    update() {
      for (const root of moving) root.updateWorldMatrix(true, true);
      for (const update of updates) update();
    },
    dispose() {
      batches.forEach((mesh) => mesh.dispose());
      paint.dispose();
    },
  };
}
