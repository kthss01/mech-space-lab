"""노드 계층, 소켓, 램프(Hatch)와 착륙 다리(Gear) 클립. 뼈대 없이 오브젝트 회전만 쓴다."""
import bpy, math
from mathutils import Matrix, Vector, Euler
import ship_parts as P

FPS = 30
RAMP_OPEN = math.degrees(math.asin((P.RAMP_HINGE.z - .1) / P.RAMP_LEN))
CLIPS = {'Hatch': 45, 'Gear': 75}   # 프레임 수. 0이 닫힘·접힘, 끝이 열림·펼침
V = Vector
_m = lambda p, s: V((p[0] * s, p[1], p[2]))

# 이름: (위치, 분사 방향). 왼쪽(+X) 기준이며 오른쪽은 대칭으로 만든다
NX, NZ = P.NX, P.NZ
THRUSTERS = {
    'Main': ((NX, 12.6, NZ), (0, 1, 0)), 'Aux': ((NX, 10.6, 3.62), (0, 1, 0)),
    'LiftF': ((1.95, P.LIFT_Y[0], 1.82), (0, 0, -1)), 'LiftB': ((1.95, P.LIFT_Y[1], 1.82), (0, 0, -1)),
    'RCS_NoseSide': ((2.0, -13.55, 3.95), (1, -.1, 0)), 'RCS_NoseUp': ((1.75, -13.45, 4.3), (.15, 0, 1)), 'RCS_NoseDown': ((1.75, -13.45, 3.6), (.15, 0, -1)),
    'RCS_TailSide': ((2.95, 9.5, 6.75), (1, 0, .2)), 'RCS_TailUp': ((2.6, 9.5, 7.0), (0, 0, 1)),
    'RCS_WingUp': ((10.45, 8.2, 5.15), (0, 0, 1)), 'RCS_WingDown': ((10.45, 8.2, 3.85), (0, 0, -1)),
}


def empty(name, parent, at, rot=None):
    e = bpy.data.objects.new(name, None); e.empty_display_size = .4; bpy.context.scene.collection.objects.link(e)
    e.parent = parent; e.location = at; e.rotation_mode = 'QUATERNION'
    if rot: e.rotation_quaternion = rot
    return e


def create(mods):
    """정지 부품은 Hull 하나로 합치고, 움직이는 부품은 회전축을 원점으로 옮겨 단다"""
    root = bpy.data.objects.new('Ship', None); bpy.context.scene.collection.objects.link(root)
    fixed = [k for k in mods if k.split('_')[0] in ('mid', 'side', 'nac', 'wing', 'bay')]
    bpy.ops.object.select_all(action='DESELECT')
    for k in fixed: mods[k].select_set(True)
    bpy.context.view_layer.objects.active = mods['mid']; bpy.ops.object.join(); hull = bpy.context.object; hull.name = hull.data.name = 'Hull'
    for k in fixed: del mods[k]
    mods['Hull'] = hull; hull.parent = root; mods['glass'].parent = root; mods['glass'].name = mods['glass'].data.name = 'Glass'
    def hinge(key, name, at, parent=root, base=V((0, 0, 0))):
        o = mods.pop(key); o.data.transform(Matrix.Translation(-at)); o.name = o.data.name = name; o.parent = parent; o.location = at - base; o.rotation_mode = 'XYZ'; mods[name] = o; return o
    hinge('ramp', 'Ramp', P.RAMP_HINGE)
    for a, dy in (('F', 0), ('B', P.LEG_SHIFT)):
        for b, s in (('L', 1), ('R', -1)):
            q = V((0, dy, 0)); piv = _m(P.LEG_PIVOT + q, s); ank = _m(P.ANKLE + q, s)
            leg = hinge(f'leg_{a}{b}', f'Leg_{a}{b}', piv); hinge(f'foot_{a}{b}', f'Foot_{a}{b}', ank, leg, piv)
            for k, sx in (('o', 1), ('i', -1)): hinge(f'door{k}_{a}{b}', f'Door{k.upper()}_{a}{b}', V((s * (P.LEG_PIVOT.x + sx * P.DOOR_X[0]), dy - 6.35, P.DOOR_X[1])))
    # 소켓. 블렌더의 -Y가 glTF의 +Z(정면), 로컬 -Z가 glTF의 로컬 -Y(분사 방향)가 된다
    open_y = P.RAMP_HINGE.y - P.RAMP_LEN * math.cos(math.radians(RAMP_OPEN))
    empty('SOCKET_Board', root, V((0, open_y - .9, 0)), Euler((0, 0, math.pi)).to_quaternion())
    empty('SOCKET_Seat', root, V((0, -10.12, 5.83)))
    for n, (at, d) in THRUSTERS.items():
        for b, s in (('L', 1), ('R', -1)): empty(f'FX_Thruster_{n}_{b}', root, _m(at, s), V((0, 0, -1)).rotation_difference(_m(d, s).normalized()))
    bpy.context.view_layer.update()
    return root


ease = lambda t: t * t * (3 - 2 * t)
seg = lambda t, a, b: ease(min(1, max(0, (t - a) / (b - a))))


def pose(hatch=None, gear=None):
    """hatch, gear: 0..1. 해당 부품의 회전을 정한다"""
    g = bpy.data.objects
    if hatch is not None: g['Ramp'].rotation_euler = (math.radians(RAMP_OPEN * ease(hatch)), 0, 0)
    if gear is not None:
        d = seg(gear, 0, .35); l = 1 - seg(gear, .25, 1)
        for a in 'FB':
            for b, s in (('L', 1), ('R', -1)):
                # 다리는 뒤로 접히고 발판은 수평을 유지한다
                g[f'Leg_{a}{b}'].rotation_euler = (math.radians(90 * l), 0, 0); g[f'Foot_{a}{b}'].rotation_euler = (math.radians(-90 * l), 0, 0)
                g[f'DoorO_{a}{b}'].rotation_euler = (0, math.radians(-100 * d * s), 0); g[f'DoorI_{a}{b}'].rotation_euler = (0, math.radians(82 * d * s), 0)


MOVERS = {'Hatch': lambda n: n == 'Ramp', 'Gear': lambda n: n.split('_')[0] in ('Leg', 'Foot', 'DoorO', 'DoorI')}


def animate():
    """클립마다 오브젝트별 액션을 만들고 같은 이름의 NLA 트랙에 올린다. 내보낼 때 이름이 같은 트랙이 한 클립이 된다"""
    bpy.context.scene.render.fps = FPS
    for clip, n in CLIPS.items():
        obs = [o for o in bpy.data.objects if MOVERS[clip](o.name)]
        for o in obs: o.animation_data_create(); o.animation_data.action = bpy.data.actions.new(f'{clip}_{o.name}')
        for f in range(0, n + 1, 3):
            pose(**{clip.lower(): f / n})
            for o in obs: o.keyframe_insert('rotation_euler', frame=f)
        for o in obs:
            act = o.animation_data.action; o.animation_data.action = None; tr = o.animation_data.nla_tracks.new(); tr.name = clip; tr.strips.new(clip, 0, act); tr.mute = True
    pose(0, 1)   # 저장되는 기본 자세: 램프 닫힘, 다리 펼침
