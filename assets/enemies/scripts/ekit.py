"""적 세력 '적조'의 기체가 함께 쓰는 모델링 도구와 도장. 기본 도구는 assets/mech/scripts의 hs.py와 kit.py를 쓴다.

좌표는 Blender 기준으로 정면 -Y, 위 Z, 왼쪽 +X다. 삼각형을 아끼려고 모서리 베벨은 한 단만 넣고 질감은 텍스처에 굽는다.
"""
import hs, materials
if 'blade' not in hs.M: hs.MATS.append('blade'); hs.M['blade'] = len(hs.MATS) - 1
from kit import *

# 흑철 골조에 검붉은 갑각. 우주 장면에는 환경맵이 없어 금속도가 높으면 새까매지므로 낮게 잡는다. white는 주 장갑, gray는 보조 장갑, decal은 뼈색 표식이다
RED = {
    'white': {'col': (.15, .012, .012), 'rough': .42, 'metal': .05, 'wear_col': (.3, .2, .17), 'wear': .9},
    'accent': {'col': (.3, .016, .012), 'rough': .38, 'metal': .05, 'wear_col': (.3, .22, .2), 'wear': .9},
    'gray': {'col': (.062, .06, .068), 'rough': .42, 'metal': .2, 'wear_col': (.34, .31, .3), 'wear': .9},
    'dark': {'col': (.034, .033, .038), 'rough': .48, 'metal': .2, 'wear_col': (.3, .28, .27), 'wear': .8},
    'frame': {'col': (.075, .07, .07), 'rough': .44, 'metal': .4},
    'steel': {'col': (.3, .27, .25), 'rough': .32, 'metal': .6},
    'decal': {'col': (.46, .38, .31), 'rough': .5},
    'glow': {'col': (.25, .01, .008), 'emi': (1., .0, .03), 'emi_str': 1.9},
    'burner': {'col': (.25, .02, .008), 'emi': (1., .0, .03), 'emi_str': 1.9},
}
materials.SPEC['blade'] = ((.3, .03, .02), 0., .3, None, 0, (1., .0, .03), 2.6)


def pa(bm, m, b, mat='white', bv=.02, post=None, xf=None, keep=False):
    """부품을 더한다. 휜 판에서는 면 방향 자동 계산이 통째로 뒤집힐 때가 있어 부피의 부호로 바로잡는다"""
    if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return add(bm, m, b, mat, bv, 1, post, xf=xf, keep=keep)
def T(x, y, z): return Matrix.Translation((x, y, z))
def rot(x=0, y=0, z=0): return R(x, y, z).to_matrix().to_4x4()


def arch(y, w, z0, z1, n=8, p=.72, x=0., keel=0.):
    """Y 위치의 아치 단면(등껍질). keel은 가운데를 능선처럼 세우는 높이"""
    o = []
    for i in range(n + 1):
        a = math.pi * i / n; c, s = math.cos(a), math.sin(a)
        o.append(V(x + w * math.copysign(abs(c) ** p, c), y, z0 + (z1 - z0) * abs(s) ** p + (keel if i == n // 2 else 0)))
    return o


def band(c, r, a0, a1, y, t, n=5, sq=1.):
    """XZ 평면에서 c를 감싸는 원호 띠 단면. 겹친 어깨 장갑에 쓴다. 각도는 +X가 0도"""
    ang = [math.radians(a0 + (a1 - a0) * i / n) for i in range(n + 1)]
    return [V(c[0] + r * math.cos(a), y, c[1] + r * sq * math.sin(a)) for a in ang] + [V(c[0] + (r - t) * math.cos(a), y, c[1] + (r - t) * sq * math.sin(a)) for a in reversed(ang)]


def lame(c, r, a0, a1, y0, y1, t=.09, n=5, k=.86, sq=1.):
    """앞뒤로 갈수록 오므라드는 휜 장갑판"""
    d = (y1 - y0) * .22
    return loft([band(c, r * f, a0 + e, a1 - e, y, t, n, sq) for y, f, e in ((y0, k, 7), (y0 + d, 1, 0), (y1 - d, 1, 0), (y1, k, 7))])


def sweep(pts, size, up=(1, 0, 0), n=6, p=1.):
    """점을 따라 굵기가 변하는 뿔, 발톱, 꼬리. size는 (up 방향 반폭, 직각 방향 반폭)"""
    P = [V(*q) for q in pts]; secs = []; up = V(*up)
    for i, q in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); u = (up - t * up.dot(t)).normalized(); v = t.cross(u)
        s = size[i]; a, b = s if isinstance(s, tuple) else (s, s)
        secs.append([q + u * a * math.copysign(abs(math.cos(h)) ** p, math.cos(h)) + v * b * math.copysign(abs(math.sin(h)) ** p, math.sin(h)) for h in (2 * math.pi * (k + .5) / n for k in range(n))])
    return loft(secs)


def cyl(m, b, a, c, r, mat='frame', seg=12, bv=0, rings=0, ring_mat='steel'): return hs.cyl(m, b, a, c, r, mat, min(seg, 12), 0, min(rings, 2))


def joint(m, b, at, r, w, axis=(1, 0, 0)):
    """어두운 관절 원통과 양쪽 캡"""
    a = V(*axis).normalized(); c = V(*at)
    cyl(m, b, c - a * w, c + a * w, r, 'frame', 12, 0, 1)
    for s in (1, -1):
        bm, rows = lathe([(r * 1.08, -.03), (r * 1.08, .03), (r * .8, .055), (r * .5, .055), (r * .42, .02), (0, .02)], 14, c + a * w * s, a * s)
        for i, q in enumerate(rows):
            for f in q: f.material_index = M['steel' if i == 3 else 'dark']
        add(bm, m, b, 'dark', 0, keep=True)


def jet(m, b, at, d, r, L, seg=14): return nozzle(m, b, at, d, r, L, seg, petals=False)


def orb(m, b, at, r, axis=(1, 0, 0), mat='frame'):
    """삼각형을 아낀 어깨 구관절"""
    bm, _ = lathe([(0, -r), (r * .7, -r * .7), (r, 0), (r * .7, r * .7), (0, r)], 14, at, axis); return add(bm, m, b, mat, 0)


def eye(m, b, at, d, r):
    """외눈: 깊은 통 안의 붉은 렌즈"""
    bm, rows = lathe([(r * 1.5, -r * .8), (r * 1.5, r * .2), (r * 1.3, r * .42), (r * 1.08, r * .42), (r, r * .05), (r * .62, r * .2), (r * .55, r * .12), (r * .3, r * .24), (0, r * .28)], 20, at, d)
    for i, q in enumerate(rows):
        for f in q: f.material_index = M['dark' if i < 4 else 'frame' if i == 5 else 'glow']
    return add(bm, m, b, 'dark', 0, keep=True)


def claw(m, b, h, s=1., mat='gray', tip='steel'):
    """손목 h에서 아래로 뻗은 세 갈래 집게손. 바깥 두 발톱과 마주 보는 안쪽 발톱 하나"""
    st = len(PARTS)
    cyl(m, b, (0, 0, .08), (0, 0, -.14), .13, 'frame', 14, .01, 1)
    pa(loft([sec(-.08, .14, -.16, .16, .05, .05), sec(-.24, .2, -.25, .25, .07, .07), sec(-.42, .15, -.22, .22, .06, .06)]), m, b, mat, .014, lambda q: inset(q, facing((1, 0, 0), .8, .03), .04, -.014, 'white', 'dark'))
    for y, x, k in ((-.16, .1, 1), (.16, .1, 1), (0, -.12, -1)):
        pa(sweep([(x, y, -.34), (x + .17 * k, y * 1.15, -.56), (x + .12 * k, y * 1.15, -.86)], [(.075, .085), (.085, .09), (.05, .06)], (0, 1, 0), 6), m, b, 'dark', .008)
        pa(sweep([(x + .13 * k, y * 1.15, -.8), (x + .03 * k, y * 1.1, -1.04), (x - .14 * k, y, -1.2)], [(.045, .065), (.035, .05), (.004, .006)], (0, 1, 0), 6), m, b, tip, .004)
    place(st, Matrix.Translation(h) @ Matrix.Scale(s, 4))


def slits(m, b, obs, at, n, w, h, k=3, gap=.11, slant=.35, up=(0, 0, 1)):
    """세력 표식: 아가미처럼 나란한 비스듬한 발광 틈"""
    ps = []
    for i in range(k):
        x = (i - (k - 1) / 2) * gap; q = h * (1 - .18 * i) / 2
        ps.append([(x - w / 2 - q * slant, -q), (x + w / 2 - q * slant, -q), (x + w / 2 + q * slant, q), (x - w / 2 + q * slant, q)])
    return decal(m, b, obs, at, n, ps, 'glow', up, lift=.006)
