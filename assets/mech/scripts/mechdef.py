"""제작할 기체를 고른다. `--mech <id>`가 없으면 아스트라(assets/mech), 있으면 assets/mechs/<id>/parts.py를 쓴다.

parts.py가 갖춰야 하는 것
  J        관절 위치(왼쪽, +X). 필수: hips spine chest neck head thigh shin foot toe clav upper fore hand fing1 fing2 thumb pauldron
           선택: skirt_f skirt_s skirt_b binder binder_tip
  BUILD    부품 함수 목록, SIDED 좌우로 복사할 모듈 이름
  PISTONS  {이름: (실린더 뼈, 로드 뼈, A, B)}
  THRUSTERS [(이름, 뼈, 위치, 분사 방향)]
  SOCKETS  [(이름, 뼈, 위치, 정면, 위)]
  HATCH    [(뼈, (x, y, z)도, 시작, 끝)] 0..1 구간에서 그 각도까지 연다
선택: BONES(가운데 추가 뼈), BONES_S(좌우 추가 뼈), PALETTE, POSE(동작 값), pose_extra(p, clip, t)
"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
_a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ID = _a[_a.index('--mech') + 1] if '--mech' in _a else 'mech'
ROOT = os.path.dirname(HERE) if ID == 'mech' else os.path.normpath(os.path.join(HERE, '..', '..', 'mechs', ID))
sys.path.insert(0, HERE)
if ID != 'mech': sys.path.insert(0, ROOT)
import parts
