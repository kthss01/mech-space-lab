import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type LightingId = 'studio' | 'sun' | 'hangar';

export const LIGHTING_LABELS: Record<LightingId, string> = {
  studio: '스튜디오',
  sun: '태양광',
  hangar: '어두운 격납고',
};

interface Preset {
  background: number;
  environment: () => THREE.Scene;
  intensity: number;
  hemisphere: [number, number, number];
  key: [number, number, THREE.Vector3];
  rim: [number, number];
}

/** 태양광: 하늘 그라데이션과 작은 태양면으로 만든 환경 */
function sunSky(): THREE.Scene {
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir;
        void main() {
          vec3 ground = vec3(0.16, 0.12, 0.09);
          vec3 horizon = vec3(0.75, 0.78, 0.82);
          vec3 zenith = vec3(0.16, 0.3, 0.6);
          vec3 c = vDir.y < 0.0 ? mix(horizon, ground, smoothstep(0.0, 0.2, -vDir.y)) : mix(horizon, zenith, sqrt(vDir.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  const sun = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12), new THREE.MeshBasicMaterial());
  sun.material.color.setRGB(30, 27, 22);
  sun.position.set(25, 30, 20);
  scene.add(sky, sun);
  return scene;
}

/** 격납고: 어두운 상자 안의 길쭉한 천장 조명 */
function hangarRoom(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(
    new THREE.BoxGeometry(40, 20, 40),
    new THREE.MeshBasicMaterial({ color: 0x0b0d10, side: THREE.BackSide }),
  ));
  const panel = (color: number, power: number, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const material = new THREE.MeshBasicMaterial({ color });
    material.color.multiplyScalar(power);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  panel(0xdfe8ff, 5, 2, 0.2, 24, -8, 9.8, 0);
  panel(0xdfe8ff, 5, 2, 0.2, 24, 8, 9.8, 0);
  panel(0xffa54a, 3, 0.2, 2, 10, -19.8, -2, 0);
  return scene;
}

const PRESETS: Record<LightingId, Preset> = {
  studio: {
    background: 0x2a2e33, environment: () => new RoomEnvironment(), intensity: 0.9,
    hemisphere: [0xffffff, 0x33363a, 0.3], key: [0xffffff, 1.6, new THREE.Vector3(3, 5, 4)], rim: [0xbfd4ff, 0.8],
  },
  sun: {
    background: 0x6f87a6, environment: sunSky, intensity: 0.7,
    hemisphere: [0xb9d2ff, 0x5a4632, 0.3], key: [0xfff0d8, 3.4, new THREE.Vector3(5, 6, 4)], rim: [0xffffff, 0],
  },
  hangar: {
    background: 0x0c0e11, environment: hangarRoom, intensity: 0.9,
    hemisphere: [0x8090a8, 0x101010, 0.15], key: [0xdfe8ff, 1.1, new THREE.Vector3(-2, 6, 2)], rim: [0xffa54a, 1.4],
  },
};

/** 조명, 환경맵, 바닥을 관리한다 */
export function createStage(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const hemisphere = new THREE.HemisphereLight();
  const key = new THREE.DirectionalLight();
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0002;
  const rim = new THREE.DirectionalLight();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.35 }));
  floor.receiveShadow = true;
  const grid = new THREE.PolarGridHelper(1, 8, 4, 64, 0x808890, 0x808890);
  const gridMaterial = grid.material as THREE.Material;
  gridMaterial.transparent = true;
  gridMaterial.opacity = 0.22;
  const ground = new THREE.Group();
  ground.add(floor, grid);
  scene.add(hemisphere, key, key.target, rim, ground);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const cache = new Map<LightingId, THREE.Texture>();
  const center = new THREE.Vector3();
  let size = 5;
  let current: LightingId = 'studio';

  function placeLights(): void {
    const preset = PRESETS[current];
    key.position.copy(preset.key[2]).normalize().multiplyScalar(size * 3).add(center);
    key.target.position.copy(center);
    rim.position.set(-3, 2, -5).normalize().multiplyScalar(size * 3).add(center);
  }

  function setPreset(id: LightingId): void {
    current = id;
    const preset = PRESETS[id];
    let texture = cache.get(id);
    if (!texture) {
      const environment = preset.environment();
      texture = pmrem.fromScene(environment, 0.04).texture;
      environment.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      cache.set(id, texture);
    }
    scene.environment = texture;
    scene.environmentIntensity = preset.intensity;
    scene.background = new THREE.Color(preset.background);
    hemisphere.color.set(preset.hemisphere[0]);
    hemisphere.groundColor.set(preset.hemisphere[1]);
    hemisphere.intensity = preset.hemisphere[2];
    key.color.set(preset.key[0]);
    key.intensity = preset.key[1];
    rim.color.set(preset.rim[0]);
    rim.intensity = preset.rim[1];
    placeLights();
  }

  /** 모델 크기에 맞춰 바닥과 그림자 범위를 조정한다 */
  function fit(box: THREE.Box3): void {
    box.getCenter(center);
    size = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.01);
    ground.position.set(center.x, box.min.y, center.z);
    ground.scale.setScalar(size * 1.6);
    const cam = key.shadow.camera;
    cam.left = cam.bottom = -size * 1.5;
    cam.right = cam.top = size * 1.5;
    cam.near = size * 0.5;
    cam.far = size * 6;
    cam.updateProjectionMatrix();
    key.shadow.normalBias = size * 0.004;
    placeLights();
  }

  return { setPreset, fit, ground };
}
