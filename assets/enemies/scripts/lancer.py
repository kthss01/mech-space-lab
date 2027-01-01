"""새치 RT-4 (lancer): 파고들어 베는 돌격기. 창처럼 긴 주둥이, 등의 돛, 다리 대신 마디진 꼬리와 초승달 지느러미, 오른팔을 대신하는 긴 칼."""
from ekit import *
from erig import Pose, E, wave, curve, mix, smooth

SH, EL, WR = (1.12, -.05, 6.1), (1.5, .4, 4.62), (1.42, -.42, 3.2)
B = (-WR[0], WR[1], WR[2]); bl = lambda x, y, z: (B[0] + x, B[1] + y, B[2] + z)      # 칼의 뿌리가 붙는 오른손목
T1, T2, T3, T4 = (0, .2, 4.15), (0, .62, 3.05), (0, .92, 2.05), (0, .95, .9)
BONES = [('root', None, (0, 0, 0), (0, 0, .5)), ('body', 'root', (0, 0, 5.0), (0, 0, 5.4)), ('waist', 'body', (0, .1, 4.8), (0, .2, 4.2)), ('tail', 'waist', T1, T2), ('tail2', 'tail', T2, T3), ('tail3', 'tail2', T3, T4),
         ('head', 'body', (0, -.6, 6.35), (0, -1.4, 6.3)), ('blade', 'fore_R', B, bl(0, -1, 0)), ('hand_L', 'fore_L', WR, (1.4, -.6, 2.7))]
BONES_S = [('pauldron', 'body', (1.0, 0, 6.3), (1.5, 0, 6.3)), ('upper', 'body', SH, EL), ('fore', 'upper', EL, WR), ('fin', 'waist', (.42, .25, 4.5), (1.4, 1.3, 2.9))]
FX = [('Thruster_Back_*', 'body', (.52, 1.98, 4.72), (.06, .62, -1)), ('Thruster_Fin_*', 'fin', (.98, 1.14, 3.1), (.2, .5, -1)), ('Thruster_Tail', 'tail3', (0, 1.02, .86), (0, .06, -1)),
      ('Blade_Root', 'blade', bl(0, -.55, -.02), (0, -1, 0)), ('Blade_Tip', 'blade', bl(0, -4.9, .1), (0, -1, 0))]
SIDED = {'arm', 'fin'}
PALETTE = RED
VIEWS = {'fly': ((-10.5, -13, 7.5), (0, .4, 4.9), 50), 'q': ((-10.5, -15, 4.6), (0, -.2, 4.3), 56)}


def body():
    m, b = 'torso', 'body'
    # 가슴은 배의 용골처럼 앞이 뾰족하다
    pa(loft([ysec(-.95, .2, 5.55, 6.25, .08, .12), ysec(-.5, .58, 5.05, 6.5, .2, .3), ysec(.2, .74, 4.95, 6.6, .22, .3), ysec(.75, .5, 5.2, 6.5, .18, .22)]), m, b, 'gray', .026,
       lambda q: (inset(q, side(.7, .1), .06, -.028, 'dark', 'frame'), groove(q, (0, -.05, 0), (0, 1, .3), .028, .03)))
    shell = pa(loft([arch(-1.05, .32, 6.2, 6.42, 6), arch(-.7, .66, 6.02, 6.72, 6, keel=.05), arch(-.1, .88, 5.95, 6.98, 6, keel=.08), arch(.2, .84, 6.0, 6.98, 6, keel=.06)]), m, b, 'white', .022,
               lambda q: (inset(q, lambda f: f.normal.z > .2 and f.calc_area() > .12, .05, -.018, 'white', 'dark'), groove(q, (0, -.5, 0), (0, 1, .5), .022, .024)))
    pa(loft([arch(.1, .88, 5.9, 7.0, 6), arch(.2, .94, 5.86, 7.1, 6, keel=.06), arch(.6, .8, 5.8, 7.0, 6, keel=.06), arch(.95, .48, 5.85, 6.6, 6)]), m, b, 'gray', .02, lambda q: inset(q, lambda f: f.normal.z > .1 and f.calc_area() > .1, .05, -.016, 'gray', 'dark'))
    for s in (1, -1):
        slits(m, b, shell, (s * .7, -.32, 6.55), (s * .8, -.1, .6), .045, .3, 3, .13, .5, up=(-s * .5, 0, .8))
        # 가슴 옆의 물결 모양 판과 어깨 받침
        pa(plate([(-.92, 5.95), (-.2, 6.05), (.4, 5.7), (.2, 5.25), (-.3, 4.95), (-.75, 5.4)], 'X', s * .66, s * .79, .045, .84), m, b, 'white', .016, lambda q: inset(q, side(.85, .1), .055, -.018, 'accent', 'dark'))
        pa(loft([xsec(s * .6, -.26, .34, 5.86, 6.32, .09), xsec(s * 1.0, -.2, .26, 5.9, 6.28, .08)]), m, b, 'gray', .014); cyl(m, b, (s * .95, -.05, 6.1), (s * 1.1, -.05, 6.1), .17)
        # 등에 멘 긴 가속기 두 기. 아래·뒤로 뻗는다
        st = len(PARTS)
        pa(loft([sec(.5, .08, -.1, .1, .03, .03), sec(.25, .2, -.22, .22, .07, .07), sec(-.5, .27, -.3, .3, .1, .1), sec(-1.2, .25, -.27, .27, .09, .09), sec(-1.42, .2, -.22, .22, .07, .07)]), m, b, 'white', .018,
           lambda q: (inset(q, side(.85, .1), .055, -.018, 'gray', 'dark'), groove(q, (0, 0, -.25), (0, .5, 1), .024, .026), groove(q, (0, 0, -.95), (0, 0, 1), .024, .026)))
        pa(plate([(.1, .1), (.3, .2), (.75, -.9), (.62, -1.35), (.22, -1.1)], 'X', -.035, .035, .018, .92), m, b, 'gray', .008, lambda q: inset(q, side(.9, .1), .05, -.012, 'accent', 'dark'))
        jet(m, b, (0, 0, -1.4), (0, 0, -1), .24, .44)
        place(st, frame((s * .46, .85, 6.2), (s * .51, 1.72, 4.9)))
    # 등의 돛: 세 가닥 살과 그 사이의 막
    pa(plate([(.1, 6.95), (.55, 7.7), (1.35, 8.5), (1.42, 8.42), (1.2, 7.5), (1.0, 6.7), (.7, 6.5)], 'X', -.045, .045, .022, .94), m, b, 'white', .01, lambda q: (groove(q, (0, .62, 7.3), (0, 1, -.52), .05, .02, 'frame'), groove(q, (0, .92, 7.3), (0, 1, -.4), .03, .022, 'glow')))
    pa(plate([(.95, 6.75), (1.3, 7.1), (2.0, 7.55), (2.02, 7.45), (1.5, 6.6), (1.05, 6.35)], 'X', -.04, .04, .02, .92), m, b, 'gray', .009)
    joint(m, b, (0, .08, 4.9), .22, .28)


def waist():
    """가는 허리에서 꼬리 끝까지 마디가 이어진다"""
    m = 'waist'
    def seg(bn, at, tilt, r, h, mat):
        pa(loft([sec(-h * .5, r * .72, -r * .78, r * .78, r * .25, r * .25), sec(-h * .28, r, -r * 1.05, r * 1.05, r * .32, r * .32), sec(h * .3, r * .94, -r, r, r * .3, r * .3), sec(h * .5, r * .7, -r * .75, r * .75, r * .25, r * .25)]), m, bn, mat, .012, xf=T(*at) @ rot(tilt))
        pa(sweep([(0, r * .9, h * .2), (0, r * 1.5, -h * .1), (0, r * 1.75, -h * .7)], [(.05, .09), (.04, .07), (.005, .01)], (1, 0, 0), 6), m, bn, 'accent', .005, xf=T(*at) @ rot(tilt))   # 등뼈 가시
    for i, (z, r) in enumerate(((4.62, .36), (4.34, .34))): seg('waist', (0, .12 + .06 * i, z), 8, r, .3, 'white' if i else 'gray')
    pa(loft([sec(3.95, .3, -.24, .36, .1, .1), sec(4.1, .44, -.34, .46, .13, .13), sec(4.26, .36, -.28, .38, .1, .1)]), m, 'waist', 'gray', .016)
    for bn, a, c, n, r0, r1 in (('tail', T1, T2, 4, .33, .27), ('tail2', T2, T3, 4, .26, .2)):
        d = V(*c) - V(*a); tilt = math.degrees(math.atan2(d.y, -d.z))
        for i in range(n): k = (i + .5) / n; seg(bn, V(*a) + d * k, tilt, mix_(r0, r1, k), d.length / n * 1.12, 'white' if i % 2 else 'gray')
    # 꼬리 끝의 분사 포드와 초승달 지느러미
    st = len(PARTS); t = 'tail3'
    pa(loft([sec(.1, .14, -.15, .15, .05, .05), sec(-.2, .25, -.28, .28, .09, .09), sec(-.7, .25, -.28, .28, .09, .09), sec(-1.0, .18, -.2, .2, .06, .06)]), m, t, 'white', .016, lambda q: (inset(q, facing((0, -1, 0), .8, .04), .045, -.016, 'gray', 'dark'), groove(q, (0, 0, -.45), (0, .3, 1), .022, .024)))
    jet(m, t, (0, 0, -.98), (0, 0, -1), .2, .34)
    for s in (1, -1):
        o = pa(plate([(s * .16, -.3), (s * .5, -.42), (s * 1.18, -1.2), (s * 1.36, -2.04), (s * .95, -1.5), (s * .5, -1.05), (s * .16, -.9)], 'Y', -.05, .05, .024, .92), m, t, 'white', .01, lambda q: inset(q, lambda f: abs(f.normal.y) > .9 and f.calc_area() > .1, .07, -.016, 'gray', 'dark'))
        for y in (.05, -.05): decal(m, t, o, (s * .62, y, -.86), (0, y * 20, 0), strip([(-.26, .26), (.2, -.2)] if s * y < 0 else [(.26, .26), (-.2, -.2)], .035, .5), 'glow', lift=.018)
    place(st, frame(T3, T4))


def fins():
    """허리에서 뒤로 젖힌 가슴지느러미. 가운데에 분사구가 있다"""
    m, b = 'fin', 'fin'; A, C = (.42, .25, 4.5), (1.4, 1.3, 2.9); orb(m, b, A, .17); st = len(PARTS)
    pa(plate([(-.16, .1), (.18, .12), (.5, -.7), (.42, -1.9), (.12, -2.9), (.0, -2.1), (-.26, -1.1)], 'X', -.06, .06, .03, .9), m, b, 'white', .012, lambda q: (inset(q, side(.9, .2), .08, -.018, 'gray', 'dark'), groove(q, (0, 0, -.7), (0, .5, 1), .024, .024)))
    pa(loft([sec(-.4, .07, -.1, .1, .03, .03), sec(-.75, .17, -.2, .2, .06, .06), sec(-1.3, .17, -.2, .2, .06, .06), sec(-1.55, .12, -.14, .14, .04, .04)]), m, b, 'accent', .012, lambda q: groove(q, (0, 0, -1.0), (0, .3, 1), .02, .022))
    jet(m, b, (0, 0, -1.52), (0, 0, -1), .14, .24)
    place(st, frame(A, C) @ rot(0, 0, -25))


def head():
    """창끝 같은 주둥이 아래 외눈이 숨어 있다"""
    m, b = 'head', 'head'
    cyl(m, b, (0, -.35, 6.35), (0, -.85, 6.36), .19, rings=2)
    pa(loft([ysec(-.72, .28, 6.08, 6.5, .09, .09), ysec(-1.2, .25, 6.08, 6.46, .09, .09), ysec(-1.5, .17, 6.12, 6.4, .06, .06)]), m, b, 'dark', .012)
    # 위턱이 그대로 긴 창이 된다
    pa(loft([arch(-.4, .2, 6.56, 6.86, 6), arch(-.75, .38, 6.38, 6.78, 6, keel=.04), arch(-1.3, .33, 6.34, 6.64, 6, keel=.04), arch(-1.75, .17, 6.32, 6.48, 6, keel=.03), arch(-2.5, .075, 6.3, 6.39, 6, keel=.01), arch(-3.5, .012, 6.3, 6.315, 6)]), m, b, 'white', .012,
       lambda q: (inset(q, lambda f: f.normal.z > .4 and f.calc_area() > .035, .03, -.012, 'white', 'dark'), groove(q, (0, -1.9, 0), (0, 1, .2), .03, .014)))
    pa(loft([ysec(-.68, .3, 5.94, 6.12, .04, .08), ysec(-1.25, .25, 5.96, 6.12, .04, .07), ysec(-1.75, .06, 6.08, 6.14, .015, .02)]), m, b, 'gray', .01)
    eye(m, b, (0, -1.5, 6.245), (0, -1, 0), .105)
    for s in (1, -1):
        pa(box((s * .262, -1.12, 6.27), (.03, .34, .045), R(0, 0, s * -3)), m, b, 'glow', 0)
        pa(plate([(-.95, 6.5), (-.5, 6.62), (.35, 7.0), (.38, 6.92), (-.1, 6.45), (-.6, 6.28)], 'X', s * .33, s * .39, .018, .92), m, b, 'accent', .008, xf=T(0, 0, 0))   # 뺨에서 뒤로 뻗은 깃
    pa(sweep([(0, -.85, 6.8), (0, -.4, 7.1), (0, .1, 7.35)], [(.03, .07), (.03, .1), (.005, .02)], (1, 0, 0), 6), m, b, 'accent', .005)


def arm():
    m = 'arm'; orb(m, 'upper', SH, .23); st = len(PARTS); L = (V(*EL) - V(*SH)).length
    cyl(m, 'upper', (0, 0, -.15), (0, 0, -L), .115, rings=2)
    pa(loft([sec(-.35, .14, -.16, .17, .05, .05), sec(-.55, .19, -.22, .24, .07, .07), sec(-1.1, .16, -.19, .2, .06, .06), sec(-1.3, .12, -.14, .14, .04, .04)]), m, 'upper', 'gray', .014, lambda q: inset(q, side(.8, .04), .04, -.016, 'white', 'dark'))
    place(st, frame(SH, EL)); joint(m, 'fore', EL, .165, .18); st = len(PARTS); L = (V(*WR) - V(*EL)).length
    pa(loft([sec(-.05, .1, -.11, .11, .03, .03), sec(-L + .05, .09, -.1, .1, .03, .03)]), m, 'fore', 'frame', .008)
    pa(loft([sec(-.15, .14, -.17, .2, .05, .05), sec(-.45, .22, -.25, .3, .08, .08), sec(-1.1, .18, -.21, .22, .06, .06), sec(-1.45, .13, -.15, .15, .04, .04)]), m, 'fore', 'white', .016, lambda q: (inset(q, side(.8, .05), .045, -.018, 'gray', 'dark'), groove(q, (0, 0, -.75), (0, .4, 1), .02, .024)))
    pa(plate([(.12, .2), (.34, .7), (.42, .66), (.44, -.4), (.2, -1.15), (.1, -.9)], 'X', -.04, .04, .02, .9), m, 'fore', 'accent', .008, xf=T(.04, .1, 0))   # 팔꿈치 지느러미
    place(st, frame(EL, WR))
    # 어깨: 겹친 마디 두 장과 뒤로 길게 젖힌 칼깃
    c = (1.0, 6.08)
    for r, a0, a1, y0, y1, mat in ((.62, -36, 40, -.5, .6, 'gray'), (.74, 0, 108, -.62, .74, 'white')):
        pa(lame(c, r, a0, a1, y0, y1, .09, 4), m, 'pauldron', mat, .014, lambda q: inset(q, lambda f: f.normal.x + f.normal.z > .7 and f.calc_area() > .1, .045, -.015, mat, 'dark'))
    o = pa(plate([(-.55, 6.35), (-.1, 6.62), (1.0, 7.1), (2.05, 7.6), (2.08, 7.52), (1.2, 6.72), (.3, 6.2)], 'X', 1.66, 1.75, .03, .92), m, 'pauldron', 'white', .012, lambda q: (inset(q, side(.9, .2), .08, -.016, 'gray', 'dark'),), xf=T(1.7, 0, 6.5) @ rot(0, 12, 0) @ T(-1.7, 0, -6.5))


def claw_l(): claw('claw', 'hand_L', WR, .8)


def blade():
    """오른손 대신 달린 칼. 어두운 등뼈가 빛나는 날을 물고 있다"""
    m, b = 'blade', 'blade'; st = len(PARTS)
    joint(m, b, (0, 0, 0), .17, .2)
    pa(loft([ysec(.75, .05, .0, .14, .02, .02), ysec(.35, .17, -.2, .24, .06, .06), ysec(-.3, .2, -.28, .3, .07, .07), ysec(-.62, .13, -.2, .24, .05, .05)]), m, b, 'white', .014, lambda q: (inset(q, side(.85, .06), .05, -.018, 'gray', 'dark'), groove(q, (0, -.05, 0), (0, 1, .4), .024, .026)))
    pa(plate([(.1, .25), (.5, .5), (1.25, .55), (1.2, .46), (.6, .2)], 'X', -.04, .04, .02, .9), m, b, 'accent', .008)
    spine = pa(loft([ysec(-.45, .085, -.03, .24, .03, .03), ysec(-1.6, .075, .0, .27, .03, .03), ysec(-3.2, .055, .06, .28, .02, .02), ysec(-4.3, .03, .13, .25, .012, .012), ysec(-4.62, .01, .17, .2, .004, .004)]), m, b, 'dark', .008,
               lambda q: (inset(q, side(.9, .1), .035, -.014, 'gray', 'frame'), groove(q, (0, -1.5, 0), (0, 1, .5), .024, .016), groove(q, (0, -3.0, 0), (0, 1, .5), .024, .016)))
    # 날: 아래쪽이 얇아지는 쐐기. 끝이 위로 휜다
    def edge(y, t, z0, z1): return [V(-t, y, z1), V(t, y, z1), V(t * .8, y, mix_(z1, z0, .45)), V(0, y, z0), V(-t * .8, y, mix_(z1, z0, .45))]
    pa(loft([edge(-.58, .03, -.12, .03), edge(-.85, .04, -.32, .03), edge(-2.0, .038, -.3, .06), edge(-3.3, .03, -.18, .11), edge(-4.3, .02, -.0, .17), edge(-4.9, .004, .1, .12)]), m, b, 'blade', 0)
    for s in (1, -1): label(m, b, PARTS[st + 3][0], 'RT-4', (s * .2, -.02, .03), (s, 0, 0), .15)
    place(st, T(*B))


BUILD = (body, waist, fins, head, arm, claw_l, blade)


# ---------- 동작 ----------
def wrist(p, x, y, z, pole=(-.8, .7, -.5)): return p.reach('upper_R', 'fore_R', 'blade', 'body', (x, y, z), pole)   # 오른손목의 자리(몸통 기준)
def sway(p, t, k=1., lag=.14):
    for i, n in enumerate(('waist', 'tail', 'tail2', 'tail3')): p.add(n, k * (3 + 2 * i) * wave(t, -lag * i), 0, k * 2.5 * wave(t, -.2 - lag * i) * (i > 0))
    return p


def hover(t):
    b, c = wave(t), wave(t, -.15); p = Pose().move('body', 0, 0, .1 * b)
    p.set('body', 20 + 1.5 * c, 0, 8).set('waist', -8).set('tail', -8).set('tail2', 8).set('tail3', 14).set('head', -17 - c, 0, -8 + 5 * wave(t, .1)); sway(p, t)
    p.lr('fin', 6 * c, -6 - 4 * b).lr('pauldron', 0, 3 * b).set('upper_L', 14 + 2 * c, -16).set('fore_L', -34 - 3 * c).set('hand_L', -10, 20, 0)
    return wrist(p, -1.72, -.35 + .04 * c, 4.1 + .05 * b).face('blade', 30 + 3 * c, 0, 14)


def fly(t):
    b, c = wave(t), wave(t, -.2, 2); p = Pose().move('body', 0, 0, .05 * b)
    p.set('body', 70 + b, 3 * b, 0).set('waist', 2).set('tail', -2).set('tail2', 4).set('tail3', 4).set('head', -64, 0, 0); sway(p, t * 2, .7)
    p.lr('fin', -14 + 2 * c, 12).lr('pauldron', 6, 5).set('upper_L', 34 + b, -10).set('fore_L', -12 - b).set('hand_L', 10, 30, 0)
    return wrist(p, -1.5, .75, 4.0, (-.5, .9, .2)).face('blade', -4 + b, 0, -6)


def aim(t):
    """돌격 직전: 몸을 웅크리고 칼끝으로 상대를 겨눈다"""
    b, c = wave(t), wave(t, -.15); p = Pose().move('body', 0, 0, .05 * b)
    p.set('body', 38 + c, 0, -24).set('waist', -4).set('tail', 16).set('tail2', 22).set('tail3', 20).set('head', -36, 0, 22); sway(p, t, .7)
    p.lr('fin', -8 + 2 * c, -18).lr('pauldron', -6, 8).set('upper_L', -46 - c, -14, 0).set('fore_L', -40).set('hand_L', -20, 20, 0)
    return wrist(p, -1.35, .15 + .03 * c, 5.3, (-.6, .8, .2)).face('blade', 0, 0, 0)


def hit(t):
    k = curve(t, [(0, 0), (.22, 1), (.45, .7), (1, 0)]); p = hover(0).move('body', 0, .4 * k, .05 * k)
    p.add('body', -34 * k, -8 * k, -18 * k).add('head', 26 * k, 0, 16 * k).add('waist', 12 * k).add('tail', -22 * k).add('tail2', -20 * k).add('tail3', -24 * k).add('upper_L', -22 * k, -20 * k)
    for s in 'LR': p.add('fin_' + s, 20 * k)
    return wrist(p, -1.72 - .4 * k, -.35, 4.1 + .7 * k).face('blade', mix(30, -14, k), 0, mix(14, -26, k))


def slash(t):
    """오른쪽 위로 치켜들었다가 왼쪽 아래로 벤다. 0.25~0.36초에 날이 지나간다"""
    K = lambda *v: curve(t, list(zip((0, .33, .52, .66, 1), v))); p = hover(0)
    p.move('body', 0, K(0, .25, -.55, -.5, 0), K(0, .15, -.1, -.1, 0)).set('body', K(20, 2, 46, 48, 20), 0, K(8, -42, 42, 48, 8)).set('head', K(-17, -6, -40, -42, -17), 0, K(-8, 34, -32, -36, -8))
    p.set('tail', K(-8, 14, -26, -28, -8)).set('tail2', K(8, 24, -14, -18, 8)).set('tail3', K(14, 30, -12, -20, 14)).add('waist', K(0, 6, -10, -10, 0))
    p.set('upper_L', K(14, -50, 44, 48, 14), K(-16, -20, -34, -34, -16)).set('fore_L', K(-34, -50, -20, -20, -34)).lr('fin', K(0, 14, -22, -18, 0), K(-6, -20, 4, 4, -6))
    return wrist(p, K(-1.72, -2.0, -.35, -.1, -1.72), K(-.35, .2, -1.75, -1.35, -.35), K(4.1, 7.35, 5.2, 4.3, 4.1)).face('blade', K(30, -118, 26, 44, 30), K(0, -18, -30, -34, 0), K(14, -20, 46, 72, 14))


def down(t):
    a, b, c = curve(t, [(0, 0), (.14, -.3), (.5, .85), (1, 1)]), smooth(t * 1.6 - .2), smooth(t * 1.5 - .45); tw = math.sin(t * 46) * max(0, 1 - t * 1.8) * 3; p = hover(0)
    p.move('body', 0, .1 * a, -.5 * b).add('body', 22 * a + tw, -24 * b, -16 * b + tw).add('head', 42 * b, -8 * c, 16 * c).add('waist', -14 * b).add('tail', -20 * b).add('tail2', -30 * c).add('tail3', -36 * c)
    p.set('upper_L', mix(14, -36, b), mix(-16, -8, b)).set('fore_L', mix(-34, -12, b)).add('fin_L', 30 * b, 10 * c).add('fin_R', 18 * c, -24 * b)
    return wrist(p, mix(-1.72, -1.35, b), mix(-.35, -1.0, b), mix(4.1, 3.5, b)).face('blade', mix(30, 92, c), 0, mix(14, -10, c))


CLIPS = {'Hover': (hover, 72), 'Fly': (fly, 48), 'Aim': (aim, 60), 'Hit': (hit, 12), 'Slash': (slash, 21), 'Down': (down, 48)}
