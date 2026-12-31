import * as THREE from 'three';
import type { Disposer } from '../world/common';
import { rng } from '../world/noise';
import { canvasTexture, hazardTexture, panelTexture } from './kit';
import { HANGAR, MECH_BAYS, SHIP_PAD } from './layout';

/** 바닥 한 장에 철판 이음매와 모든 바닥 표식을 그린다 */
function floorTexture(disposer: Disposer, random: () => number): THREE.CanvasTexture {
  const PX = 16; // 1m당 픽셀
  const { width: W, depth: D } = HANGAR;
  const texture = canvasTexture(disposer, W * PX, D * PX, (g) => {
    g.fillStyle = '#565c66';
    g.fillRect(0, 0, W * PX, D * PX);
    for (let x = 0; x < W; x += 6) {
      for (let z = 0; z < D; z += 6) {
        const v = 78 + Math.floor(random() * 22);
        g.fillStyle = `rgb(${v},${v + 5},${v + 13})`;
        g.fillRect(x * PX + 1, z * PX + 1, 6 * PX - 2, 6 * PX - 2);
      }
    }
    // 긁힘과 얼룩
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(20,22,28,${0.04 + random() * 0.1})`;
      g.beginPath();
      g.ellipse(random() * W * PX, random() * D * PX, 4 + random() * 40, 2 + random() * 8, random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    // 여기부터는 월드 좌표(m)로 그린다
    g.save();
    g.translate((W / 2) * PX, (D / 2) * PX);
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
    const yellow = '#d9a21b';
    const white = '#cfd6e2';

    // 중앙 유도선
    for (const x of [-9, 9]) line(yellow, 0.5, [[x, 88], [x, -24]]);
    line(white, 0.3, [[0, 86], [0, -24]], [3, 2]);
    for (let z = 76; z > -20; z -= 20) line(white, 0.6, [[-3, z], [0, z - 3], [3, z]]);
    // 출입구 안전선
    for (let x = -46; x < 46; x += 4) {
      g.fillStyle = yellow;
      g.beginPath();
      g.moveTo(x, 88);
      g.lineTo(x + 2, 88);
      g.lineTo(x + 4, 83);
      g.lineTo(x + 2, 83);
      g.fill();
    }
    line(yellow, 0.4, [[-47, 82], [47, 82]]);
    label('위험 · 진공 구역', 0, 78, 3.2, yellow, Math.PI);

    // 메카 정비대
    MECH_BAYS.forEach((bay, i) => {
      const { x, z } = bay.position;
      g.fillStyle = 'rgba(30,34,44,0.55)';
      g.fillRect(x - 8, z - 8, 16, 16);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        line(yellow, 0.6, [[x + sx * 8, z + sz * 4], [x + sx * 8, z + sz * 8], [x + sx * 4, z + sz * 8]]);
      }
      g.strokeStyle = white;
      g.lineWidth = 0.25;
      g.beginPath();
      g.arc(x, z, 4.5, 0, Math.PI * 2);
      g.stroke();
      const inward = -Math.sign(x);
      label(`B${i + 1}`, x + inward * 11.5, z, 3.6, white, inward > 0 ? -Math.PI / 2 : Math.PI / 2);
      line(yellow, 0.25, [[x + inward * 14, z], [-inward * 9, z]], [1.5, 1]);
    });

    // 비행선 착륙 패드
    const { x: sx, z: sz } = SHIP_PAD.position;
    g.fillStyle = 'rgba(24,30,44,0.6)';
    g.fillRect(sx - 17, sz - 22, 34, 44);
    line(white, 0.6, [[sx - 17, sz - 22], [sx + 17, sz - 22], [sx + 17, sz + 22], [sx - 17, sz + 22], [sx - 17, sz - 22]]);
    line(yellow, 0.4, [[sx - 14, sz - 19], [sx + 14, sz - 19], [sx + 14, sz + 19], [sx - 14, sz + 19], [sx - 14, sz - 19]], [2, 1.2]);
    g.strokeStyle = '#4fb8d8';
    g.lineWidth = 0.7;
    g.beginPath();
    g.arc(sx, sz, 10, 0, Math.PI * 2);
    g.stroke();
    line('#4fb8d8', 0.7, [[sx - 4, sz - 5], [sx, sz + 6], [sx + 4, sz - 5]]);
    label('S1 · 함선 패드', sx, sz + 25.5, 2.8, white);

    // 작업 구역
    for (const [x0, x1, name] of [[-42, -20, '정비 작업장'], [20, 42, '승무원 대기']] as const) {
      line(yellow, 0.3, [[x0, -88], [x0, -73], [x1, -73], [x1, -88]], [1, 0.7]);
      label(name, (x0 + x1) / 2, -71.5, 1.6, yellow);
    }
    g.restore();
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** 콘솔 화면에 띄우는 계기 그림 */
function screenTexture(disposer: Disposer, random: () => number): THREE.CanvasTexture {
  return canvasTexture(disposer, 256, 128, (g) => {
    g.fillStyle = '#06141f';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#1d5a70';
    g.lineWidth = 1;
    for (let x = 0; x < 256; x += 16) g.strokeRect(x, -1, 0.5, 130);
    for (let y = 0; y < 128; y += 16) g.strokeRect(-1, y, 258, 0.5);
    g.strokeStyle = '#4fe0ff';
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 8; x <= 150; x += 8) g.lineTo(x, 40 + random() * 30);
    g.stroke();
    g.beginPath();
    g.arc(204, 44, 30, 0, Math.PI * 2);
    g.arc(204, 44, 17, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 5 === 0 ? '#ffb040' : '#38d890';
      g.fillRect(10 + i * 20, 118 - random() * 32, 12, 40);
    }
    g.fillStyle = '#bfefff';
    g.font = '11px monospace';
    g.fillText('ARGO DOCK CONTROL  ▸ NOMINAL', 8, 14);
  });
}

/** 컨테이너의 골진 옆면 */
function corrugatedTexture(disposer: Disposer): THREE.CanvasTexture {
  return canvasTexture(disposer, 256, 128, (g) => {
    g.fillStyle = '#d8d8d8';
    g.fillRect(0, 0, 256, 128);
    for (let x = 0; x < 256; x += 16) {
      g.fillStyle = '#a8a8a8';
      g.fillRect(x, 6, 6, 116);
      g.fillStyle = '#f4f4f4';
      g.fillRect(x + 6, 6, 2, 116);
    }
    g.strokeStyle = '#4a4a4a';
    g.lineWidth = 8;
    g.strokeRect(0, 0, 256, 128);
    g.fillStyle = '#2a2a2a';
    g.font = 'bold 20px monospace';
    g.fillText('ARGO  CGO-7', 60, 70);
  });
}

export function createMaterials(disposer: Disposer) {
  const random = rng(23);
  const std = (p: THREE.MeshStandardMaterialParameters) => disposer.add(new THREE.MeshStandardMaterial(p));
  const glow = (r: number, g: number, b: number) => disposer.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) }));
  const panel = panelTexture(disposer, random, 160);
  const screen = disposer.add(new THREE.MeshBasicMaterial({ map: screenTexture(disposer, random) }));
  screen.color.setScalar(1.5);

  return {
    floor: std({ map: floorTexture(disposer, random), metalness: 0.45, roughness: 0.5 }),
    wall: std({ map: panel, color: 0x8d96a8, metalness: 0.45, roughness: 0.62 }),
    hull: std({ map: panel, metalness: 0.6, roughness: 0.45 }),
    dark: std({ color: 0x333944, metalness: 0.7, roughness: 0.48 }),
    steel: std({ color: 0x8a919e, metalness: 0.85, roughness: 0.34 }),
    accent: std({ color: 0xc86a2a, metalness: 0.4, roughness: 0.45 }),
    yellow: std({ color: 0xd9a21b, metalness: 0.35, roughness: 0.5 }),
    red: std({ color: 0xb8352c, metalness: 0.3, roughness: 0.45 }),
    rubber: std({ color: 0x17181c, metalness: 0.1, roughness: 0.85 }),
    hazard: std({ map: hazardTexture(disposer), metalness: 0.3, roughness: 0.55 }),
    cargo: std({ map: corrugatedTexture(disposer), metalness: 0.4, roughness: 0.6 }),
    glass: std({ color: 0x86c8e0, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false }),
    screen,
    lamp: glow(2.3, 2.5, 2.8),
    warm: glow(2.4, 1.7, 0.85),
    cool: glow(0.45, 1.5, 2.2),
    green: glow(0.3, 2.2, 1.0),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
