# 두루미 HT-28

메카 한 대를 싣는 길이 30m의 수송·탐사선이다. 모델 전체를 Python 스크립트로 만들며, 모델링 도구(`hs.py`)와 UV 펼치기(`bake.py`)는 `assets/mech/scripts/`의 것을 가져다 쓴다.

| 스크립트 (`scripts/`) | 역할 |
|---|---|
| `ship_parts.py` | 부품 형태, 회전축 위치 |
| `ship_materials.py`, `ship_bake.py` | PBR 재질과 텍스처 베이크 |
| `ship_rig.py` | 노드 계층, 소켓, 클립 |
| `ship_make.py` | 전체 과정 실행 |
| `ship_build.py`, `ship_render.py` | 형태 미리보기, 완성 모델 렌더링 |
| `optimize.sh` | 웹용 GLB 압축 |

## 다시 만들기

4K 베이크는 GPU 메모리를 많이 쓴다. 다른 `blender.exe`가 실행 중이면 끝난 뒤에 시작한다.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/ship/scripts/ship_make.py -- --size 4096
```

그다음 Git Bash에서 `bash assets/ship/scripts/optimize.sh`를 실행하면 `public/models/ship.glb`가 갱신된다. 클립이나 소켓만 바꿨다면 `ship_make.py`에 `--skip-bake`를 붙인다.

형태만 빠르게 볼 때:

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/ship/scripts/ship_build.py -- --out preview --views q,side,back
```

## 노드

- `SOCKET_Board`: 열린 램프의 끝에서 0.9m 앞 바닥. 램프를 올라가는 방향을 본다.
- `SOCKET_Seat`: 조종석에 앉은 조종사의 엉덩이 위치.
- `FX_Thruster_*`: `Main`과 `Aux`는 전진, `LiftF`와 `LiftB`는 수직 이착륙, `RCS_*`는 자세 제어. 로컬 -Y가 분사 방향이다.
- 클립 `Hatch`: 0초 램프 닫힘, 끝 열림. 클립 `Gear`: 0초 다리 접힘, 끝 펼침.

착륙 다리의 위치(`LEG_PIVOT`, `LEG_SHIFT`)를 바꾸면 `src/ship/controller.ts`의 `FEET`도 맞춘다.
