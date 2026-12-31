"""비행선 제작 전체 과정: 조립 → UV → 베이크 → 대칭·계층 → 클립 → 저장/내보내기.
blender -b --factory-startup -P assets/ship/scripts/ship_make.py -- [--size 4096] [--samples 32] [--skip-bake]
--skip-bake: 클립과 소켓만 바꿀 때 기존 텍스처를 다시 쓴다(형태를 바꾸면 UV가 달라지므로 쓰지 않는다)."""
import bpy, sys, os, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path[:0] = [HERE, os.path.join(HERE, '..', '..', 'mech', 'scripts')]
import ship_build as build, ship_bake as bake, ship_rig as rig

a = argparse.ArgumentParser(); a.add_argument('--size', type=int, default=4096); a.add_argument('--samples', type=int, default=32); a.add_argument('--skip-bake', action='store_true')
a = a.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []); P = lambda *k: os.path.join(ROOT, *k)
for d in ('blend', 'textures', 'glb'): os.makedirs(P(d), exist_ok=True)
mods = build.assemble(); bake.log('조립'); solid = {k: o for k, o in mods.items() if k != 'glass'}
bake.unwrap(solid)
if not a.skip_bake:
    build.studio(a.samples); bake.bake(solid, P('textures'), a.size, a.samples)
    for o in [o for o in bpy.data.objects if o.name.startswith('_')]: bpy.data.objects.remove(o)
bake.finish(solid, P('textures'))
for k in ('tone', 'dens'): mods['glass'].data.attributes.remove(mods['glass'].data.attributes[k])
rig.create(build.place(mods)); rig.animate(); bake.log('계층과 클립', 'TRIS', build.tris())
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=P('blend', 'ship.blend'), relative_remap=True, compress=True)
bpy.ops.export_scene.gltf(filepath=P('glb', 'ship_raw.glb'), export_format='GLB', export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=True, export_yup=True, export_image_format='AUTO', export_apply=False, export_tangents=False)
bake.log('완료')
