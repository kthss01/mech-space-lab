# 해태 HC-01

메카 네 대를 싣는 길이 300m의 강습 전함이다. 모델 전체를 Python 스크립트로 만들며, 모델링 도구는 `assets/mech/scripts/hs.py`와 `assets/ship/scripts/ship_parts.py`의 것을 가져다 쓴다.

| 스크립트 (`scripts/`) | 역할 |
|---|---|
| `carrier_tex.py` | 반복해서 까는 장갑판·기계 타일 텍스처 |
| `carrier_parts.py` | 부품 형태, 포탑과 추진기 위치, 사출구 치수 |
| `carrier_build.py` | 조립, 정점 색과 UV, 미리보기 렌더링 |
| `carrier_make.py` | 음영·반사광 베이크와 내보내기까지 전체 과정 |
| `optimize.sh` | 웹용 GLB 압축 |

300m 선체를 텍스처 한 장에 펼치면 가까이서 흐려지므로, 표면 무늬는 타일을 반복하고 도장색은 정점 색으로 넣는다. 선체 전체의 음영(`carrier_ao.png`)과 창문·유도등이 비추는 빛(`carrier_light.png`)은 두 번째 UV에 따로 굽는다. 그래서 게임에 조명을 더하지 않아도 불빛 둘레가 밝다.

## 다시 만들기

타일 텍스처를 바꿨을 때만 첫 두 줄을 실행한다. 전체 과정은 RTX 4060 Laptop에서 1분쯤 걸린다.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\5.3\python\bin\python.exe" assets/carrier/scripts/carrier_tex.py assets/carrier/textures plate
& "C:\Program Files\Blender Foundation\Blender 5.3\5.3\python\bin\python.exe" assets/carrier/scripts/carrier_tex.py assets/carrier/textures mech
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/carrier/scripts/carrier_make.py
```

그다음 Git Bash에서 `bash assets/carrier/scripts/optimize.sh`를 실행하면 `public/models/carrier.glb`가 갱신된다.

형태만 빠르게 볼 때(보기 이름은 `carrier_build.py`의 `VIEWS`에 있다):

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P assets/carrier/scripts/carrier_build.py -- --out preview --views quarter,prow,tower,stern
```

## 노드와 치수 (게임 좌표, +Z가 뱃머리)

- 사출구: 출구 면 z = 150, x = ±10, y = -6(바닥)..10. 안쪽 셔터 문은 z = 100. 바닥 레일은 x = ±3.15이며 0.25m 솟아 있다.
- `SOCKET_Launch`: 출구 바닥 가운데 (0, -6, 150).
- `Turret_Main_1`~`6`, `Turret_AA_01`~`20`, `Radar`: 로컬 Y축으로 돌리는 부품. 같은 종류는 메시를 함께 쓴다.
- `FX_Thruster_*`: 주 추진기 `Main` 4, 측면 `Nacelle` 2, 보조 `Vernier` 4. 로컬 -Y가 분사 방향이다.

바깥 크기를 바꾸면 `src/carrier/exterior.ts`의 `hullSpheres`(충돌)와 `createLights`(항법등)도 맞춘다.
