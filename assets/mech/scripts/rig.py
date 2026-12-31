"""강체 스키닝 골격, 피스톤 구속, 추진기 소켓, 애니메이션 클립."""
import bpy, math
from math import sin, cos, pi, radians as rad
from mathutils import Matrix, Vector, Euler
from mechdef import parts

J = parts.J

V = Vector
FPS = 30
# (이름, 부모, 머리, 꼬리). _L은 오른쪽에 대칭 생성한다
def spec():
    j = {k: V(v) for k, v in J.items()}; d = V((0, 0, -.3)); u = V((0, 0, .3))
    b = [('root', None, V((0, 0, 0)), V((0, 0, .5))), ('hips', 'root', j['hips'], j['hips'] + u), ('spine', 'hips', j['spine'], j['chest']),
         ('chest', 'spine', j['chest'], j['neck']), ('neck', 'chest', j['neck'], j['head']), ('head', 'neck', j['head'], j['head'] + V((0, 0, .7)))]
    s = [('thigh', 'hips', j['thigh'], j['shin']), ('shin', 'thigh', j['shin'], j['foot']), ('foot', 'shin', j['foot'], j['toe']), ('toe', 'foot', j['toe'], j['toe'] + V((0, -.6, -.1))),
         ('clav', 'chest', j['clav'], j['upper']), ('pauldron', 'clav', j['pauldron'], j['pauldron'] + V((.5, 0, 0))), ('upper', 'clav', j['upper'], j['fore']),
         ('fore', 'upper', j['fore'], j['hand']), ('hand', 'fore', j['hand'], j['fing1']), ('fing1', 'hand', j['fing1'], j['fing2']), ('fing2', 'fing1', j['fing2'], j['fing2'] + d * .8), ('thumb', 'hand', j['thumb'], j['thumb'] + d)]
    for n in ('skirt_f', 'skirt_s', 'skirt_b'):
        if n in j: s.append((n, 'hips', j[n], j[n] + d))
    if 'binder' in j: s.append(('binder', 'chest', j['binder'], j['binder_tip']))
    b += [(n, p, V(h), V(t)) for n, p, h, t in getattr(parts, 'BONES', [])]; s += [(n, p, V(h), V(t)) for n, p, h, t in getattr(parts, 'BONES_S', [])]
    for n, (pa, pb, A, B) in parts.PISTONS.items():
        A, B = V(A), V(B)
        s += [(n + '_a', pa, A, B), (n + '_b', pb, B, A), (n + '_at', pb, B, B + u * .3), (n + '_bt', pa, A, A + u * .3)]
    f = lambda v: V((-v.x, v.y, v.z)); mid = {n for n, *_ in b}
    for side, g in (('_L', lambda v: v), ('_R', f)):
        b += [(n + side, p if p in mid else p + side, g(h), g(t)) for n, p, h, t in s]
    return b

def hatch_bones(): return [h[0] for h in parts.HATCH]


def basis(at, fwd, up):
    """glTF로 나갔을 때 로컬 +Z가 fwd, +Y가 up을 향하는 행렬"""
    y = -V(fwd).normalized(); z = V(up); z = (z - y * z.dot(y)).normalized(); x = y.cross(z)
    m = Matrix((x, y, z)).transposed().to_4x4(); m.translation = V(at); return m


def create_rig(mods):
    a = bpy.data.armatures.new('MechRig'); ob = bpy.data.objects.new('MechRig', a); bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.mode_set(mode='EDIT')
    for n, p, h, t in spec():
        e = a.edit_bones.new(n); e.head = h; e.tail = t; e.use_deform = not n[:-2].endswith(('_at', '_bt'))
        if p: e.parent = a.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    for n in parts.PISTONS:
        for s in '_L', '_R':
            for k in 'ab':
                c = ob.pose.bones[f'{n}_{k}{s}'].constraints.new('DAMPED_TRACK'); c.target = ob; c.subtarget = f'{n}_{k}t{s}'; c.track_axis = 'TRACK_Y'
    for o in mods.values():
        o.parent = ob; m = o.modifiers.new('Rig', 'ARMATURE'); m.object = ob
        miss = [g.name for g in o.vertex_groups if g.name not in a.bones]
        if miss: raise RuntimeError(f'{o.name}: 뼈가 없는 그룹 {miss}')
    bpy.context.view_layer.update()
    def empty(name, bone, m):
        e = bpy.data.objects.new(name, None); e.empty_display_size = .2; bpy.context.scene.collection.objects.link(e)
        e.parent = ob; e.parent_type = 'BONE'; e.parent_bone = bone; bpy.context.view_layer.update(); e.matrix_world = m
    def side(bone, s): return bone + '_' + s if bone + '_L' in a.bones else bone
    fx = lambda v, k: V((v[0] * k, v[1], v[2]))
    for name, bone, at, d in parts.THRUSTERS:
        for s, k in (('L', 1), ('R', -1)):
            # 블렌더의 로컬 -Z가 glTF의 로컬 -Y(분사 방향)가 된다
            empty(f'FX_Thruster_{name}_{s}', side(bone, s), Matrix.Translation(fx(at, k)) @ V((0, 0, -1)).rotation_difference(fx(d, k)).to_matrix().to_4x4())
    for name, bone, at, fwd, up in parts.SOCKETS:
        for s, k in ((('L', 1), ('R', -1)) if name in ('Hand', 'Shoulder') else (('', 1),)):
            empty(f'SOCKET_{name}{s}', side(bone, s) if s else bone, basis(fx(at, k), fx(fwd, k), fx(up, k)))
    return ob


# ---------- 자세 ----------
def E(x=0, y=0, z=0): return Euler((rad(x), rad(y), rad(z))).to_matrix()

class Pose:
    """뼈별 회전(골격 축 기준)과 발 목표로 한 프레임의 자세를 만든다. 왼쪽 기준 값을 넣으면 오른쪽은 대칭이 된다"""
    def __init__(s): s.rot = {}; s.hips = V((0, 0, 0)); s.feet = {}
    def set(s, n, x=0, y=0, z=0): s.rot[n] = E(x, y, z); return s
    def lr(s, n, x=0, y=0, z=0, side='LR'):
        for k in side: s.set(f'{n}_{k}', x, y if k == 'L' else -y, z if k == 'L' else -z)
        return s
    def foot(s, k, dx=0, dy=0, dz=0, pitch=0, yaw=0): s.feet[k] = (dx, dy, dz, pitch, yaw); return s


_h, _k, _a, _t = (V(J[n]) for n in ('thigh', 'shin', 'foot', 'toe'))
L1 = math.hypot(_k.y - _h.y, _h.z - _k.z); A1 = math.atan2(_h.y - _k.y, _h.z - _k.z)  # 길이와 바인드 자세의 각도(앞이 +)
L2 = math.hypot(_a.y - _k.y, _k.z - _a.z); A2 = math.atan2(_k.y - _a.y, _k.z - _a.z)
TY = _a.y - _t.y; TZ = _a.z - _t.z  # 발끝에서 본 발목 위치

def solve_leg(p, k):
    """발목 목표에 맞춰 허벅지, 무릎, 발 회전을 구한다"""
    sx = 1 if k == 'L' else -1; dx, dy, dz, pitch, yaw = p.feet[k]
    H = p.rot.get('hips', Matrix.Identity(3)); hip0 = V((J['thigh'][0] * sx, J['thigh'][1], J['thigh'][2])); piv = V(J['hips'])
    hip = H @ (hip0 - piv) + piv + p.hips
    ank = V((J['foot'][0] * sx + dx * sx, J['foot'][1] + dy, J['foot'][2] + dz))
    t = H.transposed() @ (ank - hip); t.x -= (J['foot'][0] - J['thigh'][0]) * sx
    down = math.hypot(t.x, t.z); splay = math.atan2(t.x, -t.z); d = min(math.hypot(down, t.y), (L1 + L2) * .9995)
    al = math.acos(max(-1, min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)))); f = math.atan2(-t.y, down) + al
    kn = pi - math.acos(max(-1, min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)))) + A2 - A1; f -= A1
    T = Euler((0, -splay, 0)).to_matrix() @ Euler((-f, 0, 0)).to_matrix(); K = Euler((kn, 0, 0)).to_matrix()
    p.rot[f'thigh_{k}'] = T; p.rot[f'shin_{k}'] = K
    p.rot[f'foot_{k}'] = (H @ T @ K).transposed() @ E(0, 0, yaw * sx) @ E(pitch)
    # 골반 장갑은 허벅지를 따라 열린다
    deg = math.degrees(f) * PO['skirt']
    p.rot.setdefault(f'skirt_f_{k}', E(-max(0, deg * .8 - 4), -math.degrees(splay) * .4)); p.rot.setdefault(f'skirt_b_{k}', E(max(0, -deg * .8)))
    p.rot.setdefault(f'skirt_s_{k}', E(-deg * .3, -max(6, math.degrees(splay) * sx + 6) * sx))


def key(ob, p, frame, rest):
    for k in p.feet: solve_leg(p, k)
    for pb in ob.pose.bones:
        if pb.constraints or pb.name[:-2].endswith(('_at', '_bt')): continue
        R = rest[pb.name]; q = (R.transposed() @ p.rot[pb.name] @ R).to_quaternion() if pb.name in p.rot else Matrix.Identity(3).to_quaternion()
        old = pb.rotation_quaternion; q.make_compatible(old); pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=frame)
    h = ob.pose.bones['hips']; h.location = rest['hips'].transposed() @ p.hips; h.keyframe_insert('location', frame=frame)


PO = dict(skirt=1., spread=.26, stagger=.32, low=-.17, crouch=1., lean=0., arm_out=0., arm_fwd=0., fore=0., curl=30, frames={},
          walk=dict(S=3.1, duty=.58, lift=.5, bounce=.09, lean=6, arm=22, elbow=26, twist=7, low=-.3, toe=34, side=.15, dip=.08, impact=1., heel=-14),
          run=dict(S=3.4, duty=.36, lift=.95, bounce=.14, lean=17, arm=46, elbow=72, twist=11, low=-.44, toe=46, side=.06, dip=.18, impact=1.4, heel=-14))
for _k2, _v2 in getattr(parts, 'POSE', {}).items(): PO[_k2] = {**PO[_k2], **_v2} if isinstance(_v2, dict) else _v2


def mix(a, b, t): return a + (b - a) * t
def smooth(t): t = max(0, min(1, t)); return t * t * (3 - 2 * t)
def curve(t, pts):
    """(시각, 값) 목록을 부드럽게 보간한다"""
    for (a, x), (b, y) in zip(pts, pts[1:]):
        if t <= b: return mix(x, y, smooth((t - a) / (b - a)))
    return pts[-1][1]


def hands(p, curl=35):
    p.lr('fing1', -0, 0, 0); 
    for k, s in (('L', 1), ('R', -1)): p.set(f'fing1_{k}', 0, curl * s, 0); p.set(f'fing2_{k}', 0, curl * 1.25 * s, 0); p.set(f'thumb_{k}', 0, -curl * .3 * s, 0)


def idle(t):
    p = Pose(); b = sin(2 * pi * t); c = sin(2 * pi * t - .7); l = PO['lean']; g = PO['stagger']; w = PO['spread']
    p.hips = V((0, .02, PO['low'] + .022 * b)); p.set('hips', 1 + l, 0, 5).set('spine', 1 + .5 * b, 0, -3).set('chest', -1 + .9 * c, 0, -4).set('head', 1 - .6 * c - l, 0, 3 + 5 * sin(2 * pi * t + 1))
    p.foot('L', w, -g - .02, 0, 0, 9).foot('R', w, g - .02, 0, 0, 14)
    p.lr('upper', 6 + b + PO['arm_fwd'], -13 - PO['arm_out'], 0).lr('fore', -24 - 1.5 * c + PO['fore']).lr('clav', 0, 1.2 * b).lr('pauldron', 0, -4 - b).lr('binder', 3 + c, -9 - .8 * b); hands(p, PO['curl'])
    return p


def gait(t, S, duty, lift, bounce, lean, arm, elbow, twist, low, toe, side, dip, impact, heel):
    """dip: 골반이 가장 낮아지는 시점. 걷기는 발이 닿은 직후, 달리기는 디딤 중간이다.
    impact: 발이 닿을 때 몸통·어깨·장갑이 늦게 따라 내려앉는 정도로, 기체의 무게를 드러낸다"""
    p = Pose(); w = 2 * pi * t; u2 = (2 * t) % 1; hit = u2 * math.exp(1 - u2 * 9) * 9 * impact; sg = cos(w - pi * duty)
    p.hips = V((-side * sg, -.1, low - bounce * cos(2 * w - 4 * pi * dip) - .03 * hit))
    p.set('hips', lean * .45 + .8 * hit, 3 * sg, -twist * cos(w)).set('spine', lean * .3 + hit, -1.6 * sg, twist * .9 * cos(w - .15)).set('chest', lean * .25 + 1.3 * hit, -1.2 * sg, twist * 1.15 * cos(w - .3)).set('head', -lean * .85 - 2.2 * hit, 0, -twist * .95 * cos(w - .25))
    for k, ph in (('L', t % 1), ('R', (t + .5) % 1)):
        if ph < duty:
            u = ph / duty; y = mix(-S / 2, S / 2, u); g = curve(u, [(0, heel), (.18, 0), (.62, 0), (1, toe)]); r = rad(max(g, 0))
            y += TY * cos(r) - TZ * sin(r) - TY; z = TY * sin(r) + TZ * cos(r) - TZ; z += .1 * (1 - smooth(u / .18))
        else:
            u = (ph - duty) / (1 - duty); y = mix(S / 2, -S / 2, smooth(u) * .85 + u * .15); r = rad(toe); y0 = TY * cos(r) - TZ * sin(r) - TY; z0 = TY * sin(r) + TZ * cos(r) - TZ
            y += y0 * (1 - smooth(u * 1.6)); z = mix(z0, .1, smooth(u)) + lift * sin(pi * u ** .85); g = curve(u, [(0, toe), (.3, toe * 1.15), (.75, heel * .4), (1, heel)])
        p.foot(k, PO.get('track', -.08), y, z, g, 4); p.set(f'toe_{k}', -max(0, min(g, 40)) if ph < duty else -max(0, toe * (1 - 3 * u)))
    for k, s in (('L', 1), ('R', -1)):
        a = cos(w - .3) * s; p.set(f'upper_{k}', arm * a + lean * .3 + PO['arm_fwd'], (-10 - PO['arm_out'] - .8 * hit) * s, 0); p.set(f'fore_{k}', -elbow - elbow * .35 * -cos(w - .75) * s); p.set(f'clav_{k}', 0, 1.2 * hit * s, -5 * a); p.set(f'pauldron_{k}', arm * .15 * a, (-6 + 2.4 * hit) * s)
    p.lr('binder', 6 + 2 * cos(2 * w - 1) + 1.5 * hit, -8 - 1.5 * cos(2 * w + .6)); hands(p, 48); return p


def walk(t): return gait(t, **PO['walk'])
def run(t): return gait(t, **PO['run'])


def air(p, t, spread=1.):
    p.lr('binder', 14 * spread + 1.5 * sin(2 * pi * t), -9 * spread - sin(2 * pi * t + .8), 24 * spread); hands(p, 26); return p


def jump(t):
    """t: 0 준비 → .35 웅크림 → .6 도약 → 1 공중"""
    p = Pose(); c = curve(t, [(0, 0), (.32, 1), (.55, 0), (1, 0)]); e = curve(t, [(0, 0), (.32, 0), (.6, 1), (1, 1)]); a = smooth((t - .6) / .4)
    p.hips = V((0, mix(0, .1, c), -.15 - .75 * c * PO['crouch'] + .12 * e)); p.set('hips', 16 * c - 3 * e).set('spine', 8 * c).set('chest', 6 * c - 5 * e).set('head', -20 * c + 4 * e)
    for k, s in (('L', 1), ('R', -1)):
        up = e * (.18 + a * (.75 if k == 'L' else .15)); p.foot(k, .14, -.1 * s * (1 - e) - .42 * a * (k == 'L') + .3 * a * (k == 'R'), up, mix(0, 38, e) if k == 'R' else mix(0, 30, e) - 12 * a, 6); p.set(f'toe_{k}', -20 * e * (1 - a))
        p.set(f'upper_{k}', 42 * c - 18 * e, -(12 + 16 * e) * s); p.set(f'fore_{k}', -30 - 25 * c)
    return air(p, 0, .4 + .6 * e)


def fall(t):
    p = Pose(); b = sin(2 * pi * t); p.hips = V((0, 0, -.03 + .02 * b)); p.set('hips', -3).set('chest', -5 + b).set('head', 9)
    p.foot('L', .14, -.52, .93 + .03 * b, 18, 6).foot('R', .14, .2, .33 - .03 * b, 38, 6)
    for k, s in (('L', 1), ('R', -1)): p.set(f'upper_{k}', -18 + 3 * b, -(28 + 3 * b) * s); p.set(f'fore_{k}', -30 - 3 * b)
    return air(p, t)


def land(t):
    """충격 흡수 후 대기 자세로 이어진다"""
    c = curve(t, [(0, .35), (.2, 1), (.42, .8), (1, 0)]); i = idle(0); p = Pose()
    p.hips = V((0, .02 + .16 * c, mix(PO['low'], -.88 * PO['crouch'] + PO['low'], c))); p.set('hips', mix(1 + PO['lean'], 24, c), 0, 5 * (1 - c)).set('spine', 10 * c + 1, 0, -3 * (1 - c)).set('chest', 8 * c - 1, 0, -4 * (1 - c)).set('head', mix(1 - PO['lean'], -29, c), 0, (3 + 5 * sin(1)) * (1 - c))
    p.foot('L', PO['spread'] + .06 * c, -PO['stagger'] - .02, 0, 0, 9).foot('R', PO['spread'] + .06 * c, PO['stagger'] - .02, 0, 0, 14)
    for k, s in (('L', 1), ('R', -1)): p.set(f'upper_{k}', 6 + 26 * c + PO['arm_fwd'], -(13 + PO['arm_out'] + 20 * c) * s); p.set(f'fore_{k}', -24 - 26 * c + PO['fore'])
    p.lr('binder', 3 + 14 * c, -9, 18 * c).lr('pauldron', 0, -4 - 8 * c); hands(p, PO['curl'] + 15 * c); return p


def hover(t):
    p = Pose(); b = sin(2 * pi * t); c = sin(2 * pi * t - 1); p.hips = V((0, 0, .05 * b)); p.set('hips', 4 + b).set('spine', -2).set('chest', -3 + c).set('head', 3 - c, 0, 0)
    p.foot('L', .12, -.18, .42 + .05 * b, 30 + 2 * c, 6).foot('R', .12, .42, .3 + .05 * b, 44 + 2 * c, 6)
    for k, s in (('L', 1), ('R', -1)): p.set(f'upper_{k}', 10 + 2 * c, -(20 + 2 * b) * s); p.set(f'fore_{k}', -34 - 3 * c)
    return air(p, t, 1.15)


def fly(t):
    p = Pose(); b = sin(2 * pi * t); p.hips = V((0, 0, .015 * b)); p.set('hips', 3).set('spine', -4).set('chest', -7 + .6 * b).set('head', -34, 0, 0)
    p.foot('L', .02, .34, .13 + .02 * b, 56, 3).foot('R', .02, .74, .3 - .02 * b, 62, 3)
    for k, s in (('L', 1), ('R', -1)): p.set(f'upper_{k}', 27 + b, -15 * s); p.set(f'fore_{k}', -13 - b); p.set(f'pauldron_{k}', 10, -4 * s)
    p.lr('binder', 20 + b, -11 - b, 34); hands(p, 60); return p


CLIPS = {'Idle': (idle, 96), 'Walk': (walk, 26), 'Run': (run, 21), 'Jump': (jump, 18), 'Fall': (fall, 40), 'Land': (land, 24), 'Hover': (hover, 72), 'Fly': (fly, 48)}
ONCE = {'Jump', 'Land', 'Hatch'}
CLIPS = {k: (f, PO['frames'].get(k, n)) for k, (f, n) in CLIPS.items()}
HATCH_FRAMES = 48


def posed(name, t):
    p = CLIPS[name][0](t); extra = getattr(parts, 'pose_extra', None)
    if extra: extra(p, name, t)
    return p


def animate(ob):
    bpy.context.scene.render.fps = FPS; rest = {b.name: b.matrix_local.to_3x3() for b in ob.data.bones}; ob.animation_data_create()
    def track(name, act):
        tr = ob.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 0, act); tr.mute = True
    for name, (fn, n) in CLIPS.items():
        act = bpy.data.actions.new(name); act.use_fake_user = True; ob.animation_data.action = act
        for f in range(n + 1): key(ob, posed(name, f / n), f, rest)
        track(name, act)
    for pb in ob.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    act = bpy.data.actions.new('Hatch'); act.use_fake_user = True; ob.animation_data.action = act
    for bone, r, a, b in parts.HATCH:
        pb = ob.pose.bones[bone]; R = rest[bone]
        for f in range(HATCH_FRAMES + 1):
            k = smooth((f / HATCH_FRAMES - a) / (b - a)); pb.rotation_quaternion = (R.transposed() @ E(*(v * k for v in r)) @ R).to_quaternion(); pb.keyframe_insert('rotation_quaternion', frame=f)
        pb.rotation_quaternion = (1, 0, 0, 0)
    track('Hatch', act); ob.animation_data.action = None
    for n in 'walk', 'run':
        g = PO[n]; print('SPEED', n, round(g['S'] / g['duty'] / (CLIPS[n.title()][1] / FPS), 2), 'm/s')


def show(ob, name, t):
    """렌더링용: 클립의 한 순간을 적용한다"""
    if name == 'Hatch': show(ob, 'Idle', 0); ob.animation_data.action = None
    act = bpy.data.actions[name]; ob.animation_data.action = act
    if act.slots: ob.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(round(t * (CLIPS[name][1] if name in CLIPS else HATCH_FRAMES))); bpy.context.view_layer.update()
