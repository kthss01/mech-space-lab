"""저장된 blend를 자세별로 렌더링한다.
blender -b mech.blend -P render.py -- [--mech id] --out 폴더 --shots "Idle:0:q,Walk:.25:side" [--res 760x940] [--samples 32]"""
import bpy, sys, os, argparse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build, rig
a = argparse.ArgumentParser(); a.add_argument('--mech'); a.add_argument('--out', required=True); a.add_argument('--shots', required=True); a.add_argument('--res', default='760x940'); a.add_argument('--samples', type=int, default=32)
a = a.parse_args(sys.argv[sys.argv.index('--') + 1:]); os.makedirs(a.out, exist_ok=True)
ob = bpy.data.objects['MechRig']; build.studio(a.samples)
for i, s in enumerate(a.shots.split(',')):
    clip, t, view = s.split(':')
    rig.show(ob, clip, float(t))
    build.render(a.out, [view], tuple(map(int, a.res.split('x'))))
    os.replace(os.path.join(a.out, view + '.png'), os.path.join(a.out, f'{i:02d}_{clip}_{t}_{view}.png'))
print('RENDERED', flush=True)
