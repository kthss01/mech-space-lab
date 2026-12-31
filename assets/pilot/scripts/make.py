"""조종사 제작 과정: 조립 → UV → 베이크 → 대칭 → 축소 → 리깅 → 애니메이션 → 저장/내보내기.
blender -b --factory-startup -P make.py -- [--size 2048] [--samples 32] [--skip-bake] [--preview 폴더] [--render 폴더]
--preview: 베이크하지 않고 형태와 자세만 빠르게 렌더링한다. --render: 완성한 모델을 렌더링한다."""
import bpy, sys, os, argparse
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, os.path.join(ROOT, '..', 'mech', 'scripts')]
import hs, materials, build, bake
import pilot_parts as parts, pilot_rig as rig

materials.SPEC.update(parts.MATERIALS)
SHOTS = 'Idle:0:q,Idle:0:back,Walk:.05:side,Run:.1:side,Sit:0:q,Hang:0:q'
VIEWS = {'front': ((0, -4.7, 1.1), (0, 0, .92), 62), 'q': ((-2.5, -3.9, 1.35), (0, 0, .92), 62), 'back': ((2.5, 3.9, 1.6), (0, 0, .95), 62), 'side': ((4.7, 0, 1.1), (0, 0, .92), 62), 'bust': ((-.95, -1.9, 1.75), (0, 0, 1.45), 60)}


def assemble():
    bpy.ops.wm.read_factory_settings(use_empty=True); hs.PARTS.clear(); materials.create()
    for f in parts.ALL: f()
    groups = {}
    for ob, module, bone in hs.PARTS:
        side = '_L' if module in parts.SIDED else ''
        if callable(bone):   # 천: 정점마다 가중치를 계산한다. 몸통 뼈에는 좌우가 없다
            for v in ob.data.vertices:
                for n, w in bone(v.co).items():
                    n = n if n in ('hips', 'spine', 'chest', 'neck', 'head') else n + side
                    (ob.vertex_groups.get(n) or ob.vertex_groups.new(name=n)).add([v.index], w, 'REPLACE')
        else: ob.vertex_groups.new(name=bone + side).add(range(len(ob.data.vertices)), 1, 'REPLACE')
        groups.setdefault(module, []).append(ob)
    out = {}
    for module, obs in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs: o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); o = bpy.context.object
        m = o.modifiers.new('WN', 'WEIGHTED_NORMAL'); m.keep_sharp = True; m.weight = 80; bpy.ops.object.modifier_apply(modifier='WN')
        o.name = o.data.name = 'pilot_' + module + ('_L' if module in parts.SIDED else ''); out[module] = o
    return out


def mirror(mods):
    for k in [k for k in mods if k in parts.SIDED]:
        o = mods[k]; r = o.copy(); r.data = o.data.copy(); r.name = r.data.name = f'pilot_{k}_R'; bpy.context.scene.collection.objects.link(r)
        r.data.transform(Matrix.Scale(-1, 4, (1, 0, 0))); r.data.flip_normals()
        for g in r.vertex_groups:
            if g.name.endswith('_L'): g.name = g.name[:-2] + '_R'
        mods[k + '_R'] = r
    return mods


def studio(samples):
    """메카용 조명을 조종사 크기로 줄여 쓴다"""
    build.studio(samples)
    for o in bpy.data.objects:
        if o.type == 'LIGHT': o.location *= .24; o.data.size *= .24; o.data.energy *= .06
        if o.type == 'LIGHT': o.rotation_euler = (Vector((0, 0, 1)) - o.location).to_track_quat('-Z', 'Y').to_euler()
    build.VIEWS.update(VIEWS)


def shots(ob, out, samples, spec=SHOTS, res=(560, 760)):
    os.makedirs(out, exist_ok=True); studio(samples)
    for i, s in enumerate(spec.split(',')):
        clip, t, view = s.split(':'); rig.base.show(ob, clip, float(t)); build.render(out, [view], res); os.replace(os.path.join(out, view + '.png'), os.path.join(out, f'{i:02d}_{clip}_{view}.png'))


if __name__ == '__main__':
    a = argparse.ArgumentParser(); a.add_argument('--size', type=int, default=2048); a.add_argument('--samples', type=int, default=32); a.add_argument('--skip-bake', action='store_true'); a.add_argument('--preview'); a.add_argument('--render'); a.add_argument('--shots', default=SHOTS)
    a = a.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []); P = lambda *k: os.path.join(ROOT, *k)
    for d in ('blend', 'textures', 'glb'): os.makedirs(P(d), exist_ok=True)
    mods = assemble(); bake.log('조립')
    if not a.preview:
        bake.unwrap(mods)
        if not a.skip_bake:
            build.studio(a.samples); bake.bake(mods, P('textures'), a.size, a.samples)
            for o in [o for o in bpy.data.objects if o.name.startswith('_')]: bpy.data.objects.remove(o)
        m = bake.final_material(P('textures')); m.name = 'Pilot'; bake.apply_material(mods, m)
    mods = mirror(mods)
    for o in mods.values(): o.data.transform(Matrix.Scale(1 / parts.SCALE, 4))
    ob = rig.create_rig(mods); rig.animate(ob); bake.log('리깅과 애니메이션', 'TRIS', build.tris())
    if a.preview: shots(ob, a.preview, 24, a.shots); bake.log('미리보기'); sys.exit()
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=P('blend', 'pilot.blend'), relative_remap=True, compress=True)
    bpy.ops.export_scene.gltf(filepath=P('glb', 'pilot_raw.glb'), export_format='GLB', export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_def_bones=True,
                              export_optimize_animation_size=True, export_yup=True, export_image_format='AUTO', export_apply=False, export_tangents=False)
    bake.log('완료')
    if a.render: shots(ob, a.render, 64, a.shots, (760, 940)); bake.log('렌더링')
