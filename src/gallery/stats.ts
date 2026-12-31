import * as THREE from 'three';

export interface ModelStats {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
}

export function collectStats(root: THREE.Object3D): ModelStats {
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geometry = o.geometry as THREE.BufferGeometry;
    const position = geometry.attributes.position;
    if (!position) return;
    const instances = o instanceof THREE.InstancedMesh ? o.count : 1;
    meshes += 1;
    vertices += position.count * instances;
    triangles += ((geometry.index?.count ?? position.count) / 3) * instances;
    for (const material of [o.material as THREE.Material | THREE.Material[]].flat()) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  return { triangles: Math.floor(triangles), vertices, meshes, materials: materials.size, textures: textures.size };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
