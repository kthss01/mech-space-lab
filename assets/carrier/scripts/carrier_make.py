"""전함 제작 전체 과정: 조립 → 조명 UV → 음영·반사광 베이크 → 배치 → 저장/내보내기.
blender -b --factory-startup -P assets/carrier/scripts/carrier_make.py -- [--size 2048] [--samples 96]

표면 무늬는 반복 타일이고, 큰 부품은 두 번째 UV(Light)로 선체 전체의 음영(AO)과 발광 부품이 비추는 빛을 따로 입힌다.
게임에 조명을 더하지 않고도 창문, 유도등, 분사구 주변이 밝아 보인다."""
import bpy, sys, os, argparse, math, time, json, struct
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path[:0] = [HERE]
import carrier_build as build, carrier_parts as parts, carrier_tex

a = argparse.ArgumentParser(); a.add_argument('--size', type=int, default=2048); a.add_argument('--samples', type=int, default=96)
a = a.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
P = lambda *k: os.path.join(ROOT, *k); T0 = time.time(); log = lambda *k: print('[carrier]', round(time.time() - T0, 1), *k, flush=True)
GAIN = 3.   # 반사광 텍스처 1.0이 뜻하는 발광 세기
for d in ('blend', 'textures', 'glb'): os.makedirs(P(d), exist_ok=True)
mods = build.assemble(); build.studio(a.samples); s = bpy.context.scene; s.cycles.use_denoising = False; log('조립')
H = mods['H']


def only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o


# ---------- 조명 UV. 오른쪽 위 구석은 음영이 없는 잔부품이 쓰도록 비워 둔다 ----------
only(H); H.data.uv_layers.active = H.data.uv_layers['Light']
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=.0009, margin_method='FRACTION', area_weight=.3, correct_aspect=True, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
lay = H.data.uv_layers['Light'].data; uv = np.empty(len(lay) * 2, 'f'); lay.foreach_get('uv', uv); uv = uv / max(1, uv.max()) * .992; lay.foreach_set('uv', uv)
for k, o in mods.items():
    if k != 'H': o.data.uv_layers['Light'].data.foreach_set('uv', np.full(len(o.data.loops) * 2, .998, 'f'))
log('조명 UV')

# ---------- 베이크 ----------
# 회전하는 포탑은 제자리에 둔 복사본으로 그림자만 드리운다
ghost = []
for src, spots in (('TM', [(p, f) for _, p, f in parts.TURRETS]), ('TA', [(p, n[2] < 0) for p, n, _ in parts.AA])):
    for p, f in spots:
        g = bpy.data.objects.new('_g', mods[src].data); s.collection.objects.link(g); g.location = p; g.rotation_euler = (0, math.pi if f else 0, 0); ghost.append(g)
for k, z in (('TM', 900), ('TA', 1000), ('RD', 1100)): mods[k].location = (0, 0, z)
bk = s.render.bake; bk.margin = 6; bk.margin_type = 'EXTEND'; n = a.size


def bake(name, kind, samples, **k):
    im = bpy.data.images.new('carrier_' + name, n, n, alpha=False, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in build.MATS: t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; t.image = im; m.node_tree.nodes.active = t
    only(H); s.cycles.samples = samples; bpy.ops.object.bake(type=kind, use_clear=True, uv_layer='Light', **k)
    for m in build.MATS: m.node_tree.nodes.remove(m.node_tree.nodes['BAKE'])
    px = np.empty(n * n * 4, 'f'); im.pixels.foreach_get(px); bpy.data.images.remove(im); log('베이크', name); return px.reshape(n, n, 4)[..., :3]


def write(name, px, srgb=False):
    if srgb: px = np.where(px <= .0031308, px * 12.92, 1.055 * np.clip(px, 0, None) ** (1 / 2.4) - .055)
    carrier_tex.save(P('textures', f'carrier_{name}.png'), px)


smooth = lambda q: (q * 2 + np.roll(q, 1, 0) + np.roll(q, -1, 0) + np.roll(q, 1, 1) + np.roll(q, -1, 1)) / 6
s.world.light_settings.distance = 16
ao = smooth(bake('ao', 'AO', a.samples)); ao[-8:, -8:] = 1; write('ao', ao ** .9)
# 태양을 끄고 발광 부품과 투광등만 남긴다
for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
next(q for q in s.world.node_tree.nodes if q.type == 'BACKGROUND').inputs[1].default_value = 0
build.MATS[2].node_tree.nodes['EMIT'].inputs[1].default_value = 13


def spot(at, to, power, angle, col=(1, .93, .82)):
    l = bpy.data.lights.new('_s', 'SPOT'); l.energy = power * .6; l.color = col; l.spot_size = math.radians(angle); l.spot_blend = .9; l.shadow_soft_size = .6
    o = bpy.data.objects.new('_s', l); s.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()


for q in (1, -1):
    for y in (-27, -12): spot((q * 46, y, 13), (q * 35, y, -1), 26000, 70)      # 함명
    for y in (-45, 6): spot((q * 44, y, 10), (q * 35, y, -2), 16000, 80)        # 격납고 문
    spot((q * 42, -138, 8), (q * 26, -120, -1), 24000, 60)                      # 뺨의 선체 번호
    spot((q * 20, -28, 31), (q * 6, 4, 44), 42000, 55); spot((q * 15, 66, 40), (q * 5, 46, 44), 16000, 60)       # 탑
    spot((q * 12, -78, 32), (q * 2, -46, 22), 14000, 70); spot((q * 20, -146, 30), (q * 11, -130, 24), 16000, 60)   # 발사대, 뿔
light = smooth(np.minimum(bake('light', 'DIFFUSE', a.samples * 3, pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}), 6)); light[-8:, -8:] = 0
print('반사광 평균/99%', light.mean(), np.percentile(light, 99)); write('light', np.clip(light / GAIN, 0, 1), True)
build.MATS[2].node_tree.nodes['EMIT'].inputs[1].default_value = 4

# 잔부품은 정점 색에 음영을 곱한다
for g in ghost: bpy.data.objects.remove(g)
for k in ('S', 'TM', 'TA', 'RD'):
    o = mods[k]; me = o.data; only(o); q = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = q; s.cycles.samples = 48; s.world.light_settings.distance = 8 if k == 'S' else 5
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', use_clear=True)

    def get(c): v = np.empty(len(me.loops) * 4, 'f'); me.color_attributes[c].data.foreach_get('color', v); return v.reshape(-1, 4)
    c, w = get('Color'), get('AO'); mi = np.empty(len(me.polygons), 'i'); cnt = mi.copy(); me.polygons.foreach_get('material_index', mi); me.polygons.foreach_get('loop_total', cnt)
    c[:, :3] *= np.where(np.repeat(mi, cnt) == 2, 1, .3 + .7 * w[:, 0])[:, None]; me.color_attributes['Color'].data.foreach_set('color', c.ravel())
    me.color_attributes.remove(me.color_attributes['AO']); me.color_attributes.active_color = me.color_attributes['Color']; o.location = (0, 0, 0)
log('잔부품 음영')
for o in [o for o in bpy.data.objects if o.name.startswith('_')]: bpy.data.objects.remove(o)

# ---------- 배치와 저장 ----------
for o in mods.values(): o.data.uv_layers.active_index = 0; o.data.uv_layers[0].active_render = True
build.place(mods); mods['H'].name = mods['H'].data.name = 'Hull'; mods['S'].name = mods['S'].data.name = 'Fittings'
bpy.ops.outliner.orphans_purge(do_recursive=True); log('TRIS', build.tris())
bpy.ops.wm.save_as_mainfile(filepath=P('blend', 'carrier.blend'), relative_remap=True, compress=True)
raw = P('glb', 'carrier_raw.glb')
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', export_yup=True, export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_image_format='AUTO', export_apply=False, export_tangents=False)


# ---------- GLB 후처리 ----------
# 음영과 반사광은 두 번째 UV를 쓰는 텍스처로 직접 넣는다. 내보내기 도구에 맡기면 UV가 다른 음영을 금속·거칠기 텍스처와 합쳐 버린다.
# 발광 재질은 조명을 받지 않는 재질(KHR_materials_unlit)로 바꾼다. 색은 정점 색이 정한다
d = open(raw, 'rb').read(); k = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + k]); data = bytearray(d[28 + k:]); idx = {}
for name in ('ao', 'light'):
    png = open(P('textures', f'carrier_{name}.png'), 'rb').read(); data += b'\0' * (-len(data) % 4); j['bufferViews'].append(dict(buffer=0, byteOffset=len(data), byteLength=len(png))); data += png
    j['images'].append(dict(name='carrier_' + name, mimeType='image/png', bufferView=len(j['bufferViews']) - 1)); j['textures'].append(dict(source=len(j['images']) - 1, sampler=0)); idx[name] = len(j['textures']) - 1
for m in j['materials']:
    if m['name'] == 'Glow': m.clear(); m.update(name='Glow', pbrMetallicRoughness=dict(baseColorFactor=[1, 1, 1, 1], metallicFactor=0, roughnessFactor=1), extensions=dict(KHR_materials_unlit={}))
    else: m.update(occlusionTexture=dict(index=idx['ao'], texCoord=1), emissiveTexture=dict(index=idx['light'], texCoord=1), emissiveFactor=[1, 1, 1]); m.setdefault('extensions', {})['KHR_materials_emissive_strength'] = dict(emissiveStrength=GAIN)
j['extensionsUsed'] = sorted({*j.get('extensionsUsed', []), 'KHR_materials_unlit', 'KHR_materials_emissive_strength'}); data += b'\0' * (-len(data) % 4); j['buffers'][0]['byteLength'] = len(data)
b = json.dumps(j, ensure_ascii=False).encode(); b += b' ' * (-len(b) % 4)
with open(raw, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(b) + len(data)) + struct.pack('<I4s', len(b), b'JSON') + b + struct.pack('<I4s', len(data), b'BIN\0') + data)
log('완료', round(os.path.getsize(raw) / 1e6, 1), 'MB', [(m['name'], len(m['primitives'])) for m in j['meshes']])
