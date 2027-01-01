import * as THREE from 'three';
import { canvasTexture, hazardTexture, panelTexture } from '../base/kit';
import type { Disposer } from '../world/common';
import { rng } from '../world/noise';
import { ELEVATOR, HANGAR, RACKS } from './layout';

const YELLOW = '#c8971c';
const WHITE = '#b9c2c4';

/** 바닥 한 장에 미끄럼 방지 갑판과 모든 표식을 그린다 */
function floorTexture(disposer: Disposer, random: () => number): THREE.CanvasTexture {
  const PX = 18; // 1m당 픽셀
  const W = HANGAR.width;
  const D = HANGAR.fore - HANGAR.aft;
  const texture = canvasTexture(disposer, W * PX, D * PX, (g) => {
    g.fillStyle = '#33393b';
    g.fillRect(0, 0, W * PX, D * PX);
    for (let x = 0; x < W; x += 4) {
      for (let z = 0; z < D; z += 5) {
        const v = 50 + Math.floor(random() * 14);
        g.fillStyle = `rgb(${v},${v + 6},${v + 7})`;
        g.fillRect(x * PX + 1, z * PX + 1, 4 * PX - 2, 5 * PX - 2);
      }
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = random() < 0.5 ? 'rgba(10,12,13,0.25)' : 'rgba(150,160,160,0.07)';
      g.fillRect(random() * W * PX, random() * D * PX, 2, 2);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(8,9,10,${0.06 + random() * 0.14})`;
      g.beginPath();
      g.ellipse(random() * W * PX, random() * D * PX, 6 + random() * 50, 2 + random() * 9, Math.PI / 2 + (random() - 0.5), 0, Math.PI * 2);
      g.fill();
    }
    // 여기부터는 월드 좌표(m)로 그린다
    g.translate((W / 2) * PX, -HANGAR.aft * PX);
    g.scale(PX, PX);
    const line = (color: string, width: number, pts: [number, number][], dash: number[] = []) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.beginPath();
      pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.stroke();
      g.setLineDash([]);
    };
    const label = (text: string, x: number, z: number, size: number, color: string, angle = 0) => {
      g.save();
      g.translate(x, z);
      g.rotate(angle);
      g.fillStyle = color;
      g.font = `bold ${size}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 0, 0);
      g.restore();
    };
    const stripes = (x0: number, z0: number, w: number, d: number, step = 1.4) => {
      g.save();
      g.beginPath();
      g.rect(x0, z0, w, d);
      g.clip();
      g.fillStyle = '#17191b';
      g.fillRect(x0, z0, w, d);
      g.fillStyle = YELLOW;
      for (let k = -d; k < w + d; k += step * 2) {
        g.beginPath();
        g.moveTo(x0 + k, z0);
        g.lineTo(x0 + k + step, z0);
        g.lineTo(x0 + k + step + d, z0 + d);
        g.lineTo(x0 + k + d, z0 + d);
        g.fill();
      }
      g.restore();
    };

    // 레일 홈과 통행 한계선
    g.fillStyle = '#16191b';
    g.fillRect(-3, -34, 6, HANGAR.fore + 34);
    for (const x of [-7.6, 7.6]) line(WHITE, 0.22, [[x, -62], [x, ELEVATOR.z - ELEVATOR.depth / 2 - 2]]);
    for (let z = -26; z < 26; z += 13) {
      for (const s of [-1, 1]) line(WHITE, 0.3, [[s * 4, z], [s * 5, z + 1.2], [s * 6, z]]);
    }
    // 승강기
    const ez = ELEVATOR.z - ELEVATOR.depth / 2;
    g.fillStyle = '#1b1f21';
    g.fillRect(-ELEVATOR.width / 2 - 1.2, ez - 1.2, ELEVATOR.width + 2.4, ELEVATOR.depth + 2.4);
    g.fillStyle = '#08090a';
    g.fillRect(-ELEVATOR.width / 2, ez, ELEVATOR.width, ELEVATOR.depth);
    label('승강기 · 정지선', 0, ez - 2.2, 1.3, YELLOW, Math.PI);
    // 거치대
    RACKS.forEach((rack, i) => {
      const { x, z } = rack.position;
      const s = -Math.sign(x);
      g.fillStyle = 'rgba(12,14,15,0.55)';
      g.fillRect(x - 3.8, z - 4, 7.6, 8);
      stripes(s > 0 ? x + 3.8 : x - 4.4, z - 4, 0.6, 8, 0.5);
      for (const dz of [-1.25, 1.25]) {
        g.strokeStyle = WHITE;
        g.lineWidth = 0.12;
        g.strokeRect(x - 1.5, z + dz - 0.75, 3, 1.5);
      }
      label(`0${i + 1}`, x + s * 6.1, z, 2, WHITE, s > 0 ? Math.PI / 2 : -Math.PI / 2);
    });
    // 탄약고
    stripes(-20, -33.5, 12, 0.6, 0.6);
    stripes(8, -33.5, 12, 0.6, 0.6);
    label('탄약 취급 구역', -14, -32, 1.1, '#a83a2c', Math.PI);
    label('화기 엄금', 14, -32, 1.1, '#a83a2c', Math.PI);
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** 콘솔 화면의 계기 그림 */
function screenTexture(disposer: Disposer, random: () => number): THREE.CanvasTexture {
  return canvasTexture(disposer, 256, 128, (g) => {
    g.fillStyle = '#0c0705';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#5a2a14';
    for (let x = 0; x < 256; x += 16) g.strokeRect(x, -1, 0.5, 130);
    for (let y = 0; y < 128; y += 16) g.strokeRect(-1, y, 258, 0.5);
    g.strokeStyle = '#ff9a4a';
    g.lineWidth = 2;
    // 전함 옆모습
    g.beginPath();
    for (const [x, y] of [[14, 62], [50, 50], [90, 50], [100, 36], [124, 36], [132, 50], [190, 50], [240, 58], [240, 72], [60, 78], [14, 62]]) g.lineTo(x, y);
    g.stroke();
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 5 === 0 ? '#ff4a30' : '#e0a050';
      g.fillRect(10 + i * 17, 122 - random() * 26, 10, 30);
    }
    g.fillStyle = '#ffd0a0';
    g.font = '11px monospace';
    g.fillText('HAETAE  CATAPULT CTRL / READY', 8, 15);
  });
}

/** 탄약 상자 옆면 */
function crateTexture(disposer: Disposer): THREE.CanvasTexture {
  return canvasTexture(disposer, 256, 128, (g) => {
    g.fillStyle = '#c9c9c0';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#55554e';
    g.lineWidth = 7;
    g.strokeRect(4, 4, 248, 120);
    g.fillStyle = '#8d8d84';
    for (const x of [62, 186]) g.fillRect(x, 0, 9, 128);
    g.fillStyle = '#26261f';
    g.font = 'bold 22px monospace';
    g.fillText('120MM', 86, 56);
    g.font = '15px monospace';
    g.fillText('HE-FRAG 6RD', 78, 80);
    g.fillStyle = '#c03a22';
    g.fillRect(14, 92, 36, 20);
  });
}

/** 표지판 모음. 한 장에 줄마다 하나씩 그리고, 판은 자기 줄의 UV만 쓴다 */
export const SIGNS = [
  ['거치대 01', 'ASTRA'], ['거치대 02', 'CAPELLA'], ['거치대 03', 'DOLMEN'], ['거치대 04', 'VOLANS'],
  ['해태 · 제1격납고', 'HAETAE  HANGAR DECK 1'], ['탄약고', '화기 엄금 · 정전기 주의'], ['상부 사출 갑판', '승강기 작동 중 접근 금지'], ['사출 갑판', 'CATAPULT 1 · 후류 주의'],
] as const;

function signAtlas(disposer: Disposer): THREE.CanvasTexture {
  return canvasTexture(disposer, 1024, SIGNS.length * 128, (g) => {
    SIGNS.forEach(([title, sub], i) => {
      const y = i * 128;
      const warn = i === 5 || i === 6;
      g.fillStyle = warn ? '#1a0d07' : '#0d1213';
      g.fillRect(0, y, 1024, 128);
      g.strokeStyle = g.fillStyle = warn ? '#ff8a3c' : '#d5e2e0';
      g.lineWidth = 5;
      g.strokeRect(8, y + 8, 1008, 112);
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.font = 'bold 66px sans-serif';
      g.fillText(title, 40, y + 66, 560);
      g.textAlign = 'right';
      g.font = '30px monospace';
      g.fillText(sub, 984, y + 68, 420);
    });
  });
}

/** SIGNS의 index번째 표지판 */
export function signPlane(index: number, width: number): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(width, width / 8);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (index + 1 - uv.getY(i)) / SIGNS.length);
  return geometry;
}

export function createMaterials(disposer: Disposer) {
  const random = rng(61);
  const std = (p: THREE.MeshStandardMaterialParameters) => disposer.add(new THREE.MeshStandardMaterial(p));
  const glow = (r: number, g: number, b: number) => disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) }));
  const panel = panelTexture(disposer, random, 165);
  const screen = disposer.add(new THREE.MeshBasicMaterial({ map: screenTexture(disposer, random) }));
  screen.color.setScalar(1.5);
  const sign = disposer.add(new THREE.MeshBasicMaterial({ map: signAtlas(disposer) }));
  sign.color.setScalar(1.25);

  return {
    floor: std({ map: floorTexture(disposer, random), metalness: 0.4, roughness: 0.55 }),
    wall: std({ map: panel, color: 0x66716f, metalness: 0.4, roughness: 0.66 }),
    hull: std({ map: panel, color: 0x95a09e, metalness: 0.5, roughness: 0.5 }),
    plate: std({ map: panel, color: 0x4a5254, metalness: 0.6, roughness: 0.5 }),
    gear: std({ color: 0x3d4548, metalness: 0.55, roughness: 0.55 }),
    frame: std({ color: 0x2a3033, metalness: 0.65, roughness: 0.5 }),
    steel: std({ color: 0x8b9296, metalness: 0.85, roughness: 0.34 }),
    yellow: std({ color: 0xb98a1c, metalness: 0.35, roughness: 0.55 }),
    red: std({ color: 0x8c2c22, metalness: 0.35, roughness: 0.5 }),
    olive: std({ map: crateTexture(disposer), metalness: 0.25, roughness: 0.7 }),
    brass: std({ color: 0xa8843c, metalness: 0.9, roughness: 0.32 }),
    rubber: std({ color: 0x131517, metalness: 0.1, roughness: 0.85 }),
    hazard: std({ map: hazardTexture(disposer), metalness: 0.3, roughness: 0.6 }),
    glass: std({ color: 0xffb890, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false }),
    screen, sign,
    /** 흰 작업등 */
    lamp: glow(2.3, 2.45, 2.5),
    /** 붉은 전투 조명 */
    battle: glow(1.5, 0.045, 0.025),
    amber: glow(2.5, 1.1, 0.2),
    cyan: glow(0.35, 1.3, 1.9),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
