"""비행선을 조립하고 미리보기를 렌더링한다. 모델링 도구는 assets/mech/scripts/hs.py를 가져다 쓴다.
blender -b --factory-startup -P ship_build.py -- --out 폴더 [--views q,side,back] [--samples 32] [--res 1280x800] [--open] [--stow]"""
import bpy, sys, os, math, time, argparse, random
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', '..', 'mech', 'scripts')]
import hs, ship_parts as parts, ship_materials as materials


def assemble():
    """부품을 모듈별 메시로 합친다. 판마다 난수 색조(tone)와 텍스처 밀도(dens)를 속성으로 남긴다"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hs.PARTS.clear(); parts.LOW.clear(); parts.TEXTS.clear(); materials.create(); rnd = random.Random(5)
    for f in parts.ALL: f()
    mods = {}
    for ob, module, _ in hs.PARTS:
        for name, v in (('tone', rnd.random()), ('dens', .12 if ob.name in parts.LOW else 1.)):
            a = ob.data.attributes.new(name, 'FLOAT', 'FACE'); a.data.foreach_set('value', [v] * len(ob.data.polygons))
        mods.setdefault(module, []).append(ob)
    out = {}
    for module, obs in mods.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs: o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1: bpy.ops.object.join()
        o = bpy.context.object; o.name = o.data.name = module
        if module == 'glass':
            o.data.materials.clear(); o.data.materials.append(materials.glass()); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons)); o.data.polygons.foreach_set('use_smooth', [False] * len(o.data.polygons))
        else:
            wn = o.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 80; bpy.ops.object.modifier_apply(modifier='WN')
        out[module] = o
    return out


def unflip_text(ob, shift):
    """대칭 복사로 뒤집힌 글자를 글자의 가로축 방향으로 다시 뒤집는다. 표면과 나란한 채로 남는다"""
    for g in [g for g in ob.vertex_groups if g.name.startswith('TXT_')]:
        c, x = (v.copy() for v in parts.TEXTS[g.name]); c = c + shift; c.x = -c.x; x.x = -x.x
        ids = {v.index for v in ob.data.vertices if any(e.group == g.index for e in v.groups)}
        for i in ids: v = ob.data.vertices[i]; v.co -= x * 2 * (v.co - c).dot(x)
        for p in ob.data.polygons:
            if p.vertices[0] in ids: p.flip()


def place(mods):
    """왼쪽 모듈을 오른쪽과 뒷다리 자리로 복사한다. 모두 같은 UV를 공유한다. 반환: 이름 → 오브젝트"""
    S = Matrix.Translation((0, parts.LEG_SHIFT, 0)); out = {}; gear = ('bay', 'leg', 'foot', 'dooro', 'doori')
    def dup(o, name, shift, flip):
        r = o.copy(); r.data = o.data.copy(); r.name = r.data.name = name; bpy.context.scene.collection.objects.link(r)
        if shift: r.data.transform(S)
        if flip: r.data.transform(Matrix.Scale(-1, 4, (1, 0, 0))); r.data.flip_normals(); unflip_text(r, S.translation if shift else Vector())
        r.vertex_groups.clear(); return r
    for k, o in mods.items():
        if k not in parts.SIDED: o.vertex_groups.clear(); out[k] = o; continue
        if k in gear:
            for a, sh in (('F', False), ('B', True)):
                for b, fl in (('L', False), ('R', True)): out[f'{k}_{a}{b}'] = dup(o, f'{k}_{a}{b}', sh, fl)
        else:
            for b, fl in (('L', False), ('R', True)): out[f'{k}_{b}'] = dup(o, f'{k}_{b}', False, fl)
        bpy.data.objects.remove(o)
    return out


def tris(): return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('_'))


def studio(samples=32):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; import addon_utils; addon_utils.enable('cycles')
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 8
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('_w'); s.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.09, .11, .14, 1); bg.inputs[1].default_value = 1.2
    def area(loc, size, power, col):
        l = bpy.data.lights.new('_l', 'AREA'); l.size = size; l.energy = power; l.color = col
        o = bpy.data.objects.new('_l', l); s.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector((0, -1, 4)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area((-22, -26, 30), 14, 26000, (1, .95, .88)); area((30, -16, 12), 16, 8000, (.75, .87, 1)); area((16, 30, 26), 14, 22000, (.8, .9, 1)); area((-26, 22, 14), 12, 10000, (1, .85, .7)); area((0, -36, 5), 18, 3000, (1, 1, 1))
    me = bpy.data.meshes.new('_floor'); me.from_pydata([(-150, -150, 0), (150, -150, 0), (150, 150, 0), (-150, 150, 0)], [], [(0, 1, 2, 3)])
    f = bpy.data.objects.new('_floor', me); s.collection.objects.link(f)
    m = bpy.data.materials.new('_floor'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (.055, .06, .068, 1); b.inputs['Roughness'].default_value = .45; me.materials.append(m)


VIEWS = {  # 위치, 시선 목표, 초점거리
    'q': ((-22, -32, 11), (0, -1.2, 4.4), 48), 'ql': ((30, -24, 5), (0, -1, 4.6), 46), 'front': ((0, -46, 6), (0, 0, 5), 56), 'side': ((48, -.8, 6), (0, -.8, 4.8), 52), 'back': ((22, 32, 12), (0, 1, 4.6), 46),
    'rear': ((0, 42, 6), (0, 0, 5), 56), 'top': ((0.01, -1, 58), (0, -.9, 0), 50), 'below': ((-16, -24, -13), (0, -1, 4), 40), 'cockpit': ((-7, -20, 8.6), (0, -11, 5.6), 58), 'ramp': ((-5.5, -14, 1.9), (0, -4, 2.2), 32),
    'door': ((17, -2, 5.6), (3.4, 1.6, 4.9), 42), 'gear': ((-9, -13, 1.6), (-2.95, -7, 1.8), 40), 'engine': ((13, 21, 6.8), (5, 9, 5.2), 46), 'seat': ((-1.6, -15.5, 8.2), (0, -10.3, 5.9), 60), 'hero': ((-15, -27, 1.8), (0, -3, 5.2), 34),
}


def render(out, views, res=(1280, 800)):
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = res; s.render.image_settings.file_format = 'PNG'
    cam = bpy.data.objects.get('_cam') or bpy.data.objects.new('_cam', bpy.data.cameras.new('_cam'))
    if cam.name not in s.collection.objects: s.collection.objects.link(cam)
    s.camera = cam; cam.data.clip_end = 500
    for v in views:
        loc, tgt, lens = VIEWS[v]; cam.location = loc; cam.data.lens = lens; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        fl = bpy.data.objects.get('_floor')
        if fl: fl.hide_render = v == 'below'
        s.render.filepath = os.path.join(out, v + '.png'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    a = argparse.ArgumentParser(); a.add_argument('--out', required=True); a.add_argument('--views', default='q,side,back'); a.add_argument('--samples', type=int, default=24); a.add_argument('--res', default='1280x800')
    a.add_argument('--open', action='store_true'); a.add_argument('--stow', action='store_true')
    a = a.parse_args(sys.argv[sys.argv.index('--') + 1:]); os.makedirs(a.out, exist_ok=True)
    import ship_rig
    t = time.time(); mods = place(assemble()); root = ship_rig.create(mods); print('ASSEMBLED', round(time.time() - t, 1), 's TRIS', tris(), {k: len(v.data.polygons) for k, v in mods.items()}, flush=True)
    ship_rig.pose(1 if a.open else 0, 0 if a.stow else 1)
    studio(a.samples); render(a.out, a.views.split(','), tuple(map(int, a.res.split('x')))); print('RENDERED', round(time.time() - t, 1), flush=True)
