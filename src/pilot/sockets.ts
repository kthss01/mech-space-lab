import * as THREE from 'three';
import { BOARD_SOCKET, SEAT_SOCKET, type Vehicle, type World } from '../core/types';

export interface BoardingPoints {
  /** 줄을 잡거나 걸어 들어가기 시작하는 바닥 지점 */
  board: THREE.Vector3;
  /** 앉았을 때 엉덩이 위치 */
  seat: THREE.Vector3;
  /** 좌석이 바라보는 수평 방향 */
  facing: THREE.Vector3;
  /** 걸어서 타는 기체의 계단 맨 위. 계단이 없으면 null */
  stairs: THREE.Vector3 | null;
  /** 모델에 좌석 소켓이 있는지 */
  hasSeat: boolean;
}

/** 비행선 밑 계단의 경첩 노드. 계단 맨 위에 있다 */
const STAIRS_NODE = 'Ramp';

export const createPoints = (): BoardingPoints => ({ board: new THREE.Vector3(), seat: new THREE.Vector3(), facing: new THREE.Vector3(), stairs: null, hasSeat: false });

export const seatNode = (v: Vehicle) => v.object.getObjectByName(SEAT_SOCKET);

const quat = new THREE.Quaternion();

/**
 * 탑승 위치를 월드 좌표로 구한다. 좌석이 애니메이션을 따라 움직이므로 연출 중에는 매 프레임 부른다.
 * 소켓이 없는 모델은 가슴 높이의 좌석과 정면 바닥을 대신 쓴다.
 */
export function readPoints(v: Vehicle, world: World, out: BoardingPoints): BoardingPoints {
  const { spec, object } = v;
  object.updateWorldMatrix(true, true);
  const seat = seatNode(v);
  const board = object.getObjectByName(BOARD_SOCKET);
  out.hasSeat = !!seat;
  const stairs = object.getObjectByName(STAIRS_NODE);
  out.stairs = stairs ? stairs.getWorldPosition(out.stairs ?? new THREE.Vector3()) : null;
  if (seat) {
    seat.getWorldPosition(out.seat);
    out.facing.set(0, 0, 1).applyQuaternion(seat.getWorldQuaternion(quat));
  } else {
    object.localToWorld(out.seat.set(0, spec.height * 0.66, spec.height * 0.05));
    out.facing.set(0, 0, 1).applyQuaternion(object.getWorldQuaternion(quat));
  }
  out.facing.setY(0);
  if (out.facing.lengthSq() < 1e-4) out.facing.set(0, 0, 1);
  out.facing.normalize();
  if (board) board.getWorldPosition(out.board);
  else object.localToWorld(out.board.set(0, 0, spec.radius + 0.4));
  out.board.y = world.groundHeight(out.board.x, out.board.z) ?? out.board.y;
  return out;
}
