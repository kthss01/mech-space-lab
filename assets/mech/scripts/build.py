"""메카를 조립하고 미리보기를 렌더링한다.
blender -b --factory-startup -P build.py -- [--mech id] [--out 폴더] [--preview] [--views front,q,side,back] [--samples 48]"""
import bpy, sys, os, math, time, argparse
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import mechdef, hs, materials
from mechdef import parts

SIDED = parts.SIDED


def assemble():
    """부품을 모듈별 메시로 합친다. 뼈 이름은 버텍스 그룹에 저장한다"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hs.PARTS.clear()
    materials.palette(getattr(parts, 'PALETTE', {})); materials.create()
    for f in parts.BUILD: f()
    mods = {}
    for ob, module, bone in hs.PARTS:
        name = bone + '_L' if module in SIDED else bone
        ob.vertex_groups.new(name=name).add(range(len(ob.data.vertices)), 1, 'REPLACE')
        mods.setdefault(module, []).append(ob)
    out = {}
    for module, obs in mods.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs: o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        bpy.ops.object.join()
        o = bpy.context.object
        wn = o.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 80
        bpy.ops.object.modifier_apply(modifier='WN')
        o.name = o.data.name = module + ('_L' if module in SIDED else '')
        out[module] = o
    return out


def unflip_text(ob):
    """대칭 복사로 뒤집힌 글자를 제자리에서 다시 뒤집는다"""
    for g in [g for g in ob.vertex_groups if g.name.startswith('TXT_')]:
        u, c = hs.TEXTS[int(g.name[4:])]; u = Vector((-u.x, u.y, u.z)); c = Vector((-c.x, c.y, c.z))
        ids = {v.index for v in ob.data.vertices if any(e.group == g.index for e in v.groups)}
        for i in ids:
            v = ob.data.vertices[i]; v.co = v.co - u * 2 * (v.co - c).dot(u)
        for p in ob.data.polygons:
            if p.vertices[0] in ids: p.flip()
        ob.vertex_groups.remove(g)


def mirror(mods):
    """왼쪽 모듈을 UV를 공유하는 오른쪽 모듈로 복사한다"""
    for k in list(mods):
        if k not in SIDED: continue
        o = mods[k]; r = o.copy(); r.data = o.data.copy(); r.name = r.data.name = k + '_R'
        bpy.context.scene.collection.objects.link(r)
        r.data.transform(Matrix.Scale(-1, 4, (1, 0, 0))); r.data.flip_normals()
        unflip_text(r)
        for g in r.vertex_groups: g.name = g.name[:-2] + '_R'
        mods[k + '_R'] = r
    for o in mods.values():
        for g in [g for g in o.vertex_groups if g.name.startswith('TXT_')]: o.vertex_groups.remove(g)
    return mods


def tris(): return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('_'))


def studio(samples=48):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; import addon_utils; addon_utils.enable('cycles')
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.max_bounces = 6
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('_w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.09, .11, .14, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1
    def area(loc, size, power, col):
        l = bpy.data.lights.new('_l', 'AREA'); l.size = size; l.energy = power; l.color = col
        o = bpy.data.objects.new('_l', l); s.collection.objects.link(o); o.location = loc
        o.rotation_euler = (Vector((0, 0, 4.4)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area((-7, -9, 11), 5, 2600, (1, .95, .88)); area((10, -5, 5), 6, 700, (.75, .87, 1)); area((5, 10, 10), 5, 2200, (.8, .9, 1)); area((-9, 7, 6), 4, 1200, (1, .85, .7)); area((0, -12, 2), 8, 260, (1, 1, 1))
    me = bpy.data.meshes.new('_floor'); me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    f = bpy.data.objects.new('_floor', me); s.collection.objects.link(f)
    m = bpy.data.materials.new('_floor'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.055, .06, .068, 1); b.inputs['Roughness'].default_value = .42; me.materials.append(m)


VIEWS = {  # 위치, 시선 목표, 초점거리
    'front': ((0, -19, 4.6), (0, 0, 4.1), 62), 'q': ((-10.5, -15, 4.0), (0, 0, 4.1), 62), 'ql': ((9.5, -14, 6.5), (0, 0, 4.1), 58),
    'side': ((19, 0, 4.4), (0, .2, 4.1), 62), 'back': ((9.5, 16, 6.4), (0, 0, 4.1), 62), 'hero': ((-6.5, -10.5, 1.2), (0, 0, 4.4), 40),
    'bust': ((-3.6, -7.6, 7.4), (.05, 0, 6.35), 62), 'legs': ((6, -8.5, 2.0), (.3, 0, 2.1), 58), 'arm': ((8.5, -4.6, 5.2), (1.6, 0, 5.1), 62), 'pack': ((4.6, 8.8, 6.6), (.3, .8, 5.9), 58),
    'hand': ((4.6, -3.6, 3.6), (1.6, 0, 3.5), 75), 'chest': ((-1.6, -6.2, 6.9), (0, 0, 5.9), 70), 'face': ((-1.6, -3.6, 7.4), (0, 0, 7.2), 70), 'top': ((-5, -9, 15), (0, 0, 5), 62),
}
_k = getattr(parts, 'VIEW_SCALE', 1.)   # 기체 키에 맞춰 카메라를 옮긴다
VIEWS = {k: (tuple(c * _k for c in a), tuple(c * _k for c in b), l) for k, (a, b, l) in VIEWS.items()}
VIEWS.update(getattr(parts, 'VIEWS', {}))


def render(out, views, res=(760, 940)):
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = res
    s.render.image_settings.file_format = 'PNG'
    cam = bpy.data.objects.get('_cam') or bpy.data.objects.new('_cam', bpy.data.cameras.new('_cam'))
    if cam.name not in s.collection.objects: s.collection.objects.link(cam)
    s.camera = cam
    for v in views:
        loc, tgt, lens = VIEWS[v]; cam.location = loc; cam.data.lens = lens
        cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        s.render.filepath = os.path.join(out, v + '.png'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    a = argparse.ArgumentParser(); a.add_argument('--mech'); a.add_argument('--out', required=True); a.add_argument('--views', default='front,q,side,back'); a.add_argument('--samples', type=int, default=40); a.add_argument('--res', default='760x940')
    a = a.parse_args(sys.argv[sys.argv.index('--') + 1:]); os.makedirs(a.out, exist_ok=True)
    t = time.time(); mods = mirror(assemble()); print('ASSEMBLED', round(time.time() - t, 1), 's TRIS', tris(), {k: len(v.data.polygons) for k, v in mods.items()}, flush=True)
    print('BOUNDS', *[tuple(round(f(v.co[i] for o in mods.values() for v in o.data.vertices), 2) for i in range(3)) for f in (min, max)])
    studio(a.samples); render(a.out, a.views.split(','), tuple(map(int, a.res.split('x')))); print('RENDERED', round(time.time() - t, 1), flush=True)
