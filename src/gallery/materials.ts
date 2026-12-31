import * as THREE from 'three';

export type ViewMode = 'default' | 'clay' | 'normal' | 'metalness' | 'roughness' | 'emissive';

export const VIEW_LABELS: Record<ViewMode, string> = {
  default: '기본',
  clay: '클레이',
  normal: '노멀',
  metalness: '금속도',
  roughness: '거칠기',
  emissive: '발광',
};

/** 금속도(B)·거칠기(G) 채널 값을 화면 밝기 그대로 보여 주는 재질 */
function channelMaterial(factor: number, map: THREE.Texture | null, channel: 'g' | 'b'): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ toneMapped: false, map });
  if (!map) {
    material.color.setRGB(factor, factor, factor, THREE.SRGBColorSpace);
    return material;
  }
  material.color.setRGB(factor, factor, factor, THREE.LinearSRGBColorSpace);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `diffuseColor.rgb = pow(diffuseColor.rgb * texture2D(map, vMapUv).${channel}, vec3(2.2));`,
    );
  };
  material.customProgramCacheKey = () => `channel-${channel}`;
  return material;
}

function createView(source: THREE.Material, mode: ViewMode, flat: boolean): THREE.Material {
  const s = source as THREE.MeshStandardMaterial;
  let view: THREE.Material;
  if (mode === 'clay') {
    view = new THREE.MeshStandardMaterial({ color: 0xb4b0a8, roughness: 0.75, metalness: 0, flatShading: flat });
  } else if (mode === 'normal') {
    view = new THREE.MeshNormalMaterial({ flatShading: flat, normalMap: s.normalMap ?? null });
    if (s.normalScale) (view as THREE.MeshNormalMaterial).normalScale.copy(s.normalScale);
  } else if (mode === 'metalness') {
    view = channelMaterial(s.metalness ?? 0, s.metalnessMap ?? null, 'b');
  } else if (mode === 'roughness') {
    view = channelMaterial(s.roughness ?? 1, s.roughnessMap ?? null, 'g');
  } else {
    const emissive = s.emissive?.clone().multiplyScalar(s.emissiveIntensity ?? 1) ?? new THREE.Color(0);
    view = new THREE.MeshBasicMaterial({ color: emissive, map: s.emissiveMap ?? null, toneMapped: false });
  }
  view.side = source.side;
  view.transparent = source.transparent;
  view.opacity = source.opacity;
  view.depthWrite = source.depthWrite;
  return view;
}

/** 모델의 원본 재질을 보관하고 보기 방식과 와이어프레임을 적용한다 */
export function createMaterialViewer(root: THREE.Object3D) {
  const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) originals.set(o, o.material);
  });
  const created: THREE.Material[] = [];

  function clearViews(): void {
    for (const m of created) m.dispose();
    created.length = 0;
  }

  return {
    apply(mode: ViewMode, wireframe: boolean): void {
      clearViews();
      const cache = new Map<string, THREE.Material>();
      for (const [mesh, original] of originals) {
        const flat = !mesh.geometry.attributes.normal;
        const convert = (source: THREE.Material): THREE.Material => {
          let result = source;
          if (mode !== 'default') {
            const key = `${source.uuid}-${flat}`;
            let view = cache.get(key);
            if (!view) {
              view = createView(source, mode, flat);
              cache.set(key, view);
              created.push(view);
            }
            result = view;
          }
          (result as THREE.MeshStandardMaterial).wireframe = wireframe;
          return result;
        };
        mesh.material = Array.isArray(original) ? original.map(convert) : convert(original);
      }
    },
    /** 모델을 버리기 전에 원본 재질로 되돌리고 GPU 자원을 해제한다 */
    dispose(): void {
      clearViews();
      const textures = new Set<THREE.Texture>();
      for (const [mesh, original] of originals) {
        mesh.material = original;
        mesh.geometry.dispose();
        if (mesh instanceof THREE.SkinnedMesh) mesh.skeleton.dispose();
        for (const material of [original].flat()) {
          for (const value of Object.values(material)) {
            if (value instanceof THREE.Texture) textures.add(value);
          }
          material.dispose();
        }
      }
      for (const texture of textures) {
        texture.dispose();
        (texture.image as ImageBitmap | undefined)?.close?.();
      }
    },
  };
}
