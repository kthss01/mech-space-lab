# 개발 환경과 모델 제작

## 필요한 프로그램 (Windows)

| 프로그램 | 확인한 버전 | 설치 |
|---|---|---|
| Blender | 5.3.1 | `winget install BlenderFoundation.Blender` 또는 https://www.blender.org/download/ |
| uv | winget 최신 | `winget install astral-sh.uv` |
| Node.js | 24.14 | https://nodejs.org/ |
| Git, Git LFS | 2.44, 3.4 | https://git-scm.com/ (Git LFS 포함) |

저장소를 받은 뒤 한 번 `git lfs install`을 실행한다.

## Blender MCP 연동

[mcp-for-blender](https://github.com/ahujasid/mcp-for-blender)(이전 이름 blender-mcp) 2.7.1을 쓴다.

1. Blender를 한 번 실행했다가 닫는다. 사용자 폴더가 있어야 애드온을 설치할 수 있다.
2. 애드온을 설치한다.

   ```powershell
   $addons = "$env:APPDATA\Blender Foundation\Blender\5.3\scripts\addons"; New-Item -ItemType Directory -Force $addons | Out-Null; uvx mcp-for-blender@2.7.1 install-addon --addons-dir $addons
   ```

3. Blender의 Edit → Preferences → Add-ons에서 **MCP for Blender**를 켠다. 이후 Blender를 열면 서버(포트 9876)가 자동으로 시작된다.
4. Claude Code는 저장소의 `.mcp.json`을 읽는다. 이 폴더에서 새 세션을 열고 `blender` 서버 사용을 승인한다. 원격 측정은 `DISABLE_TELEMETRY`로 껐다.

MCP는 Blender가 열려 있어야 동작하며 임의의 Python 코드를 실행할 수 있다. 작업 중인 파일은 먼저 저장한다. Meshy, Tripo 등 유료 생성 기능은 꺼 둔다.

## 메카 모델 제작

모델 전체를 Python 스크립트로 생성하므로 MCP 없이도 같은 결과를 만들 수 있다.

| 스크립트 (`assets/mech/scripts/`) | 역할 |
|---|---|
| `hs.py` | 단면 로프트, 패널, 홈, 노즐, 피스톤 등 모델링 도구 |
| `parts.py` | 부품 형태와 관절 위치 |
| `materials.py`, `bake.py` | PBR 재질과 텍스처 베이크 |
| `rig.py` | 골격, 피스톤 구속, 애니메이션 8종 |
| `make.py` | 전체 과정 실행 |
| `build.py`, `render.py` | 형태 미리보기, 완성 모델 렌더링 |
| `optimize.sh` | 웹용 GLB 압축 |

텍스처까지 다시 만든다. RTX 4060 Laptop에서 약 40초 걸린다.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/mech/scripts/make.py -- --size 4096
```

그다음 Git Bash에서 `bash assets/mech/scripts/optimize.sh`를 실행하면 `public/models/mech.glb`가 갱신된다. 애니메이션만 바꿨다면 `make.py`에 `--skip-bake`를 붙인다. 형태를 바꿨을 때는 UV가 달라지므로 붙이지 않는다.

형태만 빠르게 볼 때:

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/mech/scripts/build.py -- --out preview --views front,q,side,back
```

걷기와 달리기 클립의 보폭이나 주기를 바꾸면 `src/mech/controller.ts`의 `WALK_CLIP`, `RUN_CLIP`도 맞춘다.

Unreal Engine으로 옮길 때는 `assets/mech/fbx/mech.fbx`와 `assets/mech/textures/`를 쓴다. FBX는 아직 Unreal에서 확인하지 않았다.

## 조종사 모델 제작

`assets/pilot/scripts/`의 스크립트로 만든다. 모델링과 재질 도구는 `assets/mech/scripts/`의 것을 함께 쓴다.

| 스크립트 | 역할 |
|---|---|
| `pilot_parts.py` | 우주복 형태와 관절 위치 |
| `pilot_rig.py` | 골격, 애니메이션 8종 |
| `make.py` | 전체 과정 실행 |
| `optimize.sh` | 웹용 GLB 압축 |

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/pilot/scripts/make.py -- --size 2048 --samples 16
```

그다음 Git Bash에서 `bash assets/pilot/scripts/optimize.sh`를 실행하면 `public/models/pilot.glb`가 갱신된다. 형태만 빠르게 볼 때는 `--preview 폴더`를 붙인다.

걷기와 달리기 클립을 바꾸면 `src/pilot/controller.ts`의 `WALK_CLIP`, `RUN_CLIP`을, 앉은 자세의 골반 높이를 바꾸면 `SIT_HIP`을 맞춘다.

## 탈 수 있는 기체 추가

`src/vehicles/registry.ts`에 규격을 넣는다. GLB에 아래 이름이 있으면 탑승 연출이 그 자리를 쓰고, 없으면 기체 크기로 대체 위치를 정한다.

| 이름 | 내용 |
|---|---|
| `SOCKET_Board` | 조종사가 서는 바닥 지점 |
| `SOCKET_Seat` | 좌석. +Z가 앞을 향한다 |
| `Hatch` | 해치가 열리는 애니메이션 클립 |

## 기술 선택

Three.js를 그대로 쓴다. Babylon.js와 PlayCanvas는 물리와 편집기를 갖췄지만 지금은 필요하지 않고, 행성·지형·추진기 셰이더를 직접 다루기에는 Three.js가 가볍다. 전투 단계에서 강체 물리가 필요해지면 Rapier 추가를 먼저 검토한다.
