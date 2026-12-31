"""조종사 골격과 애니메이션. 자세 도구(Pose, 다리 IK, 키 기록)는 메카의 rig.py를 다시 쓴다."""
import bpy, math
from math import sin, cos, pi, radians as rad
from mathutils import Matrix, Vector
import rig as base
from rig import E, Pose, curve, mix, smooth, hands
import pilot_parts

V = Vector
J = {k: tuple(c / pilot_parts.SCALE for c in v) for k, v in pilot_parts.J.items()}
# 다리 IK가 쓰는 치수를 조종사 것으로 바꾼다
base.J = J; base.L1 = J['thigh'][2] - J['shin'][2]; base.L2 = math.hypot(J['foot'][1], J['shin'][2] - J['foot'][2]); base.OFF = math.atan2(J['foot'][1], J['shin'][2] - J['foot'][2])

SIT_HIP = .52   # src/pilot/controller.ts의 SIT_HIP과 같다
BALL, ANKLE = J['foot'][1] - J['toe'][1], J['foot'][2]   # 발목에서 발볼까지의 거리와 발목 높이


def create_rig(mods):
    j = {k: V(v) for k, v in J.items()}; up, down = V((0, 0, .08)), V((0, 0, -.05))
    bones = [('root', None, V((0, 0, 0)), V((0, 0, .15))), ('hips', 'root', j['hips'], j['hips'] + up), ('spine', 'hips', j['spine'], j['chest']), ('chest', 'spine', j['chest'], j['neck']),
             ('neck', 'chest', j['neck'], j['head']), ('head', 'neck', j['head'], j['head'] + up * 2)]
    side = [('thigh', 'hips', 'thigh', j['shin']), ('shin', 'thigh', 'shin', j['foot']), ('foot', 'shin', 'foot', j['toe']), ('toe', 'foot', 'toe', j['toe'] + V((0, -.08, 0))),
            ('clav', 'chest', 'clav', j['upper']), ('upper', 'clav', 'upper', j['fore']), ('fore', 'upper', 'fore', j['hand']), ('hand', 'fore', 'hand', j['fing1']),
            ('fing1', 'hand', 'fing1', j['fing2']), ('fing2', 'fing1', 'fing2', j['fing2'] + down), ('thumb', 'hand', 'thumb', j['thumb'] + down)]
    mid = {b[0] for b in bones}
    for s, k in (('_L', 1), ('_R', -1)):
        f = lambda v: V((v.x * k, v.y, v.z))
        bones += [(n + s, p if p in mid else p + s, f(j[h]), f(t)) for n, p, h, t in side]
    a = bpy.data.armatures.new('PilotRig'); ob = bpy.data.objects.new('PilotRig', a); bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.mode_set(mode='EDIT')
    for n, p, h, t in bones:
        e = a.edit_bones.new(n); e.head = h; e.tail = t
        if p: e.parent = a.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    for o in mods.values():
        o.parent = ob; m = o.modifiers.new('Rig', 'ARMATURE'); m.object = ob
        miss = [g.name for g in o.vertex_groups if g.name not in a.bones]
        if miss: raise RuntimeError(f'{o.name}: 뼈가 없는 그룹 {miss}')
    return ob


def reach(p, k, target):
    """손을 target(골격 좌표)에 두는 팔 IK. 몸통은 돌리지 않은 자세에서만 쓴다. 팔꿈치는 바깥 아래로 굽는다"""
    s = 1 if k == 'L' else -1; f = lambda n: V((J[n][0] * s, J[n][1], J[n][2]))
    A, B, C = f('upper'), f('fore'), f('hand'); S = A + p.hips; t = V(target) - S
    a, b = (B - A).length, (C - B).length; d = min(t.length, (a + b) * .995); u = t.normalized()
    pole = V((.8 * s, .25, -.6)); pole = (pole - u * pole.dot(u)).normalized(); c = (a * a + d * d - b * b) / (2 * a * d)
    elbow = u * a * c + pole * a * math.sqrt(max(0, 1 - c * c))
    U = (B - A).rotation_difference(elbow).to_matrix(); F = (C - B).rotation_difference(u * d - elbow).to_matrix()
    p.rot[f'upper_{k}'] = U; p.rot[f'fore_{k}'] = U.transposed() @ F


def idle(t):
    p = Pose(); b = sin(2 * pi * t); c = sin(2 * pi * t - .7)
    p.hips = V((.006 * b, .005, -.012 + .003 * b)); p.set('hips', 0, 0, 4).set('spine', 1 + .5 * b, 0, -2).set('chest', -1 + 1.1 * c, 0, -3).set('head', 1 - .6 * c, 0, 2 + 9 * sin(2 * pi * t + 1))
    p.foot('L', .035, -.05, 0, 0, 10).foot('R', .03, .04, 0, 0, 16)
    p.lr('upper', 3 + b, -9 - .6 * c).lr('fore', -17 - 1.5 * c).lr('clav', 0, 1.2 * b); hands(p, 22); return p


def gait(t, S, duty, lift, bounce, lean, arm, elbow, twist, low, toe, side):
    """보폭 S를 duty 동안 딛는다. 발은 뒤꿈치로 닿고 발볼로 밀어낸다"""
    p = Pose(); w = 2 * pi * t; roll = lambda r: (BALL * cos(r) - ANKLE * sin(r) - BALL, BALL * sin(r) + ANKLE * cos(r) - ANKLE)
    p.hips = V((-side * cos(w - pi * duty), -.02, low - bounce * cos(2 * w - 2 * pi * duty)))
    p.set('hips', lean * .4, 2.5 * cos(w - pi * duty), -twist * cos(w)).set('spine', lean * .3, 0, twist * .9 * cos(w)).set('chest', lean * .3, 0, twist * 1.1 * cos(w)).set('head', -lean * .8, 0, -twist * .9 * cos(w))
    for k, ph in (('L', t % 1), ('R', (t + .5) % 1)):
        if ph < duty:
            u = ph / duty; g = curve(u, [(0, -16), (.2, 0), (.6, 0), (1, toe)]); dy, dz = roll(rad(max(g, 0)))
            y = mix(-S / 2, S / 2, u) + dy; z = dz + .02 * (1 - smooth(u / .2)); tw = -max(0, min(g, 40))
        else:
            u = (ph - duty) / (1 - duty); dy, dz = roll(rad(toe))
            y = mix(S / 2, -S / 2, smooth(u) * .85 + u * .15) + dy * (1 - smooth(u * 1.6)); z = mix(dz, .02, smooth(u)) + lift * sin(pi * u ** .85)
            g = curve(u, [(0, toe), (.3, toe * 1.2), (.75, -8), (1, -16)]); tw = -max(0, toe * (1 - 3 * u))
        p.foot(k, -.03, y, z, g, 4); p.set(f'toe_{k}', tw)
    for k, s in (('L', 1), ('R', -1)):
        a = cos(w - .25) * s; p.set(f'upper_{k}', arm * a + lean * .3, -8 * s); p.set(f'fore_{k}', -elbow + elbow * .35 * a); p.set(f'clav_{k}', 0, 0, -4 * a)
    hands(p, 40); return p


def walk(t): return gait(t, .72, .58, .07, .014, 4, 22, 24, 6, -.05, 32, .018)
def run(t): return gait(t, .85, .28, .2, .035, 14, 42, 78, 10, -.07, 44, .01)


def jump(t):
    """0 준비 → .32 웅크림 → .6 도약 → 1 공중"""
    p = Pose(); c = curve(t, [(0, 0), (.32, 1), (.55, 0), (1, 0)]); e = curve(t, [(0, 0), (.32, 0), (.6, 1), (1, 1)]); a = smooth((t - .6) / .4)
    p.hips = V((0, .02 * c, -.02 - .17 * c)); p.set('hips', 18 * c - 2 * e).set('spine', 10 * c).set('chest', 6 * c - 4 * e).set('head', -22 * c + 3 * e)
    for k, s in (('L', 1), ('R', -1)):
        lead = k == 'L'; p.foot(k, .02, -.13 * a if lead else .12 * a, e * (.04 + a * (.2 if lead else .06)), 30 * e * (1 - .4 * a * lead), 6); p.set(f'toe_{k}', -20 * e * (1 - a))
        p.set(f'upper_{k}', 38 * c - 34 * e, -(10 + 22 * e) * s); p.set(f'fore_{k}', -25 - 25 * c - 12 * a)
    hands(p, 30); return p


def fall(t):
    p = Pose(); b = sin(2 * pi * t); p.hips = V((0, 0, .005 * b)); p.set('hips', -2).set('chest', -4 + b).set('head', 12)
    p.foot('L', .03, -.14, .22 + .01 * b, 16, 6).foot('R', .03, .1, .08 - .01 * b, 36, 6)
    for k, s in (('L', 1), ('R', -1)): p.set(f'upper_{k}', -22 + 4 * b, -(36 + 5 * b) * s); p.set(f'fore_{k}', -38 - 4 * b)
    hands(p, 18); return p


def land(t):
    c = curve(t, [(0, .3), (.2, 1), (.4, .85), (1, 0)]); i = 1 - c; p = Pose()
    p.hips = V((0, .005 + .05 * c, mix(-.012, -.25, c))); p.set('hips', 26 * c, 0, 4 * i).set('spine', 12 * c + 1, 0, -2 * i).set('chest', 8 * c - 1, 0, -3 * i).set('head', 1 - 32 * c, 0, 2 * i)
    p.foot('L', .035 + .02 * c, -.05, 0, 0, 10).foot('R', .03 + .02 * c, .04, 0, 0, 16)
    for k, s in (('L', 1), ('R', -1)): p.set(f'upper_{k}', 3 - 14 * c, -(9 + 20 * c) * s); p.set(f'fore_{k}', -17 - 30 * c)
    hands(p, 25); return p


def sit(t):
    """조종간을 잡고 앉은 자세. 엉덩이 관절이 SIT_HIP 높이에 온다"""
    p = Pose(); b = sin(2 * pi * t); p.hips = V((0, 0, SIT_HIP - J['hips'][2])); p.set('hips', -6).set('spine', 2).set('chest', 3 + .8 * b).set('head', 2 - .6 * b, 0, 5 * sin(2 * pi * t + 1))
    for k in 'LR': p.foot(k, .02, -.42, .01, 0, 5)
    p.lr('upper', -24 - b, -7).lr('fore', -62 + b); hands(p, 58); return p


def hang(t):
    """승강 줄을 두 손으로 잡고 발판에 오른발을 디딘 자세. 줄은 몸 앞 .28m에 있다(src/pilot/boarding.ts)"""
    p = Pose(); b = sin(2 * pi * t); p.hips = V((.012 * b, -.03, -.02)); p.set('head', -8 + b, 0, 0)
    p.foot('R', -.09, -.22, .02, 0, 4).foot('L', .0, .06 + .012 * b, .05, 28, 8)
    reach(p, 'R', (-.05, -.24, 1.79)); reach(p, 'L', (.07, -.23, 1.37)); hands(p, 78); return p


CLIPS = {'Idle': (idle, 108), 'Walk': (walk, 24), 'Run': (run, 18), 'Jump': (jump, 16), 'Fall': (fall, 36), 'Land': (land, 16), 'Sit': (sit, 90), 'Hang': (hang, 60)}
base.CLIPS = CLIPS   # base.animate와 base.show가 이 목록을 쓴다


def animate(ob):
    base.animate(ob)
