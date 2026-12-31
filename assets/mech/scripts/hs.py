"""하드서피스 모델링 도구.

좌표: Blender 기준 Z가 위, 메카 정면은 -Y, 메카의 왼쪽이 +X.
부품마다 bmesh로 형태를 만들고 베벨 → 패널 인셋 → 홈 순서로 가공한다.
베벨을 먼저 해야 좁은 홈 때문에 전체 베벨 폭이 줄어들지 않는다.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

MATS = ['white', 'dark', 'accent', 'frame', 'steel', 'glow', 'burner', 'visor', 'decal', 'gray']
M = {n: i for i, n in enumerate(MATS)}
PARTS = []   # (object, module, bone)
TEXTS = []   # 글자 표식의 (가로축, 중심). 대칭 복사 때 되돌리는 데 쓴다


def V(*a): return Vector(a)


def sec(z, w, yf, yb, cf=.1, cb=.1, x=0., tilt=0., wi=None, cfx=None, cbx=None):
    """Z 높이의 8각 단면. w: 바깥(+X) 반폭, wi: 안쪽 반폭, yf/yb: 앞/뒤 y, cf/cb: 앞/뒤 모따기"""
    wi = w if wi is None else wi
    cfx = cf if cfx is None else cfx
    cbx = cb if cbx is None else cbx
    p = [(-wi + cfx, yf), (w - cfx, yf), (w, yf + cf), (w, yb - cb),
         (w - cbx, yb), (-wi + cbx, yb), (-wi, yb - cb), (-wi, yf + cf)]
    return [V(x + a, b, z + tilt * b) for a, b in p]


def loft(secs):
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in s] for s in secs]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


AXES = {'X': lambda u, v, t: V(t, u, v), 'Y': lambda u, v, t: V(u, t, v), 'Z': lambda u, v, t: V(u, v, t)}


def plate(pts, axis, a, b, ch=.04, shrink=.9, shrink_a=None):
    """2D 윤곽을 axis 방향으로 a→b까지 뽑고 양끝을 줄여 두꺼운 장갑판을 만든다.
    axis X: (y,z), Y: (x,z), Z: (x,y)"""
    f = AXES[axis]
    cu = sum(p[0] for p in pts) / len(pts); cv = sum(p[1] for p in pts) / len(pts)
    s = 1 if b > a else -1
    sa = shrink if shrink_a is None else shrink_a
    def ring(t, k): return [f(cu + (u - cu) * k, cv + (v - cv) * k, t) for u, v in pts]
    return loft([ring(a, sa), ring(a + ch * s, 1), ring(b - ch * s, 1), ring(b, shrink)])


def box(c, s, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    m = Matrix.Translation(c) @ (rot.to_matrix().to_4x4() if rot else Matrix()) @ Matrix.Diagonal((*s, 1))
    bm.transform(m)
    return bm


def lathe(profile, seg=24, at=(0, 0, 0), d=(0, 0, 1)):
    """(반지름, 높이) 윤곽을 d 축으로 회전한다. 반지름 0은 한 점으로 모은다"""
    bm = bmesh.new()
    rot = V(0, 0, 1).rotation_difference(V(*d).normalized()).to_matrix().to_4x4()
    m = Matrix.Translation(at) @ rot
    rings = []
    for r, h in profile:
        if r < 1e-5: rings.append([bm.verts.new(m @ V(0, 0, h))])
        else: rings.append([bm.verts.new(m @ V(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), h)) for i in range(seg)])
    faces = []
    for a, b in zip(rings, rings[1:]):
        row = []
        for i in range(seg):
            j = (i + 1) % seg
            vs = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            vs = list(dict.fromkeys(vs))
            if len(vs) > 2: row.append(bm.faces.new(vs))
        faces.append(row)
    if len(rings[0]) > 1: bm.faces.new(list(reversed(rings[0])))
    if len(rings[-1]) > 1: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm, faces


def bevel(bm, w=.025, seg=2, angle=28):
    lay = bm.faces.layers.float.get('wear') or bm.faces.layers.float.new('wear')  # 레이어를 만들면 기존 참조가 무효가 되므로 먼저 만든다
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle)]
    if es and w > 0:
        r = bmesh.ops.bevel(bm, geom=es, offset=w, segments=seg, profile=.6, affect='EDGES', clamp_overlap=True, material=-1)
        # 베벨 면을 표시해 두면 모서리 마모를 광선 추적 없이 정확한 위치에 넣을 수 있다
        for f in r['faces']: f[lay] = 1.
    return bm


def facing(d, tol=.8, amin=0., where=None):
    d = V(*d).normalized()
    return lambda f: f.normal.dot(d) > tol and f.calc_area() > amin and (where is None or where(f.calc_center_median()))


def inset(bm, pred, t=.05, depth=-.02, mat=None, rim=None):
    """조건에 맞는 면마다 패널을 만든다. depth가 음수면 파이고 양수면 솟는다"""
    bm.normal_update()
    fs = [f for f in bm.faces if pred(f)]
    if not fs: return []
    bmesh.ops.inset_individual(bm, faces=fs, thickness=t, depth=0, use_even_offset=True)
    r = bmesh.ops.inset_individual(bm, faces=fs, thickness=abs(depth) * .35, depth=depth, use_even_offset=True)
    tone = bm.faces.layers.float.get('tone')
    if tone:
        for i, f in enumerate(fs): f[tone] = (f[tone] + .37 + .21 * i) % 1.
    if mat is not None:
        for f in fs: f.material_index = M[mat]
    if rim is not None:
        for f in r['faces']: f.material_index = M[rim]
    return fs


def groove(bm, co, no, w=.022, d=.022, mat='frame', where=None):
    """평면을 따라 부품을 한 바퀴 도는 패널 라인을 판다"""
    co, no = V(*co), V(*no).normalized()
    for s in (-.5, .5):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co + no * w * s, plane_no=no, dist=1e-5)
    bm.normal_update()
    fs = [f for f in bm.faces if all(abs((v.co - co).dot(no)) < w * .5 + 2e-4 for v in f.verts)
          and abs(f.normal.dot(no)) < .9 and (where is None or where(f.calc_center_median()))]
    if fs:
        bmesh.ops.inset_region(bm, faces=fs, thickness=.0008, depth=-d, use_even_offset=True)
        for f in fs: f.material_index = M[mat]
    return fs


def add(bm, module, bone, mat='white', bv=.025, seg=2, post=None, name=None, xf=None, keep=False):
    """bmesh를 오브젝트로 확정한다. post(bm)에서 인셋과 홈을 추가한다"""
    if not keep:
        for f in bm.faces: f.material_index = M[mat]
    if xf is not None: bm.transform(xf)
    tone = bm.faces.layers.float.get('tone') or bm.faces.layers.float.new('tone')  # 부품마다 도장 농도를 조금씩 다르게 한다
    for f in bm.faces: f[tone] = (len(PARTS) * .618) % 1.
    bevel(bm, bv, seg)
    if post: post(bm)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
    me = bpy.data.meshes.new(name or f'{module}_{bone}_{len(PARTS)}')
    bm.to_mesh(me); bm.free()
    for n in MATS: me.materials.append(bpy.data.materials.get(n) or bpy.data.materials.new(n))
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=math.radians(38))
    ob = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(ob)
    PARTS.append((ob, module, bone))
    return ob


# ---------- 기계 부품 ----------

def cyl(module, bone, a, b, r, mat='frame', seg=20, bv=.012, rings=0, ring_mat='steel'):
    """a→b 원통. rings개의 홈을 두른다"""
    a, b = V(*a), V(*b); L = (b - a).length
    prof = [(r, 0)]
    for i in range(rings):
        h = L * (i + 1) / (rings + 1); g = min(.03, L / (rings + 1) * .3)
        prof += [(r, h - g), (r * .86, h - g * .7), (r * .86, h + g * .7), (r, h + g)]
    prof.append((r, L))
    bm, _ = lathe(prof, seg, a, b - a)
    return add(bm, module, bone, mat, bv)


def bolt(module, bone, at, d, r=.035, mat='steel'):
    bm, rows = lathe([(r, -.01), (r, .012), (r * .62, .012), (r * .62, .002), (0, .002)], 10, at, d)
    return add(bm, module, bone, mat, 0)


def hub(module, bone, at, d, r, h=.05, mat='dark', core='steel', glow=False):
    """관절 옆면의 원형 캡"""
    prof = [(r, -.04), (r, h * .55), (r * .9, h), (r * .7, h), (r * .66, h * .45), (r * .42, h * .45), (r * .38, h * .95), (r * .16, h * .95), (r * .12, h * .6), (0, h * .6)]
    bm, rows = lathe(prof, 28, at, d)
    for row in bm.faces: row.material_index = M[mat]
    for k in (4,):
        for f in rows[k]: f.material_index = M['glow' if glow else 'frame']
    for k in (5, 6, 7, 8):
        for f in rows[k]: f.material_index = M[core]
    return add(bm, module, bone, mat, .006, 1, keep=True)


def nozzle(module, bone, at, d, r, L, seg=28, petals=True):
    """추진 노즐. d는 분사 방향, at은 노즐 목 위치"""
    prof = [(r * .62, -L * .28), (r * .66, 0), (r * .62, L * .08), (r * .78, L * .4), (r * .93, L * .72), (r, L), (r * .93, L),
            (r * .85, L * .72), (r * .68, L * .38), (r * .5, L * .16), (r * .3, L * .16), (r * .22, L * .3), (0, L * .34)]
    bm, rows = lathe(prof, seg, at, d)
    for f in bm.faces: f.material_index = M['frame']
    for k in (3, 5): 
        for f in rows[k]: f.material_index = M['steel']
    for k in (8, 9, 10, 11):
        for f in rows[k]: f.material_index = M['burner']
    def post(b):
        # 바깥면에 냉각 리브를 만든다
        b.normal_update()
        fs = [f for i, f in enumerate(rows_faces) if f.is_valid and i % 2 == 0]
        if fs: 
            bmesh.ops.inset_individual(b, faces=fs, thickness=r * .02, depth=r * .035)
    rows_faces = rows[2] + rows[3]
    return add(bm, module, bone, 'frame', 0, post=post if petals else None, keep=True)


def vent(module, bone, c, s, n=5, axis='Z', tilt=25, rot=None, mat='dark', slat='frame', glow=False):
    """틀과 비스듬한 날개로 된 흡배기구. s=(폭 x, 깊이 y, 높이 z), 정면 -Y"""
    c = V(*c); R = rot.to_matrix().to_4x4() if rot else Matrix()
    T = Matrix.Translation(c) @ R
    w, d, h = s; t = min(w, h) * .12
    for cc, ss in (((0, 0, h / 2 - t / 2), (w, d, t)), ((0, 0, -h / 2 + t / 2), (w, d, t)),
                   ((w / 2 - t / 2, 0, 0), (t, d, h - 2 * t)), ((-w / 2 + t / 2, 0, 0), (t, d, h - 2 * t))):
        add(box(V(*cc), ss), module, bone, mat, .008, 1, xf=T)
    add(box(V(0, d * .35, 0), (w - t, d * .2, h - t)), module, bone, 'glow' if glow else 'frame', 0, xf=T)
    ih = h - 2 * t if axis == 'Z' else w - 2 * t
    for i in range(n):
        k = -ih / 2 + ih * (i + .5) / n
        e = Matrix.Rotation(math.radians(tilt), 4, 'X' if axis == 'Z' else 'Z')
        m = Matrix.Translation(V(0, -d * .02, k) if axis == 'Z' else V(k, -d * .02, 0)) @ e
        sz = (w - 2 * t, d * .75, ih / n * .32) if axis == 'Z' else (ih / n * .32, d * .75, h - 2 * t)
        b = box(V(0, 0, 0), sz); b.transform(m)
        add(b, module, bone, slat, .004, 1, xf=T)


def tube(module, bone, pts, r=.03, mat='frame', seg=10, res=6, ribs=True):
    """점들을 지나는 유압 호스"""
    cu = bpy.data.curves.new('hose', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 2; cu.resolution_u = res
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for p, q in zip(sp.bezier_points, pts): p.co = q; p.handle_left_type = p.handle_right_type = 'AUTO'
    ob = bpy.data.objects.new('hose', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(me)
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    o = add(bm, module, bone, mat, 0)
    if ribs:
        for q, n in ((pts[0], V(*pts[1]) - V(*pts[0])), (pts[-1], V(*pts[-1]) - V(*pts[-2]))):
            n.normalize(); a = V(*q) - n * r * 1.2; cyl(module, bone, a, a + n * r * 2.4, r * 1.45, 'steel', 12, .004)
    return o


def piston(module, bone_a, bone_b, A, B, r=.055, k=.58):
    """실린더는 bone_a, 로드는 bone_b를 따른다. 두 뼈가 서로를 향하도록 리깅에서 구속한다"""
    A, B = V(*A), V(*B); d = (B - A); L = d.length; d.normalize()
    side = V(1, 0, 0)
    cyl(module, bone_a, A + d * r, A + d * L * k, r, 'dark', 16, .006, 1)
    cyl(module, bone_a, A + d * (L * k - r * .5), A + d * (L * k + r * .5), r * 1.22, 'steel', 16, .005)
    cyl(module, bone_a, A - side * r * 1.2, A + side * r * 1.2, r * 1.15, 'frame', 14, .006)
    cyl(module, bone_b, A + d * L * .3, B - d * r, r * .55, 'steel', 14, 0)
    cyl(module, bone_b, B - side * r * 1.2, B + side * r * 1.2, r * 1.05, 'frame', 14, .006)


def cut(ob, cutter, mat='frame'):
    """ob에서 cutter(bmesh)를 파낸다. 파낸 안쪽 면은 mat으로 칠한다"""
    for f in cutter.faces: f.material_index = M[mat]
    me = bpy.data.meshes.new('cut'); cutter.to_mesh(me); cutter.free()
    for n in MATS: me.materials.append(bpy.data.materials[n])
    c = bpy.data.objects.new('cut', me); bpy.context.scene.collection.objects.link(c)
    m = ob.modifiers.new('cut', 'BOOLEAN'); m.object = c; m.operation = 'DIFFERENCE'; m.solver = 'EXACT'
    bpy.context.view_layer.update()
    new = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    ob.modifiers.clear(); old = ob.data; ob.data = new; bpy.data.meshes.remove(old)
    bpy.data.objects.remove(c); bpy.data.meshes.remove(me)
    ob.data.set_sharp_from_angle(angle=math.radians(38))
    return ob


# ---------- 표면에 투영하는 표식 ----------

def strip(pts, w=.012, step=.05):
    """2D 꺾은선을 굽은 면에 붙일 수 있도록 짧은 사각형들로 나눈다"""
    out = []
    for (a, b), (c, d) in zip(pts, pts[1:]):
        L = math.hypot(c - a, d - b); tx, ty = (c - a) / L, (d - b) / L; nx, ny = -ty * w / 2, tx * w / 2
        n = max(1, round(L / step)); e = w * .5
        ks = [(-e if i == 0 else L * i / n) if i < n else L + e for i in range(n + 1)]
        for p, q in zip(ks, ks[1:]):
            P, Q = (a + tx * p, b + ty * p), (a + tx * q, b + ty * q)
            out.append([(P[0] - nx, P[1] - ny), (Q[0] - nx, Q[1] - ny), (Q[0] + nx, Q[1] + ny), (P[0] + nx, P[1] + ny)])
    return out


def loop(pts, w=.012, step=.05): return strip(pts + pts[:1], w, step)


def hazard(w, h, n=6, slant=1.):
    """빗금 경고 띠"""
    out = []; p = w / n
    for i in range(n):
        x = -w / 2 + p * i; k = h * slant * .5
        q = [(x - k * .5 + k * .5, -h / 2), (x + p * .5 + 0, -h / 2), (x + p * .5 + k, h / 2), (x + k, h / 2)]
        out.append([(max(-w / 2, min(w / 2, a)), b) for a, b in q])
    return out


def glyphs(s, size):
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = s; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 2; cu.offset = size * .022
    ob = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    out = [[tuple(me.vertices[i].co[:2]) for i in p.vertices] for p in me.polygons]
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return out


def decal(module, bone, obs, at, n, polys, mat='decal', up=(0, 0, 1), lift=.0025, is_text=False, rot=0):
    """2D 도형들을 obs 표면에 투영해 얇게 얹는다. n은 바깥 방향, 도형의 +Y가 up 쪽이다"""
    obs = obs if isinstance(obs, (list, tuple)) else [obs]
    vs, fs = [], []
    for o in obs:
        k = len(vs); vs += [v.co.copy() for v in o.data.vertices]; fs += [[k + i for i in p.vertices] for p in o.data.polygons]
    tree = BVHTree.FromPolygons(vs, fs)
    at, n = V(*at), V(*n).normalized(); u = V(*up).cross(n).normalized(); v = n.cross(u)
    if rot: q = Matrix.Rotation(math.radians(rot), 3, n); u, v = q @ u, q @ v
    bm = bmesh.new(); cache = {}
    for p in polys:
        ring = []
        for a, b in p:
            key = (round(a, 5), round(b, 5))
            if key not in cache:
                hit = tree.ray_cast(at + u * a + v * b + n * .5, -n, 1.)
                cache[key] = bm.verts.new(hit[0] + n * lift) if hit[0] else None
            if cache[key] and cache[key] not in ring: ring.append(cache[key])
            elif not cache[key]: ring = []; break
        if len(ring) > 2 and not bm.faces.get(ring): bm.faces.new(ring)
    if not bm.faces: bm.free(); print('DECAL 빗나감', module, bone, tuple(at)); return None
    bm.normal_update()
    for f in bm.faces:
        if f.normal.dot(n) < 0: f.normal_flip()
    o = add(bm, module, bone, mat, 0)
    if is_text:
        o.vertex_groups.new(name=f'TXT_{len(TEXTS)}').add(range(len(o.data.vertices)), 1, 'REPLACE'); TEXTS.append((u.copy(), at.copy()))
    return o


def label(module, bone, obs, s, at, n, size, mat='decal', up=(0, 0, 1), rot=0):
    return decal(module, bone, obs, at, n, glyphs(s, size), mat, up, is_text=True, rot=rot)


def shift(modules, d, start=0):
    """이미 만든 모듈을 통째로 옮긴다"""
    for ob, m, b in PARTS[start:]:
        if m in modules: ob.data.transform(Matrix.Translation(d))
    for i, (u, c) in enumerate(TEXTS): 
        for ob, m, b in PARTS[start:]:
            if m in modules and f'TXT_{i}' in ob.vertex_groups: TEXTS[i] = (u, c + V(*d))
