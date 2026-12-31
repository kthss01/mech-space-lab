"""전체 제작 과정: 조립 → UV → 베이크 → 대칭 → 리깅 → 애니메이션 → 저장/내보내기.
blender -b --factory-startup -P make.py -- [--mech id] [--size 4096] [--samples 16] [--skip-bake] [--no-export]
--skip-bake: 리깅과 애니메이션만 바꿀 때 기존 텍스처를 다시 쓴다(형태를 바꾸면 UV가 달라지므로 쓰지 않는다)."""
import bpy, sys, os, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import mechdef, build, bake, rig, glb

a = argparse.ArgumentParser(); a.add_argument('--mech'); a.add_argument('--root', default=mechdef.ROOT); a.add_argument('--size', type=int, default=4096); a.add_argument('--samples', type=int, default=16)
a.add_argument('--skip-bake', action='store_true'); a.add_argument('--no-export', action='store_true')
a = a.parse_args(sys.argv[sys.argv.index('--') + 1:]); P = lambda *k: os.path.join(a.root, *k)
for d in ('blend', 'fbx', 'textures', 'glb'): os.makedirs(P(d), exist_ok=True)
mods = build.assemble(); bake.log('조립')
bake.unwrap(mods)
if not a.skip_bake:
    build.studio(a.samples); bake.bake(mods, P('textures'), a.size, a.samples)
    for o in [o for o in bpy.data.objects if o.name.startswith('_')]: bpy.data.objects.remove(o)
bake.apply_material(mods, bake.final_material(P('textures')))
mods = build.mirror(mods); ob = rig.create_rig(mods); rig.animate(ob); bake.log('리깅과 애니메이션', 'TRIS', build.tris())
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=P('blend', 'mech.blend'), relative_remap=True, compress=True)
if not a.no_export:
    bpy.ops.export_scene.gltf(filepath=P('glb', 'mech_raw.glb'), export_format='GLB', export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_def_bones=True,
                              export_optimize_animation_size=True, export_yup=True, export_image_format='AUTO', export_apply=False, export_tangents=False)
    glb.split_hatch(P('glb', 'mech_raw.glb'), rig.hatch_bones())
    bpy.ops.export_scene.fbx(filepath=P('fbx', 'mech.fbx'), bake_anim_use_nla_strips=True, bake_anim_use_all_actions=False, add_leaf_bones=False, use_armature_deform_only=True, path_mode='RELATIVE', mesh_smooth_type='FACE')
bake.log('완료')
