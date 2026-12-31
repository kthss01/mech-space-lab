"""우주복 조종사의 부품 정의. 왼쪽(+X)만 만들고 오른쪽은 make.py가 대칭 복사한다.

hs.py의 베벨·홈 폭과 재질 무늬가 8m 메카 기준이라 실제의 SCALE배(키 7.2)로 만들고 베이크 후에 1.8m로 줄인다.
천은 관절에서 두 뼈의 가중치를 섞고, 장갑은 뼈 하나에 고정한다.
"""
import math
from mathutils import Euler, Matrix, Vector
from hs import *
import hs

SCALE = 4.
R = lambda x=0, y=0, z=0: Euler((math.radians(x), math.radians(y), math.radians(z)))

# 관절 위치(왼쪽, SCALE배). pilot_rig.py와 공유한다
J = dict(
    hips=(0, 0, 3.86), spine=(0, .02, 4.2), chest=(0, .03, 4.72), neck=(0, .02, 5.86), head=(0, 0, 6.06),
    thigh=(.4, 0, 3.72), shin=(.42, 0, 2.02), foot=(.42, .04, .42), toe=(.42, -.44, .12),
    clav=(.22, .02, 5.55), upper=(.82, .02, 5.52), fore=(.9, .03, 4.34), hand=(.94, 0, 3.24),
    fing1=(.95, -.02, 2.92), fing2=(.95, -.03, 2.72), thumb=(.86, -.12, 3.1),
)


def sm(a, b, x):
    t = max(0., min(1., (x - a) / (b - a))); return t * t * (3 - 2 * t)


def chain(zones):
    """위에서 아래로 이어지는 뼈의 가중치. zones: [(뼈, 아래쪽 경계 z, 섞는 반폭)], 마지막 경계는 무시한다"""
    def f(co):
        w = {}; rest = 1.
        for bone, z, r in zones[:-1]:
            k = sm(z - r, z + r, co.z) * rest
            if k > 1e-3: w[bone] = k
            rest -= k
        if rest > 1e-3: w[zones[-1][0]] = rest
        return w
    return f


def suit(module, rings, weights, mat='gray', seg=24, power=2.):
    """천으로 된 관. rings: (x, y, z, 반폭 x, 반폭 y)를 위에서 아래로"""
    out = []
    for x, y, z, rx, ry in rings:
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg; c, s = math.cos(a), math.sin(a)
            k = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
            ring.append(V(x + rx * c * k, y + ry * s * k, z))
        out.append(ring)
    return add(loft(list(reversed(out))), module, weights, mat, 0)


def pleats(x0, x1, y0, y1, z0, z1, r0, r1, n, amp=.075, ky=1.):
    """z0에서 z1로 내려가며 n개의 주름을 잡는다"""
    out = []
    for i in range(n * 4 + 1):
        t = i / (n * 4); r = r0 + (r1 - r0) * t; k = (1, 1 + amp * .8, 1 + amp, 1 + amp * .8)[i % 4] if i < n * 4 else 1
        r *= k * (1 - amp * .35)
        out.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, r, r * ky))
    return out


def torso():
    m = 'torso'
    w = chain([('chest', 4.72, .2), ('spine', 4.2, .22), ('hips', 0, 0)])
    # 몸통의 천: 허리에 주름을 둔다
    suit(m, [(0, .02, 5.86, .34, .33), (0, .02, 5.72, .52, .4), (0, .02, 5.4, .68, .43), (0, .02, 4.95, .62, .43)]
         + [(0, .02, z, rx, rx * .74) for _, _, z, rx, _ in pleats(0, 0, 0, 0, 4.86, 4.12, .57, .54, 5, .06)]
         + [(0, .02, 3.96, .6, .43), (0, .02, 3.66, .62, .44), (0, .02, 3.46, .44, .38), (0, .02, 3.36, .2, .3)], w, seg=32, power=2.4)
    # 가슴 장갑
    def cp(b):
        inset(b, facing((0, -1, 0), .8, .08), .06, -.025, 'white', 'dark')
        groove(b, (0, 0, 5.12), (0, .15, 1), .024, .024)
        groove(b, (.4, 0, 0), (1, 0, .25), .02, .022, where=lambda c: c.y < 0 and c.z > 5.12)
        groove(b, (-.4, 0, 0), (1, 0, -.25), .02, .022, where=lambda c: c.y < 0 and c.z > 5.12)
    add(loft([sec(4.82, .46, -.5, .4, .12, .1, 0, 0), sec(5.02, .64, -.6, .47, .18, .14), sec(5.38, .72, -.62, .5, .2, .16), sec(5.66, .58, -.5, .46, .18, .15), sec(5.8, .42, -.4, .4, .14, .13)]),
        m, 'chest', 'white', .03, post=cp)
    # 목 고정 링
    bm, _ = lathe([(.36, -.08), (.47, -.08), (.5, -.02), (.5, .06), (.45, .11), (.36, .11)], 36, (0, 0, 5.9)); add(bm, m, 'chest', 'steel', .008)
    for a in (35, 145, 215, 325): bolt(m, 'chest', (.5 * math.cos(math.radians(a)), .5 * math.sin(math.radians(a)), 5.92), (math.cos(math.radians(a)), math.sin(math.radians(a)), 0), .028)
    # 가슴 조작반
    add(loft([sec(5.0, .26, -.72, -.55, .05, .02), sec(5.05, .29, -.76, -.55, .05, .02), sec(5.33, .29, -.76, -.55, .05, .02), sec(5.38, .26, -.72, -.55, .05, .02)]), m, 'chest', 'dark', .012)
    add(box((-.1, -.765, 5.21), (.26, .02, .2)), m, 'chest', 'glow', .006)
    for i, k in enumerate(('accent', 'steel', 'steel')): bolt(m, 'chest', (.15, -.76, 5.28 - i * .08), (0, -1, 0), .03, k)
    for s in (-1, 1):
        hub(m, 'chest', (s * .43, -.59, 5.24), (0, -1, 0), .085, .05, 'dark', 'steel')
        # 공기 호스: 조작반 옆에서 어깨를 넘어 등 장치로 간다
        tube(m, 'chest', [(s * .43, -.62, 5.24), (s * .62, -.72, 5.44), (s * .62, -.46, 5.8), (s * .5, .05, 5.94), (s * .4, .5, 5.72)], .042, 'accent' if s > 0 else 'frame')
    # 벨트와 골반
    add(loft([sec(3.74, .66, -.5, .5, .17, .17), sec(3.78, .69, -.53, .53, .18, .18), sec(3.94, .67, -.51, .52, .18, .18), sec(3.98, .63, -.47, .49, .17, .17)]), m, 'hips', 'dark', .014)
    add(box((0, -.54, 3.86), (.26, .07, .2)), m, 'hips', 'steel', .02)
    add(box((0, -.58, 3.86), (.13, .03, .1)), m, 'hips', 'accent', .01)
    for x, y, rz, k in ((.44, -.5, 24, 'dark'), (-.44, -.5, -24, 'dark'), (.7, .02, 90, 'white'), (-.7, .02, 90, 'white'), (.3, .55, 0, 'dark'), (-.3, .55, 0, 'dark')):
        add(box((x, y, 3.78), (.27, .15, .32), R(0, 0, rz)), m, 'hips', k, .025)
        add(box((x * 1.03, y * 1.03, 3.9), (.29, .17, .1), R(0, 0, rz)), m, 'hips', 'gray' if k == 'dark' else 'accent', .018)
    add(plate([(-.24, 3.74), (.24, 3.74), (.17, 3.46), (.06, 3.32), (-.06, 3.32), (-.17, 3.46)], 'Y', -.4, -.52, .03, .85), m, 'hips', 'white', .014)


def backpack():
    """등 생명유지장치"""
    m, b = 'torso', 'chest'
    def p(k):
        inset(k, facing((0, 1, 0), .9, .1), .07, -.03, 'white', 'dark')
        groove(k, (0, 0, 5.42), (0, 0, 1), .026, .03); groove(k, (0, 0, 4.74), (0, 0, 1), .026, .03)
    add(loft([sec(4.36, .4, .4, .84, .06, .1), sec(4.46, .5, .4, .96, .06, .14), sec(5.5, .54, .4, 1.0, .06, .15), sec(5.8, .5, .4, .93, .06, .14), sec(5.94, .38, .42, .78, .05, .1)]), m, b, 'white', .03, post=p)
    for s in (-1, 1):   # 산소통
        bm, _ = lathe([(0, 0), (.1, .015), (.155, .07), (.17, .16), (.17, .9), (.155, .99), (.1, 1.05), (.06, 1.06), (.06, 1.14), (0, 1.14)], 24, (s * .6, .72, 4.46)); add(bm, m, b, 'accent', .006)
        for z in (4.72, 5.28):
            bm, _ = lathe([(.165, -.035), (.186, -.035), (.186, .035), (.165, .035)], 24, (s * .6, .72, z)); add(bm, m, b, 'frame', .005)
        tube(m, b, [(s * .6, .72, 5.6), (s * .58, .74, 5.76), (s * .44, .76, 5.8)], .03, 'steel')
        nozzle(m, b, (s * .24, .72, 4.36), (0, .12, -1), .1, .16, 20)
    vent(m, b, (0, .99, 5.08), (.5, .06, .3), 5, rot=R(0, 0, 180))
    add(box((0, 1.0, 5.6), (.34, .05, .1)), m, b, 'glow', .01)
    # 안테나
    cyl(m, b, (-.34, .62, 5.86), (-.34, .62, 6.0), .045, 'dark', 14, .008)
    cyl(m, b, (-.34, .62, 6.0), (-.34, .66, 6.62), .013, 'steel', 8, 0)
    bm, _ = lathe([(0, -.03), (.03, 0), (0, .03)], 10, (-.34, .66, 6.64)); add(bm, m, b, 'accent', 0)


def head():
    m, b, c = 'head', 'head', V(0, .02, 6.54)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=24, radius=1)
    bm.transform(Matrix.Rotation(math.radians(4.5), 4, 'Z'))
    for v in bm.verts:
        n = v.co.copy(); v.co = V(n.x * .57, n.y * (.6 if n.y < 0 else .62), n.z * (.57 if n.z > 0 else .66))
        if n.z < -.72: v.co.z = -.66 * .72 - (-n.z - .72) * .2   # 목 링에 앉는 평평한 바닥
        v.co += c
    for f in bm.faces: f.material_index = M['white']
    bm.normal_update()
    def window(f):
        d = f.calc_center_median() - c; az = math.degrees(math.atan2(d.x, -d.y)); el = math.degrees(math.atan2(d.z, math.hypot(d.x, d.y)))
        return abs(az) < 66 and -30 < el < 36
    fs = [f for f in bm.faces if window(f)]
    rim = bmesh.ops.inset_region(bm, faces=fs, thickness=.045, depth=.035, use_even_offset=True)['faces']
    for f in rim: f.material_index = M['dark']
    rim = bmesh.ops.inset_region(bm, faces=fs, thickness=.02, depth=-.03, use_even_offset=True)['faces']
    for f in rim: f.material_index = M['frame']
    for f in fs: f.material_index = M['visor']
    add(bm, m, b, 'white', 0, keep=True)
    # 정수리 능선과 이마 보호대
    crest = []
    for i in range(9):
        a = math.radians(48 + i * 14); y, z = -math.cos(a) * .61, math.sin(a) * .58; n = V(0, y, z).normalized(); w = .1 - .03 * abs(i - 4) / 4
        p = c + V(0, y, z)
        crest.append([p + V(-w, 0, 0) - n * .05, p + V(w, 0, 0) - n * .05, p + V(w, 0, 0) + n * .03, p + V(w * .6, 0, 0) + n * .055, p + V(-w * .6, 0, 0) + n * .055, p + V(-w, 0, 0) + n * .03])
    add(loft(crest), m, b, 'accent', .008)
    for s in (-1, 1):
        hub(m, b, (s * .55, .06, 6.52), (s, 0, 0), .2, .07, 'dark', 'steel', s > 0)
        # 헬멧 옆의 작업등
        add(box((s * .53, -.2, 6.76), (.11, .24, .12), R(-6, s * 12, 0)), m, b, 'dark', .02)
        add(box((s * .53, -.325, 6.773), (.07, .02, .08), R(-6, s * 12, 0)), m, b, 'glow', .004)
    # 턱 호흡구
    add(loft([sec(6.12, .15, -.54, -.36, .05, .03), sec(6.2, .2, -.61, -.36, .06, .03), sec(6.3, .18, -.62, -.4, .06, .03)]), m, b, 'dark', .014)
    for s in (-1, 1): bolt(m, b, (s * .1, -.61, 6.22), (0, -1, 0), .036)
    # 헬멧 아래 주름 목
    suit(m, [(x, y, z, r, ry) for x, y, z, r, ry in pleats(0, 0, .02, .02, 6.2, 5.86, .4, .38, 3, .06)], chain([('head', 6.04, .12), ('chest', 0, 0)]), 'dark', 28)


def arm():
    m, x = 'arm', .82
    w = chain([('upper', 4.34, .17), ('fore', 3.24, .08), ('hand', 0, 0)])
    # 어깨 공 관절
    bm, _ = lathe([(0, -.29), (.13, -.26), (.23, -.17), (.275, 0), (.23, .17), (.13, .26), (0, .29)], 24, (.78, .02, 5.5)); add(bm, m, 'upper', 'gray', 0)
    suit(m, [(.8, .02, 5.52, .2, .22)] + pleats(.81, .83, .02, .02, 5.4, 5.08, .25, .235, 3) + [(.86, .02, 4.78, .225, .23)]
         + pleats(.87, .905, .025, .03, 4.62, 4.06, .215, .2, 5, .09) + [(.915, .025, 3.8, .2, .2), (.925, .015, 3.5, .175, .175)] + pleats(.93, .94, .01, 0, 3.42, 3.2, .165, .15, 2), w, seg=22)
    # 어깨 장갑
    def pp(b):
        inset(b, facing((1, 0, 0), .75, .03), .045, -.018, 'accent', 'dark')
        groove(b, (0, 0, 5.52), (-.3, 0, 1), .018, .018)
    add(loft([sec(5.24, .1, -.27, .3, .07, .07, 1.05), sec(5.44, .16, -.33, .36, .1, .1, 1.02), sec(5.68, .19, -.31, .34, .11, .11, .93, 0, .2), sec(5.82, .13, -.2, .24, .08, .08, .82, 0, .16)]), m, 'upper', 'white', .02, post=pp)
    # 위팔 띠와 바깥 판
    bm, _ = lathe([(.236, -.04), (.256, -.04), (.256, .04), (.236, .04)], 24, (.852, .02, 4.9)); add(bm, m, 'upper', 'dark', .006)
    # 팔꿈치 보호대
    add(loft([sec(4.12, .11, .12, .27, .03, .05, .9), sec(4.32, .17, .1, .33, .04, .08, .9), sec(4.5, .11, .12, .27, .03, .05, .9)]), m, 'fore', 'white', .016)
    # 아래팔 장갑과 손목 조작기
    def fp(b):
        inset(b, facing((1, 0, 0), .8, .03), .04, -.016, 'white', 'dark'); groove(b, (0, 0, 3.62), (0, 0, 1), .018, .018)
    add(loft([sec(3.44, .19, -.2, .21, .07, .07, .928), sec(3.56, .22, -.235, .24, .08, .08, .925), sec(3.86, .235, -.25, .265, .09, .09, .915), sec(3.98, .2, -.22, .23, .08, .08, .91)]), m, 'fore', 'white', .018, post=fp)
    add(box((.925, -.265, 3.7), (.22, .08, .24)), m, 'fore', 'dark', .016)
    add(box((.925, -.308, 3.72), (.15, .012, .13)), m, 'fore', 'glow', .004)
    # 장갑 고정 링
    bm, _ = lathe([(.14, -.05), (.185, -.05), (.2, -.02), (.2, .03), (.18, .06), (.14, .06)], 24, (.935, .0, 3.33)); add(bm, m, 'fore', 'steel', .006)
    # 손: 손바닥, 네 손가락, 엄지
    add(loft([sec(2.9, .075, -.17, .14, .04, .04, .95), sec(3.02, .09, -.19, .155, .05, .05, .95), sec(3.22, .085, -.14, .13, .05, .05, .94)]), m, 'hand', 'dark', .02)
    add(box((1.04, -.01, 3.06), (.03, .22, .17)), m, 'hand', 'white', .014)
    for i in range(4):
        y = -.135 + i * .088; r = .043 if i < 3 else .037; d = .02 if i in (1, 2) else 0
        cyl(m, 'fing1', (.95, y, 2.95), (.95, y, 2.72), r, 'dark', 12, .008)
        cyl(m, 'fing2', (.95, y, 2.735), (.945, y, 2.54 - d), r * .93, 'dark', 12, .014)
    cyl(m, 'thumb', (.9, -.14, 3.12), (.84, -.23, 2.88), .046, 'dark', 12, .014)


def leg():
    m, x = 'leg', .41
    w = chain([('hips', 3.66, .16), ('thigh', 2.02, .22), ('shin', .5, .1), ('foot', 0, 0)])
    suit(m, [(.36, .02, 3.8, .29, .35)] + pleats(.37, .39, .02, .02, 3.68, 3.36, .34, .345, 2, .05, 1.06) + [(.4, .02, 3.05, .335, .345), (.41, .01, 2.6, .29, .295)]
         + pleats(.415, .42, 0, .01, 2.36, 1.7, .255, .24, 6, .085) + [(.42, .05, 1.42, .25, .26), (.42, .05, 1.0, .215, .225), (.42, .04, .74, .2, .21), (.42, .03, .44, .19, .2)], w, seg=24)
    # 허벅지 앞·바깥 판
    add(loft([sec(2.62, .14, -.36, -.22, .05, .02, x), sec(2.76, .2, -.41, -.2, .08, .02, x), sec(3.18, .23, -.43, -.2, .09, .02, x), sec(3.3, .16, -.38, -.24, .06, .02, x)]), m, 'thigh', 'white', .018,
        post=lambda b: (inset(b, facing((0, -1, 0), .9, .03), .045, -.016, 'white', 'dark'), groove(b, (0, 0, 3.02), (0, 0, 1), .018, .018)))
    add(box((.755, .02, 2.98), (.1, .3, .42)), m, 'thigh', 'dark', .03)
    add(box((.78, .02, 3.12), (.09, .32, .12)), m, 'thigh', 'accent', .02)
    bm, _ = lathe([(.3, -.035), (.345, -.035), (.345, .035), (.3, .035)], 26, (.405, .015, 2.7)); add(bm, m, 'thigh', 'dark', .006)
    # 무릎 보호대
    add(loft([sec(1.74, .11, -.33, -.18, .05, .02, .42), sec(1.86, .18, -.4, -.16, .09, .02, .42), sec(2.1, .195, -.42, -.15, .1, .02, .42), sec(2.28, .12, -.35, -.2, .06, .02, .42)]), m, 'shin', 'accent', .016,
        post=lambda b: inset(b, facing((0, -1, 0), .85, .02), .04, -.014, 'accent', 'dark'))
    # 정강이 장갑
    def sp(b):
        inset(b, facing((0, -1, 0), .8, .03), .04, -.016, 'white', 'dark'); groove(b, (0, 0, 1.06), (0, .2, 1), .018, .018); groove(b, (0, .1, 0), (0, 1, 0), .018, .018)
    add(loft([sec(.72, .235, -.25, .27, .08, .08, .42), sec(.86, .245, -.28, .29, .09, .1, .42), sec(1.36, .29, -.32, .34, .11, .12, .42), sec(1.6, .235, -.28, .28, .09, .1, .42)]), m, 'shin', 'white', .02, post=sp)
    for z in (1.44, .82): bolt(m, 'shin', (.7 if z > 1 else .66, .02, z), (1, 0, 0), .026)
    # 부츠: Y축을 따라 쌓은 단면
    def fs(y, w, z0, z1, c):
        return [V(.42 - w + c, y, z1), V(.42 + w - c, y, z1), V(.42 + w, y, z1 - c), V(.42 + w, y, z0 + .03), V(.42 + w - .03, y, z0), V(.42 - w + .03, y, z0), V(.42 - w, y, z0 + .03), V(.42 - w, y, z1 - c)]
    add(loft([fs(.33, .15, .08, .42, .07), fs(.26, .2, .08, .56, .08), fs(-.06, .22, .08, .6, .1), fs(-.3, .22, .08, .4, .1), fs(-.44, .22, .08, .33, .09)]), m, 'foot', 'dark', .02)
    add(loft([sec(.5, .235, -.24, .27, .09, .09, .42), sec(.56, .25, -.25, .285, .1, .1, .42), sec(.68, .235, -.24, .27, .09, .09, .42)]), m, 'foot', 'white', .014)
    add(loft([fs(.35, .19, 0, .1, .02), fs(.05, .21, 0, .1, .02), fs(-.43, .24, 0, .1, .02)]), m, 'foot', 'frame', .014)
    add(box((.42, .32, .3), (.2, .08, .24)), m, 'foot', 'accent', .02)
    add(box((.42, -.24, .42), (.4, .1, .07), R(28, 0, 0)), m, 'foot', 'steel', .014)
    add(loft([fs(-.42, .215, .08, .33, .09), fs(-.6, .215, .08, .3, .09), fs(-.76, .16, .08, .22, .07), fs(-.8, .12, .09, .17, .04)]), m, 'toe', 'white', .018)
    add(loft([fs(-.41, .24, 0, .1, .02), fs(-.62, .235, 0, .1, .02), fs(-.8, .15, .015, .1, .02)]), m, 'toe', 'frame', .014)


ALL = (torso, backpack, head, arm, leg)
SIDED = {'arm', 'leg'}

# 재질 조정: gray는 우주복 천, visor는 금색 코팅 바이저다
MATERIALS = {
    'white':  ((.56, .565, .56), .0, .44, (.3, .31, .32), .7, None, 0),
    'gray':   ((.33, .3, .245), .0, .88, (.4, .38, .33), .0, None, 0),
    'dark':   ((.05, .057, .068), .1, .55, (.3, .31, .33), .5, None, 0),
    'visor':  ((.36, .185, .045), 1., .13, None, 0, None, 0),
}
