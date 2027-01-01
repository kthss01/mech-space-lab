"""부품을 조립하고 정점 색과 UV를 넣는다. 미리보기 렌더링도 한다.
blender -b --factory-startup -P carrier_build.py -- --out 폴더 [--views q,side] [--res 1280x720] [--samples 16]"""
import bpy, sys, os, math, time, argparse
import numpy as np
from mathutils import Vector, Matrix, Euler
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, os.path.join(HERE, '..', '..', 'ship', 'scripts'), os.path.join(HERE, '..', '..', 'mech', 'scripts')]
import hs, carrier_parts as parts
V = Vector; TEX = os.path.join(ROOT, 'textures')
TILE = (40., 16.); WRAP = (14., 34.)   # 타일 크기(m)와 UV를 0~1에 담으려고 나누는 수

# 이름: (재질 번호 0 도장판 · 1 기계 · 2 발광, 선형 색)
C = {'white': (0, (.6, .61, .6)), 'mid': (0, (.33, .35, .37)), 'gray': (0, (.17, .195, .225)), 'dark': (0, (.06, .07, .085)), 'accent': (0, (.72, .125, .018)), 'decal': (0, (.045, .05, .06)),
     'yellow': (0, (.8, .46, .03)), 'red': (0, (.6, .05, .03)), 'hazard': (0, (.8, .46, .03)), 'cushion': (0, (.1, .1, .1)),
     'frame': (1, (.22, .23, .25)), 'steel': (1, (.75, .75, .77)), 'heat': (1, (.95, .76, .62)), 'rad': (1, (.3, .24, .22)), 'visor': (1, (.05, .07, .09)),
     'glow': (2, (.12, .75, 1.)), 'screen': (2, (.1, .5, .6)), 'lamp': (2, (1., .93, .8)), 'warm': (2, (1., .66, .3)), 'amber': (2, (1., .42, .05)), 'ember': (2, (.5, .09, .015)),
     'strip': (2, (.6, .74, .85)), 'bridge': (2, (.13, .36, .46)), 'burner': (2, (.25, .6, 1.)), 'navred': (2, (1., .05, .03)), 'navgreen': (2, (.05, 1., .25))}


def material(name, tex, aniso=True):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes.new, nt.links.new
    out = N('ShaderNodeOutputMaterial'); out.name = 'OUT'; col = N('ShaderNodeVertexColor'); col.layer_name = 'Color'; m.use_backface_culling = True
    if not tex:
        e = N('ShaderNodeEmission'); e.name = 'EMIT'; e.inputs[1].default_value = 4; L(col.outputs[0], e.inputs[0]); L(e.outputs[0], out.inputs[0]); return m
    b = N('ShaderNodeBsdfPrincipled'); b.name = 'BSDF'; L(b.outputs[0], out.inputs[0]); uv = N('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; mp = N('ShaderNodeMapping'); k = WRAP[tex == 'mech']; mp.inputs['Scale'].default_value = (k, k, 1); L(uv.outputs[0], mp.inputs[0])
    def im(n, srgb=False): t = N('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(TEX, f'carrier_{tex}_{n}.png'), check_existing=True); t.image.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; L(mp.outputs[0], t.inputs[0]); return t.outputs[0]
    mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; L(im('basecolor', True), mx.inputs[6]); L(col.outputs[0], mx.inputs[7]); L(mx.outputs[2], b.inputs['Base Color'])
    sp = N('ShaderNodeSeparateColor'); L(im('orm'), sp.inputs[0]); L(sp.outputs[1], b.inputs['Roughness']); L(sp.outputs[2], b.inputs['Metallic']); n = N('ShaderNodeNormalMap'); n.uv_map = 'UVMap'; L(im('normal'), n.inputs['Color']); L(n.outputs[0], b.inputs['Normal'])
    return m


def paint(ob):
    """부품 재질 이름을 세 재질과 정점 색으로 바꾸고 타일 UV를 만든다"""
    me = ob.data; n, nl = len(me.polygons), len(me.loops); g = lambda src, k, c, t='f': (lambda a: (src.foreach_get(k, a), a.reshape(-1, c) if c > 1 else a)[1])(np.empty(len(src) * c, t))
    mi, cnt, nor, area = g(me.polygons, 'material_index', 1, 'i'), g(me.polygons, 'loop_total', 1, 'i'), g(me.polygons, 'normal', 3), g(me.polygons, 'area', 1)
    att = lambda k: g(me.attributes[k].data, 'value', 1) if k in me.attributes else np.zeros(n, 'f')
    wear, pid = att('wear'), att('pid').astype('i'); names = [m.name for m in me.materials]
    tab = np.array([C.get(x, C['gray'])[1] for x in names]); slot = np.array([C.get(x, C['gray'])[0] for x in names]) * (ob.name in ('H', 'S'))   # 따로 도는 부품은 재질 하나로 그린다
    r = np.random.default_rng(3); tone = r.uniform(.86, 1.1, pid.max() + 1)[pid]; col = tab[mi] * np.where(slot[mi] == 2, 1, tone * (1 + .3 * np.clip(wear, 0, 1)))[:, None]
    lc = np.repeat(col, cnt, 0); co = g(me.vertices, 'co', 3)[g(me.loops, 'vertex_index', 1, 'i')]; ls = np.repeat(slot[mi], cnt)
    if ob.name == 'H' or ob.name == 'S':   # 추진기 쪽 그을음
        k = np.clip((co[:, 1] - 96) / 46, 0, 1) * np.where(ls == 0, .5, .15); lc = np.where((ls < 2)[:, None], lc * (1 - k[:, None] * (.75, .8, .85)), lc)
    lc = np.concatenate([np.clip(lc, 0, 1), np.ones((nl, 1))], 1).astype('f')
    a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); a.data.foreach_set('color', lc.ravel()); me.color_attributes.active_color = a; me.color_attributes.render_color_index = me.color_attributes.find('Color')
    # 면마다 진행 방향(Y)을 u로 삼아 평면 투영한다
    Y = np.where((np.abs(nor[:, 1]) > .8)[:, None], (1., 0, 0), (0, 1., 0)); tg = Y - nor * (Y * nor).sum(1, keepdims=True); tg /= np.linalg.norm(tg, axis=1, keepdims=True) + 1e-9; bt = np.cross(nor, tg)
    T = np.array(TILE)[np.minimum(slot[mi], 1)]; lp = np.repeat(pid, cnt); off = r.uniform(0, 1, (pid.max() + 1, 2))
    uv = np.stack([(co * np.repeat(tg, cnt, 0)).sum(1), (co * np.repeat(bt, cnt, 0)).sum(1)], 1) / np.repeat(T, cnt)[:, None] + off[lp]
    lo = np.full((pid.max() + 1, 2), 1e9); np.minimum.at(lo, lp, uv); uv -= np.floor(lo)[lp]; uv /= np.array(WRAP)[np.minimum(ls, 1)][:, None]
    print('UV 최대', ob.name, uv.max())
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.astype('f').ravel()); l = me.uv_layers.new(name='Light'); l.data.foreach_set('uv', np.full(nl * 2, .5, 'f')); me.uv_layers.active_index = 0
    me.materials.clear()
    for m in MATS: me.materials.append(m)
    me.polygons.foreach_set('material_index', slot[mi])
    for k in ('tone', 'wear', 'pid'):
        if k in me.attributes: me.attributes.remove(me.attributes[k])


MATS = []


def assemble():
    bpy.ops.wm.read_factory_settings(use_empty=True); hs.PARTS.clear(); parts._font = None; parts.build()
    MATS[:] = [material('Hull', 'plate'), material('Machinery', 'mech'), material('Glow', None)]; mods = {}; out = {}
    for k, (ob, module, _) in enumerate(hs.PARTS): a = ob.data.attributes.new('pid', 'FLOAT', 'FACE'); a.data.foreach_set('value', [float(k)] * len(ob.data.polygons)); mods.setdefault(module, []).append(ob)
    for module, obs in mods.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs: o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1: bpy.ops.object.join()
        o = bpy.context.object; o.name = o.data.name = module; o.vertex_groups.clear()
        wn = o.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 80; bpy.ops.object.modifier_apply(modifier='WN'); paint(o); out[module] = o
    return out


def empty(name, parent, at, rot=None):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.parent = parent; e.location = at; e.rotation_mode = 'QUATERNION'
    if rot: e.rotation_quaternion = rot
    return e


def place(mods):
    """포탑을 제자리에 늘어놓는다. 같은 메시를 함께 쓴다"""
    root = bpy.data.objects.new('Carrier', None); bpy.context.scene.collection.objects.link(root)
    def put(src, name, at, rot): o = bpy.data.objects.new(name, src.data); bpy.context.scene.collection.objects.link(o); o.parent = root; o.location = at; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = rot; return o
    flip = Matrix.Rotation(math.pi, 3, 'Y')
    for n, p, f in parts.TURRETS: put(mods['TM'], f'Turret_{n}', p, ((flip if f else Matrix.Identity(3)) @ Matrix.Rotation(math.pi if n == 'Main_3' else 0, 3, 'Z')).to_quaternion())
    for i, (p, n, a) in enumerate(parts.AA): put(mods['TA'], f'Turret_AA_{i + 1:02d}', p, ((flip if n[2] < 0 else Matrix.Identity(3)) @ Matrix.Rotation(math.radians(a if n[2] > 0 else -a), 3, 'Z')).to_quaternion())
    put(mods['RD'], 'Radar', parts.RADAR_AT, Matrix.Identity(3).to_quaternion())
    for k in ('TM', 'TA', 'RD'): bpy.data.objects.remove(mods.pop(k))
    for o in mods.values(): o.parent = root
    for n, (p, r) in parts.THRUSTERS.items(): e = empty(f'FX_Thruster_{n}', root, p, V((0, 0, -1)).rotation_difference(V((0, 1, 0)))); e.empty_display_size = r
    empty('SOCKET_Launch', root, (0, parts.MOUTH['y'], parts.MOUTH['z0']))
    return root


def tris(): return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')


VIEWS = {'quarter': ((232, -172, 78), (0, -27, 12), 27), 'prow': ((27, -208, 15), (0, -122, 3), 27), 'tower': ((37, -62, 58), (0, 6, 45), 27), 'stern': ((-175, 225, 66), (0, 18, 2), 31),
         'q': ((150, -235, 75), (0, -12, 2), 42), 'side': ((430, 0, 12), (0, 0, 10), 46), 'bow': ((34, -215, 22), (0, -130, 4), 36), 'mouth': ((0, -182, 3), (0, -120, 2), 32), 'back': ((-150, 245, 62), (0, 30, 2), 42), 'top': ((.01, 0, 430), (0, 0, 0), 46),
         'below': ((-150, -200, -110), (0, 0, 0), 42), 'bridge': ((44, -50, 62), (0, 10, 44), 36), 'hangar': ((82, -62, 16), (30, -24, 0), 34), 'engine': ((40, 190, 20), (0, 120, 0), 36), 'deck': ((26, -138, 36), (0, -60, 24), 32), 'rear': ((0, 330, 20), (0, 0, 0), 60)}


def studio(samples):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; import addon_utils; addon_utils.enable('cycles'); p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.max_bounces = 4; s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('_w'); s.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.02, .027, .042, 1); bg.inputs[1].default_value = 1
    for d, e, c in (((.55, -.5, .65), 4.2, (1, .95, .87)), ((-.8, .3, -.1), .7, (.45, .6, 1)), ((.2, .9, .3), 1., (.8, .85, 1))):
        l = bpy.data.lights.new('_l', 'SUN'); l.energy = e; l.color = c; l.angle = .01; o = bpy.data.objects.new('_l', l); s.collection.objects.link(o); o.rotation_euler = V(d).to_track_quat('Z', 'Y').to_euler()


def render(out, views, res):
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = res; s.render.image_settings.file_format = 'PNG'; os.makedirs(out, exist_ok=True)
    cam = bpy.data.objects.new('_cam', bpy.data.cameras.new('_cam')); s.collection.objects.link(cam); s.camera = cam; cam.data.clip_end = 3000; s.render.use_persistent_data = True
    for v in views: loc, tgt, f = VIEWS[v]; cam.location = loc; cam.data.lens = f; cam.rotation_euler = (V(tgt) - V(loc)).to_track_quat('-Z', 'Y').to_euler(); s.render.filepath = os.path.join(out, v + '.png'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    a = argparse.ArgumentParser(); a.add_argument('--out', required=True); a.add_argument('--views', default='q,side'); a.add_argument('--samples', type=int, default=16); a.add_argument('--res', default='1400x800')
    a = a.parse_args(sys.argv[sys.argv.index('--') + 1:]); t = time.time(); mods = assemble(); print('ASSEMBLED', round(time.time() - t, 1), {k: len(o.data.polygons) for k, o in mods.items()}, len(hs.PARTS), flush=True)
    place(mods); print('TRIS', tris(), 'AA', len(parts.AA)); studio(a.samples); render(a.out, a.views.split(','), tuple(map(int, a.res.split('x')))); print('RENDERED', round(time.time() - t, 1), flush=True)
