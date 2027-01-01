# 적 세력 '적조(赤潮)'

심해 생물을 본뜬 무인 기체들이다. 검붉은 갑각과 흑철 골조, 붉은 외눈, 아가미처럼 나란한 발광 틈이 공통 표식이다.

| 종류 | 이름 | 부품 정의 | 웹용 파일 |
|---|---|---|---|
| raider | 곰치 RT-2 | `scripts/raider.py` | `public/models/enemies/raider.glb` |
| lancer | 새치 RT-4 | `scripts/lancer.py` | `public/models/enemies/lancer.glb` |
| warden | 투구게 RT-9 | `scripts/warden.py` | `public/models/enemies/warden.glb` |

제작 순서(저장소 최상위, Git Bash). 모델링과 베이크 도구는 `assets/mech/scripts/`의 것을 함께 쓴다.

```bash
"/c/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P assets/enemies/scripts/make.py -- --id raider
bash assets/enemies/scripts/optimize.sh raider
bash assets/enemies/scripts/thumbs.sh raider
```

동작이나 발광만 바꿨다면 `make.py`에 `--skip-bake`를 붙인다. 형태를 바꾸면 UV가 달라지므로 붙이지 않는다.

- 재질은 장갑 `Enemy`, 눈과 무늬 `glow`, 칼날 `glow_blade`다. 메시 하나가 재질 수만큼 그려진다.
- `FX_Thruster_*`와 `FX_Muzzle_*`는 로컬 -Y가 분사·발사 방향이다.
- `Aim`에서 총구는 정확히 기체 정면(+Z)을 향한다.
