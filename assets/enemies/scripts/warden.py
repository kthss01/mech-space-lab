"""투구게 RT-9 (warden): 대장기. 투구 같은 등딱지 아래 커다란 외눈, 등 뒤로 펼친 가시 관, 어깨에서 늘어진 망토 장갑 네 장, 양어깨와 가슴과 왼팔의 포구, 오른팔의 대검, 다리 대신 긴 꼬리검."""
from ekit import *
from erig import Pose, E, wave, curve, mix, smooth

SH, EL, WR = (2.2, 0, 8.2), (3.05, .5, 6.1), (2.9, -.7, 4.1)
B, C = (-WR[0], WR[1], WR[2]), WR                                   # 오른손목의 칼, 왼손목의 포
bl = lambda x, y, z: (B[0] + x, B[1] + y, B[2] + z); cn = lambda x, y, z: (C[0] + x, C[1] + y, C[2] + z)
CAN = (1.42, .5, 10.1)
CS, CB = ((3.05, .75, 8.75), (3.7, 1.75, 3.0)), ((1.05, 1.65, 8.9), (1.45, 2.75, 1.9))      # 옆 망토와 뒤 망토의 위·아래
T1, T2, T3 = (0, .25, 4.9), (0, .5, 3.1), (0, .2, .05)
BONES = [('root', None, (0, 0, 0), (0, 0, .5)), ('body', 'root', (0, 0, 7.2), (0, 0, 7.8)), ('waist', 'body', (0, .1, 6.7), (0, .2, 5.6)), ('tail', 'waist', T1, T2), ('tail2', 'tail', T2, T3),
         ('head', 'body', (0, -.9, 8.35), (0, -1.6, 8.3)), ('blade', 'fore_R', B, bl(0, -1, 0)), ('armgun', 'fore_L', C, cn(0, -1, 0))]
BONES_S = [('pauldron', 'body', (2.1, 0, 8.6), (2.8, 0, 8.6)), ('upper', 'body', SH, EL), ('fore', 'upper', EL, WR), ('cannon', 'body', CAN, (1.42, -.6, 10.1)), ('cape_s', 'body', *CS), ('cape_b', 'body', *CB)]
FX = [('Thruster_Back_*', 'body', (.62, 2.28, 6.72), (.05, .7, -1)), ('Thruster_Waist_*', 'waist', (1.02, .5, 4.5), (.25, .2, -1)), ('Thruster_Cape_*', 'cape_s', (3.28, 1.02, 4.6), (.1, .2, -1)),
      ('Muzzle_Shoulder_*', 'cannon', (1.42, -3.3, 10.1), (0, -1, 0)), ('Muzzle_Chest', 'body', (0, -1.72, 7.1), (0, -1, 0)), ('Muzzle_Arm', 'armgun', cn(0, -2.35, 0), (0, -1, 0)),
      ('Blade_Root', 'blade', bl(0, -.95, -.02), (0, -1, 0)), ('Blade_Tip', 'blade', bl(0, -7.0, .16), (0, -1, 0))]
SIDED = {'arm', 'cannon', 'cape'}
BAKE_APART = {'cape': (0, 12, 0)}   # 망토가 팔꿈치와 팔 지느러미에 닿아 있다
PALETTE = RED
VIEW_SCALE = 1.5
VIEWS = {'fly': ((-16, -20, 11), (0, .6, 7), 50), 'q': ((-15.5, -22.5, 6.8), (0, 0, 6.2), 52), 'front': ((0, -28.5, 6.9), (0, 0, 6.2), 52), 'back': ((14, 24, 9.6), (0, 0, 6.2), 52)}


def body():
    m, b = 'torso', 'body'
    pa(loft([ysec(-1.3, .8, 7.0, 8.5, .25, .3), ysec(-.7, 1.42, 6.5, 9.0, .36, .42), ysec(.5, 1.55, 6.45, 9.3, .38, .42), ysec(1.35, 1.1, 6.8, 9.2, .32, .35)]), m, b, 'gray', .04,
       lambda q: (inset(q, side(.7, .2), .1, -.045, 'dark', 'frame'), groove(q, (0, 0, 0), (0, 1, .25), .045, .045)))
    # 투구 같은 등딱지. 앞 챙이 눈 위로 깊게 내려온다
    shell = pa(loft([arch(-2.05, .9, 8.72, 8.98, 10), arch(-1.8, 1.4, 8.6, 9.3, 10, keel=.05), arch(-1.0, 1.95, 8.5, 9.86, 10, keel=.08), arch(-.1, 2.12, 8.5, 10.16, 10, keel=.1), arch(.25, 2.02, 8.55, 10.14, 10, keel=.06)]), m, b, 'white', .035,
               lambda q: (inset(q, lambda f: f.normal.z > .2 and f.calc_area() > .3, .085, -.03, 'white', 'dark'), groove(q, (0, -1.35, 0), (0, 1, .5), .04, .04)))
    pa(loft([arch(.1, 2.1, 8.45, 10.2, 10), arch(.25, 2.2, 8.4, 10.34, 10, keel=.08), arch(.95, 2.0, 8.3, 10.2, 10, keel=.08), arch(1.25, 1.75, 8.35, 9.95, 10)]), m, b, 'gray', .032, lambda q: inset(q, lambda f: f.normal.z > .2 and f.calc_area() > .22, .08, -.026, 'accent', 'dark'))
    pa(loft([arch(1.15, 1.72, 8.2, 9.95, 8), arch(1.3, 1.8, 8.15, 10.0, 8, keel=.06), arch(1.9, 1.3, 8.0, 9.5, 8, keel=.06), arch(2.25, .7, 8.1, 8.8, 8)]), m, b, 'white', .03, lambda q: inset(q, lambda f: f.normal.z > .1 and f.calc_area() > .2, .08, -.026, 'white', 'dark'))
    for s in (1, -1): slits(m, b, shell, (s * 1.62, -.62, 9.45), (s * .8, -.2, .6), .075, .5, 4, .22, .5, up=(-s * .5, 0, .8))
    # 가슴: 좌우로 벌어진 갑판과 가운데 세 갈래 포구
    for s in (1, -1):
        pa(plate([(-1.5, 8.2), (-.5, 8.35), (.5, 8.0), (.3, 7.0), (-.5, 6.4), (-1.2, 7.1)], 'X', s * 1.38, s * 1.58, .07, .84), m, b, 'white', .024, lambda q: inset(q, side(.85, .2), .1, -.03, 'gray', 'dark'))
        pa(plate([(s * .5, 7.95), (s * 1.15, 8.05), (s * 1.3, 7.35), (s * .9, 6.5), (s * .48, 6.65)], 'Y', -1.12, -1.5, .08, .8), m, b, 'white', .024, lambda q: (inset(q, facing((0, -1, 0), .8, .06), .08, -.028, 'accent', 'dark'), groove(q, (0, 0, 7.3), (s * .4, 0, 1), .035, .035)))
        pa(loft([xsec(s * 1.2, -.85, .95, 7.2, 8.75, .25), xsec(s * 1.75, -.72, .8, 7.55, 8.72, .22), xsec(s * 2.1, -.45, .5, 7.8, 8.6, .16)]), m, b, 'gray', .028, lambda q: (inset(q, facing((0, -1, 0), .7, .1), .08, -.03, 'accent', 'dark'), groove(q, (s * 1.7, 0, 0), (1, 0, .2), .035, .035))); cyl(m, b, (s * 2.0, 0, 8.2), (s * 2.32, 0, 8.2), .32, rings=1)
        # 등의 주 분사구
        pa(loft([sec(8.3, .3, 1.4, 2.0, .08, .1, s * .58), sec(7.8, .45, 1.2, 2.35, .12, .16, s * .6), sec(7.0, .42, 1.25, 2.35, .12, .16, s * .62)]), m, b, 'gray', .024, lambda q: inset(q, facing((0, 1, 0), .8, .08), .08, -.03, 'dark', 'frame'))
        jet(m, b, (s * .62, 1.9, 7.0), (s * .05, .7, -1), .38, .6)
    pa(loft([ysec(-1.0, .44, 6.55, 7.7, .14, .14), ysec(-1.55, .4, 6.62, 7.6, .13, .13)]), m, b, 'dark', .02)
    for x, z in ((0, 7.34), (-.19, 6.96), (.19, 6.96)):
        bm, rows = lathe([(.17, -.1), (.17, .16), (.13, .18), (.11, .15), (.1, .09), (0, .09)], 12, (x, -1.52, z), (0, -1, 0))
        for i, q in enumerate(rows):
            for f in q: f.material_index = M['glow' if i == 4 else 'steel' if i == 2 else 'frame']
        add(bm, m, b, 'frame', 0, keep=True)
    # 가시 관: 등 뒤에서 부채처럼 퍼지는 다섯 갈래
    for a, L, w, mat in ((0, 3.75, .46, 'accent'), (25, 3.85, .42, 'white'), (-25, 3.85, .42, 'white'), (49, 3.9, .4, 'gray'), (-49, 3.9, .4, 'gray'), (72, 3.5, .34, 'white'), (-72, 3.5, .34, 'white')):
        st = len(PARTS); o = pa(plate([(-w * .5, .6), (w * .5, .6), (w, L * .5), (w * .55, L * .78), (0, L), (-w * .55, L * .78), (-w, L * .5)], 'Y', -.08, .08, .04, .9), m, b, mat, .014, lambda q: inset(q, lambda f: abs(f.normal.y) > .9 and f.calc_area() > .3, .1, -.025, 'dark', 'frame'))
        decal(m, b, o, (0, -.07, L * .64), (0, -1, 0), strip([(0, -.6), (0, .55)], .075, .4), 'glow', lift=.032); place(st, T(0, 1.55, 8.45) @ rot(-9, a, 0))
    for y, z, h in ((-1.45, 9.55, .28), (-.75, 9.98, .36), (.62, 10.3, .42)): pa(sweep([(0, y - .28, z - .06), (0, y + .05, z + h * .55), (0, y + .5, z + h)], [(.09, .2), (.07, .13), (.01, .015)], (1, 0, 0), 6), m, b, 'dark', .01)
    joint(m, b, (0, .1, 6.6), .46, .5)


def head():
    """등딱지 그늘 속의 외눈. 좌우에 작은 감지기 두 쌍"""
    m, b = 'head', 'head'
    pa(loft([ysec(-.8, .72, 7.95, 8.75, .18, .18), ysec(-1.55, .66, 7.98, 8.74, .18, .18), ysec(-1.85, .5, 8.05, 8.68, .14, .14)]), m, b, 'dark', .02)
    eye(m, b, (0, -1.84, 8.4), (0, -1, 0), .235)
    for s in (1, -1):
        for x, z, w in ((.47, 8.44, .13), (.62, 8.47, .08)): pa(box((s * x, -1.72 + abs(x - .4) * .5, z), (w, .08, .07), R(0, 0, s * 30)), m, b, 'glow', 0)
        # 아래로 뻗은 턱 집게
        pa(sweep([(s * .52, -1.5, 8.1), (s * .6, -1.95, 7.9), (s * .42, -2.25, 7.66), (s * .16, -2.3, 7.5)], [(.13, .13), (.13, .12), (.08, .08), (.01, .01)], (0, 0, 1), 6), m, b, 'white', .01)
    pa(loft([ysec(-.9, .5, 7.7, 8.02, .06, .12), ysec(-1.7, .42, 7.78, 8.04, .06, .1), ysec(-2.0, .2, 7.9, 8.03, .04, .05)]), m, b, 'gray', .016)


def waist():
    """책장처럼 겹친 아가미 판이 층층이 좁아지고, 그 아래로 꼬리검이 뻗는다"""
    m, b = 'waist', 'waist'
    for i in range(5):
        z = 6.42 - i * .32; w = .95 - .07 * i; d = .8 - .05 * i
        pa(loft([sec(z - .24, w * .82, -d * .8, d * .9, .2, .2), sec(z - .1, w, -d, d * 1.08, .26, .26), sec(z + .14, w * .88, -d * .86, d * .95, .22, .22)]), m, b, 'white' if i % 2 else 'gray', .022)
    pa(loft([sec(4.45, .34, -.3, .6, .1, .12), sec(4.75, .7, -.56, .85, .2, .2), sec(5.0, .62, -.5, .78, .18, .18)]), m, b, 'gray', .026, lambda q: groove(q, (0, 0, 4.82), (0, 0, 1), .035, .035))
    pa(plate([(-.3, 5.15), (.3, 5.15), (.42, 4.6), (0, 3.2), (-.42, 4.6)], 'Y', -.58, -.78, .06, .82), m, b, 'accent', .02, lambda q: inset(q, facing((0, -1, 0), .8, .05), .09, -.026, 'accent', 'dark'))
    for s in (1, -1):
        st = len(PARTS)
        pa(loft([sec(.45, .14, -.18, .18, .05, .05), sec(.1, .32, -.36, .36, .11, .11), sec(-.5, .32, -.36, .36, .11, .11), sec(-.72, .26, -.3, .3, .09, .09)]), m, b, 'white', .02, lambda q: (inset(q, side(.85, .1), .06, -.022, 'gray', 'dark'), groove(q, (0, 0, -.15), (0, .3, 1), .028, .028)))
        jet(m, b, (0, 0, -.7), (0, 0, -1), .28, .46); place(st, frame((s * .82, .35, 5.3), (s * 1.02, .5, 4.5)))
    d = V(*T2) - V(*T1); tilt = math.degrees(math.atan2(d.y, -d.z))
    for i in range(4):
        r = .36 - .045 * i; p = V(*T1) + d * ((i + .5) / 4)
        pa(loft([sec(-.26, r * .7, -r * .8, r * .8, .09, .09), sec(-.1, r, -r * 1.1, r * 1.1, .12, .12), sec(.24, r * .85, -r * .9, r * .9, .1, .1)]), m, 'tail', 'gray' if i % 2 else 'white', .016, xf=T(*p) @ rot(tilt))
    st = len(PARTS); L = (V(*T3) - V(*T2)).length
    pa(sweep([(0, 0, .15), (0, 0, -.35), (0, 0, -1.4), (0, 0, -L)], [(.16, .2), (.2, .32), (.12, .2), (.008, .012)], (1, 0, 0), 8, .75), m, 'tail2', 'dark', .012, lambda q: groove(q, (0, 0, -.7), (0, .3, 1), .035, .03, 'glow'))
    for s in (1, -1): pa(plate([(s * .1, .1), (s * .52, -.05), (s * .72, -.7), (s * .3, -1.5), (s * .1, -1.1)], 'Y', -.05, .05, .025, .9), m, 'tail2', 'white', .01, lambda q: inset(q, lambda f: abs(f.normal.y) > .9 and f.calc_area() > .1, .07, -.018, 'accent', 'dark'))
    place(st, frame(T2, T3))


def arm():
    m = 'arm'; orb(m, 'upper', SH, .44); st = len(PARTS); L = (V(*EL) - V(*SH)).length
    cyl(m, 'upper', (0, 0, -.3), (0, 0, -L), .22, rings=2)
    pa(loft([sec(-.55, .28, -.32, .32, .1, .1), sec(-.8, .38, -.44, .45, .14, .14), sec(-1.55, .33, -.38, .39, .12, .12), sec(-1.85, .24, -.28, .28, .08, .08)]), m, 'upper', 'gray', .024, lambda q: (inset(q, side(.8, .1), .08, -.028, 'white', 'dark'), groove(q, (0, 0, -1.2), (.3, 0, 1), .032, .034)))
    place(st, frame(SH, EL)); joint(m, 'fore', EL, .32, .34); st = len(PARTS); L = (V(*WR) - V(*EL)).length
    pa(loft([sec(-.1, .2, -.22, .22, .06, .06), sec(-L + .1, .18, -.2, .2, .06, .06)]), m, 'fore', 'frame', .012)
    pa(loft([sec(-.3, .3, -.36, .4, .1, .1), sec(-.75, .46, -.52, .6, .17, .17), sec(-1.6, .4, -.44, .48, .14, .14), sec(-2.05, .28, -.32, .32, .09, .09)]), m, 'fore', 'white', .03, lambda q: (inset(q, side(.8, .12), .09, -.032, 'gray', 'dark'), groove(q, (0, 0, -1.15), (0, .4, 1), .034, .036)))
    pa(plate([(.2, .5), (.7, 1.3), (.84, 1.2), (.9, -.5), (.5, -1.7), (.2, -1.3)], 'X', -.07, .07, .035, .9), m, 'fore', 'accent', .014, xf=T(.1, .2, 0), post=lambda q: inset(q, side(.9, .2), .1, -.02, 'accent', 'dark'))
    place(st, frame(EL, WR))
    # 거대한 어깨: 마디 네 장이 겹쳐 흘러내린다
    c = (1.82, 8.3)
    for r, a0, a1, y0, y1, mat in ((1.35, -52, 2, -.95, 1.2, 'gray'), (1.52, -26, 32, -1.12, 1.4, 'white'), (1.68, 2, 64, -1.24, 1.55, 'gray'), (1.82, 34, 104, -1.32, 1.66, 'white')):
        o = pa(lame(c, r, a0, a1, y0, y1, .15, 4), m, 'pauldron', mat, .024, lambda q: inset(q, lambda f: f.normal.x + f.normal.z > .7 and f.calc_area() > .25, .08, -.025, 'accent' if mat == 'gray' else mat, 'dark'))
    label(m, 'pauldron', PARTS[-3][0], 'RT-9', (c[0] + 1.52, .14, 8.3), (1, 0, .05), .42)
    for y0, k in ((-.55, .85), (.45, 1.1)):
        pa(sweep([(3.05, y0, 9.5), (3.5, y0 + .2 * k, 10.05), (3.85, y0 + .75 * k, 10.75 * (1 if k > 1 else .97))], [(.2, .17), (.14, .12), (.012, .012)], (0, 1, 0), 6), m, 'pauldron', 'gray', .012)


def cannon():
    """등딱지 위로 뻗은 쌍포"""
    m, b = 'cannon', 'cannon'; st = len(PARTS); joint(m, b, (0, 0, -.1), .28, .3)
    pa(loft([ysec(1.35, .16, -.2, .24, .06, .06), ysec(1.0, .34, -.36, .42, .12, .12), ysec(-.6, .36, -.36, .44, .12, .12), ysec(-1.1, .26, -.26, .32, .09, .09)]), m, b, 'white', .024, lambda q: (inset(q, side(.85, .15), .08, -.028, 'gray', 'dark'), inset(q, facing((0, 0, 1), .85, .15), .08, -.026, 'accent', 'dark'), groove(q, (0, .1, 0), (0, 1, .4), .034, .036)))
    for z in (.13, -.13): pa(loft([ysec(-1.0, .2, z - .075, z + .075, .03, .03), ysec(-3.1, .15, z - .065, z + .065, .025, .025)]), m, b, 'gray', .01)
    pa(loft([ysec(-1.0, .07, -.05, .05, .02, .02), ysec(-3.15, .05, -.04, .04, .015, .015)]), m, b, 'glow', 0)
    for y in (-1.6, -2.3): pa(loft([ysec(y + .11, .23, -.24, .24, .07, .07), ysec(y - .11, .23, -.24, .24, .07, .07)]), m, b, 'dark', .014)
    pa(loft([ysec(-2.85, .2, -.22, .22, .07, .07), ysec(-2.98, .27, -.29, .29, .09, .09), ysec(-3.25, .24, -.26, .26, .08, .08)]), m, b, 'white', .014, lambda q: inset(q, facing((0, -1, 0), .9, .05), .07, -.16, 'glow', 'frame'))
    place(st, T(*CAN))


def cape():
    """망토처럼 겹쳐 늘어진 장갑판. 가운데 능선이 있고 아래 끝이 뾰족하다"""
    def rib(z, w, k, t, v=0.): return [V(x, y, z + v * (1 - abs(x) / w)) for x, y in ((-w, 0), (-w * .42, k), (w * .42, k), (w, 0), (w, -t), (w * .4, k - t), (-w * .4, k - t), (-w, -t))]
    for bone, (a, e), yaw, w in (('cape_s', CS, -62, 1.2), ('cape_b', CB, -12, 1.12)):
        m = 'cape'; L = (V(*e) - V(*a)).length; orb(m, bone, a, .24); st = len(PARTS)
        for i, (z0, z1, k, mat) in enumerate(((.72, 1.0, .9, 'white'), (.36, .76, .98, 'gray'), (-.04, .42, 1.0, 'white'))):   # 아래 장부터 안쪽에 놓는다
            lo, hi = -L * z1, -L * z0; ww = w * k; y = .1 * i - .1; v = -.75 if i == 0 else -.4
            o = pa(loft([rib(lo, ww * (.2 if i == 0 else .78), .09, .08, v), rib(lo + (hi - lo) * .38, ww, .17, .1, v * .5), rib(hi - .12, ww * .84, .16, .1), rib(hi, ww * .74, .1, .08)]), m, bone, mat, .02,
                   lambda q: (inset(q, lambda f: f.normal.y > .5 and f.calc_area() > .2, .09, -.028, 'accent' if mat == 'gray' else 'white', 'dark'), groove(q, (0, 0, lo + (hi - lo) * .62), (0, 0, 1), .034, .03)), xf=T(0, y, 0))
            decal(m, bone, o, (0, y + .16, lo + (hi - lo) * .36), (0, 1, 0), [q2 for x in (-.16, 0, .16) for q2 in strip([(x * w, -.22), (x * w, .24)], .05, .5)], 'glow', lift=.034)
        if bone == 'cape_s':   # 안쪽의 보조 분사구
            pa(loft([sec(.3, .12, -.12, .12, .04, .04), sec(0, .22, -.22, .22, .07, .07), sec(-.5, .2, -.2, .2, .06, .06)]), m, bone, 'dark', .014, xf=T(0, -.34, -L * .6)); jet(m, bone, (0, -.34, -L * .6 - .48), (0, 0, -1), .19, .32)
        place(st, frame(a, e) @ rot(0, 0, yaw))


def blade():
    """오른팔의 대검. 넓은 등에 홈이 파이고 양쪽으로 빛나는 날이 물려 있다"""
    m, b = 'blade', 'blade'; st = len(PARTS); joint(m, b, (0, 0, 0), .3, .34)
    pa(loft([ysec(1.1, .1, -.06, .2, .03, .03), ysec(.5, .3, -.34, .4, .1, .1), ysec(-.5, .34, -.46, .5, .11, .11), ysec(-1.0, .22, -.34, .42, .08, .08)]), m, b, 'white', .022, lambda q: (inset(q, side(.85, .1), .08, -.028, 'gray', 'dark'), groove(q, (0, -.1, 0), (0, 1, .4), .034, .036)))
    for z, k in ((.5, 1), (-.46, -1)): pa(sweep([(0, -.3, z * .8), (0, -.55, z * 1.5), (0, -1.1, z * 2.0), (0, -1.5, z * 1.8)], [(.09, .16), (.08, .14), (.05, .09), (.006, .01)], (1, 0, 0), 6), m, b, 'accent', .01)   # 날밑
    pa(loft([ysec(-.8, .13, -.2, .3, .04, .04), ysec(-3.0, .11, -.16, .34, .04, .04), ysec(-5.4, .07, -.04, .34, .03, .03), ysec(-6.4, .03, .08, .3, .012, .012), ysec(-6.75, .01, .17, .22, .004, .004)]), m, b, 'dark', .01,
       lambda q: (inset(q, side(.9, .2), .07, -.03, 'gray', 'frame'), groove(q, (0, -2.4, 0), (0, 1, .5), .035, .024), groove(q, (0, -4.5, 0), (0, 1, .5), .035, .024)))
    def edge(y, t, z0, z1): return [V(-t, y, z1), V(t, y, z1), V(t * .8, y, mix_(z1, z0, .5)), V(0, y, z0), V(-t * .8, y, mix_(z1, z0, .5))]
    pa(loft([edge(-.98, .05, -.3, -.08), edge(-1.5, .065, -.66, -.08), edge(-3.2, .06, -.6, -.06), edge(-5.2, .045, -.38, .04), edge(-6.5, .03, -.06, .14), edge(-7.0, .005, .14, .17)]), m, b, 'blade', 0)
    pa(loft([edge(-1.6, .04, .44, .28), edge(-2.2, .05, .56, .28), edge(-5.0, .04, .5, .28), edge(-6.3, .02, .32, .24)]), m, b, 'blade', 0)
    place(st, T(*B))


def armgun():
    """왼팔의 삼연장 포. 포신을 세 갈래 집게가 감싼다"""
    m, b = 'armgun', 'armgun'; st = len(PARTS); joint(m, b, (0, 0, 0), .3, .34)
    pa(loft([ysec(.85, .24, -.24, .28, .07, .07), ysec(.45, .46, -.46, .5, .15, .15), ysec(-.7, .48, -.48, .52, .16, .16), ysec(-1.05, .36, -.36, .4, .12, .12)]), m, b, 'gray', .028, lambda q: (inset(q, side(.85, .15), .09, -.03, 'dark', 'frame'), groove(q, (0, -.15, 0), (0, 1, .35), .036, .04)))
    for i in range(3):
        a = math.radians(90 + 120 * i); x, z = .2 * math.cos(a), .2 * math.sin(a)
        bm, rows = lathe([(.13, 0), (.12, 1.05), (.16, 1.08), (.16, 1.4), (.11, 1.42), (.09, 1.2), (0, 1.2)], 10, (x, -.95, z), (0, -1, 0))
        for k, q in enumerate(rows):
            for f in q: f.material_index = M['glow' if k == 5 else 'dark' if k in (1, 2, 3) else 'frame']
        add(bm, m, b, 'frame', 0, keep=True)
        u, w = math.cos(a + math.pi / 3), math.sin(a + math.pi / 3)
        pa(sweep([(u * .4, -.3, w * .4), (u * .68, -1.0, w * .68), (u * .6, -1.8, w * .6), (u * .34, -2.3, w * .34)], [(.17, .1), (.18, .11), (.12, .08), (.012, .01)], (-w, 0, u), 6), m, b, 'white', .012)
    pa(loft([arch(.7, .3, .3, .6, 6), arch(.2, .5, .26, .8, 6, keel=.04), arch(-.7, .46, .26, .74, 6, keel=.04), arch(-1.15, .24, .3, .52, 6)]), m, b, 'white', .02, lambda q: inset(q, lambda f: f.normal.z > .2 and f.calc_area() > .1, .06, -.02, 'white', 'dark'))
    place(st, T(*C))


BUILD = (body, head, waist, arm, cannon, cape, blade, armgun)


# ---------- 동작: 크고 무거우므로 느리게 움직인다 ----------
def right(p, x, y, z, pole=(-.8, .7, -.4)): return p.reach('upper_R', 'fore_R', 'blade', 'body', (x, y, z), pole)
def left(p, x, y, z, pole=(.8, .7, -.4)): return p.reach('upper_L', 'fore_L', 'armgun', 'body', (x, y, z), pole)
def mantle(p, t, open_=0., trail=0., k=1.):
    """망토 네 장이 조금씩 늦게 일렁인다"""
    for s, sg, ph in (('L', 1, 0), ('R', -1, .07)):
        p.set('cape_s_' + s, trail + k * 2.5 * wave(t, -.2 - ph), -(open_ + k * 2 * wave(t, -.1 - ph)) * sg); p.set('cape_b_' + s, trail * 1.1 + k * 3 * wave(t, -.3 - ph), -(open_ * .5 + k * 1.2 * wave(t, -.25 - ph)) * sg)
    return p


def hover(t):
    b, c = wave(t), wave(t, -.15); p = Pose().move('body', 0, 0, .12 * b)
    p.set('body', 5 + .8 * c, 0, 5).set('waist', 3 + c).set('tail', 4 + 4 * wave(t, -.2)).set('tail2', 6 + 6 * wave(t, -.35)).set('head', -3 - c, 0, -5 + 6 * wave(t, .1)); mantle(p, t, 17, 17)   # 팔꿈치가 닿지 않게 뒤로 벌려 둔다
    p.lr('pauldron', 0, 1.5 * b).lr('cannon', 2 + c)
    left(p, 3.0, -.6 + .05 * c, 4.7 + .06 * b).face('armgun', 42 + 2 * c, 0, -10)
    return right(p, -3.0, -.5 + .05 * c, 4.45 + .06 * b).face('blade', 36 + 2 * c, 0, 12)


def fly(t):
    b, c = wave(t), wave(t, -.2, 2); p = Pose().move('body', 0, 0, .05 * b)
    p.set('body', 52 + b, 1.5 * b, 0).set('waist', 12 + b).set('tail', 10 + 3 * c).set('tail2', 8 + 4 * c).set('head', -40, 0, 0); mantle(p, t * 2, 7, 10, .8)
    p.lr('pauldron', 6, 3).lr('cannon', -50)
    left(p, 2.7, .5, 4.3, (.5, .9, .1)).face('armgun', 20 + b, 0, 0)
    return right(p, -2.7, .7, 4.4, (-.5, .9, .1)).face('blade', 10 + b, 0, -4)


def aim(t):
    """어깨의 쌍포와 왼팔의 포를 정면으로 겨눈다"""
    b, c = wave(t), wave(t, -.15); p = Pose().move('body', 0, 0, .07 * b)
    p.set('body', 9 + .5 * c, 0, 0).set('waist', 8).set('tail', 14 + 3 * c).set('tail2', 12 + 4 * c).set('head', -9, 0, 0); mantle(p, t, 18, 14)
    p.lr('pauldron', -3, 6).face('cannon_L').face('cannon_R')
    left(p, 2.35, -2.3 + .03 * c, 7.1, (.9, .5, -.6)).face('armgun', 0, 0, 0)
    return right(p, -3.4, .8, 5.1).face('blade', 48 + c, 0, -32)


def hit(t):
    k = curve(t, [(0, 0), (.22, 1), (.45, .7), (1, 0)]); p = hover(0).move('body', 0, .4 * k, .04 * k)
    p.add('body', -15 * k, 4 * k, 10 * k).add('head', 15 * k, 0, -12 * k).add('waist', 9 * k).add('tail', -16 * k).add('tail2', -18 * k).lr('cannon', 2 - 9 * k)
    for s, sg in (('L', 1), ('R', -1)): p.add('cape_s_' + s, 3 * k, -12 * k * sg).add('cape_b_' + s, -14 * k, -5 * k * sg)
    left(p, 3.0 + .3 * k, -.6, 4.7 + .5 * k).face('armgun', mix(42, 20, k), 0, mix(-10, 10, k))
    return right(p, -3.0 - .3 * k, -.5, 4.45 + .5 * k).face('blade', mix(36, 14, k), 0, mix(12, -10, k))


def slash(t):
    """오른쪽 뒤로 크게 감았다가 온몸을 돌려 가로로 쓸어 벤다. 0.3~0.45초에 날이 지나간다"""
    K = lambda *v: curve(t, list(zip((0, .36, .56, .7, 1), v))); p = hover(0)
    p.move('body', 0, K(0, .3, -.6, -.55, 0), K(0, .1, -.1, -.1, 0)).set('body', K(5, -2, 22, 24, 5), 0, K(5, -44, 46, 54, 5)).set('head', K(-3, 2, -18, -20, -3), 0, K(-5, 38, -38, -44, -5))
    p.set('waist', K(3, 8, -4, -4, 3), 0, K(0, 14, -14, -18, 0)).set('tail', K(4, 10, -12, -14, 4), 0, K(0, 10, -18, -24, 0)).set('tail2', K(6, 14, -14, -20, 6), 0, K(0, 12, -20, -26, 0))
    for s, sg in (('L', 1), ('R', -1)):
        p.add('cape_s_' + s, K(0, 6, -5, -2, 0), -K(0, 8, 18, 13, 0) * sg); p.add('cape_b_' + s, K(0, 8, -10, -4, 0), -K(0, 6, 10, 7, 0) * sg)
    left(p, K(3.0, 2.4, 3.6, 3.7, 3.0), K(-.6, -1.6, .9, .9, -.6), K(4.7, 6.2, 5.3, 5.1, 4.7)).face('armgun', K(42, 15, 50, 55, 42), 0, K(-10, -20, 40, 50, -10))
    return right(p, K(-3.0, -4.0, -.9, -.3, -3.0), K(-.5, .2, -2.9, -2.5, -.5), K(4.45, 8.3, 6.5, 5.7, 4.45)).face('blade', K(36, -38, 8, 20, 36), K(0, -62, -66, -60, 0), K(12, -92, 42, 92, 12))


def down(t):
    """눈빛은 코드에서 끈다. 망토가 벌어지고 칼과 포가 처지며 천천히 기운다"""
    a, b, c = curve(t, [(0, 0), (.12, -.25), (.5, .8), (1, 1)]), smooth(t * 1.5 - .15), smooth(t * 1.5 - .45); tw = math.sin(t * 60) * max(0, 1 - t * 1.7) * 2; p = hover(0)
    p.move('body', 0, .1 * a, -.7 * b).add('body', 26 * a + tw, 15 * b, 10 * b + tw).add('head', 26 * b, 6 * c, -12 * c).add('waist', 10 * b).add('tail', -22 * b).add('tail2', -34 * c).lr('cannon', mix(2, 24, c))
    for s, sg, k in (('L', 1, 1), ('R', -1, .7)): p.add('cape_s_' + s, -9 * b * k, -24 * c * k * sg).add('cape_b_' + s, -24 * c * k, -12 * b * sg)
    left(p, mix(3.0, 2.6, b), mix(-.6, -1.3, b), mix(4.7, 4.2, b)).face('armgun', mix(42, 86, c), 0, mix(-10, 8, c))
    return right(p, mix(-3.0, -2.7, b), mix(-.5, -1.2, b), mix(4.45, 4.1, b)).face('blade', mix(36, 88, c), 0, mix(12, -6, c))


CLIPS = {'Hover': (hover, 90), 'Fly': (fly, 60), 'Aim': (aim, 72), 'Hit': (hit, 12), 'Slash': (slash, 24), 'Down': (down, 66)}
