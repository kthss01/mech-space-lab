"""적 기체 제작 전체 과정: 조립 → UV → 베이크 → 대칭 → 리깅 → 애니메이션 → 저장·내보내기.
blender -b --factory-startup -P make.py -- --id raider [--size 2048] [--samples 16] [--skip-bake]
형태와 자세만 볼 때: ... -- --id raider --preview 폴더 --shots "Hover:0:q,Aim:0:side"
굽고 난 뒤 썸네일: ... -- --id raider --skip-bake --preview 폴더 --shots ..."""
import bpy, sys, os, argparse, importlib, types, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, '..', '..', 'mech', 'scripts')]
a = argparse.ArgumentParser(); a.add_argument('--id', required=True); a.add_argument('--size', type=int, default=2048); a.add_argument('--samples', type=int, default=16); a.add_argument('--skip-bake', action='store_true')
a.add_argument('--preview'); a.add_argument('--shots', default='Hover:0:front,Hover:0:q,Hover:0:side,Hover:0:back'); a.add_argument('--res', default='760x940')
a = a.parse_args(sys.argv[sys.argv.index('--') + 1:])
sys.path.insert(0, HERE); parts = importlib.import_module(a.id)
# build.py는 mechdef에서 부품 정의를 가져간다. 적 기체의 정의로 바꿔 넣는다
sys.modules['mechdef'] = types.SimpleNamespace(parts=parts)
import build, bake, erig, hs, materials
ROOT = os.path.normpath(os.path.join(HERE, '..', a.id)); P = lambda *k: os.path.join(ROOT, *k)
baked = not a.preview or a.skip_bake


def glow_material(name, src):
    c, _, r, *_, emi, es = materials.SPEC[src]; m = bpy.data.materials.new('_' + name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Emission Color'].default_value = (*emi, 1); b.inputs['Emission Strength'].default_value = es; return m


def finish_materials(mods):
    """장갑은 구운 텍스처 하나로, 발광부는 glow와 glow_blade로 나눈다"""
    main = bake.final_material(P('textures')); main.name = 'Enemy'; b = main.node_tree.nodes['Principled BSDF']
    for l in list(b.inputs['Emission Color'].links): main.node_tree.links.remove(l)
    b.inputs['Emission Strength'].default_value = 0
    g, bl = glow_material('glow', 'glow'), glow_material('glow_blade', 'blade'); M = hs.M
    for o in mods.values():
        idx = [1 if p.material_index in (M['glow'], M['burner']) else 2 if p.material_index == M['blade'] else 0 for p in o.data.polygons]
        o.data.materials.clear()
        for m in (main, g, bl): o.data.materials.append(m)
        o.data.polygons.foreach_set('material_index', idx)
        for k in ('wear', 'tone'):
            if k in o.data.attributes: o.data.attributes.remove(o.data.attributes[k])
    for n in ('glow', 'glow_blade'):
        old = bpy.data.materials.get(n)
        if old: old.name = '_old_' + n
        bpy.data.materials['_' + n].name = n


T0 = time.time(); mods = build.assemble()
print('TRIS 모듈별', {k: sum(len(p.vertices) - 2 for p in o.data.polygons) * (2 if k in parts.SIDED else 1) for k, o in mods.items()}, round(time.time() - T0, 1), 's', flush=True)
if baked:
    for d in ('blend', 'textures', 'glb'): os.makedirs(P(d), exist_ok=True)
    bake.unwrap(mods)
    if not a.skip_bake:
        # 바인드 자세에서 겹치는 부품은 굽는 동안만 떼어 놓는다. 겹친 채 구우면 닿은 자국이 텍스처에 남는다
        apart = getattr(parts, 'BAKE_APART', {})
        for k, d in apart.items(): mods[k].location = d
        build.studio(a.samples); bake.bake(mods, P('textures'), a.size, a.samples)
        for k in apart: mods[k].location = (0, 0, 0)
        for o in [o for o in bpy.data.objects if o.name.startswith('_')]: bpy.data.objects.remove(o)
    finish_materials(mods)
mods = build.mirror(mods); ob = erig.create(mods, parts); me = bpy.data.objects['Enemy']
if baked and not any(p.material_index == 2 for p in me.data.polygons): me.data.materials.pop(index=2)
print('TRIS', build.tris(), 'BOUNDS', *[tuple(round(f(v.co[i] for v in me.data.vertices), 2) for i in range(3)) for f in (min, max)], flush=True)
erig.animate(ob, parts); print('리깅과 동작까지', round(time.time() - T0, 1), 's')
if a.preview:
    os.makedirs(a.preview, exist_ok=True); build.studio(a.samples)
    for i, s in enumerate(a.shots.split(',')):
        clip, t, view = s.split(':'); erig.show(ob, parts, clip, float(t)); build.render(a.preview, [view], tuple(map(int, a.res.split('x'))))
        os.replace(os.path.join(a.preview, view + '.png'), os.path.join(a.preview, f'{i:02d}_{clip}_{t}_{view}.png'))
    print('RENDERED', round(time.time() - T0, 1), 's', flush=True)
else:
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=P('blend', f'{a.id}.blend'), relative_remap=True, compress=True)
    bpy.ops.export_scene.gltf(filepath=P('glb', 'raw.glb'), export_format='GLB', export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_def_bones=False,
                              export_optimize_animation_size=True, export_yup=True, export_image_format='AUTO', export_apply=False, export_tangents=False)
    print('EXPORTED', flush=True)
