"""곰치 RT-2 (raider): 거리를 두고 쏘는 주력기. 웅크린 등껍질 아래로 길게 내민 머리, 오른팔과 한 덩어리인 장총, 발 대신 분사구가 달린 역관절 다리."""
from ekit import *
from erig import Pose, E, wave, curve, mix, smooth

G = (-1.6, .15, 4.25)                         # 총이 오른팔과 이어지는 팔꿈치
g = lambda x, y, z: (G[0] + x, G[1] + y, G[2] + z)
HIP, KNEE, HOCK, TIP = (.62, .1, 3.95), (.86, -.82, 2.85), (.96, .78, 1.72), (.98, .5, .1)
SH, EL, WR = (1.36, .1, 5.95), (1.72, .25, 4.15), (1.66, -.5, 2.2)
BONES = [('root', None, (0, 0, 0), (0, 0, .5)), ('body', 'root', (0, 0, 4.6), (0, 0, 5.0)), ('waist', 'body', (0, .05, 4.9), (0, .05, 4.3)), ('tail', 'waist', (0, .3, 4.0), (0, .8, 3.0)),
         ('head', 'body', (0, -.75, 5.72), (0, -1.5, 5.6)), ('gun', 'upper_R', G, g(0, -1, 0)), ('fore_L', 'upper_L', EL, WR), ('hand_L', 'fore_L', WR, (1.6, -.7, 1.7))]
BONES_S = [('thigh', 'waist', HIP, KNEE), ('shin', 'thigh', KNEE, HOCK), ('foot', 'shin', HOCK, TIP), ('pauldron', 'body', (1.2, .1, 6.2), (1.6, .1, 6.2)), ('upper', 'body', SH, EL), ('fin', 'body', (.5, 1.1, 6.3), (.9, 2.2, 7.6))]
FX = [('Thruster_Foot_*', 'foot', (.98, .47, .28), (0, -.16, -1)), ('Thruster_Back_*', 'body', (.46, 1.62, 5.35), (.05, .75, -1)), ('Muzzle_Gun', 'gun', g(0, -5.0, .06), (0, -1, 0))]
SIDED = {'leg', 'arm', 'fin'}
PALETTE = RED
VIEWS = {'fly': ((-9.5, -14, 6.5), (0, .6, 4.7), 50), 'hero': ((-7.5, -11.5, 2.2), (-.2, -.6, 4.6), 42)}


def body():
    m, b = 'torso', 'body'
    # 흑철 몸통
    pa(loft([ysec(-.85, .5, 5.15, 6.0, .16, .2), ysec(-.45, .82, 4.85, 6.3, .25, .3), ysec(.3, .92, 4.75, 6.5, .25, .3), ysec(.95, .7, 4.95, 6.5, .22, .25)]), m, b, 'gray', .03,
       lambda q: (inset(q, side(.8, .1), .07, -.03, 'dark', 'frame'), groove(q, (0, -.1, 0), (0, 1, .25), .03, .03)))
    # 등껍질: 세 장이 뒤로 갈수록 높아지며 겹친다
    shell = pa(loft([arch(-1.42, .5, 5.92, 6.12), arch(-1.28, .72, 5.86, 6.34, keel=.03), arch(-.7, 1.02, 5.8, 6.78, keel=.05), arch(-.1, 1.14, 5.82, 7.02, keel=.05), arch(.12, 1.08, 5.86, 7.0)]), m, b, 'white', .026,
               lambda q: (inset(q, lambda f: f.normal.z > .25 and f.calc_area() > .16, .06, -.02, 'white', 'dark'), groove(q, (0, -.95, 0), (0, 1, .5), .026, .028)))
    pa(loft([arch(-.02, 1.12, 5.9, 7.1), arch(.1, 1.2, 5.86, 7.24, keel=.05), arch(.55, 1.16, 5.86, 7.34, keel=.06), arch(.78, 1.04, 5.9, 7.22)]), m, b, 'gray', .024, lambda q: inset(q, lambda f: f.normal.z > .25 and f.calc_area() > .1, .05, -.018, 'accent', 'dark'))
    pa(loft([arch(.7, .98, 5.8, 7.2), arch(.82, 1.06, 5.76, 7.34, keel=.05), arch(1.25, .9, 5.72, 7.16, keel=.06), arch(1.55, .55, 5.85, 6.7)]), m, b, 'white', .024, lambda q: (inset(q, lambda f: f.normal.z > .1 and f.calc_area() > .1, .055, -.02, 'white', 'dark'),))
    for s in (1, -1): slits(m, b, shell, (s * .86, -.42, 6.52), (s * .8, -.1, .6), .05, .34, 3, .15, .5, up=(-s * .5, 0, .8))
    # 가슴: 아래턱처럼 내려온 판과 아가미 흡기구
    for s in (1, -1):
        pa(loft([xsec(s * .7, -.3, .5, 5.68, 6.2, .1), xsec(s * 1.2, -.24, .42, 5.72, 6.18, .1)]), m, b, 'gray', .016); cyl(m, b, (s * 1.1, .1, 5.95), (s * 1.32, .1, 5.95), .2)
        pa(plate([(-.95, 5.75), (-.3, 5.8), (.25, 5.6), (.1, 5.05), (-.35, 4.72), (-.8, 5.1)], 'X', s * .86, s * 1.0, .05, .84), m, b, 'white', .018, lambda q: (inset(q, side(.85, .1), .06, -.02, 'gray', 'dark'),))
        for i in range(3): pa(box((s * 1.0, -.45 + i * .2, 5.3), (.05, .07, .42), R(18, 0, 0)), m, b, 'dark', .01)
        pa(plate([(s * .1, 5.25), (s * .62, 5.3), (s * .68, 4.95), (s * .36, 4.5), (s * .12, 4.6)], 'Y', -.72, -.95, .05, .8), m, b, 'white', .016, lambda q: inset(q, facing((0, -1, 0), .8, .03), .05, -.018, 'gray', 'dark'))
        # 등의 분사 포드
        pa(loft([sec(6.15, .2, 1.05, 1.5, .06, .08, s * .44), sec(5.8, .3, 1.0, 1.72, .08, .12, s * .45), sec(5.5, .27, 1.05, 1.7, .08, .12, s * .46)]), m, b, 'gray', .018, lambda q: inset(q, facing((0, 1, 0), .8, .04), .05, -.02, 'dark', 'frame'))
        jet(m, b, (s * .46, 1.4, 5.5), (s * .05, .75, -1), .25, .42)
    # 등지느러미
    pa(plate([(1.45, 6.3), (1.75, 6.75), (2.3, 7.95), (2.2, 8.0), (1.0, 7.2), (.9, 6.7)], 'X', -.05, .05, .025, .92), m, b, 'gray', .01, lambda q: groove(q, (0, 1.45, 7.2), (0, .5, 1), .025, .02, 'glow'))
    joint(m, b, (0, .05, 4.85), .3, .34)


def waist():
    m, b = 'waist', 'waist'
    for i, (z, w, d) in enumerate(((4.72, .5, .46), (4.45, .46, .43), (4.18, .42, .4))):
        pa(loft([sec(z - .17, w * .82, -d * .8, d * .8, .14, .14), sec(z - .08, w, -d, d, .17, .17), sec(z + .1, w * .9, -d * .88, d * .88, .15, .15)]), m, b, 'white' if i % 2 == 0 else 'gray', .016)
    pa(loft([sec(3.55, .2, -.2, .24, .06, .08), sec(3.78, .4, -.34, .4, .12, .12), sec(4.05, .42, -.36, .42, .12, .12)]), m, b, 'gray', .02, lambda q: groove(q, (0, 0, 3.85), (0, 0, 1), .025, .025))
    pa(plate([(-.16, 4.1), (.16, 4.1), (.22, 3.75), (0, 3.05), (-.22, 3.75)], 'Y', -.34, -.48, .04, .8), m, b, 'accent', .014, lambda q: inset(q, facing((0, -1, 0), .8, .03), .05, -.018, 'accent', 'dark'))
    # 짧은 꼬리 지느러미
    for i, (y, z, r) in enumerate(((.42, 3.86, .24), (.68, 3.5, .19), (.88, 3.12, .14))):
        pa(loft([sec(-.2, r * .7, -r * .8, r * .8, .05, .05), sec(-.08, r, -r, r, .07, .07), sec(.16, r * .9, -r * .9, r * .9, .06, .06)]), m, 'tail', 'gray' if i % 2 else 'white', .012, xf=T(0, y, z) @ rot(32))
    pa(plate([(.75, 3.15), (1.0, 3.35), (1.55, 2.5), (1.5, 1.75), (1.25, 2.3)], 'X', -.045, .045, .025, .9), m, 'tail', 'white', .01, lambda q: groove(q, (0, 1.15, 2.8), (0, .5, 1), .025, .018, 'glow'))


def head():
    """길게 내민 곰치의 주둥이. 위턱과 아래턱 사이 어두운 틈에서 외눈이 빛난다"""
    m, b = 'head', 'head'
    cyl(m, b, (0, -.4, 5.75), (0, -1.05, 5.7), .24, 'frame', 16, .01, 3)
    pa(loft([ysec(-.95, .4, 5.42, 5.96, .12, .12), ysec(-1.5, .36, 5.4, 5.9, .12, .12), ysec(-1.85, .26, 5.42, 5.8, .1, .08)]), m, b, 'dark', .014)
    pa(loft([arch(-.86, .44, 5.78, 6.1, 6), arch(-1.3, .5, 5.74, 6.1, 6, keel=.04), arch(-1.85, .4, 5.72, 5.98, 6, keel=.04), arch(-2.25, .18, 5.7, 5.82, 6, keel=.02)]), m, b, 'white', .018,
       lambda q: (inset(q, lambda f: f.normal.z > .4 and f.calc_area() > .05, .04, -.014, 'white', 'dark'), groove(q, (0, -1.55, 0), (0, 1, .4), .02, .02)))
    pa(loft([ysec(-.9, .42, 5.26, 5.46, .05, .1), ysec(-1.5, .4, 5.24, 5.45, .05, .1), ysec(-2.0, .22, 5.32, 5.45, .04, .06)]), m, b, 'gray', .014, lambda q: groove(q, (0, -1.35, 0), (0, 1, -.4), .02, .02))
    eye(m, b, (0, -1.86, 5.6), (0, -1, 0), .14)
    for s in (1, -1):
        for y in (-1.15, -1.45): pa(box((s * .365, y, 5.6), (.03, .17, .05)), m, b, 'glow', 0)
        pa(sweep([(s * .36, -1.95, 5.47), (s * .3, -2.15, 5.5), (s * .16, -2.3, 5.62)], [(.05, .05), (.04, .04), (.006, .006)], (0, 0, 1), 6), m, b, 'decal', .004)   # 아래턱의 송곳니
    pa(sweep([(0, -1.1, 6.1), (0, -.75, 6.35), (0, -.1, 6.55)], [(.03, .05), (.03, .12), (.01, .03)], (1, 0, 0), 6), m, b, 'accent', .006)


def leg():
    m = 'leg'; joint(m, 'thigh', HIP, .2, .24)
    st = len(PARTS); L = (V(*KNEE) - V(*HIP)).length
    pa(loft([sec(.1, .2, -.22, .24, .07, .07), sec(-.3, .28, -.34, .32, .11, .11), sec(-.95, .22, -.26, .25, .09, .09), sec(-L + .05, .15, -.16, .16, .05, .05)]), m, 'thigh', 'gray', .02, lambda q: groove(q, (0, 0, -.7), (0, .4, 1), .025, .026))
    pa(loft([sec(.16, .1, -.42, -.2, .05, .03), sec(-.2, .24, -.48, -.16, .11, .05), sec(-.8, .2, -.4, -.14, .09, .04), sec(-1.12, .06, -.28, -.14, .03, .02)]), m, 'thigh', 'white', .016, lambda q: (inset(q, facing((0, -1, 0), .7, .04), .05, -.018, 'white', 'dark'),))
    pa(plate([(-.3, .1), (.2, .16), (.34, -.3), (.1, -1.0), (-.2, -.9)], 'X', .26, .36, .035, .84), m, 'thigh', 'accent', .012, lambda q: inset(q, side(.85, .06), .06, -.016, 'accent', 'dark'))
    place(st, frame(HIP, KNEE)); joint(m, 'shin', KNEE, .19, .2)
    st = len(PARTS); L = (V(*HOCK) - V(*KNEE)).length
    pa(loft([sec(.05, .15, -.16, .16, .05, .05), sec(-.4, .22, -.24, .26, .08, .08), sec(-1.2, .19, -.22, .24, .07, .07), sec(-L + .05, .13, -.15, .15, .05, .05)]), m, 'shin', 'gray', .018, lambda q: (groove(q, (0, 0, -.85), (0, .4, 1), .022, .024), inset(q, side(.85, .08), .05, -.02, 'dark', 'frame')))
    pa(sweep([(0, -.16, .42), (0, -.3, .1), (0, -.28, -.45), (0, -.2, -1.1)], [(.02, .02), (.17, .11), (.19, .12), (.05, .05)], (1, 0, 0), 8, .8), m, 'shin', 'white', .012)   # 무릎 가시
    for s in (1, -1): cyl(m, 'shin', (s * .1, .28, -.3), (s * .1, .22, -1.45), .05, 'steel', 10, 0)
    place(st, frame(KNEE, HOCK)); joint(m, 'foot', HOCK, .17, .2)
    # 발 대신 분사 포드와 세 갈래 지느러미
    st = len(PARTS)
    pa(loft([sec(.12, .13, -.18, .18, .05, .05), sec(-.2, .26, -.3, .34, .1, .1), sec(-.75, .29, -.32, .36, .11, .11), sec(-1.12, .22, -.24, .26, .08, .08)]), m, 'foot', 'white', .02, lambda q: (inset(q, side(.85, .08), .05, -.02, 'gray', 'dark'), groove(q, (0, 0, -.45), (0, .3, 1), .024, .026)))
    jet(m, 'foot', (0, .02, -1.08), (0, 0, -1), .22, .36)
    pa(plate([(-.2, .0), (-.42, -.2), (-.62, -1.1), (-.48, -1.66), (-.36, -1.15), (-.2, -.85)], 'X', -.05, .05, .025, .9), m, 'foot', 'gray', .01, lambda q: inset(q, side(.9, .1), .05, -.014, 'accent', 'dark'))
    for s in (1, -1): pa(plate([(.1, -.1), (.34, -.3), (.66, -1.1), (.6, -1.5), (.36, -1.1), (.14, -.8)], 'X', -.04, .04, .02, .9), m, 'foot', 'gray', .01, xf=T(s * .16, 0, 0) @ rot(0, 0, -s * 38))
    place(st, frame(HOCK, TIP))


def arm():
    m = 'arm'; orb(m, 'upper', SH, .27)
    st = len(PARTS); L = (V(*EL) - V(*SH)).length
    cyl(m, 'upper', (0, 0, -.2), (0, 0, -L), .14, 'frame', 14, .01, 3)
    pa(loft([sec(-.4, .17, -.2, .2, .07, .07), sec(-.62, .24, -.27, .28, .09, .09), sec(-1.2, .21, -.24, .25, .08, .08), sec(-1.45, .15, -.17, .17, .05, .05)]), m, 'upper', 'gray', .016, lambda q: (inset(q, side(.8, .05), .05, -.018, 'white', 'dark'), groove(q, (0, 0, -.95), (.3, 0, 1), .022, .024)))
    place(st, frame(SH, EL))
    # 갑각류의 마디처럼 겹친 어깨 장갑 세 장
    c = (1.2, 5.98)
    for r, a0, a1, y0, y1, mat in ((.74, -40, 32, -.6, .74, 'gray'), (.86, -6, 66, -.7, .86, 'white'), (.95, 28, 112, -.76, .94, 'accent')):
        pa(lame(c, r, a0, a1, y0, y1, .1, 4), m, 'pauldron', mat, .016, lambda q: inset(q, lambda f: f.normal.x + f.normal.z > .7 and f.calc_area() > .12, .05, -.016, mat, 'dark'))
    pa(sweep([(1.84, -.35, 6.55), (2.06, .1, 6.85), (2.24, .95, 7.3)], [(.12, .07), (.1, .06), (.008, .008)], (0, 1, 0), 6), m, 'pauldron', 'gray', .008)


def fore():
    m = 'fore'; joint(m, 'fore_L', EL, .19, .2); st = len(PARTS); L = (V(*WR) - V(*EL)).length
    pa(loft([sec(-.1, .13, -.14, .14, .04, .04), sec(-L + .1, .11, -.12, .12, .04, .04)]), m, 'fore_L', 'frame', .01)
    pa(loft([sec(-.2, .17, -.2, .22, .06, .06), sec(-.55, .27, -.3, .34, .1, .1), sec(-1.35, .22, -.25, .26, .08, .08), sec(-1.8, .15, -.18, .18, .05, .05)]), m, 'fore_L', 'white', .02, lambda q: (inset(q, side(.8, .06), .05, -.02, 'gray', 'dark'), groove(q, (0, 0, -.95), (0, .4, 1), .022, .026)))
    pa(plate([(.1, .1), (.42, .5), (.5, .4), (.44, -.6), (.2, -1.4), (.05, -1.0)], 'X', -.05, .05, .025, .88), m, 'fore_L', 'gray', .01, xf=T(.05, .16, 0))
    place(st, frame(EL, WR)); claw(m, 'hand_L', WR, .92)


def gun():
    """오른쪽 아래팔을 대신하는 장총. 팔꿈치 뒤로는 균형추 겸 탄약고가 뻗는다"""
    m, b = 'gun', 'gun'; st = len(PARTS)
    joint(m, b, (0, 0, 0), .26, .3)
    main = pa(loft([ysec(1.55, .16, -.1, .3, .06, .06), ysec(1.2, .25, -.34, .42, .1, .1), ysec(.2, .3, -.42, .48, .11, .11), ysec(-1.0, .29, -.38, .44, .11, .11), ysec(-1.45, .2, -.24, .32, .08, .08)]), m, b, 'gray', .022,
              lambda q: (inset(q, side(.85, .12), .06, -.022, 'dark', 'frame'), groove(q, (0, -.5, 0), (0, 1, .4), .028, .03)))
    pa(loft([arch(1.7, .12, .2, .42, 6), arch(1.2, .3, .16, .66, 6), arch(0, .36, .14, .72, 6, keel=.03), arch(-.95, .33, .14, .62, 6, keel=.03), arch(-1.6, .16, .2, .42, 6)]), m, b, 'white', .018,
       lambda q: (inset(q, lambda f: f.normal.z > .2 and f.calc_area() > .1, .05, -.018, 'white', 'dark'), groove(q, (0, -.35, 0), (0, 1, .5), .024, .024)))
    for s in (1, -1): slits(m, b, main, (s * .3, -.72, -.08), (s, 0, 0), .05, .3, 3, .13, .4)
    for s in (1, -1): label(m, b, main, 'RT-2', (s * .3, .62, .02), (s, 0, 0), .26)
    # 총열: 위아래 두 줄의 레일과 그 사이 빛나는 심지
    for z0, z1 in ((.13, .25), (-.15, -.03)):
        pa(loft([ysec(-1.3, .15, z0, z1, .03, .03), ysec(-4.5, .11, z0 + .01, z1 - .01, .03, .03)]), m, b, 'gray', .01, lambda q: [groove(q, (0, y, 0), (0, 1, 0), .03, .02) for y in (-2.3, -3.1, -3.9)])
    pa(loft([ysec(-1.3, .05, -.02, .12, .02, .02), ysec(-4.45, .035, .0, .1, .015, .015)]), m, b, 'glow', 0)
    for y in (-1.95, -2.75, -3.55): pa(loft([ysec(y + .1, .17, -.19, .29, .06, .06), ysec(y - .1, .17, -.19, .29, .06, .06)]), m, b, 'dark', .014)
    pa(loft([ysec(-4.3, .14, -.16, .26, .05, .05), ysec(-4.42, .2, -.22, .32, .07, .07), ysec(-4.75, .19, -.21, .31, .07, .07), ysec(-4.98, .13, -.15, .25, .05, .05)]), m, b, 'white', .012,
       lambda q: (groove(q, (0, -4.6, 0), (0, 1, .3), .03, .03), inset(q, facing((0, -1, 0), .9, .03), .04, -.12, 'glow', 'frame')))
    # 아래: 탄약통, 총검처럼 휜 받침, 옆으로 나온 앞손잡이
    cyl(m, b, (0, -.95, -.5), (0, -.25, -.5), .3, 'dark', 18, .02, 2)
    pa(sweep([(0, -1.35, -.28), (0, -1.9, -.48), (0, -2.7, -.44), (0, -3.5, -.22)], [(.06, .1), (.08, .13), (.05, .09), (.01, .015)], (1, 0, 0), 6), m, b, 'gray', .01)
    cyl(m, b, (.1, -1.75, -.02), (.62, -1.75, -.02), .075, 'steel', 12, .01, 1); pa(box((.62, -1.75, -.02), (.07, .22, .22)), m, b, 'dark', .02)
    # 조준 센서
    pa(loft([ysec(.3, .1, .78, .98, .03, .03), ysec(-.5, .12, .74, 1.0, .04, .04), ysec(-.62, .1, .76, .98, .03, .03)]), m, b, 'dark', .012); lens(m, b, (0, -.6, .87), (0, -1, 0), .075)
    pa(plate([(1.1, .0), (1.5, .3), (2.25, .2), (2.0, -.25), (1.3, -.5)], 'X', -.07, .07, .03, .88), m, b, 'white', .012, lambda q: inset(q, side(.9, .1), .07, -.016, 'gray', 'dark'))
    tube(m, b, [(-.2, .9, -.3), (-.34, .5, -.62), (-.3, -.1, -.72), (-.2, -.5, -.66)], .05, res=3, seg=8)
    place(st, T(*G))


def fins():
    """등 양옆으로 펼쳐지는 방열 지느러미"""
    st = len(PARTS); o = pa(plate([(-.1, .1), (.3, .2), (1.55, 1.5), (1.6, 1.3), (1.05, .1), (.3, -.35)], 'X', -.045, .045, .025, .92), 'fin', 'fin', 'white', .01, lambda q: (inset(q, side(.9, .2), .08, -.016, 'gray', 'dark'),))
    for k in (.35, .62): decal('fin', 'fin', o, (.05, k * 1.3 + .1, k * .8), (1, 0, 0), strip([(-.18, -.2), (.1, .2)], .035, .5), 'glow', lift=.018)
    place(st, T(.55, 1.05, 6.35) @ rot(0, 22, -24))


BUILD = (body, waist, head, leg, arm, fore, gun, fins)


# ---------- 동작 ----------
GRIP = g(.95, -1.5, .3)     # 왼손목이 앞손잡이를 잡는 자리
def hold(p, w=1.): return p.reach('upper_L', 'fore_L', 'hand_L', 'gun', GRIP, (.8, .5, -.7), w).set('hand_L', 20, 40, 0)


def hover(t):
    b, c = wave(t), wave(t, -.15); p = Pose().move('body', 0, 0, .09 * b)
    p.set('body', 8 + c, 0, -6).set('waist', 6 + 2 * c).set('tail', 6 * wave(t, -.3)).set('head', -5 - c, 0, 6 + 7 * wave(t, .1))
    p.lr('thigh', 12 - 3 * c, -5).lr('shin', -8 + 4 * c).lr('foot', 4 + 4 * b).lr('fin', 4 * c, 4 * b).lr('pauldron', 0, 2 * b)
    p.set('upper_R', -16 - c, 7).face('gun', 24 + 2 * b, 0, 16 + c); return hold(p)


def fly(t):
    b, c = wave(t), wave(t, -.2, 2); p = Pose().move('body', .03 * c, 0, .04 * b)
    p.set('body', 58 + b, 2 * b, 0).set('waist', 10 + 2 * b).set('tail', 10 + 4 * c).set('head', -46, 0, 0)
    p.lr('thigh', 50 + 2 * b, -4).lr('shin', -34 - 2 * b).lr('foot', 20 + 2 * c).lr('fin', -18 + c, 10).lr('pauldron', 8, 4)
    p.set('upper_R', 28 + b, 4).face('gun', 7 + b, 0, 3); return hold(p)


def aim(t):
    b, c = wave(t), wave(t, -.15); p = Pose().move('body', 0, 0, .05 * b)
    p.set('body', 14 + .5 * c, 0, -16).set('waist', 4).set('tail', 14 + 3 * c).set('head', -12, 4, 15)
    p.lr('thigh', 20 - 2 * c, -9).lr('shin', -4 + 2 * c).lr('foot', 6 + 2 * b).lr('fin', -4, 16 + b).lr('pauldron', -4, 6)
    p.set('thigh_L', -4, -8).set('upper_R', -12, 12).face('gun', 0, 0, 0); return hold(p)


def hit(t):
    k = curve(t, [(0, 0), (.22, 1), (.45, .7), (1, 0)]); p = hover(0).move('body', 0, .35 * k, .05 * k)
    p.add('body', -24 * k, 6 * k, 16 * k).add('head', 22 * k, 0, -14 * k).add('waist', 12 * k).add('tail', -20 * k)
    for s in 'LR': p.add('thigh_' + s, -26 * k).add('shin_' + s, 22 * k).add('fin_' + s, 14 * k)
    return p.add('upper_R', -14 * k, 10 * k).face('gun', mix(24, -4, k), 0, mix(16, -12, k))


def down(t):
    """왼손이 총을 놓치고 마디마다 늦게 힘이 빠진다"""
    a, b, c = curve(t, [(0, 0), (.14, -.25), (.5, .85), (1, 1)]), smooth(t * 1.6 - .2), smooth(t * 1.5 - .45); tw = math.sin(t * 46) * max(0, 1 - t * 1.8) * 3; p = hover(0)
    p.move('body', 0, .1 * a, -.5 * b).add('body', 34 * a + tw, 20 * b, 14 * b + tw).add('waist', 16 * b).add('head', 30 * b, 10 * c, -18 * c).add('tail', 24 * c)
    for s, k in (('L', 1), ('R', .6)): p.add('thigh_' + s, -38 * b * k).add('shin_' + s, 44 * c * k).add('foot_' + s, 24 * c).add('fin_' + s, 26 * b)
    p.set('upper_R', mix(-16, -30, b), mix(7, -14, b)).face('gun', mix(24, 84, c), 0, mix(16, 30, c)); p.rot['upper_L'] = E(-34, -16, 0); p.rot['fore_L'] = E(-18); return hold(p, 1 - b)


CLIPS = {'Hover': (hover, 72), 'Fly': (fly, 48), 'Aim': (aim, 60), 'Hit': (hit, 12), 'Down': (down, 48)}
