"""비행선 텍스처 베이크. 펼치기와 마무리는 메카의 bake.py를 가져다 쓰고, AO 거리·이름·발광 세기만 비행선에 맞춘다.
Bevel/AO 셰이더 노드는 OptiX 첫 컴파일이 매우 느려서 쓰지 않는다."""
import bpy, os
import numpy as np
import bake as mech_bake
import ship_materials as materials
log = mech_bake.log
EMIT = 5.   # 최종 재질의 발광 세기. 텍스처에는 이 값에 대한 비율을 굽는다


def unwrap(mods):
    """펼친 뒤 잘 보이지 않는 면(dens < 1)의 조각을 줄이고 다시 채워 겉면의 해상도를 높인다"""
    mech_bake.unwrap(mods)
    for o in mods.values():
        n = len(o.data.loops); uv = np.empty(n * 2, 'f'); lay = o.data.uv_layers[0].data; lay.foreach_get('uv', uv)
        d = np.empty(len(o.data.polygons), 'f'); o.data.attributes['dens'].data.foreach_get('value', d); cnt = np.empty(len(d), 'i'); o.data.polygons.foreach_get('loop_total', cnt)
        lay.foreach_set('uv', uv * np.repeat(np.repeat(d, cnt), 2))
    bpy.ops.object.select_all(action='DESELECT')
    for o in mods.values(): o.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(mods.values()))
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, rotate_method='AXIS_ALIGNED', margin_method='FRACTION', margin=.0008, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT'); log('UV 다시 채움')


def bake(mods, out, size, samples):
    s = bpy.context.scene; os.makedirs(out, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT'); cp = []
    for o in mods.values(): c = o.copy(); c.data = o.data.copy(); s.collection.objects.link(c); cp.append(c); o.hide_render = True; c.select_set(True)
    # 글자가 판에 남기는 AO는 대칭 복사하면 거울상이 되므로 굽는 동안 글자를 멀리 치워 둔다
    for c in cp:
        ids = {g.index for g in c.vertex_groups if g.name.startswith('TXT_')}
        for v in c.data.vertices:
            if any(g.group in ids for g in v.groups): v.co.z += 400
    bpy.context.view_layer.objects.active = cp[0]; bpy.ops.object.join(); ob = bpy.context.object; ob.name = '_bake'
    s.render.bake.margin = max(4, size // 512); s.render.bake.margin_type = 'EXTEND'; s.cycles.use_denoising = False

    def run(name, kind, n, wire=None, srgb=False):
        im = bpy.data.images.new('ship_' + name, size, size, alpha=False); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
        for m in ob.data.materials:
            nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; t.image = im; nt.nodes.active = t
            if wire: e = nt.nodes.new('ShaderNodeEmission'); wire(nt, nt.nodes['BSDF'], e); nt.links.new(e.outputs[0], nt.nodes['OUT'].inputs[0])
        s.cycles.samples = n; bpy.ops.object.bake(type=kind, use_clear=True)
        for m in ob.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes['BAKE'])
        im.filepath_raw = os.path.join(out, f'ship_{name}.png'); im.file_format = 'PNG'; im.save(); log(name); return im

    def link(nt, src, dst):
        if src.is_linked: nt.links.new(src.links[0].from_socket, dst)
        else: dst.default_value = tuple(src.default_value) if src.type == 'RGBA' else src.default_value
    def orm_wire(nt, b, e):
        c = nt.nodes.new('ShaderNodeCombineColor'); link(nt, b.inputs['Roughness'], c.inputs[1]); link(nt, b.inputs['Metallic'], c.inputs[2]); nt.links.new(c.outputs[0], e.inputs[0])
    def glow_wire(nt, b, e): e.inputs[0].default_value = tuple(b.inputs['Emission Color'].default_value); e.inputs[1].default_value = b.inputs['Emission Strength'].default_value / EMIT

    s.world.light_settings.distance = 1.6
    ao = run('ao', 'AO', samples); materials.create(ao); run('normal', 'NORMAL', 8)
    run('basecolor', 'EMIT', 4, lambda nt, b, e: link(nt, b.inputs['Base Color'], e.inputs[0]), True)
    materials.create(ao); orm = run('orm', 'EMIT', 4, orm_wire); materials.create(ao); run('emissive', 'EMIT', 1, glow_wire, True)
    a = np.empty(size * size * 4, 'f'); b = np.empty_like(a); ao.pixels.foreach_get(a); orm.pixels.foreach_get(b); b[0::4] = a[0::4]; orm.pixels.foreach_set(b); orm.update(); orm.save(); log('ORM 합성')
    bpy.data.objects.remove(ob)
    for o in mods.values(): o.hide_render = False


def finish(mods, out):
    """구운 텍스처를 쓰는 단일 재질을 입히고 제작용 속성을 지운다"""
    m = bpy.data.materials.new('Ship'); m.use_nodes = True; m.use_backface_culling = True; nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); L = nt.links.new
    def tex(n, srgb=False): t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(out, f'ship_{n}.png'), check_existing=True); t.image.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; return t.outputs[0]
    L(tex('basecolor', True), b.inputs['Base Color']); L(tex('emissive', True), b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = EMIT
    sp = nt.nodes.new('ShaderNodeSeparateColor'); L(tex('orm'), sp.inputs[0]); L(sp.outputs[1], b.inputs['Roughness']); L(sp.outputs[2], b.inputs['Metallic'])
    n = nt.nodes.new('ShaderNodeNormalMap'); L(tex('normal'), n.inputs['Color']); L(n.outputs[0], b.inputs['Normal'])
    g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree'); g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')   # glTF 내보내기가 AO로 인식하는 약속된 그룹
    gn = nt.nodes.new('ShaderNodeGroup'); gn.node_tree = g; L(sp.outputs[0], gn.inputs[0])
    mech_bake.apply_material(mods, m)
    for o in mods.values():
        for k in ('tone', 'dens'): o.data.attributes.remove(o.data.attributes[k])
