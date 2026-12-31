# Mech Space Lab

메카 로봇을 조종해 우주를 비행하고 행성에 착륙해 탐험하는 3D 웹게임.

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
| F | 착륙, 궤도로 이탈 |
| X | 제동 (우주) |
| Q / E | 롤 (우주) |
| H | 도움말 |

## 실행

```powershell
npm install
npm run dev
```

`http://localhost:5173/mech-space-lab/`을 연다. `?autostart=1`은 시작 화면을 건너뛰고, `?world=rocky`나 `?world=desert`는 해당 행성에서 시작한다. `main`에 푸시하면 GitHub Actions가 Pages에 배포한다.

## 구조

| 경로 | 내용 |
|---|---|
| `src/core/types.ts` | 모듈 사이의 공통 계약 |
| `src/mech/` | 메카 조종, 카메라, 애니메이션, 추진기 |
| `src/world/` | 우주, 행성, 정거장, 지표 |
| `src/ui/`, `src/gallery/` | HUD, 모델 갤러리 |
| `assets/mech/` | 메카 원본과 생성 스크립트 (`.blend`, `.fbx`, PNG 텍스처는 Git LFS) |
| `assets/mechs/` | 카펠라·돌멘·볼란스의 부품 정의와 원본 |
| `public/models/` | 웹용으로 최적화한 GLB |

Blender 설치와 모델 제작 방법은 [docs/setup.md](docs/setup.md)에 있다.
