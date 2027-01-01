# Mech Space Lab

조종사가 되어 우주 기지나 우주전함에서 메카나 비행선에 올라타고, 사출기로 출발해 행성에 내려 탐험하는 3D 웹게임. 메카 네 종과 비행선 한 척을 탈 수 있다. 출격 작전에서는 경보가 울린 전함에서 사출되어 세 차례 몰려오는 적 편대를 막고 귀환한다.

- 플레이: https://kthss01.github.io/mech-space-lab/
- 모델 갤러리: https://kthss01.github.io/mech-space-lab/gallery.html

![아스트라 VX-01](assets/mech/renders/quarter.webp)

## 조작

| 키 | 동작 |
|---|---|
| W A S D | 이동 |
| 마우스 / 휠 | 시점 회전 / 확대·축소 |
| Space | 점프, 비행 중 상승 (공중에서 다시 누르면 비행) |
| C | 하강 |
| Shift | 달리기, 부스트 |
| V | 비행 전환 |
| G | 탑승, 하차 (연출 중에는 건너뛰기) |
| F | 착륙, 도킹, 궤도로 이탈, 격납고 어디서든 사출 |
| X | 제동 (우주) |
| Q / E | 롤 (우주) |
| 마우스 왼쪽 / 오른쪽 | 발사 / 조준 (메카). 빔 검을 들면 베기 / 막기 |
| R | 무기 교체 |
| T | 빔 검 꺼내기, 넣기 |
| 같은 이동 키 두 번 | 회피 기동 |
| N | 출격 작전 시작(전함 격납고) |
| M | 음소거 |
| H | 도움말 |

## 실행

```powershell
npm install
npm run dev
```

`http://localhost:5173/mech-space-lab/`을 연다. `?autostart=1`은 시작 화면을 건너뛰고, `?world=base`, `?world=carrier`, `?world=rocky`, `?world=desert`는 각각 우주 기지, 우주전함, 카르곤, 사하르에서 시작한다. 여기에 `&foot=1`을 붙이면 조종사로 걸어서, `&ground=1`을 붙이면 메카를 타고 지상에서 시작한다. `?world=carrier&foot=1&autostart=1&mission=1`은 출격 작전을 바로 시작한다. `main`에 푸시하면 GitHub Actions가 Pages에 배포한다.

## 구조

| 경로 | 내용 |
|---|---|
| `src/core/types.ts` | 모듈 사이의 공통 계약 |
| `src/mech/` | 메카 조종, 카메라, 애니메이션, 추진기 |
| `src/pilot/` | 조종사 조작, 탑승·하차 연출, 기체 주차 |
| `src/vehicles/` | 탈 수 있는 기체 목록과 생성 |
| `src/world/` | 우주, 행성, 정거장, 지표 |
| `src/base/` | 우주 기지 격납고와 사출기 |
| `src/carrier/` | 우주전함 해태의 외관, 격납고, 사출 갑판 |
| `src/game/` | 월드 이동, 대기권 돌파, 순항 |
| `src/weapons/`, `src/audio/` | 무기, 효과음 |
| `src/combat/`, `src/mission/` | 적과 내구도, 출격 작전의 진행과 화면 표시 |
| `src/ship/` | 비행선 조종 |
| `src/ui/`, `src/gallery/` | HUD, 모델 갤러리 |
| `assets/mech/` | 메카 원본과 생성 스크립트 (`.blend`, `.fbx`, PNG 텍스처는 Git LFS) |
| `assets/mechs/` | 카펠라·돌멘·볼란스의 부품 정의와 원본 |
| `assets/pilot/` | 조종사 원본과 생성 스크립트 |
| `public/models/` | 웹용으로 최적화한 GLB |

Blender 설치와 모델 제작 방법은 [docs/setup.md](docs/setup.md)에 있다.
