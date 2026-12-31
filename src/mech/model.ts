import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MECH_HEIGHT, THRUSTER_PREFIX } from '../core/types';
import { createFallbackModel } from './fallback';

export interface MechModel {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  thrusters: THREE.Object3D[];
}

/** public/models/의 GLB를 불러온다. 실패하면 임시 메카를 height에 맞춰 줄여 쓴다 */
export async function loadModel(file: string, height: number, onProgress: (p: number) => void): Promise<MechModel> {
  let model: Omit<MechModel, 'thrusters'>;
  try {
    model = await loadGlb(file, onProgress);
  } catch (e) {
    console.warn(`${file}을 불러오지 못해 임시 모델을 사용한다:`, e instanceof Error ? e.message : e);
    model = createFallbackModel();
    model.root.scale.setScalar(height / MECH_HEIGHT);
  }
  onProgress(1);

  const thrusters: THREE.Object3D[] = [];
  model.root.traverse((o) => {
    // 다중 프리미티브의 자식 메시는 부모와 접두사가 같으므로 제외한다
    if (o.name.startsWith(THRUSTER_PREFIX) && !o.parent?.name.startsWith(THRUSTER_PREFIX)) thrusters.push(o);
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      // 스킨 메시는 바인드 포즈 기준 경계로 잘못 컬링될 수 있다
      if (o instanceof THREE.SkinnedMesh) o.frustumCulled = false;
    }
  });
  return { ...model, thrusters };
}

async function loadGlb(file: string, onProgress: (p: number) => void): Promise<Omit<MechModel, 'thrusters'>> {
  const base = `${import.meta.env.BASE_URL}models/`;
  const res = await fetch(`${base}${file}`);
  // 개발 서버는 없는 파일에 HTML을 200으로 돌려줄 수 있다
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`모델 없음 (${res.status})`);

  const total = Number(res.headers.get('content-length')) || 0;
  let buffer: ArrayBuffer;
  if (total && res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress(Math.min(loaded / total, 1) * 0.9);
    }
    buffer = await new Blob(chunks).arrayBuffer();
  } else {
    buffer = await res.arrayBuffer();
  }

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, base);
  return { root: gltf.scene, clips: gltf.animations };
}
