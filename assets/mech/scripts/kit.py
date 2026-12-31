"""여러 기체가 함께 쓰는 부품: 손, 조종석, 단추형 추진구. 장갑 형태는 기체마다 parts.py에서 만든다."""
from mathutils import Euler, Matrix, Vector
from hs import *

R = lambda x=0, y=0, z=0: Euler((math.radians(x), math.radians(y), math.radians(z)))


def hand_joints(h, s=1.):
    """손목 위치 h에서 손가락 관절을 정한다. 팔을 내린 왼손 기준으로 손등이 +X, 엄지가 -Y를 본다"""
    p = lambda x, y, z: (h[0] + x * s, h[1] + y * s, h[2] + z * s)
    return dict(fing1=p(.02, 0, -.5), fing2=p(.02, 0, -.72), thumb=p(-.07, -.2, -.2))


def hand(m, h, s=1., armor='white', trim='accent', finger='dark', plate_=True):
    T = Matrix.Translation(h) @ Matrix.Scale(s, 4); j = hand_joints((0, 0, 0)); st = len(PARTS)
    cyl(m, 'hand', (0, 0, .06), (0, 0, -.16), .125, 'frame', 20, .01, 2)
    # 손바닥: 손가락 쪽으로 넓어지는 상자와 바닥판
    add(loft([sec(-.1, .085, -.13, .14, .03, .03), sec(-.2, .115, -.21, .21, .05, .05), sec(-.42, .115, -.235, .235, .04, .04), sec(-.5, .09, -.225, .225, .03, .03)]), m, 'hand', finger, .014,
        post=lambda b: (inset(b, facing((-1, 0, 0), .9, .03), .04, .012, 'gray', 'frame'), groove(b, (0, 0, -.3), (0, 0, 1), .014, .014)))
    if plate_:
        add(plate([(-.2, -.12), (.2, -.12), (.25, -.24), (.23, -.43), (-.23, -.43), (-.25, -.24)], 'X', .09, .2, .035, .82), m, 'hand', armor, .012,
            post=lambda b: (inset(b, facing((1, 0, 0), .9, .04), .035, -.012, trim, 'frame'),))
    for i in range(4):
        y = -.174 + i * .116; k = (.96, 1.05, 1., .86)[i]; w = .05; zz = [-.5, -.5 - .23 * k, -.5 - .39 * k, -.5 - .52 * k]
        # 너클 가드
        add(loft([sec(-.435, .04, y - .048, y + .048, .012, .012, .1), sec(-.49, .05, y - .05, y + .05, .014, .014, .115), sec(-.55, .03, y - .044, y + .044, .012, .012, .1)]), m, 'fing1', armor, .008, 1)
        for bone, a, b, ww in (('fing1', zz[0], zz[1], w), ('fing2', zz[1], zz[2], w * .93), ('fing2', zz[2], zz[3], w * .84)):
            add(loft([sec(a, ww * .8, y - ww * .8, y + ww * .8, .014, .014, .02), sec(mix_(a, b, .3), ww * 1.02, y - ww, y + ww, .016, .016, .024), sec(mix_(a, b, .8), ww * .95, y - ww * .95, y + ww * .95, .016, .016, .02), sec(b + .008, ww * .7, y - ww * .75, y + ww * .75, .014, .014, .012)]), m, bone, finger, .007, 1)
            cyl(m, bone, (.02, y - ww * .86, a), (.02, y + ww * .86, a), ww * .82, 'steel', 12, .004)
            if bone == 'fing2' and a == zz[1]: add(box((.02 + ww * 1.02, y, (a + b) / 2 - .005), (.022, ww * 1.3, abs(a - b) * .55)), m, bone, 'gray', .005, 1)
    # 엄지: 손바닥 앞쪽 아래에서 비스듬히 나온다
    t = V(*j['thumb']); Q = Matrix.Translation(t) @ R(-24, 26, 0).to_matrix().to_4x4()
    bm, _ = lathe([(0, -.085), (.06, -.065), (.085, 0), (.06, .065), (0, .085)], 16, (0, 0, 0), (0, 1, .3)); add(bm, m, 'thumb', 'frame', 0, xf=Q)
    for a, b, w in ((-.03, -.2, .058), (-.205, -.36, .048)):
        add(loft([sec(a, w * .85, -w * .85, w * .85, .015, .015), sec(mix_(a, b, .35), w * 1.05, -w * 1.05, w * 1.05, .018, .018), sec(b, w * .75, -w * .75, w * .75, .014, .014)]), m, 'thumb', finger, .007, 1, xf=Q)
        add(loft([sec(a - .02, w * .5, -w * 1.25, -w * .8, .01, .01), sec(b + .03, w * .45, -w * 1.12, -w * .7, .01, .01)]), m, 'thumb', 'gray', .005, 1, xf=Q)
    for o, mm, bb in PARTS[st:]: o.data.transform(T)


def mix_(a, b, t): return a + (b - a) * t


def cockpit(m, b, seat, w=.32, back=.3, mat='dark', side_z=.12):
    """좌석, 팔걸이 콘솔, 조종간, 계기 화면. seat은 앉은 조종사의 엉덩이 위치이고 정면은 -Y다"""
    x, y, z = seat
    add(plate([(-.19, z - .05), (.19, z - .05), (.21, z - .1), (.17, z - .16), (-.17, z - .16), (-.21, z - .1)], 'Y', y - .28, y + .2, .04, .9), m, b, mat, .012, xf=Matrix.Translation((x, 0, 0)))
    add(box((x, y - .05, z - .035), (.32, .38, .05)), m, b, 'gray', .02)
    # 등받이와 머리받이는 뒤로 기운다
    Q = Matrix.Translation((x, y + .17, z - .06)) @ R(-12, 0, 0).to_matrix().to_4x4()
    add(loft([sec(0, .17, -.02, .09, .02, .02), sec(.3, .2, -.03, .1, .03, .02), sec(.56, .17, -.02, .1, .03, .02), sec(.62, .12, 0, .09, .02, .02)]), m, b, mat, .012, xf=Q, post=lambda q: groove(q, (0, 0, .36), (0, 0, 1), .012, .012))
    add(box((0, -.035, .28), (.24, .04, .46)), m, b, 'gray', .018, xf=Q)
    add(box((0, 0, .72), (.2, .09, .16)), m, b, 'gray', .025, xf=Q)
    for s in (1, -1):
        add(box((x + s * .245, y - .1, z + .1), (.09, .46, .06)), m, b, mat, .012)
        add(box((x + s * .245, y - .22, z + .137), (.066, .15, .012)), m, b, 'glow', 0)
        cyl(m, b, (x + s * .235, y - .37, z + .1), (x + s * .225, y - .4, z + .25), .02, 'steel', 10, 0); add(box((x + s * .225, y - .4, z + .27), (.045, .055, .08)), m, b, 'accent', .012, 1)
        add(box((x + s * (w - .012), y - .05, z + .5), (.012, .34, .2)), m, b, 'visor', 0); add(box((x + s * (w - .02), y - .05, z + .5), (.012, .27, .012)), m, b, 'glow', 0)
        add(box((x + s * (w - .015), y - .05, z + .82), (.02, .4, .02)), m, b, 'glow', 0)


def port(m, bone, at, d, r, core='burner'):
    """장갑에 묻힌 자세 제어 추진구나 센서"""
    bm, rows = lathe([(r, -.02), (r, r * .3), (r * .85, r * .3), (r * .67, -.15 * r), (r * .37, -.15 * r), (r * .3, .08 * r), (0, r * .12)], 22, at, d)
    for i, q in enumerate(rows):
        for f in q: f.material_index = M['steel' if i < 2 else 'frame' if i < 4 else core]
    return add(bm, m, bone, 'steel', 0, keep=True)


def lens(m, bone, at, d, r, core='glow'):
    bm, rows = lathe([(r, -r * .3), (r, r * .3), (r * .83, r * .39), (r * .7, r * .09), (r * .66, r * .09), (r * .39, r * .26), (0, r * .3)], 28, at, d)
    for i, q in enumerate(rows):
        for f in q: f.material_index = M['steel' if i < 3 else core]
    return add(bm, m, bone, 'steel', 0, keep=True)


def ball(m, bone, at, r, axis=(1, 0, 0), mat='steel'):
    p = [(0, -1), (.38, -.92), (.7, -.7), (.92, -.38), (1, 0), (.92, .38), (.7, .7), (.38, .92), (0, 1)]
    bm, _ = lathe([(a * r, b * r) for a, b in p], 28, at, axis); return add(bm, m, bone, mat, 0)


# ---------- 기울어진 팔다리를 위한 도구 ----------

def frame(a, b):
    """a가 원점이고 b가 (0, 0, -길이)에 오는 좌표계. 팔다리를 곧게 세운 채 만들고 place로 제자리에 놓는다"""
    a, b = V(*a), V(*b); z = (a - b).normalized(); x = (V(1, 0, 0) - z * z.x).normalized(); y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4(); m.translation = a; return m


def place(start, m):
    """PARTS[start:]를 m으로 옮긴다. 글자 표식의 기준도 함께 옮긴다"""
    for o, _, _ in PARTS[start:]:
        o.data.transform(m)
        for g in o.vertex_groups:
            if g.name.startswith('TXT_'):
                i = int(g.name[4:]); u, c = TEXTS[i]; TEXTS[i] = (m.to_3x3() @ u, m @ c)


def ysec(y, w, z0, z1, ct=.08, cb=.08, x=0., ctx=None, cbx=None):
    """Y 위치의 8각 단면. ct/cb: 위/아래 모따기"""
    a = ct if ctx is None else ctx; b = cb if cbx is None else cbx
    return [V(x + p, y, z) for p, z in ((-w + a, z1), (w - a, z1), (w, z1 - ct), (w, z0 + cb), (w - b, z0), (-w + b, z0), (-w, z0 + cb), (-w, z1 - ct))]


def xsec(x, y0, y1, z0, z1, c=.05):
    """X 위치의 8각 단면"""
    return [V(x, p, z) for p, z in ((y0 + c, z1), (y1 - c, z1), (y1, z1 - c), (y1, z0 + c), (y1 - c, z0), (y0 + c, z0), (y0, z0 + c), (y0, z1 - c))]


def side(lo=.8, amin=.03): return lambda f: abs(f.normal.x) > lo and f.calc_area() > amin
