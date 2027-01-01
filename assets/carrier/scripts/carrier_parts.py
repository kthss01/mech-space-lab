"""강습 전함 해태의 부품 정의.

좌표: Blender 기준 Z가 위, 뱃머리는 -Y, 왼쪽이 +X, 원점은 선체 중심. 1단위 = 1m.
골조(core) 위에 틈을 두고 장갑판(slab)을 덮는 방식과 도구는 비행선 두루미의 것을 그대로 쓴다.
모듈 H는 조명 아틀라스를 쓰는 큰 부품, S는 정점 음영만 쓰는 잔부품, TM·TA·RD는 따로 도는 부품이다.
"""
import bpy, bmesh, math, random, os
from mathutils import Matrix, Vector
import hs, ship_parts as sp
from hs import V, lathe, loft, box, plate, M

for _n in ('mid', 'rad', 'yellow', 'red', 'warm', 'amber', 'ember', 'strip', 'bridge'):
    if _n not in hs.M: hs.M[_n] = len(hs.MATS); hs.MATS.append(_n)


def add(bm, module, bone=None, mat='white', bv=.06, seg=1, **k): return hs.add(bm, module, bone or module, mat, bv, seg, **k)


sp.add = add   # 300m 크기에서는 베벨 한 단이면 충분하다
slab, lens = sp.slab, sp.lens
rnd = random.Random(300)

# ---------- 게임과 맞춘 치수 ----------
MOUTH = dict(x=10., z0=-6., z1=10., y=-150., depth=49.)      # 사출구: 폭 20, 높이 16, 바닥 z=-6, 출구 면 y=-150
TURRETS = [('Main_1', (0, -104, 18.9), False), ('Main_2', (0, -66, 25.2), False), ('Main_3', (0, 99, 23.4), False),
           ('Main_4', (0, -92, -25.6), True), ('Main_5', (0, -28, -25.6), True), ('Main_6', (0, 66, -25.6), True)]
AA = []        # (위치, 바깥 방향 n, 기본 방위)
THRUSTERS = {}  # 이름 → (위치, 반지름)


# ---------- 몸체와 장갑 ----------
class Body:
    """같은 수의 점으로 된 단면을 이은 몸체. i번 띠는 점 i와 i+1 사이, a는 그 안의 비율, t는 중심선을 따라간 거리"""
    def __init__(s, rings):
        s.r = [[V(*p) for p in r] for r in rings]; s.c = [sum(r, V(0, 0, 0)) / len(r) for r in s.r]; s.t = [0.]
        for a, b in zip(s.c, s.c[1:]): s.t.append(s.t[-1] + (b - a).length)
    def ring(s, t):
        for k in range(len(s.t) - 1):
            if t <= s.t[k + 1] + 1e-6: break
        f = (t - s.t[k]) / (s.t[k + 1] - s.t[k]); return [p.lerp(q, f) for p, q in zip(s.r[k], s.r[k + 1])], s.c[k].lerp(s.c[k + 1], f)
    def P(s, i, a, t): r, _ = s.ring(t); return r[i].lerp(r[(i + 1) % len(r)], a)
    def frame(s, i, a, t):
        """표면 위의 점, 진행 방향, 법선"""
        L = s.t[-1]; t = min(max(t, .01), L - .01); p = s.P(i, a, t); d = (s.P(i, a, min(L, t + .1)) - s.P(i, a, max(0, t - .1))).normalized()
        e = s.P(i, 1, t) - s.P(i, 0, t); n = d.cross(e).normalized(); return p, d, n if n.dot(p - s.ring(t)[1]) > 0 else -n
    def core(s, mat='frame', module='H', caps=(1, 1)):
        bm = loft(s.r); bm.faces.ensure_lookup_table(); f = bm.faces[:]
        kill = [x for x, k in zip(f[-2:], caps) if not k]
        if kill: bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
        return add(bm, module, mat=mat, bv=0)


def pick(pal):
    x = rnd.random() * sum(w for _, w in pal)
    for m, w in pal:
        x -= w
        if x <= 0: return m
    return pal[0][0]


HULL = [('white', 6), ('mid', 2.2), ('gray', 1.3), ('accent', .22)]
DARK = [('gray', 5), ('dark', 3), ('mid', 2)]
LIGHT = [('white', 7), ('mid', 2)]


def divide(a, b, lo, hi):
    w = []
    while sum(w) < b - a: w.append(rnd.uniform(lo, hi))
    k = (b - a) / sum(w); out = [a]
    for x in w: out.append(out[-1] + x * k)
    return out


def relief(p0, p1, chance=.55, amin=5):
    """장갑판 표면을 진행 방향으로 나누고 일부를 파거나 띄운다"""
    if rnd.random() > chance: return None
    k = rnd.choice([(.5,), (.35,), (.3, .7), (.62,)]); d = (p1 - p0)
    def f(b, n):
        for x in k: sp.split(b, p0 + d * x, d.normalized())
        fs = [q for q in sp.tops(b, n, amin) if rnd.random() < .62]
        if not fs: return
        up = rnd.choice([-.2, -.2, .18]); bmesh.ops.inset_individual(b, faces=fs, thickness=min(.55, .12 * math.sqrt(fs[-1].calc_area())), depth=0, use_even_offset=True)
        r = bmesh.ops.inset_individual(b, faces=fs, thickness=.07, depth=up, use_even_offset=True)
        if up < 0:
            for q in r['faces']: q.material_index = M['frame']
        if rnd.random() < .22: fs[0].material_index = M[rnd.choice(['gray', 'mid', 'dark'])]
    return f


def armor(body, rows, pitch=(11, 20), pal=HULL, t=.8, gap=.14, skip=None, span=None, module='H', bv=.07, rel=.55, cut=.3):
    """rows: {띠 번호: [a0, a1, ...]}. skip(p)이 참인 자리는 비운다"""
    for i, aa in rows.items():
        for a0, a1 in zip(aa, aa[1:]):
            if a0 is None or a1 is None: continue
            ts = []
            for k in range(len(body.t) - 1): ts += divide(body.t[k], body.t[k + 1], *pitch)[:-1]
            ts.append(body.t[-1])
            for u, v in zip(ts, ts[1:]):
                if span and not (span[0] <= (u + v) / 2 <= span[1]): continue
                q = [body.P(i, a0, u), body.P(i, a0, v), body.P(i, a1, v), body.P(i, a1, u)]
                c, _, n = body.frame(i, (a0 + a1) / 2, (u + v) / 2)
                if (q[0] - q[3]).length < .3 or (skip and any(skip(x) for x in (c, *[c.lerp(z, .9) for z in q]))): continue
                w = min((q[0] - q[3]).length, (q[0] - q[1]).length); k = [rnd.uniform(.15, .35) * w if rnd.random() < cut * .5 else 0 for _ in q]
                slab(q, n, module, pick(pal), t * rnd.choice([1, 1, 1, 1.22, .8]), k, gap, bv, relief((q[0] + q[3]) / 2, (q[1] + q[2]) / 2, rel), .25)


def cap(pts, n, mat='white', t=.8, module='H', gap=.2, post=None): return slab(pts, n, module, mat, t, (), gap, .1, post, .25)


# ---------- 잔부품 ----------
class Bag:
    """베벨 없는 작은 상자들을 한 메시로 모은다"""
    def __init__(s, module='S'): s.bm = bmesh.new(); s.m = module
    def box(s, c, sz, mat='gray', x=V(0, 1, 0), n=V(0, 0, 1), taper=1., bottom=False):
        """c는 바닥 중심, sz=(x 방향, 옆, 높이)"""
        y = n.cross(x).normalized(); v = []
        for h, k in ((0, 1), (sz[2], taper)):
            for i, j in ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)): v.append(s.bm.verts.new(c + x * (sz[0] * i * k) + y * (sz[1] * j * k) + n * h))
        q = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)] + ([(3, 2, 1, 0)] if bottom else [])
        for f in q: s.bm.faces.new([v[i] for i in f]).material_index = M[mat]
    def rod(s, a, b, r, mat='steel', seg=4):
        a, b = V(*a), V(*b); d = (b - a).normalized(); u = d.orthogonal().normalized(); w = d.cross(u); v = []
        for p in (a, b): v.append([s.bm.verts.new(p + (u * math.cos(math.tau * i / seg) + w * math.sin(math.tau * i / seg)) * r) for i in range(seg)])
        for i in range(seg): s.bm.faces.new((v[0][i], v[0][(i + 1) % seg], v[1][(i + 1) % seg], v[1][i])).material_index = M[mat]
        s.bm.faces.new(v[1]).material_index = M[mat]
    def quad(s, c, x, n, w, h, mat):
        y = n.cross(x).normalized(); f = s.bm.faces.new([s.bm.verts.new(c + x * (w * i) + y * (h * j)) for i, j in ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5))]); f.material_index = M[mat]; f.normal_update()
        if f.normal.dot(n) < 0: f.normal_flip()
    def done(s):
        if s.bm.faces: add(s.bm, s.m, bv=0, keep=True)
        else: s.bm.free()


B = None   # 선체 전체가 함께 쓰는 잔부품 모음


def rail(pts, n=V(0, 0, 1), step=3.):
    pts = [V(*p) for p in pts]
    for a, b in zip(pts, pts[1:]):
        L = (b - a).length; d = (b - a) / L; k = max(1, round(L / step))
        for i in range(k + 1): B.box(a + d * (L * i / k), (.09, .09, 1.15), 'yellow' if i % 6 == 0 else 'steel', d, n)
        for h in (.6, 1.12): B.box((a + b) / 2 + n * h, (L, .07, .07), 'steel', d, n, bottom=True)


def windows(a, b, n, pitch=1.9, w=1.05, h=.62, lit=.78, belt=True, cool=.16):
    """a에서 b까지 이어지는 창문 줄. belt는 창문이 박힌 어두운 띠"""
    a, b, n = V(*a), V(*b), V(*n).normalized(); L = (b - a).length; d = (b - a) / L; k = int(L / pitch)
    if belt: B.box((a + b) / 2, (L, h + .7, .16), 'dark', d, n)
    for i in range(k):
        if rnd.random() < .06: continue
        B.quad(a + d * ((i + .5) * L / k) + n * .26, d, n, w, h, pick([('warm', lit * (1 - cool)), ('glow', lit * cool), ('visor', 1 - lit)]))


def scatter(body, i, a, t, count, size=(1.2, 4.), high=(.3, 1.3), off=.7, pal=DARK, skip=None):
    """표면에 기계 상자, 해치, 배관을 흩뿌린다"""
    for _ in range(count):
        p, d, n = body.frame(i, rnd.uniform(*a), rnd.uniform(*t))
        if skip and skip(p): continue
        p = p + n * off; k = rnd.random(); s = lambda: rnd.uniform(*size); m = pick(pal)
        if k < .5:
            w, l, h = s(), s(), rnd.uniform(*high); B.box(p, (l, w, h), m, d, n, rnd.choice([1, 1, .8]))
            if rnd.random() < .5: B.box(p + d * l * .1 + n * h, (l * .5, w * .5, h * .5), pick(pal), d, n)
        elif k < .7:
            y = n.cross(d); q = rnd.uniform(.14, .3); l = s() * 2
            for j in range(rnd.randint(2, 4)): B.rod(p + y * j * q * 2.6 - d * l / 2 + n * q, p + y * j * q * 2.6 + d * l / 2 + n * q, q, 'steel' if j % 2 else 'frame', 6)
        elif k < .85:
            B.box(p, (1.5, 1.1, .16), 'mid', d, n); B.box(p + d * .5 + n * .16, (.1, .4, .12), 'steel', d, n); B.box(p - d * .9, (.16, 1.1, .22), 'yellow', d, n)
        else:
            l = s(); B.box(p, (l, l * .7, .5), 'dark', d, n)
            for j in range(4): B.box(p + d * l * (j / 4 - .37) + n * .5, (l * .1, l * .62, .22), 'steel', d, n)


_font = None
def mark(s, at, x, n, size, mat='decal', module='S', lift=.0):
    """표면에 얹는 글자. x는 글자의 진행 방향"""
    global _font
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = s; cu.size = size; cu.align_x = cu.align_y = 'CENTER'; cu.resolution_u = 3
    _font = _font or bpy.data.fonts.load(os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', 'malgunbd.ttf')); cu.font = _font
    ob = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); bm = bmesh.new(); bm.from_mesh(me)
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    at, x, n = V(*at), V(*x).normalized(), V(*n).normalized(); y = n.cross(x)
    for v in bm.verts: v.co = at + x * v.co.x + y * v.co.y + n * lift
    bm.normal_update()
    for f in bm.faces:
        if f.normal.dot(n) < 0: f.normal_flip()
    return add(bm, module, mat=mat, bv=0)


def stripes(c, x, n, L, w, step=1.6, mats=('yellow', 'decal')):
    """빗금 경고 띠. 중심 c에서 x 방향으로 길이 L, 폭 w"""
    c, x, n = V(*c), V(*x).normalized(), V(*n).normalized(); y = n.cross(x); k = max(2, round(L / step)); s = L / k
    B.quad(c, x, n, L, w, mats[0])
    for i in range(k):
        q = -L / 2 + i * s; f = B.bm.faces.new([B.bm.verts.new(c + n * .05 + x * min(L / 2, q + e) + y * h) for e, h in ((0, -w / 2), (s * .5, -w / 2), (s * .5 + w * .5, w / 2), (w * .5, w / 2))]); f.material_index = M[mats[1]]; f.normal_update()
        if f.normal.dot(n) < 0: f.normal_flip()


def pipe(a, b, r, mat='frame', seg=8, clamps=0):
    a, b = V(*a), V(*b); B.rod(a, b, r, mat, seg); d = (b - a).normalized()
    for i in range(clamps): p = a.lerp(b, (i + .5) / clamps); B.rod(p - d * r * .5, p + d * r * .5, r * 1.3, 'steel', seg)


def bell(at, r, L, seg=36):
    sp.bell('H', at, (0, 1, 0), r, L, seg)
    # 목 둘레의 고리와 냉각관
    at = V(*at)
    for i in range(12):
        a = math.tau * i / 12; c = V(math.cos(a), 0, math.sin(a)); B.rod(at + c * r * .95 + V(0, -L * .1, 0), at + c * r * 1.03 + V(0, L * .5, 0), r * .035, 'steel', 5)
    add(lathe([(r * 1.1, -L * .16), (r * 1.14, -L * .1), (r * 1.14, L * .02), (r * 1.02, L * .05), (r * .9, L * .03)], seg, at, (0, 1, 0))[0], 'H', mat='dark', bv=0)


def antenna(p, h, r=.18, cross=(), tip=True, lean=V(0, 0, 0)):
    p = V(*p); q = p + V(0, 0, h) + lean; B.rod(p, p.lerp(q, .5), r * 1.5, 'dark', 6); B.rod(p.lerp(q, .5), q, r, 'steel', 6)
    for k, w in cross: c = p.lerp(q, k); B.box(c, (.25, w, .25), 'dark', bottom=True); [B.rod(c + V(s * w / 2, 0, -.8), c + V(s * w / 2, 0, 1.6), r * .6, 'steel') for s in (1, -1)]
    if tip: B.box(q, (.5, .5, .5), 'navred', bottom=True)


# ---------- 선체 ----------
def oct_(y, w, wt, wb, zb, zl, zh, zt): return [(-wt, y, zt), (wt, y, zt), (w, y, zh), (w, y, zl), (wb, y, zb), (-wb, y, zb), (-w, y, zl), (-w, y, zh)]


MAIN = Body([oct_(*s) for s in [(-149, 17, 13, 12.2, -12, -6.5, 7.5, 14), (-128, 20.5, 15, 14, -15, -8, 8, 16.2), (-94, 23.2, 16.2, 15, -18, -9, 8, 17.6),
                                (-40, 24.5, 16.6, 16, -20, -10, 8, 18), (40, 24.5, 16.6, 16, -20, -10, 8, 18), (94, 24, 16, 15.5, -19.5, -10, 8, 17.6), (122, 22, 14.6, 14.6, -17.5, -9.5, 7.5, 16)]])
Y0 = -149.
ty = lambda y: next(MAIN.t[k] + (MAIN.t[k + 1] - MAIN.t[k]) * (y - MAIN.c[k].y) / (MAIN.c[k + 1].y - MAIN.c[k].y) for k in range(6) if y <= MAIN.c[k + 1].y)


def hull():
    MAIN.core(caps=(0, 1))
    # 옆면 띠는 시작과 끝 높이가 반대이므로 비율을 좌우로 맞춘다
    row = [0, .36, None, .5, 1]
    armor(MAIN, {0: [0, .24, .5, .76, 1], 4: [0, .3, .7, 1]}, (10, 18), t=.7)
    armor(MAIN, {1: [0, 1], 7: [0, 1]}, (12, 22), t=1.)
    armor(MAIN, {2: row, 6: [0, .5, None, .64, 1]}, (12, 22), t=1.1)
    armor(MAIN, {3: [0, 1], 5: [0, 1]}, (12, 22), DARK, 1.)
    for s, i in ((1, 2), (-1, 6)):
        # 옆면 홈: 배관과 기계가 드러난다
        k = lambda a: a if s > 0 else 1 - a
        for a, r in ((.385, .32), (.42, .22), (.455, .32)):
            for y0, y1 in zip(range(-146, 110, 32), range(-114, 142, 32)):
                p, _, n = MAIN.frame(i, k(a), ty(y0)); q, _, _ = MAIN.frame(i, k(a), ty(min(y1, 121))); pipe(p + n * .4, q + n * .4, r, 'frame' if r > .3 else 'steel', 8, 6)
        scatter(MAIN, i, sorted((k(.38), k(.48))), (4, ty(120)), 90, (.8, 1.7), (.4, 1.1), .1)
        # 창문 줄: 위쪽 경사면 두 줄
        for a, y0, y1 in ((.35, -128, -96), (.62, -128, -84), (.35, 42, 92), (.62, 46, 92)):
            j = 1 if s > 0 else 7; a = a if s > 0 else 1 - a
            p, _, n = MAIN.frame(j, a, ty(y0)); q, _, _ = MAIN.frame(j, a, ty(y1)); m = (p + q) / 2
            windows(p + n * 1.2, MAIN.frame(j, a, ty(-94 if y1 < 0 else 92))[0] + n * 1.2 if y1 in (-84, 92) else q + n * 1.2, n)
        # 아래쪽 경사면의 점검 기계
        scatter(MAIN, 3 if s > 0 else 5, (.15, .85), (20, ty(118)), 46, (1.2, 3.6), (.3, 1.), .95)
        # 갑판 난간
        pts = [MAIN.frame(0, .985 if s > 0 else .015, ty(y))[0] + V(0, 0, .65) for y in (-112, -94, -40, 40, 92, 118)]; rail(pts)
    # 갑판 위 잔구조물
    scatter(MAIN, 0, (.03, .14), (ty(-90), ty(116)), 44, (1, 3), (.3, 1.1), .6); scatter(MAIN, 0, (.86, .97), (ty(-90), ty(116)), 44, (1, 3), (.3, 1.1), .6)
    # 용골
    keel = Body([[(-5, y, -11), (5, y, -11), (w, y, z + 3), (w * .7, y, z), (-w * .7, y, z), (-w, y, z + 3)] for y, w, z in ((-140, 5, -15), (-122, 8.5, -22), (-104, 10, -24.5), (84, 10, -24.5), (108, 8, -21))])
    keel.core(); armor(keel, {2: [0, 1], 3: [0, .33, .67, 1], 4: [0, 1]}, (9, 18), DARK + [('white', 2)], .7); cap([keel.r[0][i] for i in range(6)], (0, -1, 0), 'accent')
    for i in (1, 5): armor(keel, {i: [.45, 1]}, (9, 16), DARK, .6)
    scatter(keel, 3, (.05, .95), (36, 236), 70, (1, 3), (.3, .9), .6, skip=lambda p: any(f and abs(p.y - q[1]) < 9 for _, q, f in TURRETS))
    # 척추
    spine = Body([[(-11, y, 15), (-11, y, z - 1.5), (-9.4, y, z), (9.4, y, z), (11, y, z - 1.5), (11, y, 15)] for y, z in ((-89, 18.5), (-82, 21.6), (112, 21.6), (118, 18.5))])
    spine.core(); armor(spine, {2: [0, .33, .67, 1]}, (9, 16), t=.45); armor(spine, {1: [0, 1], 3: [0, 1]}, (9, 16), t=.45, rel=0)
    armor(spine, {0: [.25, 1], 4: [0, .75]}, (9, 16), t=.45, pal=DARK)
    for s in (1, -1):
        rail([(s * 9, -80, 22), (s * 9, -73, 22)]); rail([(s * 9, -57, 22), (s * 9, -32, 22)]); rail([(s * 9, 84, 22), (s * 9, 90, 22)]); rail([(s * 9, 108, 22), (s * 9, 112, 22)])
    # 미사일 수직 발사대
    add(box(V(0, -46, 22.3), (15, 18, 1.4)), 'H', mat='dark', bv=.15)
    for i in range(6):
        for j in range(7): B.box(V(-5.75 + i * 2.3, -53.2 + j * 2.4, 23), (2, 1.9, .28), 'accent' if (i, j) in ((1, 2), (4, 5)) else 'mid', taper=.9); B.box(V(-5.75 + i * 2.3, -52.4 + j * 2.4, 23.28), (.16, 1.2, .14), 'steel')
    for s in (1, -1): stripes((s * 7.8, -46, 22.05), (0, 1, 0), (0, 0, 1), 20, .5)
    for (_, p, f) in TURRETS:   # 포탑 받침
        z = -1 if f else 1; base = {True: -24.6, False: 21.7}[f] if p[1] != -104 else 17.4; h = abs(p[2] - base)
        add(lathe([(8.2, -.6), (8.2, h * .45), (7.3, h * .6), (7.1, h), (5, h)], 36, (0, p[1], base), (0, 0, z))[0], 'H', mat='mid', bv=.08)
        for i in range(18): a = math.tau * i / 18; B.box(V(math.cos(a) * 7.6, p[1] + math.sin(a) * 7.6, base + z * h * .55), (.5, .5, .35), 'dark', n=V(0, 0, z))


def bow():
    X, z0, z1, D = MOUTH['x'], MOUTH['z0'], MOUTH['z1'], MOUTH['depth']; y0, y1 = Y0, Y0 + D; t = .6
    out = MAIN.r[0]; inn = [V(-X, y0, z1), V(X, y0, z1), V(X, y0, 5), V(X, y0, -2), V(X, y0, z0), V(-X, y0, z0), V(-X, y0, -2), V(-X, y0, 5)]
    bm = bmesh.new()
    for i in range(8):
        j = (i + 1) % 8; f = bm.faces.new([bm.verts.new(p + V(0, .3, 0)) for p in (out[i], out[j], inn[j], inn[i])]); f.normal_update()
        if f.normal.y > 0: f.normal_flip()
        q = [out[i], out[j], inn[j], inn[i]]; top = i == 0
        slab(q, (0, -1, 0), 'H', {0: 'accent', 4: 'dark'}.get(i, 'white'), 1., (), .1, .12, None, .25)
    add(bm, 'H', mat='frame', bv=0)
    # 통로 골조
    w = t + .5; bm = box(V(0, (y0 + y1) / 2 + .15, (z0 + z1) / 2), (2 * (X + w), D - .3, z1 - z0 + 2 * w)); bm.normal_update()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -.9], context='FACES')
    for f in bm.faces: f.normal_flip()
    add(bm, 'H', mat='frame', bv=0)
    ys = [y0 + .1 + i * (D - 1) / 5 for i in range(6)]
    for a, b in zip(ys, ys[1:]):
        b -= .45
        for s in (1, -1):
            x = s * (X + t)
            for c, d, m in ((z0, -2.9, 'gray'), (-2.1, 4.5, 'mid'), (5.3, z1, 'gray')):
                slab([(x, a, c), (x, b, c), (x, b, d), (x, a, d)], (-s, 0, 0), 'H', m, t, (), .05, .06, relief(V(x, a, c), V(x, b, c), .6, 8), .2)
            slab([(s * 3.9, a, z0 - t), (s * 3.9, b, z0 - t), (s * X, b, z0 - t), (s * X, a, z0 - t)], (0, 0, 1), 'H', 'gray', t, (), .05, .05, None, .2)
            slab([(s * 5.6, a, z1 + t), (s * 5.6, b, z1 + t), (s * X, b, z1 + t), (s * X, a, z1 + t)], (0, 0, -1), 'H', 'gray', t, (), .05, .05, None, .2)
        slab([(-4.6, a, z1 + t), (-4.6, b, z1 + t), (4.6, b, z1 + t), (4.6, a, z1 + t)], (0, 0, -1), 'H', 'dark', t, (), .05, .05, relief(V(0, a, z1), V(0, b, z1), 1, 8), .2)
        slab([(-2.4, a, z0 - t), (-2.4, b, z0 - t), (2.4, b, z0 - t), (2.4, a, z0 - t)], (0, 0, 1), 'H', 'dark', t, (), .05, .05, None, .2)
    m = (y0 + y1) / 2
    for s in (1, -1):   # 벽과 천장의 발광띠, 레일, 바닥 유도등
        for z in (-2.5, 4.9): add(box(V(s * (X + .45), m, z), (.3, D - 2, .36)), 'H', mat='strip', bv=0)
        add(box(V(s * 5.1, m, z1 + .45), (.5, D - 2, .3)), 'H', mat='strip', bv=0)
        add(box(V(s * 3.15, m, z0 - .1), (.55, D - .6, .7)), 'H', mat='steel', bv=.06); add(box(V(s * 3.15, m, z0 - .4), (1.4, D - .6, .3)), 'H', mat='frame', bv=0)
        for i in range(16): B.box(V(s * 4.5, y0 + 1.5 + i * 3, z0), (1.3, .35, .1), 'amber')
        stripes((s * 9.3, m, z0 + .03), (0, 1, 0), (0, 0, 1), D - 2, .7, 1.8)
        stripes((s * (X + 1), y0 - 1.06, 2), (0, 0, 1), (0, -1, 0), 15, 1.1, 1.8)
    stripes((0, y0 - 1.06, z0 - .95), (1, 0, 0), (0, -1, 0), 20, 1.1, 1.8)
    B.box(V(0, y0 + 6, z0), (5, 3.4, .7), 'accent', taper=.85); B.box(V(0, y0 + 6, z0 + .7), (2, 2.4, .35), 'dark')   # 사출 셔틀
    for i in range(7):   # 바닥 진행 화살표
        for s in (1, -1): B.box(V(s * .55, y0 + 12 + i * 5, z0), (2., .5, .05), 'yellow', V(s * .5, -.86, 0).normalized())
    # 안쪽 셔터 문
    for s in (1, -1):
        slab([(s * .05, y1 - .3, z0), (s * X, y1 - .3, z0), (s * X, y1 - .3, z1), (s * .05, y1 - .3, z1)], (0, -1, 0), 'H', 'mid', .7, (), .08, .08,
             lambda b, n: (sp.split(b, (0, 0, -1), (0, 0, 1)), sp.split(b, (0, 0, 5), (0, 0, 1)), hs.inset(b, hs.facing((0, -1, 0), .95, 5), .5, -.25, 'gray', 'frame')), .2)
        for z in (-3.4, 2, 7.4): B.box(V(s * 1, y1 - 1, z), (1.2, 1.1, .35), 'accent', V(1, 0, 0), V(0, -1, 0))
    stripes((0, y1 - 1.06, -5.2), (1, 0, 0), (0, -1, 0), 19, 1.2, 1.8); add(box(V(0, y1 - 1.3, 9.2), (12, .4, .5)), 'H', mat='strip', bv=0)
    mark('해태', (-5, y1 - 1.03, 2.1), (1, 0, 0), (0, -1, 0), 3.4, 'accent'); mark('01', (5, y1 - 1.03, 2.1), (1, 0, 0), (0, -1, 0), 4, 'decal')
    # 출구 둘레 유도등
    for z in range(-4, 11, 2):
        for s in (1, -1): B.box(V(s * (X + 2.1), y0 - 1, z), (.5, .5, .2), 'glow', V(1, 0, 0), V(0, -1, 0))
    for x in range(-9, 10, 2): B.box(V(x, y0 - 1, z1 + .8), (.5, .5, .2), 'glow', V(1, 0, 0), V(0, -1, 0))
    # 이마 장갑과 뿔
    brow = Body([[(-w, y, z - 3.2), (-w, y, z - 1.6), (-w + 2.2, y, z), (w - 2.2, y, z), (w, y, z - 1.6), (w, y, z - 3.2)] for y, w, z in ((-152.5, 8.5, 16.2), (-142, 11.2, 19.4), (-124, 11.5, 20.2), (-116, 10, 18.4))])
    brow.core(); armor(brow, {2: [0, .35, .65, 1], 1: [0, 1], 3: [0, 1], 0: [0, 1], 4: [0, 1]}, (8, 12), LIGHT, .5); cap(brow.r[0], (0, -1, 0), 'dark', .5)
    windows((-5.5, -153.1, 14.9), (5.5, -153.1, 14.9), (0, -1, 0), 1.5, 1.1, .7, 1, True, 0)
    for s in (1, -1):
        horn = Body([[(s * (x - w), y - l, z), (s * (x + w), y - l, z), (s * (x + w), y + l, z), (s * (x - w), y + l, z)] for x, y, z, w, l in ((10, -136, 17.5, 1.3, 5), (11.5, -128, 27, .8, 2.9), (12.6, -118, 36, .3, .9))])
        add(loft(horn.r[:2]), 'H', mat='white', bv=.15); add(loft(horn.r[1:]), 'H', mat='accent', bv=.12)
        B.box(horn.c[2], (.5, .5, .6), 'navred' if s > 0 else 'navgreen')
        lens('H', (s * 14.2, -150.3, 8.6), (s * .25, -1, .1), 1.25, 'amber', depth=.3); lens('H', (s * 13.9, -150.2, -8.4), (0, -1, 0), .8, 'lamp', depth=.3)
        # 엄니 모양 뺨 장갑. 사출 통로(|x|<10) 바깥에 있다
        k = Body([[(s * a, y, c + 1.5), (s * (a + 1.5), y, d), (s * (b - 2), y, d), (s * b, y, d - 2.5), (s * b, y, c + 2.5), (s * (b - 2), y, c), (s * (a + 1.5), y, c)] for y, a, b, c, d in ((-154, 13, 17.6, -4.6, 1.2), (-136, 15.5, 23.6, -6.5, 4), (-104, 18, 27, -8, 5), (-92, 20, 25, -6, 3.5))])
        k.core(); armor(k, {3: [0, 1]}, (10, 17), [('white', 1)], .7, rel=0, cut=0); armor(k, {1: [0, 1], 2: [0, 1], 4: [0, 1], 5: [0, 1], 0: [0, 1]}, (10, 17), LIGHT + [('gray', 2)], .6); cap(k.r[0], (0, -1, 0), 'accent', .6)
        p, d, n = k.frame(3, .5, (k.t[1] + k.t[2]) / 2); mark('HC-01', p, d * s, n, 4.6, lift=1.05)


def superstructure():
    def level(z0, z1, x0, x1, y0, y1, Y0_, Y1_, c0=3., c1=3.):
        f = lambda z, x, a, b, c: [(-x + c, a, z), (x - c, a, z), (x, a + c * 1.6, z), (x, b - c, z), (x - c, b, z), (-x + c, b, z), (-x, b - c, z), (-x, a + c * 1.6, z)]
        return Body([f(z0, x0, y0, y1, c0), f(z1, x1, Y0_, Y1_, c1)])
    def dress(b, pal=HULL, t=.5, hi=12, roof='mid', strip=None):
        b.core()
        for i in range(8):
            L = (b.r[0][i] - b.r[0][(i + 1) % 8]).length; rows = [x / L for x in divide(0, L, 6, hi)] if L > 9 else [0, 1]
            armor(b, {i: rows}, (3.6, 6) if b.t[-1] > 5.5 else (9, 10), pal, t, .1, bv=.05)
        ys = [p.y for p in b.r[1]]; cap(b.r[1], (0, 0, 1), roof, .4, post=sp.panels(divide(min(ys), max(ys), 7, 13)[1:-1], (), .5, None, 'frame', .5, -.16, seed=len(hs.PARTS), amin=4))
    l1 = level(16.8, 29, 14.6, 13.4, -32, 84, -28, 80, 4, 4); l2 = level(29, 37.5, 10.4, 9.4, -21, 64, -17, 61)
    tw = level(37.5, 47.5, 7.4, 6.2, -9, 24, -5, 20, 2.4, 2.2); at = level(37.5, 44.5, 6.6, 5.6, 34, 56, 36, 54, 2, 2)
    for b, p in ((l1, HULL), (l2, HULL), (tw, LIGHT), (at, LIGHT)): dress(b, p)
    for s in (1, -1):
        for z, y0, y1, x in ((20.4, -18, 70, 14.25), (23.6, -18, 70, 13.95), (26.4, -18, 70, 13.65)):
            for a, b in ((y0, y0 + 24), (y0 + 30, y0 + 52), (y0 + 60, y1)): windows((s * (x + .5), a, z), (s * (x + .5), b, z), (s, 0, .1))
        for z, x in ((32, 10.05), (35, 9.7)):
            windows((s * (x + .5), -8, z), (s * (x + .5), 22, z), (s, 0, .12)); windows((s * (x + .5), 30, z), (s * (x + .5), 55, z), (s, 0, .12))
        windows((s * 7.5, 0, 41), (s * 7.5, 16, 41), (s, 0, .12)); windows((s * 7.1, 0, 44.3), (s * 7.1, 16, 44.3), (s, 0, .12))
        rail([(s * 12.6, -22, 29.4), (s * 12.6, 76, 29.4)]); rail([(s * 9, -12, 37.9), (s * 9, 58, 37.9)]); rail([(s * 15.9, -34, 18.7), (s * 15.9, 86, 18.7)])
        # 배기 루버와 냉각기
        for y in (2, 12, 22): hs.vent('H', 'H', (s * 11.9, y + 38, 30.4), (8, 1.6, 2.6), 5, rot=sp.R(0, 0, s * 90), mat='gray')
        B.box(V(s * 11.3, -14, 29.4), (4, 2, 2.4), 'mid'); B.box(V(s * 11.4, 70, 29.4), (5, 2.4, 2), 'gray')
    windows((-9, -31.9, 24), (9, -31.9, 24), (0, -1, .3)); windows((-6, -20.9, 33), (6, -20.9, 33), (0, -1, .45)); windows((-9, 83.9, 23), (9, 83.9, 23), (0, 1, .3))
    roof = Body([[(-13, y, 29.4), (13, y, 29.4), (13, y, 25), (-13, y, 25)] for y in (-26, 78)]); scatter(roof, 0, (.03, .1), (4, 100), 30, (.8, 1.8), (.4, 1.4), 0); scatter(roof, 0, (.9, .97), (4, 100), 30, (.8, 1.8), (.4, 1.4), 0)
    scatter(Body([[(-8.5, y, 37.9), (8.5, y, 37.9), (8.5, y, 30), (-8.5, y, 30)] for y in (23, 60)]), 0, (.05, .95), (1, 11), 16, (1, 3), (.4, 1.6), 0)
    # 함교: 앞으로 기운 창이 둘러싼 머리
    f = lambda z, x, a, b, c: [(-x + c, a, z), (x - c, a, z), (x, a + c, z), (x, b - c * .6, z), (x - c * .6, b, z), (-x + c * .6, b, z), (-x, b - c * .6, z), (-x, a + c, z)]
    br = Body([f(46.6, 8.5, -7, 18, 3.5), f(49.4, 12.4, -11, 20, 5), f(52.4, 13, -12.4, 20.4, 5.2), f(56.2, 10.6, -8, 18, 4.2)])
    br.core('dark'); armor(br, {i: [0, .5, 1] if i in (0, 2, 4, 6) else [0, 1] for i in range(8)}, (9, 10), LIGHT, .5, .08, span=(0, 2.8)); armor(br, {i: [0, .5, 1] if i in (0, 2, 4, 6) else [0, 1] for i in range(8)}, (9, 10), LIGHT, .5, .08, span=(6.5, 20))
    cap(br.r[3], (0, 0, 1), 'mid', .4)
    for i in (0, 1, 2, 6, 7):   # 함교 창: 창살로 나뉜 큰 유리
        a, b, c, d = br.r[1][i], br.r[1][(i + 1) % 8], br.r[2][(i + 1) % 8], br.r[2][i]; _, _, n = br.frame(i, .5, (br.t[1] + br.t[2]) / 2); L = (b - a).length; k = max(2, round(L / 1.9))
        for j in range(k): q = lambda u, v: a.lerp(b, u).lerp(d.lerp(c, u), v) + n * .1; u0, u1 = (j + .07) / k, (j + .93) / k; face = B.bm.faces.new([B.bm.verts.new(q(u, v)) for u, v in ((u0, .22), (u1, .22), (u1, .8), (u0, .8))]); face.material_index = M['warm' if i in (2, 6) and j % 3 == 0 else 'bridge']; face.normal_update(); face.normal.dot(n) < 0 and face.normal_flip()
        sp.bar('H', a.lerp(d, .1) + n * .25, b.lerp(c, .1) + n * .25, .5, .5, n, 'dark', .05); sp.bar('H', a.lerp(d, .92) + n * .3, b.lerp(c, .92) + n * .3, .6, .6, n, 'white', .05)
    for s in (1, -1):   # 함교 날개와 항법등
        add(box(V(s * 14.6, 6, 48.6), (4.6, 9, 1)), 'H', mat='white', bv=.15); rail([(s * 13.2, 1.8, 49.1), (s * 16.6, 1.8, 49.1), (s * 16.6, 10.2, 49.1), (s * 13.2, 10.2, 49.1)], step=1.5)
        B.box(V(s * 17, 6, 48.4), (1, .5, .7), 'navred' if s > 0 else 'navgreen', bottom=True); sp.bar('H', (s * 7, 8, 42), (s * 14.5, 8, 48), 1, 1, (0, 1, 0), 'dark', .05)
        lens('H', (s * 9.6, -6.5, 57), (s * .2, -1, -.25), .8, 'lamp', depth=.3)
        add(lathe([(2.6, 0), (2.6, .8), (2.4, 1.6), (1.7, 3.2), (.8, 3.9), (0, 4.1)], 20, (s * 6.4, 13, 56.5), (0, 0, 1))[0], 'H', mat='white', bv=0)
    # 주 마스트와 가로대
    mast = Body([[(-w, y0, z), (w, y0, z), (w, y1, z), (-w, y1, z)] for z, w, y0, y1 in ((56.2, 2.2, 2, 9), (66, 1.1, 4.4, 8.4), (74, .6, 5.8, 7.6))]); add(loft(mast.r), 'H', mat='mid', bv=.1)
    for z, w in ((62, 11), (66.5, 15), (71, 8)): B.box(V(0, 6.6, z), (.6, w, .5), 'dark', bottom=True); [antenna((s * w / 2 * k, 6.6, z), 3.4, .09, tip=False) for s in (1, -1) for k in (.55, .95)]
    antenna((0, 6.7, 74), 11, .22, ((.3, 3.6),)); antenna((3.4, 15, 56.6), 9, .14); antenna((-3.4, 15, 56.6), 12, .14)
    add(plate([(-3.2, 58), (3.2, 58), (3.6, 60), (3.2, 64), (-3.2, 64), (-3.6, 60)], 'Y', .4, 1.4, .2, .9), 'H', mat='gray', bv=.05)
    # 뒤 마스트와 돔
    add(lathe([(4.4, 0), (4.4, 1), (4, 2.4), (4.5, 4), (4.1, 6.3), (2.7, 8), (0, 8.7)], 28, (0, 41, 44.8), (0, 0, 1))[0], 'H', mat='white', bv=0)
    antenna((0, 51, 44.8), 24, .3, ((.45, 9), (.7, 5))); antenna((3.6, 51, 44.8), 11, .12); antenna((-3.6, 51, 44.8), 11, .12)


def hangars():
    for s in (1, -1):
        sec = lambda y, o, z0, z1, c: [(s * 22, y, z1), (s * (o - c), y, z1), (s * o, y, z1 - c), (s * o, y, z0 + c), (s * (o - c), y, z0), (s * 22, y, z0)]
        b = Body([sec(-86, 27, -7, 5, 2.5), sec(-70, 35, -12.5, 10.5, 4.2), sec(30, 35, -12.5, 10.5, 4.2), sec(42, 29, -9, 7, 3)]); b.core()
        doors = (-45, 6); inside = lambda p: any(abs(p.y - d) < 10.6 for d in doors)
        armor(b, {0: [0, .5, 1], 1: [0, 1], 3: [0, 1]}, (9, 17), t=.7); armor(b, {4: [0, .5, 1]}, (9, 17), DARK, .7); ob = len(hs.PARTS)
        L = b.t; seg = lambda y: L[1] + (y + 70) * (L[2] - L[1]) / 100
        for y0, y1 in ((-70, -56), (-34, -19.5), (-19.5, -5), (17, 30)):
            q = [(s * 35, y0, 6.3), (s * 35, y1, 6.3), (s * 35, y1, -8.3), (s * 35, y0, -8.3)]; slab(q, (s, 0, 0), 'H', 'white', .8, (0, 0, 2, 2) if y0 < -60 else (), .14, .08, None, .25)
        armor(b, {2: [0, .5, 1]}, (8, 14), t=.7, span=(0, L[1])); armor(b, {2: [0, .5, 1]}, (8, 14), t=.7, span=(L[2], L[3]))
        cap(b.r[0], (0, -1, 0), 'accent', .5); cap(b.r[3], (0, 1, 0), 'gray', .5)
        for k, d in enumerate(doors):   # 정비용 셔터 문. 메카 네 대의 번호를 단다
            no = (1 if s > 0 else 2) + k * 2; x = s * 35
            for y in (-10.3, 10.3): add(box(V(x + s * .3, d + y, -1), (1.8, 1.2, 15.4)), 'H', mat='dark', bv=.1); stripes((x + s * 1.24, d + y, -1), (0, 0, 1), (s, 0, 0), 15, .7, 1.5)
            for z in (6.9, -8.9): add(box(V(x + s * .3, d, z), (1.8, 21.8, 1.1)), 'H', mat='dark', bv=.1)
            for j in range(9): add(box(V(x + s * .05, d, -7.55 + j * 1.64), (.5, 19.2, 1.5)), 'H', mat='accent' if j == 8 else 'gray', bv=.12)
            for j in (-1, 1): B.box(V(x + s * 1.1, d + j * 5, 7), (3, .5, .4), 'lamp', V(0, 1, 0), V(s, 0, 0))
            mark(str(no), (x + s * .5, d + s * -5.6, -1.6), (0, s, 0), (s, 0, 0), 7.5, 'white'); mark('MECH BAY', (x + s * .5, d + s * 3, -5.4), (0, s, 0), (s, 0, 0), 1.3, 'white')
        mark('해태', (s * 35.9, -19.5, .9), (0, s, 0), (s, 0, 0), 10, 'accent'); mark('HAETAE  HC-01', (s * 35.9, -19.5, -5.8), (0, s, 0), (s, 0, 0), 2.5, 'decal')
        p = [b.P(1, .5, seg(y)) for y in (-66, 26)]; n = b.frame(1, .5, 40)[2]; windows(p[0] + n * .95, p[1] + n * .95, n, 2.1)
        rail([(s * 30.3, -68, 11.2), (s * 30.3, 28, 11.2)]); scatter(b, 0, (.15, .9), (L[1], L[2]), 46, (1, 3.2), (.3, 1.5), .6); scatter(b, 4, (.1, .9), (L[1], L[2]), 40, (1, 3), (.3, .9), .6); scatter(b, 3, (.2, .8), (L[1], L[2]), 20, (1, 2.6), (.3, .7), .6)
        add(box(V(s * 26, -20, 12.6), (5, 26, 3.4)), 'H', mat='gray', bv=.3); windows((s * 28.55, -32, 12.9), (s * 28.55, -8, 12.9), (s, 0, 0))
        for y in (-58, -38, 2, 20): AA.append(((s * 27, y, 11.1), (0, 0, 1), s * (90 if y > -30 else 60)))
        for y in (-52, 12): AA.append(((s * 28, y, -13.1), (0, 0, -1), s * 90))


def engines():
    for s in (1, -1):
        cx, cz = s * 31.6, -1.
        sec = lambda y, w, h, c: [(cx - w + c, y, cz + h), (cx + w - c, y, cz + h), (cx + w, y, cz + h - c), (cx + w, y, cz - h + c), (cx + w - c, y, cz - h), (cx - w + c, y, cz - h), (cx - w, y, cz - h + c), (cx - w, y, cz + h - c)]
        b = Body([sec(46, 5, 5.5, 2), sec(54, 7.2, 8.2, 3), sec(112, 7.2, 8.2, 3), sec(131, 6.2, 6.8, 2.6)]); b.core()
        armor(b, {i: [0, 1] for i in (0, 1, 2, 3, 4, 5, 6, 7)}, (9, 16), LIGHT + [('gray', 2)], .7); cap(b.r[0], (0, -1, 0), 'dark', .6)
        for y in (72, 100): add(loft([[V(*p) + (V(*p) - V(cx, y, cz)) * .13 for p in sec(y + d, 7.2, 8.2, 3)] for d in (0, 2.2)]), 'H', mat='accent', bv=.15)
        scatter(b, 0, (.1, .9), (10, 64), 16, (1, 3), (.3, 1.2), .6); scatter(b, 2 if s > 0 else 6, (.1, .9), (10, 60), 12, (1, 2.4), (.3, .8), .6)
        lens('H', (cx, 45.3, cz), (0, -1, 0), 3, 'visor', depth=.6)
        bell((cx, 131, cz), 6.2, 15); THRUSTERS[f'Nacelle_{"L" if s > 0 else "R"}'] = ((cx, 145, cz), 5.6)
        add(box(V(s * 24.6, 84, -1), (4, 50, 8)), 'H', mat='frame', bv=.2)
        for z, k in ((6.3, 'U'), (-8.6, 'D')):
            bell((s * 9.2, 121, z), 7.3, 26, 40); THRUSTERS[f'Main_{k}{"L" if s > 0 else "R"}'] = ((s * 9.2, 146, z), 6.6)
        for z in (11.5, -13): sp.bell('H', (s * 18.6, 121.5, z), (0, 1, 0), 2, 6, 20); THRUSTERS[f'Vernier_{"U" if z > 0 else "D"}{"L" if s > 0 else "R"}'] = ((s * 18.6, 127, z), 1.7)
        # 방열 날개: X자로 벌어진 네 장
        for z0, x1, z1, up in ((16.5, 37.2, 37, 1), (-17, 35, -36, -1)):
            a0, a1 = V(s * 15.5, 62, z0), V(s * 15.5, 116, z0); b0, b1 = V(s * x1, 80, z1), V(s * x1, 122, z1); nrm = (a1 - a0).cross(b0 - a0).normalized(); ob = 5
            sp.bar('H', a0, b0, 1.6, 1.3, nrm, 'white', .12); sp.bar('H', a1, b1, 1.3, 1.1, nrm, 'mid', .1); sp.bar('H', b0 - V(0, 2, 0), b1 + V(0, 2, 0), 1.5, 1.5, nrm, 'accent', .12); sp.bar('H', a0.lerp(b0, .03), a1.lerp(b1, .03), 1.8, 2, nrm, 'dark', .12)
            for i in range(7):
                for j, (u0, u1) in enumerate(((.07, .48), (.52, .95))):
                    f0, f1 = (i + .1) / 7, (i + .9) / 7; q = lambda f, u: a0.lerp(a1, f).lerp(b0.lerp(b1, f), u); pts = [q(f0, u0), q(f1, u0), q(f1, u1), q(f0, u1)]
                    for d in (1, -1): slab(pts, nrm * d, 'H', 'rad', .3, (), .05, 0, None, 0)
                if i: sp.bar('H', a0.lerp(a1, i / 7).lerp(b0.lerp(b1, i / 7), .05), a0.lerp(a1, i / 7).lerp(b0.lerp(b1, i / 7), .96), .26, .5, nrm, 'ember', 0)
            B.box(b1 + V(0, 2.8, 0), (.8, .8, .8), 'navred' if s > 0 else 'navgreen', bottom=True)
    # 분사구 사이의 덮개
    add(box(V(0, 126, -1.1), (2.4, 14, 30)), 'H', mat='dark', bv=.3); add(box(V(0, 124, -1.1), (40, 7, 1.6)), 'H', mat='dark', bv=.3)
    for z, n, m in ((15.6, 1, 'white'), (-17.2, -1, 'gray')):
        q = [(-14.2, 121, z), (14.2, 121, z), (10.5, 136, z * .97), (-10.5, 136, z * .97)]; slab(q, (0, 0, n), 'H', m, .8, (), .1, .1, relief(V(0, 121, z), V(0, 136, z), 1), .6); slab(q, (0, 0, -n), 'H', 'dark', .5, (), .1, .05, None, 0)
    mark('01', (0, 110.5, 22.25), (-1, 0, 0), (0, 0, 1), 5, 'decal')


def deck_marks():
    for s in (1, -1):
        mark('01', (s * 13.9, -58, 19.05), (0, s, 0), (0, 0, 1), 4.2, 'accent')
        for y in (-88, -30, 44, 108): AA.append(((s * 13.6, y, 18.6), (0, 0, 1), s * 90))
        for y in (-118, 104): mark('NO STEP', (s * 8 if y < 0 else s * 13, y if y > 0 else -113, 18.9 if y > 0 else 17.8), (0, s, 0), (0, 0, 1), 1.1, 'red')


# ---------- 따로 도는 부품 ----------
def turret_main():
    """삼연장 주포. 회전축은 원점, 포구는 -Y"""
    m = 'TM'; g = Bag(m)
    add(lathe([(6.6, 0), (6.6, .5), (6, .8), (5.6, 1.3)], 32)[0], m, mat='dark', bv=.06)
    prof = [(-6.6, 1.1), (-7.2, 2.4), (-3.2, 5.6), (5.6, 5.9), (8.6, 4.2), (8.2, 1.1)]
    add(plate(prof, 'X', -5.8, 5.8, 1.5, .8), m, mat='white', bv=.14, post=lambda b: (hs.groove(b, (0, 1.2, 0), (0, 1, 0), .2, .15), hs.inset(b, hs.facing((0, 0, 1), .97, 12), .7, -.15, 'mid', 'frame'), hs.inset(b, hs.facing((1, 0, 0), .97, 8), .6, .2), hs.inset(b, hs.facing((-1, 0, 0), .97, 8), .6, .2), hs.inset(b, hs.facing((0, -.63, .78), .9, 8), .5, .25)))
    for s in (1, -1):
        add(plate([(-2, 1.5), (-.6, 4.4), (6, 4.4), (7, 1.5)], 'X', s * 5.7, s * 6.9, .3, .86), m, mat='gray', bv=.1)
        hs.cyl(m, m, (s * 5.2, 5.6, 5.4), (s * 7.6, 5.6, 5.4), .75, 'dark', 14, .06); lens(m, (s * 7.1, 4.9, 5.4), (0, -1, 0), .42, 'glow', depth=.15)
        for j in range(5): g.box(V(s * 6.9, 7.9 - 1, 1.6 + j * .6), (.1, .7, .1), 'yellow', V(0, 1, 0), V(s, 0, 0))
    for x in (-3.3, 0, 3.3):
        add(loft([[V(x + a * 1.15, -5.2, 3.1 + b * 1.25) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [V(x + a * .95, -8.6, 3.2 + b * .95) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]]), m, mat='dark', bv=.12)
        add(lathe([(.82, 0), (.82, 4.6), (.62, 5), (.56, 10.5), (.72, 10.6), (.72, 11), (.52, 11.1), (.46, 15), (.7, 15.1), (.7, 17), (.36, 17), (.32, 16), (0, 16)], 14, (x, -8.4, 3.2), (0, -1, .02))[0], m, mat='gray', bv=0)
        for d in (15.5, 16.4): add(lathe([(.74, 0), (.74, .25)], 14, (x, -8.4 - d, 3.2 + d * .02), (0, -1, .02))[0], m, mat='frame', bv=0)
    add(plate([(-4.6, -2.9), (-4.2, -2.3), (4.2, -2.3), (4.6, -2.9)], 'Z', 5.62, 5.95, .05, 1), m, mat='accent', bv=.04)
    hs.hub(m, m, (-2.6, 3.4, 5.8), (0, 0, 1), 1.1, .5, 'mid'); g.box(V(2.6, 3.6, 5.75), (2.4, 2, .9), 'dark', taper=.85); g.rod((3.6, 6, 5.5), (3.6, 6, 9.5), .07); mark('01', (0, 8.75, 2.7), (-1, 0, 0), (0, 1, 0), 1.8, 'decal', m); g.done()


def turret_aa():
    """쌍열 대공포"""
    m = 'TA'; g = Bag(m)
    add(lathe([(2.3, -.2), (2.3, .35), (1.7, .6), (1.5, 1.1)], 18)[0], m, mat='dark', bv=.04)
    add(plate([(-1.5, 1), (-1.8, 1.8), (-.8, 2.9), (1.4, 2.9), (2, 2), (1.7, 1)], 'X', -1.1, 1.1, .25, .85), m, mat='white', bv=.06)
    for s in (1, -1):
        hs.cyl(m, m, (s * 1.0, .1, 2), (s * 1.75, .1, 2), .85, 'gray', 12, .05)
        add(lathe([(.34, 0), (.34, 1.6), (.2, 1.7), (.17, 5), (.28, 5.05), (.28, 5.7), (0, 5.6)], 8, (s * 1.35, -.4, 2.1), (0, -1, .18))[0], m, mat='dark', bv=0)
    g.box(V(0, .9, 2.9), (.9, .7, .5), 'accent', taper=.8); g.rod((0, .9, 3.3), (0, .9, 4.2), .06); g.box(V(0, -1.0, 2.9), (.3, .9, .35), 'glow'); g.done()


def radar():
    """뒤 마스트 위에서 도는 격자 레이더"""
    m = 'RD'; g = Bag(m); g.rod((0, 0, -1), (0, 0, 1.2), .5, 'dark', 8)
    for i in range(7): a = (i - 3) * .28; g.box(V(math.sin(a) * 7, 1.6 - math.cos(a) * 2.2, 2.6), (.2, 1.9, 2.6), 'mid', bottom=True)
    for z in (1.5, 2.6, 3.8, 5.1): 
        for i in range(6): a, b = (i - 3) * .28, (i - 2) * .28; p, q = V(math.sin(a) * 7, 1.6 - math.cos(a) * 2.2, z), V(math.sin(b) * 7, 1.6 - math.cos(b) * 2.2, z); g.rod(p, q, .12, 'steel')
    g.box(V(0, .6, 1), (3, 2, 1.2), 'gray', bottom=True); g.done()


RADAR_AT = (0, 41, 54.6)


def build():
    global B
    AA.clear(); THRUSTERS.clear(); rnd.seed(300); B = Bag('S')
    for f in (hull, bow, superstructure, hangars, engines, deck_marks): f()
    for p, n, _ in AA: B.box(V(*p) - V(*n) * .6, (5.4, 5.4, .8), 'mid', n=V(*n), taper=.88)
    B.done(); turret_main(); turret_aa(); radar()
