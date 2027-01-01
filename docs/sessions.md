# 병렬 세션 담당 구역

공통 계약은 `src/core/types.ts`에 있다. 담당이 아닌 파일은 고치지 않는다. 계약을 바꿔야 하면 항목을 추가만 하고 최종 보고에 적는다.

| 세션 | 담당 파일 | 개발 서버 포트 |
| --- | --- | --- |
| 조종사·탑승 | `src/main.ts`, `src/mech/`, `src/pilot/`, `src/ui/`, `src/core/`, `assets/pilot/` | 5181 |
| 메카 개선·추가 | `assets/mech/`, `assets/mechs/`, `public/models/`의 메카 파일 | 5182 |
| 무기 | `src/weapons/`, `assets/weapons/` | 5186 |
| 비행선 | `src/ship/`, `assets/ship/` | 5183 |
| 우주 기지 | `src/base/`, `src/world/station.ts`, `assets/base/` | 5184 |
| 행성 진입·지표 세부 | `src/game/travel.ts`, `src/world/`(station.ts 제외), `assets/props/` | 5185 |
| 효과음 | `src/audio/` | 5187 |
| 전함 외관 | `src/carrier/exterior.ts`, `assets/carrier/`, `public/models/carrier.glb` | 5191 |
| 전함 격납고·사출 | `src/carrier/`(exterior.ts 제외) | 5192 |
| 적 메카 모델 | `assets/enemies/`, `public/models/enemies/` | 5193 |
| 전투(적의 움직임·공격, 내구도, 전함 포) | `src/combat/`, `src/carrier/exterior.ts` | 5194 |
| 근접 무기 | `src/weapons/`, `assets/weapons/`, `public/models/weapons/` | 5195 |
| 작전 진행·화면 표시 | `src/mission/`, `src/ui/`, `src/main.ts`, `src/mech/controller.ts` | 5180 |

## 여러 세션이 한 줄씩 더하는 파일

`src/main.ts`(탑승 세션이 주인, 다른 세션은 연결 몇 줄만), `src/vehicles/registry.ts`, `public/models/models.json`, `src/world/index.ts`, `src/world/space.ts`의 `destinations`. 자기 항목만 더하거나 고치고, 정렬이나 서식은 바꾸지 않는다.

## 공통 규칙

- 단위 1 = 1m, Y가 위, 정면은 로컬 +Z(Blender에서는 -Y), 원점은 바닥 중앙.
- 탑승 소켓은 `SOCKET_Board`와 `SOCKET_Seat`, 해치 클립은 `Hatch`, 추진기 소켓은 `FX_Thruster_*`(로컬 -Y가 분사 방향), 무기 소켓은 `SOCKET_HandR`·`HandL`·`ShoulderR`·`ShoulderL`, 총구는 `FX_Muzzle_*`.
- 모델은 Blender Python 스크립트로 만들고 `assets/mech/scripts/hs.py`의 도구를 다시 쓴다. 유료 3D 생성 서비스는 쓰지 않는다.
- 디자인은 독창적으로 만든다. 기존 애니메이션·게임의 기체, 로고, 이름을 따라 하지 않는다.
- 웹용 GLB는 meshopt와 WebP로 압축하고 기체 하나에 4MB 이하로 한다.
- 조작 키: F 상호작용(착륙·이탈·도킹), G 탑승·하차, 마우스 왼쪽 발사, 오른쪽 조준, R 무기 교체, T 근접 무기.
- GPU 메모리가 8GB이므로 4K 베이크 전에 다른 `blender.exe`가 돌고 있는지 확인하고 겹치지 않게 한다.
- 자기 브랜치에 커밋하고 `main`에는 푸시하지 않는다. 통합은 처음 세션에서 한다.
