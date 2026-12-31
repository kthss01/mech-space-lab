"""저장된 ship.blend를 구운 텍스처로 렌더링한다.
blender -b assets/ship/blend/ship.blend -P assets/ship/scripts/ship_render.py -- --out 폴더 --views q,back [--hatch 0] [--gear 1] [--res 1400x900] [--samples 48]"""
import bpy, sys, os, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, '..', '..', 'mech', 'scripts')]
import ship_build as build, ship_rig as rig
a = argparse.ArgumentParser(); a.add_argument('--out', required=True); a.add_argument('--views', default='q,back'); a.add_argument('--hatch', type=float, default=0); a.add_argument('--gear', type=float, default=1); a.add_argument('--res', default='1400x900'); a.add_argument('--samples', type=int, default=48)
a = a.parse_args(sys.argv[sys.argv.index('--') + 1:]); os.makedirs(a.out, exist_ok=True)
rig.pose(a.hatch, a.gear); build.studio(a.samples); build.render(a.out, a.views.split(','), tuple(map(int, a.res.split('x')))); print('RENDERED', flush=True)
