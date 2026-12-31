"""두루미 HT-28의 부품 정의. 왼쪽(+X)만 만들고 오른쪽은 ship_build.py가 대칭 복사한다.

좌표: Blender 기준 Z가 위, 기수는 -Y, 원점은 착륙한 상태의 바닥 중앙.
어두운 골조(core) 위에 두께가 있는 장갑판(skin)을 틈을 두고 덮어 판 이음을 실제 형태로 만든다.
"""
import math, random
from mathutils import Euler, Matrix, Vector
import hs
from hs import *

EXTRA = ['hazard', 'lamp', 'navred', 'navgreen', 'screen', 'cushion', 'heat']
for _n in EXTRA:
    if _n not in hs.M: hs.M[_n] = len(hs.MATS); hs.MATS.append(_n)

R = lambda x=0, y=0, z=0: Euler((math.radians(x), math.radians(y), math.radians(z)))
rnd = random.Random(28)

# 움직이는 부품의 회전축. ship_rig.py와 공유한다
RAMP_HINGE = V(0, -1.4, 2.2)
RAMP_LEN = 4.9
LEG_PIVOT = V(2.95, -7.8, 2.75)      # 앞다리. 뒷다리는 LEG_SHIFT만큼 뒤에 있다
LEG_SHIFT = 13.0
ANKLE = V(2.95, -7.8, .34)
DOOR_X = (.66, 2.02)                 # 다리 중심에서 덮개 경첩까지의 거리와 높이
WHEEL_Y = (-8.35, -4.35)             # 앞다리 수납부의 y 범위

TEXTS = {}   # 글자 정점 그룹 이름 → (중심, 글자의 가로축). 대칭 복사 때 글자를 바로 뒤집는 데 쓴다


def text(module, bone, s, at, size, rot, *a, **k):
    """hs.text에 글자의 실제 가로축을 함께 남긴다. 월드 축으로 뒤집으면 비스듬한 면에서 글자 한쪽이 묻힌다"""
    o = hs.text(module, bone, s, at, size, rot, *a, **k); g = o.vertex_groups[-1]; g.name = f'TXT_{len(TEXTS)}'
    TEXTS[g.name] = (Vector(at), (rot.to_matrix() @ Vector((1, 0, 0))).normalized()); return o


LOW = set()   # 겉에서 거의 보이지 않아 텍스처를 적게 주는 오브젝트


# ---------- 기체 단면과 장갑판 ----------
# 단면: y, 허리 반폭, 윗면 반폭, 아랫면 반폭, 바닥 z, 허리 아래 z, 허리 위 z, 천장 z
BODY = [(-8.4, 2.75, 1.75, 2.0, 2.5, 3.6, 5.7, 7.3), (-6.6, 3.3, 2.05, 2.4, 2.2, 3.5, 5.9, 7.55), (-1.4, 3.4, 2.1, 2.5, 2.2, 3.5, 6.0, 7.65),
        (4.6, 3.4, 2.1, 2.5, 2.2, 3.5, 6.0, 7.65), (8.4, 3.3, 2.05, 2.35, 2.4, 3.6, 5.95, 7.5), (10.4, 3.0, 1.9, 2.0, 2.9, 3.9, 5.8, 7.15)]
NOSE = [(-15.3, .62, .42, .4, 3.5, 3.75, 4.1, 4.3), (-14.5, 1.2, .8, .75, 3.15, 3.6, 4.3, 4.62), (-12.4, 1.95, 1.38, 1.25, 2.8, 3.5, 4.7, 5.05),
        (-10.2, 2.4, 1.78, 1.65, 2.55, 3.45, 5.0, 5.3), (-8.3, 2.6, 1.9, 1.8, 2.45, 3.4, 5.15, 5.4)]
FAC = {'top': (0, 1), 'uc': (1, 2), 'side': (2, 3), 'lc': (3, 4), 'bot': (4, 5)}


def ring8(s):
    y, w, wt, wb, zb, zl, zh, zt = s
    return [V(-wt, y, zt), V(wt, y, zt), V(w, y, zh), V(w, y, zl), V(wb, y, zb), V(-wb, y, zb), V(-w, y, zl), V(-w, y, zh)]


def at_y(st, y):
    for a, b in zip(st, st[1:]):
        if a[0] - 1e-6 <= y <= b[0] + 1e-6:
            k = (y - a[0]) / (b[0] - a[0])
            return tuple(p + (q - p) * k for p, q in zip(a, b))
    return st[0] if y < st[0][0] else st[-1]


def surf(st, fac, y, a):
    r = ring8(at_y(st, y)); i, j = FAC[fac]
    return r[i].lerp(r[j], a)


def slab(pts, n, module, mat='white', t=.1, cut=(0, 0, 0, 0), gap=.022, bv=.022, post=None, under=.07, xf=None):
    """평면 사각 윤곽을 틈만큼 줄이고 모서리를 잘라 두께 t의 장갑판으로 만든다. post(bm, n)에서 세부를 넣는다"""
    pts = [V(*p) for p in pts]; n = V(*n).normalized(); m = len(pts); c = sum(pts, V(0, 0, 0)) / m
    # 변마다 안쪽으로 gap만큼 옮긴다
    q = []
    for i in range(m):
        e0 = (pts[i] - pts[i - 1]).normalized(); e1 = (pts[(i + 1) % m] - pts[i]).normalized()
        i0 = n.cross(e0); i1 = n.cross(e1)
        if i0.dot(c - pts[i]) < 0: i0 = -i0
        if i1.dot(c - pts[i]) < 0: i1 = -i1
        b = i0 + i1; q.append(pts[i] + b * (gap / max(.25, 1 + i0.dot(i1))))
    out = []
    for i in range(m):
        k = cut[i] if i < len(cut) else 0
        if k:
            d0 = q[i - 1] - q[i]; d1 = q[(i + 1) % m] - q[i]
            out += [q[i] + d0.normalized() * min(k, d0.length * .45), q[i] + d1.normalized() * min(k, d1.length * .45)]
        else: out.append(q[i])
    bm = loft([[p - n * under for p in out], [p + n * t for p in out]])
    # 골조를 향한 뒷면은 보이지 않으므로 지운다
    bm.normal_update()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.dot(n) < -.9], context='FACES_ONLY')
    return add(bm, module, module, mat, bv, post=(lambda b: post(b, n)) if post else None, xf=xf)


def skin(st, fac, y0, y1, a0=0., a1=1., module='side', **k):
    """단면 목록이 만드는 기체 표면의 한 구획에 장갑판을 덮는다. a는 면을 가로지르는 비율(위→아래)"""
    p = [surf(st, fac, y0, a0), surf(st, fac, y1, a0), surf(st, fac, y1, a1), surf(st, fac, y0, a1)]
    n = (p[2] - p[0]).cross(p[1] - p[3]).normalized(); c = sum(p, V(0, 0, 0)) / 4
    if n.dot(c - V(0, c.y, 4.8 if st is BODY else 4.1)) < 0: n = -n
    return slab(p, n, module, **k)


def label(st, fac, y, a, s, size, mat='decal', off=.135, module='side', n=None, at=None):
    """기체 표면에 붙는 표식. 진행 방향의 반대쪽(+Y)으로 읽힌다"""
    if at is None:
        p, q, r_ = surf(st, fac, y - .2, a), surf(st, fac, y + .2, a), surf(st, fac, y, min(1, a + .1)); x = (q - p).normalized(); n = x.cross(p - r_).normalized(); at = surf(st, fac, y, a)
    else: x, n, at = V(0, 1, 0), V(*n).normalized(), V(*at)
    z = n; yv = z.cross(x).normalized(); rot = Matrix((x, yv, z)).transposed().to_euler()
    text(module, module, s, at + n * off, size, rot, mat)


def split(bm, co, no):
    """면을 나누기만 한다. 뒤이은 인셋이 칸마다 따로 적용된다"""
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=V(*co), plane_no=V(*no), dist=1e-4); bm.normal_update()


def tops(bm, n, amin=.1):
    bm.normal_update()
    return sorted((f for f in bm.faces if f.normal.dot(n) > .97 and f.calc_area() > amin), key=lambda f: -f.calc_area())


def panels(cols=(), rows=(), pick=.6, mat=None, rim='frame', t=.07, depth=-.022, alt=None, lines=(), seed=0, amin=.12):
    """장갑판 표면을 y 평면(cols)과 z 평면(rows)으로 나누고 일부 칸을 파거나 띄운다. lines는 홈을 팔 y 위치"""
    r = random.Random(seed * 7 + 3)
    def f(b, n):
        for y in cols: split(b, (0, y, 0), (0, 1, 0))
        for z in rows: split(b, (0, 0, z), (0, 0, 1)) if abs(n.z) < .95 else split(b, (z, 0, 0), (1, 0, 0))
        fs = [f_ for f_ in tops(b, n, amin) if r.random() < pick]
        if fs:
            bmesh.ops.inset_individual(b, faces=fs, thickness=t, depth=0, use_even_offset=True)
            q = bmesh.ops.inset_individual(b, faces=fs, thickness=abs(depth) * .35, depth=depth, use_even_offset=True)
            for f_ in q['faces']: f_.material_index = hs.M[rim]
            for f_ in fs:
                if alt and r.random() < .22: f_.material_index = hs.M[alt]
                elif mat: f_.material_index = hs.M[mat]
        for y in lines: groove(b, (0, y, 0), (0, 1, 0), .035, .03, where=None)
    return f


def bolts(module, pts, d, r=.05):
    for p in pts: bolt(module, module, p, d, r)


def bar(module, a, b, w, h, up, mat='gray', bv=.018):
    """두 점을 잇는 각진 막대"""
    a, b, up = V(*a), V(*b), V(*up); y = (b - a).normalized(); x = y.cross(up).normalized(); z = x.cross(y)
    rows = [[p + x * (w * i) + z * (h * j) for i, j in ((-.5, -.5), (.5, -.5), (.5, .2), (.3, .5), (-.3, .5), (-.5, .2))] for p in (a, b)]
    return add(loft(rows), module, module, mat, bv, 1)


def lens(module, at, d, r, mat='lamp', ring='frame', depth=.06):
    """테두리가 있는 등화. 탐조등, 항법등, 센서에 쓴다"""
    bm, rows = lathe([(r * 1.25, -.06), (r * 1.25, depth * .7), (r * 1.12, depth), (r, depth), (r * .92, depth * .3), (r * .5, depth * .55), (0, depth * .65)], 22, at, d)
    for i, row in enumerate(rows):
        for f in row: f.material_index = hs.M[ring if i < 4 else mat]
    return add(bm, module, module, ring, 0, keep=True)


def bell(module, at, d, r, L, seg=26):
    """주 엔진 노즐. 겹친 꽃잎판과 안쪽 연소실"""
    prof = [(r * .8, -L * .12), (r * .86, 0), (r * .82, L * .07), (r * .96, L * .3), (r * 1.0, L * .52), (r * .93, L), (r * .86, L), (r * .88, L * .6), (r * .78, L * .28),
            (r * .7, L * .1), (r * .46, L * .1), (r * .42, L * .24), (r * .2, L * .3), (0, L * .42)]
    bm, rows = lathe(prof, seg, at, d)
    for f in bm.faces: f.material_index = hs.M['frame']
    for k in (2, 5): 
        for f in rows[k]: f.material_index = hs.M['steel']
    for k in (6, 7, 8): 
        for f in rows[k]: f.material_index = hs.M['heat']
    for k in (9, 10): 
        for f in rows[k]: f.material_index = hs.M['burner']
    at_, d_ = V(*at), V(*d).normalized()
    def post(b):
        # 한 칸 건너 하나씩 꽃잎판을 띄운다. add()가 레이어를 만들며 면 참조가 무효가 되므로 위치로 다시 찾는다
        b.normal_update(); u = d_.orthogonal().normalized(); w = d_.cross(u)
        for h0, h1 in ((.3, .52), (.52, 1.)):   # 두 마디가 세로로 이어진 한 장으로 보인다
            fs = []
            for f in b.faces:
                c = f.calc_center_median() - at_; h = c.dot(d_) / L; rad = c - d_ * c.dot(d_)
                if h0 < h < h1 and f.normal.dot(rad) > 0 and rad.length > r * .9 and int((math.atan2(rad.dot(w), rad.dot(u)) / math.tau + 1) * seg + .001) % 2 == 0: fs.append(f)
            bmesh.ops.inset_individual(b, faces=fs, thickness=r * .012, depth=r * .045)
            for f in fs: f.material_index = hs.M['heat']
    return add(bm, module, module, 'frame', 0, post=post, keep=True)


def rcs(module, at, n, dirs, s=1.):
    """자세 제어 노즐 뭉치. n은 붙는 면의 법선, dirs는 분사 방향들"""
    at, n = V(*at), V(*n).normalized()
    f = V(0, 1, 0) if abs(n.y) < .6 else V(0, 0, 1); f = (f - n * f.dot(n)).normalized(); g = n.cross(f)
    sq = lambda k, h: [at + n * h + (f * a + g * b) * k * s for a, b in ((-.42, -.24), (.42, -.24), (.42, .24), (-.42, .24))]
    add(loft([sq(1, -.12), sq(1, .06 * s), sq(.72, .2 * s)]), module, module, 'dark', .02)
    for d in dirs:
        d = V(*d).normalized(); p = at + n * .13 * s + (d - n * d.dot(n)) * .2 * s
        bm, rows = lathe([(.06 * s, -.05), (.07 * s, .06 * s), (.12 * s, .2 * s), (.1 * s, .2 * s), (.05 * s, .07 * s), (0, .06 * s)], 14, p, d)
        for i, row in enumerate(rows):
            for q in row: q.material_index = hs.M['steel' if i < 3 else 'heat']
        add(bm, module, module, 'steel', 0, keep=True)


# ---------- 가운데 골조, 탑승 램프, 화물칸 ----------
def core():
    m = 'mid'
    hx, y0, y1 = 1.27, RAMP_HINGE.y - RAMP_LEN, RAMP_HINGE.y
    def opening(b):
        for c, n in (((hx, 0, 0), (1, 0, 0)), ((-hx, 0, 0), (1, 0, 0)), ((0, y0, 0), (0, 1, 0)), ((0, y1, 0), (0, 1, 0))): split(b, c, n)
        fs = [f for f in b.faces if f.normal.z < -.9 and abs(f.calc_center_median().x) < hx and y0 < f.calc_center_median().y < y1]
        bmesh.ops.delete(b, geom=fs, context='FACES')
    LOW.add(add(loft([ring8(s) for s in BODY]), m, m, 'frame', 0, post=opening).name)
    LOW.add(add(loft([ring8(s) for s in NOSE]), m, m, 'dark', 0).name)
    # 램프 위의 승강실. 안쪽을 보는 상자
    b = box((0, (y0 + 1.2) / 2, 3.45), (hx * 2, 1.2 - y0, 2.5)); b.normal_update()
    split(b, (0, y1, 0), (0, 1, 0)); bmesh.ops.delete(b, geom=[f for f in b.faces if f.normal.z < -.9 and f.calc_center_median().y < y1], context='FACES')
    for f in b.faces: f.normal_flip()
    add(b, m, m, 'gray', 0)
    for y in (-5.6, -4.2, -2.8, -1.4, 0):
        for s in (1, -1): add(box((s * 1.22, y, 3.45), (.1, .22, 2.46)), m, m, 'dark', .015, 1)
        add(box((0, y, 4.64), (2.4, .22, .1)), m, m, 'dark', .015, 1)
    for s in (1, -1): add(box((s * .8, -2.5, 4.67), (.12, 5.6, .05)), m, m, 'lamp', 0)
    # 승강실 안쪽 문
    add(plate([(-.7, 2.25), (.7, 2.25), (.7, 4.1), (.45, 4.4), (-.45, 4.4), (-.7, 4.1)], 'Y', 1.18, 1.02, .04, .94), m, m, 'white', .015, post=lambda q: (inset(q, facing((0, -1, 0), .9, .3), .1, -.03, 'gray', 'frame'), groove(q, (0, 0, 0), (1, 0, 0), .03, .03)))
    add(box((0, 1.05, 4.5), (.5, .08, .06)), m, m, 'glow', 0)
    # 배 아래 중앙 판
    for a, b_, mt in ((-8.2, -6.42, 'gray'), (-1.25, 1.6, 'dark'), (1.6, 4.6, 'gray'), (4.6, 8.4, 'dark'), (8.4, 10.3, 'gray')):
        s0, s1 = at_y(BODY, a), at_y(BODY, b_); x = 1.3
        p = [(-x, a, s0[4]), (-x, b_, s1[4]), (x, b_, s1[4]), (x, a, s0[4])]
        slab(p, (0, 0, -1), m, mt, .08, (.25,) * 4, post=panels((a * .6 + b_ * .4,), (0,), .7, None, 'frame', .08, -.03, seed=int(a * 3)))
    # 배면 표식과 하방 등
    lens(m, (0, 3.1, 2.1), (0, 0, -1), .2, 'lamp')
    # 뒤 화물문: 좌우로 갈라진 판과 유압, 경고 띠
    ye = 10.4
    fr = [(-2.05, 2.98), (2.05, 2.98), (2.85, 3.95), (2.85, 5.75), (1.95, 6.95), (-1.95, 6.95), (-2.85, 5.75), (-2.85, 3.95)]
    add(plate(fr, 'Y', ye - .1, ye + .12, .05, .96), m, m, 'dark', .03)
    for s in (1, -1):
        half = [(s * .03, 3.12), (s * 1.95, 3.12), (s * 2.66, 4.0), (s * 2.66, 5.7), (s * 1.85, 6.78), (s * .03, 6.78)]
        add(plate(half, 'Y', ye + .06, ye + .3, .06, .95), m, m, 'white', .03, post=lambda q, s=s: (
            split(q, (0, 0, 4.7), (0, 0, 1)), split(q, (0, 0, 5.75), (0, 0, 1)), inset(q, facing((0, 1, 0), .95, .4), .14, -.05, 'gray', 'frame')))
        add(plate([(s * .06, 3.2), (s * 1.8, 3.2), (s * 1.95, 3.42), (s * .06, 3.42)], 'Y', ye + .28, ye + .33, .01, .99), m, m, 'hazard', 0)
        for z in (3.75, 4.95, 6.0): add(box((s * .16, ye + .36, z), (.2, .14, .34)), m, m, 'accent', .02)
        cyl(m, m, (s * 2.55, ye + .3, 4.0), (s * 2.55, ye + .3, 5.6), .08, 'steel', 14, .01, 2)
        lens(m, (s * 2.35, ye + .24, 6.45), (0, 1, 0), .13, 'lamp')
    text(m, m, 'CARGO 8M / 40T', (0, ye + .315, 6.62), .2, R(90, 0, 180))


def ramp():
    """탑승 램프. 닫힌 자세로 만들고 경첩은 뒤쪽이다"""
    m = 'ramp'; y1 = RAMP_HINGE.y; y0 = y1 - RAMP_LEN; z = RAMP_HINGE.z
    def under(b):
        for y in (-4.7, -3.1): split(b, (0, y, 0), (0, 1, 0))
        inset(b, facing((0, 0, -1), .9, .3), .14, -.03, 'gray', 'frame')
    add(plate([(-1.22, y0 + .25), (-1.0, y0 + .02), (1.0, y0 + .02), (1.22, y0 + .25), (1.22, y1), (-1.22, y1)], 'Z', z + .06, z - .1, .03, .985), m, m, 'white', .015, post=under)
    # 발판과 미끄럼 방지 턱, 손잡이 레일
    add(box((0, (y0 + y1) / 2, z + .09), (2.1, RAMP_LEN - .3, .05)), m, m, 'dark', .01, 1)
    for i in range(12): add(box((0, y0 + .4 + i * .38, z + .13), (1.7, .07, .05)), m, m, 'steel' if i % 3 else 'hazard', .008, 1)
    for s in (1, -1):
        add(box((s * 1.12, (y0 + y1) / 2, z + .15), (.12, RAMP_LEN - .2, .18)), m, m, 'gray', .02)
        for y in (-5.7, -4.3, -2.9): cyl(m, m, (s * 1.12, y, z + .2), (s * 1.12, y, z + .95), .03, 'steel', 8, 0)
        cyl(m, m, (s * 1.12, -5.9, z + .95), (s * 1.12, -2.7, z + .95), .035, 'accent', 10, .008)
        add(box((s * 1.0, -3.8, z + .16), (.04, 4.0, .03)), m, m, 'glow', 0)
    cyl(m, m, (-1.2, y1 - .02, z + .03), (1.2, y1 - .02, z + .03), .09, 'steel', 16, .01, 5)


# ---------- 조종석 ----------
_S = [(.86, -13.45, 5.0), (1.42, -12.2, 5.32), (1.68, -10.25, 5.62), (1.76, -8.45, 5.75)]   # 창 아래 턱
_M = [None, (1.26, -11.95, 6.22), (1.52, -10.25, 6.56), (1.6, -8.45, 6.68)]
_T = [None, (.66, -11.6, 6.98), (.88, -10.2, 7.36), (.95, -8.45, 7.42)]


def canopy():
    """유리와 창틀. 유리는 별도 재질이라 glass 모듈로 나눈다"""
    X = lambda p, s: V(p[0] * s, p[1], p[2])
    panes = [[X(_S[0], 1), X(_S[0], -1), X(_T[1], -1), X(_T[1], 1)], [X(_T[1], 1), X(_T[1], -1), X(_T[2], -1), X(_T[2], 1)]]
    for s in (1, -1):
        g = lambda p: X(p, s)
        panes += [[g(_S[0]), g(_M[1]), g(_T[1])], [g(_S[0]), g(_S[1]), g(_M[1])], [g(_S[1]), g(_S[2]), g(_M[2]), g(_M[1])], [g(_S[2]), g(_S[3]), g(_M[3]), g(_M[2])],
                  [g(_M[1]), g(_M[2]), g(_T[2]), g(_T[1])], [g(_M[2]), g(_M[3]), g(_T[3]), g(_T[2])]]
    bm = bmesh.new(); mid = V(0, -10.6, 5.6)
    for p in panes:
        f = bm.faces.new([bm.verts.new(q) for q in p]); f.normal_update()
        if f.normal.dot(f.calc_center_median() - mid) < 0: f.normal_flip()
    add(bm, 'glass', 'glass', 'visor', 0)
    m = 'mid'; k = 'gray'
    c = V(0, -10.4, 5.7)
    def b(p, q, w=.13, h=.13, mt=k): o = (V(*p) + V(*q)) / 2 - c; bar(m, p, q, w, h, o, mt)
    b(X(_S[0], 1), X(_S[0], -1), .16, .16); b(X(_T[1], 1), X(_T[1], -1)); b(X(_T[2], 1), X(_T[2], -1), .16, .14)
    for s in (1, -1):
        g = lambda p: X(p, s)
        for p, q in ((_S[0], _T[1]), (_S[0], _M[1]), (_S[1], _M[1]), (_S[2], _M[2]), (_M[1], _M[2]), (_M[2], _M[3]), (_M[1], _T[1]), (_M[2], _T[2]), (_T[1], _T[2]), (_T[2], _T[3])): b(g(p), g(q))
        for p, q in ((_S[0], _S[1]), (_S[1], _S[2]), (_S[2], _S[3])): b(g(p), g(q), .16, .16)
    # 창 아래 턱: 갑판에서 유리까지
    ys = [p[1] for p in _S]
    for s in (1, -1):
        for i in range(3):
            p, q = X(_S[i], s), X(_S[i + 1], s); d0, d1 = at_y(NOSE, p.y), at_y(NOSE, q.y)
            a = V(s * (d0[2] - .02), p.y, d0[7] - .03); b_ = V(s * (d1[2] - .02), q.y, d1[7] - .03)
            n = (q - p).cross(a - p); n = n if n.x * s > 0 else -n
            slab([p, q, b_, a], n, m, 'white', .03, gap=0, under=.12, bv=.012)
    d0 = at_y(NOSE, -13.45); slab([X(_S[0], 1), X(_S[0], -1), (-d0[2], -13.75, 4.8), (d0[2], -13.75, 4.8)], (0, -.8, .5), m, 'white', .03, gap=0, under=.12, bv=.012)
    # 지붕 뒤쪽 불투명 판과 상부 비상구
    slab([X(_T[2], 1), X(_T[2], -1), X(_T[3], -1), X(_T[3], 1)], (0, 0, 1), m, 'white', .06, gap=.0, under=.06, post=lambda q, n: inset(q, facing((0, 0, 1), .9, .3), .16, -.03, 'accent', 'frame'))
    bm, _ = lathe([(.42, 0), (.42, .06), (.36, .1), (.1, .1), (.08, .07), (0, .07)], 24, (0, -9.3, 7.44), (0, 0, 1)); add(bm, m, m, 'gray', .01)
    # 본체 앞 격벽. 조종실 뒤 벽
    fr = [(-1.7, 5.35), (1.7, 5.35), (1.7, 5.8), (1.55, 6.7), (.95, 7.38), (-.95, 7.38), (-1.55, 6.7), (-1.7, 5.8)]
    add(plate(fr, 'Y', -8.4, -8.56, .03, .98), m, m, 'gray', .015, post=lambda q: groove(q, (0, 0, 6.9), (0, 0, 1), .03, .03))


def cabin():
    """유리 너머로 보이는 조종실 내부"""
    m = 'mid'; z = 5.3; y = -10.15
    # 조종 좌석: 엉덩이 위치는 (0, y, z+.52)
    add(box((0, y + .05, z + .2), (.5, .5, .4)), m, m, 'frame', .03)
    add(loft([sec(z + .38, .3, y - .36, y + .28, .08, .05), sec(z + .5, .32, y - .4, y + .28, .1, .05)]), m, m, 'cushion', .03)
    add(plate([(-.24, z + .5), (.24, z + .5), (.3, z + .95), (.24, z + 1.3), (-.24, z + 1.3), (-.3, z + .95)], 'Y', y + .42, y + .26, .04, .9), m, m, 'cushion', .02, post=lambda q: groove(q, (0, 0, z + .9), (0, 0, 1), .025, .02))
    add(box((0, y + .36, z + 1.42), (.3, .12, .18)), m, m, 'cushion', .04)
    for s in (1, -1):
        add(box((s * .4, y - .06, z + .72), (.12, .5, .08)), m, m, 'dark', .02)
        cyl(m, m, (s * .4, y - .24, z + .74), (s * .4, y - .28, z + .92), .025, 'steel', 8, 0)
        # 옆 조작대
        add(plate([(y - 1.2, z), (y + .7, z), (y + .7, z + .62), (y - .2, z + .72), (y - 1.2, z + .5)], 'X', s * .78, s * 1.25, .04, .97), m, m, 'dark', .02,
            post=lambda q: inset(q, facing((0, 0, 1), .9, .1), .06, -.02, 'frame', 'steel'))
        add(box((s * 1.0, y - .1, z + .74), (.3, .4, .02), R(0, 0, 0)), m, m, 'screen', 0)
    # 앞 계기판
    add(plate([(y - 1.75, z - .1), (y - 1.0, z - .05), (y - 1.0, z + .5), (y - 1.25, z + .78), (y - 1.75, z + .6)], 'X', -1.05, 1.05, .05, .97), m, m, 'dark', .025)
    for x, w in ((-.62, .5), (0, .56), (.62, .5)): add(box((x, y - 1.1, z + .67), (w, .02, .3), R(-42, 0, 0)), m, m, 'screen', 0)
    # 동승석 두 개
    for s in (1, -1):
        add(box((s * .85, y + 1.25, z + .3), (.46, .42, .5)), m, m, 'cushion', .03); add(box((s * .85, y + 1.5, z + .85), (.44, .1, .8)), m, m, 'cushion', .03)


# ---------- 기수 ----------
def nose():
    m = 'side'
    # 센서 돔과 턱 아래 탐지기
    add(loft([ring8((-15.75, .34, .24, .22, 3.72, 3.85, 4.03, 4.14)), ring8((-15.35, .64, .44, .42, 3.48, 3.74, 4.12, 4.32)), ring8((-14.62, 1.24, .84, .78, 3.12, 3.58, 4.33, 4.66))]), 'mid', 'mid', 'dark', .04,
        post=lambda q: (groove(q, (0, -15.05, 0), (0, 1, 0), .04, .035),))
    for s in (1, -1): lens('mid', (s * .5, -15.28, 4.02), (s * .55, -1, .05), .14, 'lamp')
    lens('mid', (0, -15.72, 3.93), (0, -1, 0), .13, 'visor', 'steel')
    cyl('mid', 'mid', (.3, -15.3, 3.62), (.3, -17.0, 3.62), .028, 'steel', 8, 0); cyl('mid', 'mid', (.3, -15.3, 3.62), (.3, -16.0, 3.62), .05, 'dark', 10, .006)
    # 턱 아래 회전 탐지기
    bm, _ = lathe([(.5, 0), (.5, .16), (.42, .24), (0, .24)], 24, (0, -13.0, 2.95), (0, 0, -1)); add(bm, 'mid', 'mid', 'dark', .015)
    bm, _ = lathe([(0, -.36), (.2, -.31), (.34, -.14), (.37, 0), (.34, .14), (.2, .31), (0, .36)], 22, (0, -13.0, 2.58), (1, 0, 0)); add(bm, 'mid', 'mid', 'gray', .01)
    lens('mid', (0, -13.32, 2.5), (0, -1, -.2), .17, 'visor', 'steel'); lens('mid', (.22, -13.24, 2.68), (.1, -1, 0), .07, 'lamp')
    ys = (-14.5, -12.4, -10.2, -8.3)
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        mid = (a + b) / 2
        skin(NOSE, 'uc', a, b, 0, 1, mat='white', t=.08, bv=.016)
        skin(NOSE, 'side', a, b, 0, .62 if i else 1, mat='white', t=.1, cut=((.0, .3, 0, 0), (0, 0, 0, 0), (0, 0, 0, .3))[i], post=panels((mid,), (), .7, 'white', 'frame', .1, -.03, 'gray', seed=i + 2))
        if i: skin(NOSE, 'side', a, b, .62, 1, mat='accent' if i == 1 else 'gray', t=.07, post=panels((mid,), (), .8, None, 'frame', .06, -.02, seed=i))
        skin(NOSE, 'lc', a, b, 0, 1, mat='gray', t=.08, post=panels((a + .8,), (), .7, None, 'frame', .09, -.025, 'dark', seed=i + 9))
        skin(NOSE, 'bot', a, b, 0, .5, mat='dark' if i != 1 else 'gray', t=.07, post=panels((mid,), (), .5, None, 'frame', .09, -.025, seed=i + 5))
    label(NOSE, 'side', -11.2, .17, 'HT-28', .3)
    rcs(m, surf(NOSE, 'side', -13.45, .5) + V(.08, 0, 0), (1, -.36, 0), ((1, -.1, 0), (.15, 0, 1), (.15, 0, -1)), 1.15)
    # 조종석 아래 손잡이와 점검구
    for y in (-11.9, -11.5, -11.1): p = surf(NOSE, 'lc', y, .3); cyl(m, m, p + V(.06, -.14, 0), p + V(.06, .14, 0), .022, 'steel', 8, 0)
    # 기수와 본체를 잇는 흡기구. 단면이 넓어지는 단차를 메운다
    add(plate([(-9.3, 3.55), (-6.7, 3.45), (-6.7, 5.75), (-8.0, 5.75), (-9.3, 5.05)], 'X', 2.3, 3.6, .3, .86, .9), m, m, 'white', .035,
        post=lambda q: (split(q, (0, -7.9, 0), (0, 1, 0)), inset(q, facing((1, 0, 0), .9, .3), .14, -.035, 'gray', 'frame')))
    vent(m, m, (3.02, -9.3, 4.35), (.75, .22, 1.1), 6, mat='accent')


# ---------- 본체 옆면 ----------
def hull():
    m = 'side'
    # 윗면: 가운데 등뼈 덮개를 사이에 두고 좌우 대칭
    for i, (a, b) in enumerate(((-8.4, -6.6), (-6.6, -4.0), (-4.0, -1.4), (-1.4, 1.6), (1.6, 4.6), (4.6, 6.5), (6.5, 8.4), (8.4, 10.4))):
        skin(BODY, 'top', a, b, .5, 1, mat='white' if i not in (3, 5) else 'gray', t=.09, post=panels((a * .55 + b * .45,), (1.25,), .6, None, 'frame', .08, -.028, 'gray', seed=i + 20))
    for i, (a, b) in enumerate(((-8.4, -6.6), (-6.6, -3.6), (-3.6, -1.4), (-1.4, 1.6), (1.6, 4.6), (4.6, 8.4), (8.4, 10.4))):
        skin(BODY, 'uc', a, b, 0, 1, mat='white', t=.12, cut=(.0, .0, .35 if i in (1, 4) else 0, .35 if i in (2, 5) else 0), post=panels((a * .5 + b * .5,), (6.7,), .55, None, 'frame', .1, -.032, 'gray', seed=i + 31))
    # 옆면: 앞 구획, 화물문, 뒤 구획
    for i, (a, b) in enumerate(((-6.6, -4.2), (-4.2, -1.75))):
        skin(BODY, 'side', a, b, 0, .55, mat='white', t=.1, post=panels(((a + b) / 2,), (), .8, None, 'frame', .11, -.03, 'gray', seed=i + 40))
        skin(BODY, 'side', a, b, .55, 1, mat='gray', t=.12, cut=(0, .3, 0, 0) if i else (0, 0, 0, 0), post=panels((a + .8,), (), .6, None, 'frame', .1, -.03, seed=i + 44))
    # 화물문: 틀, 문짝, 경고 띠, 잠금쇠
    ya, yb, z0, z1, x = -1.6, 4.5, 3.42, 6.02, 3.4
    for a, b, c, d in ((ya, yb, z1 - .2, z1), (ya, yb, z0, z0 + .2)): slab([(x, a, d), (x, b, d), (x, b, c), (x, a, c)], (1, 0, 0), m, 'dark', .24, gap=0)
    for y in (ya, yb - .22): slab([(x, y, z1 - .2), (x, y + .22, z1 - .2), (x, y + .22, z0 + .2), (x, y, z0 + .2)], (1, 0, 0), m, 'hazard', .24, gap=0, bv=.012)
    def door(q, n):
        for y in (.6, 2.55): split(q, (0, y, 0), (0, 1, 0))
        split(q, (0, 0, 4.35), (0, 0, 1)); inset(q, facing((1, 0, 0), .95, .5), .12, -.05, None, 'frame')
    slab([(x, ya + .22, z1 - .2), (x, yb - .22, z1 - .2), (x, yb - .22, z0 + .2), (x, ya + .22, z0 + .2)], (1, 0, 0), m, 'accent', .16, (.2,) * 4, .03, post=door)
    text(m, m, '28', (x + .118, 1.56, 5.08), 1.1, R(90, 0, 90), 'white'); text(m, m, 'DURUMI', (x + .118, 3.45, 5.3), .3, R(90, 0, 90), 'white'); text(m, m, 'MECH BAY', (x + .118, 3.45, 4.9), .2, R(90, 0, 90), 'white')
    for y in (-.4, 1.56, 3.4): add(box((x + .2, y, 3.72), (.14, .34, .24)), m, m, 'steel', .02); cyl(m, m, (x + .2, y - .3, 5.82), (x + .2, y + .3, 5.82), .09, 'steel', 14, .012, 1)
    skin(BODY, 'side', 8.4, 10.4, 0, 1, mat='white', t=.1, post=panels((9.3,), (4.8,), .7, None, 'frame', .11, -.03, 'gray', seed=51))
    skin(BODY, 'side', 4.6, 8.4, 0, .4, mat='white', t=.1, post=panels((6.5,), (), .8, None, 'frame', .1, -.03, seed=52))
    vent(m, m, (3.42, 6.45, 4.35), (3.3, .3, 1.15), 7, 'Z', 25, R(0, 0, 90), 'gray')
    # 아래 경사면과 바닥
    for i, (a, b) in enumerate(((-4.3, -1.4), (-1.4, 1.6), (1.6, 4.6), (8.7, 10.4))):
        skin(BODY, 'lc', a, b, 0, 1, mat='gray', t=.1, post=panels(((a + b) / 2,), (2.85,), .6, None, 'frame', .1, -.03, 'dark', seed=i + 60))
    for i, (a, b) in enumerate(((-4.3, -1.4), (-1.4, 1.6), (1.6, 4.6), (8.7, 10.4))):
        f = (at_y(BODY, a)[3] - 1.32) / (2 * at_y(BODY, a)[3]); skin(BODY, 'bot', a, b, 0, f, mat='gray' if i % 2 else 'dark', t=.08, post=panels(((a + b) / 2,), (), .5, None, 'frame', .1, -.025, seed=i + 66))
    # 수직 이착륙용 하방 노즐 자리
    for y in LIFT_Y:
        c = V(2.0, y, 2.2)
        add(plate([(-.75 + c.x, y - .8), (.6 + c.x, y - .8), (.6 + c.x, y + .8), (-.75 + c.x, y + .8)], 'Z', 2.24, 1.98, .06, .9), m, m, 'dark', .02)
        nozzle(m, m, (c.x - .05, y, 2.12), (0, 0, -1), .52, .34, 28)
    # 점검구, 급유구, 작은 돌출물
    for st, fac, y, a, w, h in ((BODY, 'uc', -4.4, .85, .7, .3), (BODY, 'uc', .9, .8, .9, .3), (BODY, 'uc', 5.6, .2, .8, .34), (BODY, 'uc', 7.4, .75, .6, .4), (BODY, 'side', -5.9, .44, .5, .3), (BODY, 'lc', -.6, .3, .9, .36), (BODY, 'lc', 2.2, .7, .7, .3), (BODY, 'lc', 3.9, .3, .5, .4)):
        c, e = surf(st, fac, y, a), surf(st, fac, y, a + .01); d = (e - c).normalized(); n = V(0, 1, 0).cross(d); n = n if n.x > 0 else -n; k = V(0, w / 2, 0); g = d * h / 2; o = c + n * .1
        slab([o - k - g, o + k - g, o + k + g, o - k + g], n, m, 'gray', .055, (.07,) * 4, 0, .012, under=.02, post=lambda q, n_: inset(q, lambda f: f.normal.dot(n_) > .95 and f.calc_area() > .05, .05, -.015, None, 'frame'))
        bolts(m, [o + n * .055 + k * .8 * i + g * .62 * j for i in (-1, 1) for j in (-1, 1)], n, .022)
    # 옆면 배관, 손잡이
    for k, z in enumerate((3.62, 3.76)): tube(m, m, [(3.52, -6.4, z), (3.58, -4.4, z), (3.56, -2.2, z), (3.5, -1.75, z)], .045)
    for y in (-3.4, -3.0, -2.6, -2.2): cyl(m, m, (3.55, y, 5.0), (3.55, y, 5.3), .02, 'steel', 8, 0)
    label(BODY, 'uc', -5.1, .5, '28', 1.15, 'accent'); label(BODY, 'uc', -2.9, .82, 'NO STEP', .17); label(BODY, 'uc', 3.4, .82, 'NO STEP', .17); label(BODY, 'uc', -.6, .22, 'LIFT POINT', .15)
    label(BODY, 'side', -6.0, .17, 'DURUMI', .19); label(BODY, 'side', -4.8, .17, 'HT-28', .19); label(BODY, 'side', -3.0, .47, 'RESCUE', .15, 'accent'); label(BODY, 'lc', -3.6, .3, 'GND SERVICE', .15, 'white'); label(BODY, 'side', 9.4, .12, 'ESCAPE HATCH', .15)
    # 조종석 뒤로 드러나는 본체 앞면
    slab([(1.82, -8.42, 7.28), (2.72, -8.42, 5.7), (1.9, -8.42, 5.55), (1.78, -8.42, 6.7), (1.12, -8.42, 7.28)], (0, -1, 0), m, 'gray', .1, post=lambda q, n: inset(q, facing((0, -1, 0), .9, .2), .1, -.03, 'dark', 'frame'))
    rcs(m, surf(BODY, 'uc', 9.5, .45) + V(.06, 0, .08), (1, 0, .9), ((1, 0, .2), (0, 0, 1), (.4, 1, .3)), .9)


LIFT_Y = (-2.7, 3.1)


def spine():
    """등뼈 덮개: 배관, 냉각기, 통신 장비가 노출된 윗면"""
    m = 'mid'
    S = lambda y, w, h: [V(-w, y, 7.6), V(-w, y, 7.6 + h * .6), V(-w * .7, y, 7.6 + h), V(w * .7, y, 7.6 + h), V(w, y, 7.6 + h * .6), V(w, y, 7.6)]
    def sp(q):
        for y in (-5.2, -3.4, -1.0): split(q, (0, y, 0), (0, 1, 0))
        inset(q, facing((0, 0, 1), .95, .2), .12, -.035, 'gray', 'frame'); inset(q, lambda f: abs(f.normal.x) > .5 and f.calc_area() > .25, .07, -.03, 'dark', 'frame')
    add(loft([S(-8.2, .5, .02), S(-7.2, .72, .36), S(-.2, .78, .46), S(.2, .6, .3)]), m, m, 'white', .025, post=sp)
    # 냉각 장치
    for y in (1.0, 2.2, 3.4): 
        add(box((0, y, 7.86), (1.35, 1.0, .34)), m, m, 'dark', .03, post=lambda q: inset(q, facing((0, 0, 1), .9, .1), .07, -.05, 'frame', 'steel'))
        for i in range(6): add(box((0, y - .36 + i * .145, 8.0), (1.1, .035, .09)), m, m, 'steel', .005, 1)
    add(loft([S(4.4, .62, .3), S(4.9, .85, .62), S(7.2, .8, .6), S(8.6, .45, .1)]), m, m, 'gray', .025, post=lambda q: (split(q, (0, 6.0, 0), (0, 1, 0)), inset(q, facing((0, 0, 1), .9, .2), .12, -.035, 'accent', 'frame')))
    for s in (1, -1):
        tube(m, m, [(s * .95, -.2, 7.78), (s * .98, 1.4, 7.8), (s * .95, 3.2, 7.8), (s * .8, 4.6, 7.86)], .07); tube(m, m, [(s * 1.14, -.8, 7.76), (s * 1.16, 1.4, 7.76), (s * 1.12, 4.0, 7.76), (s * 1.1, 5.4, 7.74)], .045, 'steel')
    # 위성 통신 돔과 안테나, 도킹구
    bm, _ = lathe([(.62, 0), (.62, .16), (.55, .22), (.5, .42), (.36, .6), (.18, .7), (0, .73)], 28, (0, -2.2, 8.02), (0, 0, 1)); add(bm, m, m, 'gray', .012)
    for x, y, h in ((.42, -4.6, 1.5), (-.4, -4.2, 1.05), (-.3, 6.6, .9)): cyl(m, m, (x, y, 7.98), (x, y + h * .25, 8.0 + h), .025, 'steel', 8, 0); cyl(m, m, (x, y, 7.95), (x, y + .06, 8.25), .06, 'dark', 10, .008)
    lens(m, (0, -6.3, 8.02), (0, 0, 1), .13, 'navred')
    bm, rows = lathe([(.78, 0), (.78, .22), (.66, .3), (.56, .3), (.52, .16), (.16, .16), (.12, .2), (0, .2)], 32, (1.32, -5.3, 7.6), (0, 0, 1))
    for i, r_ in enumerate(rows):
        for f in r_: f.material_index = hs.M['dark' if i < 1 else 'steel' if i < 3 else 'gray']
    add(bm, m, m, 'dark', .01, keep=True)


# ---------- 엔진과 날개 ----------
NX, NZ = 5.35, 5.35


def oct_(y, w, h, c=.36, cx=NX, cz=NZ):
    k = c * 2 * min(w, h)
    return [V(cx + a, y, cz + b) for a, b in ((-w + k, h), (w - k, h), (w, h - k), (w, -h + k), (w - k, -h), (-w + k, -h), (-w, -h + k), (-w, h - k))]


def nacelle():
    m = 'nac'
    st = [(.3, 1.14, 1.1), (1.3, 1.5, 1.42), (4.8, 1.62, 1.55), (8.6, 1.56, 1.5), (10.8, 1.3, 1.26)]
    LOW.add(add(loft([oct_(y, w, h) for y, w, h in st]), m, m, 'frame', 0).name)
    ctr = V(NX, 0, NZ)
    def cowl(i, j, a, b, mat, t=.11, **k):
        """i: 8각 면 번호, a..b: y 범위(단면 구간 안)"""
        def ev(y, e):
            for p, q in zip(st, st[1:]):
                if p[0] - 1e-6 <= y <= q[0] + 1e-6:
                    f = (y - p[0]) / (q[0] - p[0]); return oct_(y, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f)[e]
        P = [ev(a, i), ev(b, i), ev(b, j), ev(a, j)]; n = (P[2] - P[0]).cross(P[1] - P[3]).normalized(); c = sum(P, V(0, 0, 0)) / 4
        if n.dot(c - V(NX, c.y, NZ)) < 0: n = -n
        slab(P, n, m, mat, t, **k)
    for i in range(8):
        j = (i + 1) % 8; out = i in (0, 1, 2)    # 위, 바깥 위, 바깥
        if i == 6: continue                       # 본체 쪽 면은 날개 뿌리에 가려진다
        cowl(i, j, .3, 1.3, 'accent', .08, bv=.018)
        cowl(i, j, 1.3, 2.6, 'white' if i % 2 == 0 else 'gray', post=panels((), (), 1, None, 'frame', .12, -.03, seed=i))
        cowl(i, j, 2.6, 4.8, 'white', post=panels((3.8,), (), .7, None, 'frame', .1, -.032, 'gray', seed=i + 80))
        cowl(i, j, 4.8, 8.6, 'white' if out or i == 7 else 'gray', post=panels((6.2, 7.5), (), .6, None, 'frame', .1, -.032, 'gray', seed=i + 90))
        cowl(i, j, 8.6, 10.8, 'dark' if i % 2 else 'gray', .09, post=panels((9.4,), (), .8, 'heat', 'frame', .1, -.03, seed=i + 100))
    # 흡입구: 안쪽으로 파인 통로와 날개깃
    bm, rows = lathe([(1.28, .1), (1.34, -.04), (1.24, -.2), (1.1, -.16), (1.02, .7), (.42, .7), (.36, .2), (0, -.06)], 36, (NX, .28, NZ), (0, 1, 0))
    for i, r_ in enumerate(rows):
        for f in r_: f.material_index = hs.M['steel' if i < 3 else 'dark' if i < 4 else 'frame' if i < 5 else 'accent']
    add(bm, m, m, 'steel', 0, keep=True)
    for i in range(18):
        a = 2 * math.pi * i / 18; b = box((0, 0, 0), (.62, .025, .3), R(52, 0, 0)); b.transform(Matrix.Translation((NX, .72, NZ)) @ Matrix.Rotation(a, 4, 'Y') @ Matrix.Translation((.7, 0, 0))); add(b, m, m, 'gray', 0)
    # 주 엔진과 보조 엔진
    bell(m, (NX, 10.9, NZ), (0, 1, 0), 1.24, 2.5)
    for a in range(8):
        t = math.radians(22.5 + a * 45); cyl(m, m, (NX + math.cos(t) * 1.16, 10.6, NZ + math.sin(t) * 1.14), (NX + math.cos(t) * 1.2, 11.75, NZ + math.sin(t) * 1.2), .055, 'steel', 10, .008)
    add(loft([oct_(5.6, .3, .26, cz=3.6), oct_(6.6, .52, .46, cz=3.62), oct_(9.4, .52, .46, cz=3.62), oct_(10.0, .4, .36, cz=3.62)]), m, m, 'gray', .03, post=lambda q: (split(q, (0, 8.0, 0), (0, 1, 0)), inset(q, lambda f: abs(f.normal.y) < .3 and f.calc_area() > .3, .08, -.03, 'dark', 'frame')))
    nozzle(m, m, (NX, 9.95, 3.62), (0, 1, 0), .44, .75, 26)
    # 본체와 잇는 날개 뿌리
    for y0, y1, z, h in ((1.6, 4.2, 5.35, .7), (5.6, 8.8, 5.35, .85)):
        add(plate([(y0, z - h * .5), (y1, z - h), (y1 + .2, z + h * .4), (y1 - .5, z + h), (y0 + .3, z + h), (y0 - .3, z)], 'X', 3.2, 4.0, .02, 1), m, m, 'dark', .03, post=lambda q: [groove(q, (x, 0, 0), (1, 0, 0), .05, .04) for x in (3.56, 3.72)])
    for z in (4.72, 6.0): tube(m, m, [(3.45, 4.5, z), (3.72, 4.8, z + .06), (4.0, 5.1, z)], .075)
    label(None, None, 0, 0, 'DANGER  INTAKE', .17, 'accent', .0, m, (1, 0, 0), (NX + 1.735, 3.7, 5.35)); label(None, None, 0, 0, 'JET BLAST', .2, 'white', .0, m, (1, 0, 0), (NX + 1.63, 9.3, 5.35))
    # 항법등이 붙는 측면 띠
    add(box((NX + 1.68, 6.9, NZ - .02), (.1, 2.2, .1)), m, m, 'glow', .01, 1)
    for y in (2.0, 5.0, 8.2): bolts(m, [(NX + 1.72 - (.06 if y != 5 else .0), y, NZ + z) for z in (-.32, .32)], (1, 0, 0), .05)


def wing():
    """처진 바깥 날개, 날개 끝 자세 제어 노즐, 꼬리 날개"""
    m = 'wing'
    # 평면 판을 만든 뒤 바깥으로 갈수록 얇고 낮게 변형한다. 선형 변형이라 면이 뒤틀리지 않는다
    def droop(b, t0=1., z0=5.5):
        for v in b.verts: k = (v.co.x - 6.7) / 3.6; v.co.z = z0 - k * .95 + v.co.z * t0 * (1 - .5 * k)
        return b
    dn = V(.95 / 3.6, 0, 1).normalized()
    out = [(6.6, 3.7), (7.3, 4.1), (10.35, 6.75), (10.35, 9.2), (6.6, 8.75)]
    add(droop(plate(out, 'Z', -.2, .2, .13, .93)), m, m, 'gray', .02)
    for sgn in (1, -1):
        for P, mt, seed in (([(6.75, 4.1), (7.35, 4.45), (8.35, 5.32), (8.35, 6.6), (6.75, 6.4)], 'white', 1), ([(6.75, 6.4), (8.35, 6.6), (8.35, 8.65), (6.75, 8.5)], 'white', 2), ([(8.35, 5.32), (9.5, 6.32), (9.5, 7.5), (8.35, 6.6)], 'white', 3),
                          ([(8.35, 6.6), (9.5, 7.5), (9.5, 8.8), (8.35, 8.65)], 'gray', 4), ([(9.5, 6.32), (10.2, 6.93), (10.2, 8.9), (9.5, 8.8)], 'accent', 5)):
            b = droop(plate(P, 'Z', .16 * sgn, .25 * sgn, .02, .985, .985)); amin = .5
            add(b, m, m, mt if sgn > 0 or mt == 'accent' else 'gray', .014, post=lambda q, sgn=sgn, seed=seed: inset(q, lambda f: f.normal.dot(dn) * sgn > .9 and f.calc_area() > .5 and seed != 5, .13, -.025, 'gray' if seed in (2, 3) else None, 'frame'))
    # 뒷전 조종면
    add(droop(plate([(6.95, 8.86), (9.6, 9.24), (9.6, 9.85), (6.95, 9.75)], 'Z', -.09, .09, .05, .96)), m, m, 'gray', .012, post=lambda q: groove(q, (8.3, 0, 0), (1, 0, 0), .03, .02))
    label(None, None, 0, 0, 'NO STEP', .2, 'decal', .0, m, dn, (7.6, 5.2, 5.5 - .95 * .25 + .225))
    for x, z, y in ((7.6, 5.26, 8.8), (9.0, 4.9, 9.0)): add(box((x, y, z - .08), (.12, .7, .2)), m, m, 'dark', .02)
    # 날개 끝 포드
    add(loft([oct_(5.9, .12, .12, cx=10.45, cz=4.5), oct_(6.5, .3, .3, cx=10.45, cz=4.5), oct_(9.6, .32, .32, cx=10.45, cz=4.5), oct_(10.3, .2, .2, cx=10.45, cz=4.5)]), m, m, 'gray', .025,
        post=lambda q: (groove(q, (0, 7.2, 0), (0, 1, 0), .04, .03), groove(q, (0, 9.1, 0), (0, 1, 0), .04, .03)))
    rcs(m, (10.45, 8.2, 4.82), (0, 0, 1), ((0, 0, 1),), 1.0); rcs(m, (10.45, 8.2, 4.18), (0, 0, -1), ((0, 0, -1),), 1.0)
    # 꼬리 날개: 엔진 위에서 바깥으로 기운다
    T = Matrix.Translation((NX + .25, 0, 6.85)) @ Matrix.Rotation(math.radians(16), 4, 'Y')
    def fp(q):
        split(q, (0, 0, 8.2), (0, .25, 1)); split(q, (0, 9.2, 0), (0, 1, .5)); inset(q, lambda f: abs(f.normal.dot(V(math.cos(.279), 0, -math.sin(.279)))) > .9 and f.calc_area() > .25, .1, -.02, None, 'frame')
    F = lambda z, y0, y1, t: [V(0, y0, z), V(t, y0 + (y1 - y0) * .2, z), V(t, y0 + (y1 - y0) * .75, z), V(t * .3, y1, z), V(-t * .3, y1, z), V(-t, y0 + (y1 - y0) * .75, z), V(-t, y0 + (y1 - y0) * .2, z)]
    add(loft([F(-.15, 6.2, 10.5, .2), F(.5, 6.9, 10.6, .17), F(2.3, 9.0, 11.5, .1), F(2.75, 9.7, 11.6, .07)]), m, m, 'accent', .02, post=fp, xf=T)
    add(loft([F(-.2, 5.6, 10.8, .34), F(.22, 6.3, 10.6, .27)]), m, m, 'gray', .025, xf=T)


# ---------- 착륙 다리 ----------
def bay():
    """다리 수납부. 앞뒤 네 곳에 같은 메시를 쓴다"""
    m = 'bay'; cx = LEG_PIVOT.x; y0, y1 = WHEEL_Y
    side = [(y0 - .9, 3.5), (y0 - .1, 2.1), (y1 + .1, 2.1), (y1 + .9, 3.5), (y1 + .5, 3.75), (y0 - .5, 3.75)]
    add(plate(side, 'X', cx + .62, cx + .86, .05, .95), m, m, 'white', .025, post=lambda q: (split(q, (0, -6.35, 0), (0, 1, 0)), inset(q, facing((1, 0, 0), .9, .3), .13, -.035, 'gray', 'frame')))
    add(plate([(y0 - .2, 3.3), (y0 - .1, 2.1), (y1 + .1, 2.1), (y1 + .2, 3.3)], 'X', cx - .84, cx - .64, .03, 1), m, m, 'gray', .02)
    for y, s in ((y0, -1), (y1, 1)):   # 앞뒤 경사 덮개
        p = [(cx - .84, y + s * .1, 2.1), (cx + .8, y + s * .1, 2.1), (cx + .8, y + s * .85, 3.45), (cx - .84, y + s * .85, 3.45)]
        slab(p, (0, s * 1.3, -.8), m, 'gray', .06, gap=0, under=.16)
    LOW.add(add(box((cx, (y0 + y1) / 2, 3.42), (1.5, y1 - y0 + .5, .3)), m, m, 'dark', 0).name)
    for k in (-.35, .35): cyl(m, m, (cx + k, y0 + .1, 3.2), (cx + k, y1 - .1, 3.2), .05, 'steel', 10, 0)
    lens(m, (cx + .87, y0 + .55, 2.5), (1, 0, 0), .1, 'lamp')


def leg():
    """펼친 자세. 원점은 LEG_PIVOT"""
    m = 'leg'; p = LEG_PIVOT; a = ANKLE; x = p.x
    cyl(m, m, (x - .6, p.y, p.z), (x + .6, p.y, p.z), .16, 'steel', 20, .015, 3)
    add(loft([sec(p.z + .22, .38, p.y - .26, p.y + .26, .1, .1, x), sec(p.z - .3, .38, p.y - .31, p.y + .31, .1, .1, x), sec(1.5, .29, p.y - .26, p.y + .26, .09, .09, x)]), m, m, 'gray', .025,
        post=lambda q: inset(q, facing((0, -1, 0), .9, .1), .07, -.03, 'accent', 'frame'))
    cyl(m, m, (x, p.y, 1.62), (x, p.y, 1.24), .29, 'dark', 22, .015, 1); cyl(m, m, (x, p.y, 1.4), (x, p.y, a.z), .19, 'steel', 20, 0)
    for s in (1, -1):   # A자 버팀대와 완충기
        cyl(m, m, (x + s * .54, p.y, p.z - .02), (x + s * .24, p.y, 1.3), .09, 'dark', 12, .01)
        cyl(m, m, (x + s * .22, p.y + .27, 1.6), (x + s * .2, p.y + .25, .95), .08, 'dark', 12, .008); cyl(m, m, (x + s * .2, p.y + .25, .95), (x + s * .17, p.y + .15, .45), .045, 'steel', 10, 0)
    for z0, z1, y in ((1.25, .8, -.26), (.8, .46, -.26)): cyl(m, m, (x, p.y - .1, z0), (x, p.y + y, (z0 + z1) / 2), .045, 'frame', 10, 0); cyl(m, m, (x, p.y + y, (z0 + z1) / 2), (x, p.y - .1, z1), .045, 'frame', 10, 0)
    tube(m, m, [(x + .26, p.y - .16, 2.3), (x + .3, p.y - .22, 1.7), (x + .2, p.y - .2, 1.1), (x + .1, p.y - .12, .6)], .03)
    cyl(m, m, (x - .24, a.y, a.z), (x + .24, a.y, a.z), .18, 'frame', 18, .012)


def foot():
    m = 'foot'; x, y = ANKLE.x, ANKLE.y
    P = lambda k, z: [V(x + a * k, y + b * k, z) for a, b in ((-.34, -.86), (.34, -.86), (.6, -.5), (.6, .5), (.34, .86), (-.34, .86), (-.6, .5), (-.6, -.5))]
    add(loft([P(.94, 0), P(1, .05), P(1, .13), P(.62, .24)]), m, m, 'dark', .02, post=lambda q: inset(q, lambda f: .2 < f.normal.z < .95 and f.calc_area() > .05, .05, -.02, 'hazard', 'frame'))
    for s in (1, -1): add(plate([(y - .24, .18), (y + .24, .18), (y + .12, .5), (y - .12, .5)], 'X', x + s * .24, x + s * .36, .02, .94), m, m, 'gray', .012); hub(m, m, (x + s * .36, y, ANKLE.z), (s, 0, 0), .11, .04)


def doors():
    """수납부 덮개. 닫힌 자세로 만들고 바깥(o)과 안쪽(i)에 경첩이 있다"""
    cx = LEG_PIVOT.x; y0, y1 = WHEEL_Y; w, z = DOOR_X
    for m, s in (('dooro', 1), ('doori', -1)):
        pts = [(cx + s * .02, y0 + .05), (cx + s * w, y0 + .05), (cx + s * w, y1 - .05), (cx + s * .02, y1 - .05)]
        add(plate(pts, 'Z', z + .07, z - .03, .02, .97), m, m, 'white' if s > 0 else 'gray', .015, post=lambda q: (split(q, (0, -6.35, 0), (0, 1, 0)), inset(q, facing((0, 0, -1), .9, .2), .09, -.025, None, 'frame')))
        for y in (y0 + .6, y1 - .6): cyl(m, m, (cx + s * (w - .02), y - .15, z + .03), (cx + s * (w - .02), y + .15, z + .03), .05, 'steel', 10, .006)


def lights():
    """좌우 색이 다른 항법등과 위아래 충돌 방지등"""
    m = 'mid'
    for s, c in ((1, 'navred'), (-1, 'navgreen')):   # +X가 왼쪽이다
        lens(m, (s * 10.45, 5.86, 4.5), (s * .25, -1, 0), .1, c); lens(m, (s * 10.78, 7.6, 4.5), (s, 0, 0), .11, c)
        lens(m, (s * 10.45, 10.3, 4.5), (0, 1, 0), .1, 'lamp')
    lens(m, (0, 6.9, 2.18), (0, 0, -1), .12, 'navred')


ALL = (core, ramp, canopy, cabin, nose, hull, spine, nacelle, wing, bay, leg, foot, doors, lights)
SIDED = {'side', 'nac', 'wing', 'bay', 'leg', 'foot', 'dooro', 'doori'}
