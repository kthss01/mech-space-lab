"""적 기체의 강체 스키닝 골격, 추진기·총구·칼날 노드, 자세 계산과 애니메이션 클립.

기체 파일이 갖춰야 하는 것
  BONES_S  좌우로 복사할 뼈 (이름, 부모, 머리, 꼬리). 왼쪽(+X) 기준이며 _L, _R이 붙는다
  BONES    가운데 뼈. 좌우 뼈를 부모로 둘 때는 이름에 _L, _R까지 적는다
  FX       (이름, 뼈, 위치, 방향). 이름에 *가 있으면 좌우로 복사하고 *를 L, R로 바꾼다
  CLIPS    {이름: (t 0..1 → Pose, 프레임 수)}
"""
import bpy, math
from mathutils import Matrix, Vector, Euler, Quaternion

V = Vector
FPS = 30


def flip(v): return V((-v[0], v[1], v[2]))


def spec(parts):
    mid = {n for n, *_ in parts.BONES}; out = [(n, p, V(h), V(t)) for n, p, h, t in parts.BONES]
    for s, g in (('_L', V), ('_R', flip)): out += [(n + s, p if p in mid else p + s, g(h), g(t)) for n, p, h, t in parts.BONES_S]
    return out


def create(mods, parts):
    bs = spec(parts); a = bpy.data.armatures.new('EnemyRig'); ob = bpy.data.objects.new('EnemyRig', a); bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.mode_set(mode='EDIT')
    for n, p, h, t in bs: e = a.edit_bones.new(n); e.head, e.tail = h, t
    for n, p, *_ in bs:
        if p: a.edit_bones[n].parent = a.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    # 그리기 호출을 줄이려고 모듈을 모두 한 메시로 합친다
    bpy.ops.object.select_all(action='DESELECT')
    for o in mods.values(): o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(mods.values())); bpy.ops.object.join(); o = bpy.context.object; o.name = o.data.name = 'Enemy'
    miss = [g.name for g in o.vertex_groups if g.name not in a.bones]
    if miss: raise RuntimeError(f'뼈가 없는 그룹 {miss}')
    o.parent = ob; m = o.modifiers.new('Rig', 'ARMATURE'); m.object = ob; bpy.context.view_layer.update()
    for name, bone, at, d in parts.FX:
        for s, g in ((('L', V), ('R', flip)) if '*' in name else (('', V),)):
            e = bpy.data.objects.new('FX_' + name.replace('*', s), None); e.empty_display_size = .2; bpy.context.scene.collection.objects.link(e)
            e.parent = ob; e.parent_type = 'BONE'; e.parent_bone = bone + '_' + s if s and bone + '_' + s in a.bones else bone
            bpy.context.view_layer.update()
            # 블렌더의 로컬 -Z가 glTF의 로컬 -Y(분사·발사 방향)가 된다
            e.matrix_world = Matrix.Translation(g(at)) @ V((0, 0, -1)).rotation_difference(g(d)).to_matrix().to_4x4()
    return ob


# ---------- 자세 ----------
def E(x=0, y=0, z=0): return Euler([math.radians(k) for k in (x, y, z)]).to_matrix()
def smooth(t): t = max(0, min(1, t)); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t
def wave(t, phase=0., k=1): return math.sin(2 * math.pi * (k * t + phase))
def curve(t, pts):
    for (a, x), (b, y) in zip(pts, pts[1:]):
        if t <= b: return mix(x, y, smooth((t - a) / (b - a)))
    return pts[-1][1]


class Pose:
    """뼈별 회전을 골격 축 기준으로 적는다. 왼쪽 기준 값을 lr에 넣으면 오른쪽은 대칭이 된다"""
    def __init__(s): s.rot = {}; s.loc = {}; s.world = {}; s.ik = {}
    def set(s, n, x=0, y=0, z=0): s.rot[n] = E(x, y, z); return s
    def add(s, n, x=0, y=0, z=0): s.rot[n] = s.rot.get(n, Matrix.Identity(3)) @ E(x, y, z); return s
    def lr(s, n, x=0, y=0, z=0): return s.set(n + '_L', x, y, z).set(n + '_R', x, -y, -z)
    def move(s, n, x=0, y=0, z=0): s.loc[n] = s.loc.get(n, V((0, 0, 0))) + V((x, y, z)); return s
    def face(s, n, x=0, y=0, z=0): s.world[n] = E(x, y, z); return s          # 부모와 무관한 방향
    def reach(s, upper, fore, hand, bone, at, pole, w=1.): s.ik[upper] = (upper, fore, hand, bone, V(at), V(pole), w); return s   # 손목을 다른 뼈 위의 점에 붙인다


def solve(p, bones):
    """모든 뼈의 회전(3x3, 부모 기준)을 구한다. bones: {이름: (부모, 머리)}"""
    W, L = {}, {}; I = Matrix.Identity(4); fore = {v[1]: v[0] for v in p.ik.values()}
    def put(n, r):
        par, h = bones[n]; P = W[par] if par else I
        L[n] = r; W[n] = P @ Matrix.Translation(h + p.loc.get(n, V((0, 0, 0)))) @ r.to_4x4() @ Matrix.Translation(-h)
    def ev(n):
        if n in W: return
        par = bones[n][0]
        if par: ev(par)
        if n in W: return
        r = p.rot.get(n, Matrix.Identity(3))
        if n in p.world: r = W[par].to_3x3().transposed() @ p.world[n]
        if n not in p.ik: return put(n, r)
        _, fo, ha, tb, at, pole, w = p.ik[n]; ev(tb); A, B, C = bones[n][1], bones[fo][1], bones[ha][1]
        S = W[par] @ A; G = W[tb] @ at; u0, v0 = B - A, C - B; l1, l2 = u0.length, v0.length; d = G - S; D = min(d.length, (l1 + l2) * .998); d.normalize()
        k = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D); q = (pole - d * pole.dot(d)).normalized(); el = S + d * l1 * k + q * l1 * math.sqrt(max(0, 1 - k * k)); end = S + d * D
        def frame(a, nrm): a = a.normalized(); nrm = (nrm - a * nrm.dot(a)).normalized(); return Matrix((a, nrm, a.cross(nrm))).transposed()
        n0, n1 = u0.cross(v0), (el - S).cross(end - el)
        Ru = frame(el - S, n1) @ frame(u0, n0).transposed(); Rf = frame(end - el, n1) @ frame(v0, n0).transposed()
        mixq = lambda a, b: a.to_quaternion().slerp(b.to_quaternion(), w).to_matrix()
        put(n, mixq(r, W[par].to_3x3().transposed() @ Ru)); put(fo, mixq(p.rot.get(fo, Matrix.Identity(3)), Ru.transposed() @ Rf))
    for n in bones:
        if n in fore: ev(fore[n])
        ev(n)
    return L


def animate(ob, parts):
    bpy.context.scene.render.fps = FPS; rest = {b.name: b.matrix_local.to_3x3() for b in ob.data.bones}
    bones = {b.name: (b.parent.name if b.parent else None, b.head_local.copy()) for b in ob.data.bones}; ob.animation_data_create()
    for name, (fn, n) in parts.CLIPS.items():
        act = bpy.data.actions.new(name); act.use_fake_user = True; ob.animation_data.action = act
        for pb in ob.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0)
        for f in range(n + 1):
            p = fn(f / n); L = solve(p, bones)
            for pb in ob.pose.bones:
                B = rest[pb.name]; q = (B.transposed() @ L[pb.name] @ B).to_quaternion(); q.make_compatible(pb.rotation_quaternion); pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f)
            pb = ob.pose.bones['body']; pb.location = rest['body'].transposed() @ p.loc.get('body', V((0, 0, 0))); pb.keyframe_insert('location', frame=f)
        tr = ob.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 0, act); tr.mute = True
        print('CLIP', name, round(n / FPS, 2), 's')
    ob.animation_data.action = None


def show(ob, parts, name, t):
    act = bpy.data.actions[name]; ob.animation_data.action = act
    if act.slots: ob.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(round(t * parts.CLIPS[name][1])); bpy.context.view_layer.update()
