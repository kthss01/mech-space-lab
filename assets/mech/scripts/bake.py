"""모듈을 한 장의 아틀라스로 펼치고 PBR 텍스처를 굽는다. 좌우 대칭 부품은 UV를 공유한다."""
import bpy, os, time
import numpy as np
import materials

T0 = time.time()
def log(*a): print('[bake]', round(time.time() - T0, 1), *a, flush=True)


def unwrap(mods):
    bpy.ops.object.select_all(action='DESELECT')
    for o in mods.values():
        o.select_set(True)
        # 곡선에서 변환한 호스에는 기본 UV가 있으므로 지우고 하나로 통일한다
        while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = next(iter(mods.values()))
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=0, area_weight=.3, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, rotate_method='AXIS_ALIGNED', margin_method='FRACTION', margin=.0009, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')
    use = 0.
    for o in mods.values():
        uv = np.empty(len(o.data.loops) * 2, 'f'); o.data.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
        for p in o.data.polygons:
            q = uv[p.loop_start:p.loop_start + p.loop_total]; x, y = q[:, 0], q[:, 1]
            use += abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2
    log('UV 사용률', round(use, 3))


def bake(mods, out, size=4096, samples=32):
    s = bpy.context.scene; os.makedirs(out, exist_ok=True)
    # 임시로 하나로 합쳐 굽는다
    bpy.ops.object.select_all(action='DESELECT'); cp = []
    for o in mods.values():
        c = o.copy(); c.data = o.data.copy(); s.collection.objects.link(c); cp.append(c); o.hide_render = True; c.select_set(True)
    bpy.context.view_layer.objects.active = cp[0]; bpy.ops.object.join(); ob = bpy.context.object; ob.name = '_bake'
    s.render.bake.margin = max(4, size // 512); s.render.bake.margin_type = 'EXTEND'; s.cycles.use_denoising = False

    def image(name, data=True):
        im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return im

    def run(im, kind, n, channel=None):
        for m in ob.data.materials:
            nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; t.image = im; nt.nodes.active = t
            if channel: channel(m, nt)
        s.cycles.samples = n; bpy.ops.object.bake(type=kind, use_clear=True)
        for m in ob.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes['BAKE'])
        im.filepath_raw = os.path.join(out, im.name + '.png'); im.file_format = 'PNG'; im.save(); log(im.name)

    def emit(socks):
        """BSDF 입력값을 발광으로 돌려 그대로 굽는다"""
        def f(m, nt):
            b, o = nt.nodes['BSDF'], nt.nodes['OUT']; e = nt.nodes.new('ShaderNodeEmission')
            def wire(name, dst):
                i = b.inputs[name]
                if i.is_linked: nt.links.new(i.links[0].from_socket, dst)
                elif i.type == 'RGBA': dst.default_value = tuple(i.default_value)
                else: dst.default_value = i.default_value
            if len(socks) == 1: wire(socks[0], e.inputs[0])
            else:
                c = nt.nodes.new('ShaderNodeCombineColor')
                for k, n in enumerate(socks):
                    if n: wire(n, c.inputs[k])
                nt.links.new(c.outputs[0], e.inputs[0])
            nt.links.new(e.outputs[0], o.inputs[0])
        return f

    w = s.world or bpy.data.worlds.new('_w'); s.world = w; w.light_settings.distance = .9
    ao = image('mech_ao'); run(ao, 'AO', samples)
    materials.create(ao)
    run(image('mech_normal'), 'NORMAL', 8)
    run(image('mech_basecolor', False), 'EMIT', 4, emit(['Base Color']))
    orm = image('mech_orm'); materials.create(ao); run(orm, 'EMIT', 4, emit([None, 'Roughness', 'Metallic']))
    materials.create(ao)
    def glow(m, nt):
        if not nt.nodes['BSDF'].inputs['Emission Strength'].default_value: nt.nodes['BSDF'].inputs['Emission Color'].default_value = (0, 0, 0, 1)
        emit(['Emission Color'])(m, nt)
    run(image('mech_emissive', False), 'EMIT', 1, glow)
    # AO를 ORM의 R 채널에 넣는다
    a = np.empty(size * size * 4, 'f'); b = np.empty_like(a); ao.pixels.foreach_get(a); orm.pixels.foreach_get(b); b[0::4] = a[0::4]
    orm.pixels.foreach_set(b); orm.update(); orm.save(); log('ORM 합성')
    bpy.data.objects.remove(ob)
    for o in mods.values(): o.hide_render = False


def final_material(out):
    """구운 텍스처를 쓰는 단일 재질"""
    m = bpy.data.materials.new('Mech'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    def tex(n, srgb=False):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(out, f'mech_{n}.png'), check_existing=True); t.image.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; return t.outputs[0]
    L = nt.links.new
    L(tex('basecolor', True), b.inputs['Base Color'])
    sp = nt.nodes.new('ShaderNodeSeparateColor'); L(tex('orm'), sp.inputs[0]); L(sp.outputs[1], b.inputs['Roughness']); L(sp.outputs[2], b.inputs['Metallic'])
    n = nt.nodes.new('ShaderNodeNormalMap'); L(tex('normal'), n.inputs['Color']); L(n.outputs[0], b.inputs['Normal'])
    L(tex('emissive', True), b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 5
    # glTF 내보내기가 AO를 인식하는 약속된 노드 그룹
    g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree'); g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = nt.nodes.new('ShaderNodeGroup'); gn.node_tree = g; L(sp.outputs[0], gn.inputs[0])
    return m


def apply_material(mods, mat):
    for o in mods.values():
        o.data.materials.clear(); o.data.materials.append(mat); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
        for k in ('wear', 'tone'):
            if k in o.data.attributes: o.data.attributes.remove(o.data.attributes[k])
