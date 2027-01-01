"""무기 4종(빔 라이플, 기관포, 미사일 포드, 빔 검 손잡이)을 만들어 GLB로 내보낸다.
blender -b --factory-startup -P assets/weapons/scripts/build.py -- [--only 이름] [--preview 폴더]

메카의 하드서피스 도구(assets/mech/scripts/hs.py)를 다시 쓴다. 좌표는 Blender 기준 Z가 위, 정면 -Y.
라이플·기관포·검의 원점은 손잡이, 포드의 원점은 어깨에 얹는 바닥이다. 총구는 FX_Muzzle_* 빈 노드다.
텍스처를 굽지 않고 색 견본(팔레트) 텍스처 하나를 모든 무기가 같은 방식으로 참조한다. 베벨 면은 마모 색을 쓴다.
"""
import bpy, bmesh, sys, os, math, argparse
from mathutils import Vector, Matrix, Euler

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, os.path.join(REPO, 'assets', 'mech', 'scripts'))
import hs
from hs import V, M, MATS, box, loft, sec, plate, lathe, add, cyl, bolt, hub, vent, tube, glyphs, inset, groove, facing

R = lambda x=0, y=0, z=0: Euler((math.radians(x), math.radians(y), math.radians(z)))

# 이름: (색(선형), 금속도, 거칠기, 마모 색, 발광색, 발광 세기 0..1)
PALETTE = {
    'white':  ((.5, .515, .52), 0, .42, (.62, .63, .64), None, 0),
    'dark':   ((.052, .062, .078), .25, .46, (.22, .23, .25), None, 0),
    'accent': ((.66, .105, .012), 0, .4, (.8, .32, .14), None, 0),
    'frame':  ((.085, .088, .095), .85, .48, (.3, .3, .31), None, 0),
    'steel':  ((.46, .46, .47), 1, .27, (.7, .7, .7), None, 0),
    'glow':   ((.02, .1, .13), 0, .3, None, (.12, .8, 1.), 1.),
    'burner': ((.05, .03, .02), .3, .5, None, (1., .36, .08), .55),
    'visor':  ((.006, .012, .018), .4, .08, None, None, 0),
    'decal':  ((.045, .05, .06), 0, .5, None, None, 0),
    'gray':   ((.17, .195, .225), .1, .44, (.42, .44, .46), None, 0),
}


def rail(pts, a, b, mat, ch=.025, shrink=.93, module='w', group='body', x=0., post=None, bv=.012):
    """(y, z) 옆모습을 X로 뽑은 판"""
    return add(plate(pts, 'X', a, b, ch, shrink), module, group, mat, bv, post=post, xf=Matrix.Translation((x, 0, 0)) if x else None)


def ring(module, group, at, d, r, w, mat='steel'):
    """축에 끼우는 링"""
    a = V(*at); d = V(*d).normalized()
    cyl(module, group, a - d * w / 2, a + d * w / 2, r, mat, 24, .008)


def text(module, group, s, at, size, rot):
    """평평한 면에 얹는 표식 글자. rot는 글자 평면의 오일러 각"""
    xf = Matrix.Translation(at) @ rot.to_matrix().to_4x4()
    bm = bmesh.new(); cache = {}
    for poly in glyphs(s, size):
        keys = list(dict.fromkeys((round(a, 5), round(b, 5)) for a, b in poly))
        vs = [cache.get(k) or cache.setdefault(k, bm.verts.new(xf @ V(*k, .0015))) for k in keys]
        if len(vs) > 2 and not bm.faces.get(vs): bm.faces.new(vs)
    return add(bm, module, group, 'decal', 0)


# ---------- 빔 라이플: 위아래 두 갈래 레일 사이에 빛나는 방출기 ----------
def rifle():
    m, g, z = 'rifle', 'body', .46
    # 손잡이와 방아쇠울
    add(loft([sec(-.3, .065, -.02, .17, .02, .03), sec(-.05, .075, -.08, .11, .02, .03), sec(.27, .085, -.13, .09, .02, .02)]), m, g, 'dark', .012,
        post=lambda b: [groove(b, (0, 0, k), (0, .25, 1), .016, .012) for k in (-.18, -.09, 0)])
    tube(m, g, [(0, -.1, .22), (0, -.3, .12), (0, -.27, -.04), (0, -.08, -.08)], .018, ribs=False)
    # 몸통
    body = [(.62, .3), (.72, .5), (.55, .66), (.05, .72), (-.55, .7), (-.92, .6), (-.92, .34), (-.6, .24), (.3, .2)]
    rail(body, -.13, .13, 'frame', module=m, post=lambda b: groove(b, (0, -.2, 0), (0, 1, .35), .018, .02))
    # 옆 장갑판
    for s in (-1, 1):
        rail([(.5, .36), (.56, .56), (.3, .65), (-.5, .64), (-.78, .54), (-.66, .34), (.08, .3)], s * .12, s * .19, 'white', module=m,
             post=lambda b, s=s: (inset(b, facing((s, 0, 0), .9, .08), .045, -.014, 'white', 'dark'), groove(b, (0, -.12, 0), (0, 1, -.6), .016, .014)))
        for y in (-.55, .4): bolt(m, g, (s * .19, y, .42 if y > 0 else .57), (s, 0, 0), .02)
    text(m, g, 'LUMEN-7', (-.197, -.3, .46), .085, R(90, 0, -90))
    # 에너지 셀: 뒤쪽 원통과 빛나는 띠
    cyl(m, g, (0, .5, .48), (0, 1.0, .48), .15, 'dark', 24, .015)
    for y in (.66, .78, .9): ring(m, g, (0, y, .48), (0, 1, 0), .158, .035, 'glow')
    hub(m, g, (0, 1.0, .48), (0, 1, 0), .13, .05, 'gray', 'steel', True)
    # 총열: 위아래 레일
    top = [(-.85, .72), (-1.3, .75), (-2.45, .66), (-2.62, .575), (-2.3, .55), (-.85, .57)]
    bot = [(-.85, .35), (-2.1, .37), (-2.42, .345), (-2.3, .25), (-1.3, .2), (-.85, .23)]
    rail(top, -.085, .085, 'white', module=m, post=lambda b: (groove(b, (0, -1.5, 0), (0, 1, -.5), .018, .016), groove(b, (0, -2.05, 0), (0, 1, -.5), .018, .016)))
    rail(bot, -.075, .075, 'dark', module=m, post=lambda b: groove(b, (0, -1.7, 0), (0, 1, .5), .018, .016))
    for s in (-1, 1):
        rail([(-1.0, .68), (-1.75, .675), (-1.95, .625), (-1.0, .61)], s * .082, s * .12, 'accent', .01, .9, module=m)
    # 방출기: 빛나는 심과 코일
    cyl(m, g, (0, -.85, z), (0, -1.95, z), .042, 'glow', 16, .006)
    for i, y in enumerate((-1.05, -1.27, -1.49, -1.71)):
        ring(m, g, (0, y, z), (0, 1, 0), .105 - i * .008, .075, 'steel' if i % 2 == 0 else 'frame')
    ring(m, g, (0, -.92, z), (0, 1, 0), .15, .12, 'dark')
    # 조준기
    add(box(V(0, -.18, .8), (.14, .5, .13)), m, g, 'dark', .02)
    add(box(V(0, .12, .75), (.08, .2, .1)), m, g, 'frame', .012)
    cyl(m, g, (0, -.42, .81), (0, -.47, .81), .05, 'steel', 16, .006)
    cyl(m, g, (0, -.455, .81), (0, -.48, .81), .034, 'glow', 16, 0)
    vent(m, g, (.195, .22, .47), (.26, .04, .18), 3, rot=R(0, 0, 90))
    return [('FX_Muzzle_Rifle', (0, -2.55, z))], None


# ---------- 기관포: 3총열 회전식과 옆구리 드럼 탄창. 드럼은 몸 바깥(-X)에 둔다 ----------
def cannon():
    m, g, z = 'cannon', 'body', .44
    add(loft([sec(-.3, .07, -.03, .18, .02, .03), sec(-.02, .08, -.09, .12, .02, .03), sec(.25, .09, -.13, .11, .02, .02)]), m, g, 'dark', .012,
        post=lambda b: [groove(b, (0, 0, k), (0, .25, 1), .016, .012) for k in (-.17, -.08, .01)])
    tube(m, g, [(0, -.1, .2), (0, -.3, .1), (0, -.27, -.05), (0, -.07, -.1)], .02, ribs=False)
    body = [(.66, .28), (.74, .62), (.56, .76), (-.56, .76), (-.72, .64), (-.72, .24), (-.5, .18), (.5, .18)]
    rail(body, -.21, .21, 'gray', .05, .9, module=m, bv=.025,
         post=lambda b: (inset(b, facing((1, 0, 0), .9, .2), .09, -.022, 'dark', 'frame'), groove(b, (0, -.36, 0), (0, 1, 0), .024, .026)))
    # 위 덮개와 운반 손잡이
    add(loft([sec(.74, .17, -.52, .5, .07, .1), sec(.86, .13, -.46, .36, .06, .1)]), m, g, 'white', .02,
        post=lambda b: (inset(b, facing((0, 0, 1), .9, .1), .05, -.014, 'accent', 'frame'),))
    tube(m, g, [(0, -.3, .86), (0, -.28, .99), (0, .14, .99), (0, .18, .86)], .03)
    # 뒤 완충기
    add(loft([sec(.3, .14, .66, .86, .04, .06), sec(.62, .15, .66, .92, .04, .08), sec(.7, .1, .66, .84, .03, .05)]), m, g, 'dark', .018)
    for s in (-.09, .09): cyl(m, g, (s, .62, .36), (s, .96, .36), .045, 'steel', 14, .008, 3)
    # 드럼 탄창과 급탄로
    cyl(m, g, (-.24, -.06, .36), (-.58, -.06, .36), .36, 'white', 40, .03)
    hub(m, g, (-.58, -.06, .36), (-1, 0, 0), .25, .06, 'dark', 'accent')
    ring(m, g, (-.41, -.06, .36), (1, 0, 0), .372, .07, 'frame')
    for i in range(6):
        a = math.tau * i / 6 + .5
        bolt(m, g, (-.58, -.06 + math.cos(a) * .3, .36 + math.sin(a) * .3), (-1, 0, 0), .025)
    add(box(V(-.26, -.06, .68), (.2, .34, .14)), m, g, 'frame', .02)
    text(m, g, 'PK-30', (.215, .14, .58), .09, R(90, 0, 90))
    # 총열 뿌리
    cyl(m, g, (0, -.72, z), (0, -1.02, z), .215, 'frame', 28, .02, 3)
    ring(m, g, (0, -1.04, z), (0, 1, 0), .2, .07, 'accent')
    for s in (-1, 1): cyl(m, g, (s * .17, -.6, .22), (s * .1, -1.5, .22), .035, 'steel', 12, .006)
    add(box(V(0, -1.5, .25), (.26, .1, .1)), m, g, 'dark', .015)
    # 회전 총열
    for i in range(3):
        a = math.tau * i / 3 + math.pi / 2
        x, dz = math.cos(a) * .1, math.sin(a) * .1
        cyl(m, 'spin', (x, -1.0, z + dz), (x, -2.28, z + dz), .056, 'frame', 16, .008)
        cyl(m, 'spin', (x, -2.2, z + dz), (x, -2.34, z + dz), .072, 'dark', 16, .008)
        cyl(m, 'spin', (x, -2.335, z + dz), (x, -2.345, z + dz), .032, 'burner', 12, 0)
    for y, mat in ((-1.5, 'dark'), (-2.08, 'steel')): ring(m, 'spin', (0, y, z), (0, 1, 0), .185, .09, mat)
    cyl(m, 'spin', (0, -1.0, z), (0, -2.1, z), .04, 'steel', 12, .006)
    return [('FX_Muzzle_Cannon', (0, -2.38, z))], (0, 0, z)


# ---------- 미사일 포드: 어깨 위 6연장 ----------
def pod():
    m, g = 'pod', 'body'
    # 받침과 회전축
    cyl(m, g, (0, .05, -.04), (0, .05, .14), .24, 'frame', 28, .02, 2)
    add(box(V(0, .05, .17), (.5, .62, .12)), m, g, 'dark', .025)
    shell = [(-.5, .2), (.5, .2), (.6, .34), (.6, .84), (.42, .98), (-.42, .98), (-.6, .84), (-.6, .34)]
    add(plate(shell, 'Y', -.52, .56, .07, .92, .99), m, g, 'white', .025,
        post=lambda b: (inset(b, facing((1, 0, 0), .9, .1), .08, -.022, 'gray', 'dark'), inset(b, facing((-1, 0, 0), .9, .1), .08, -.022, 'gray', 'dark'),
                        inset(b, facing((0, 0, 1), .9, .2), .09, -.02, 'white', 'dark'), groove(b, (0, .2, 0), (0, 1, 0), .022, .024)))
    # 앞면 발사판
    add(box(V(0, -.545, .59), (1.04, .05, .66)), m, g, 'dark', .02)
    muzzles = []
    for row, zz in enumerate((.75, .43)):
        for col, x in enumerate((-.33, 0, .33)):
            prof = [(.148, 0), (.148, .075), (.118, .085), (.108, .02), (0, .02)]
            bm, rows = lathe(prof, 20, (x, -.56, zz), (0, -1, 0))
            for i, r in enumerate(rows):
                for f in r: f.material_index = M['steel' if i < 2 else 'frame']
            add(bm, m, g, 'steel', .006, 1, keep=True)
            cyl(m, g, (x, -.575, zz), (x, -.6, zz), .06, 'accent', 14, .006)
            cyl(m, g, (x, -.598, zz), (x, -.61, zz), .026, 'burner', 10, 0)
            muzzles.append((f'FX_Muzzle_Pod_{row * 3 + col}', (x, -.66, zz)))
    # 위 장갑 챙과 센서
    add(plate([(-.46, .98), (.46, .98), (.36, 1.08), (-.36, 1.08)], 'Y', -.6, .2, .04, .94), m, g, 'accent', .018,
        post=lambda b: inset(b, facing((0, 0, 1), .9, .1), .05, -.016, 'accent', 'frame'))
    add(box(V(.3, .34, 1.04), (.2, .26, .14)), m, g, 'dark', .025)
    cyl(m, g, (.3, .215, 1.04), (.3, .19, 1.04), .045, 'glow', 14, 0)
    # 뒤 배기구
    for x in (-.28, .28): vent(m, g, (x, .57, .6), (.38, .07, .42), 4, rot=R(0, 0, 180))
    text(m, g, 'MP-6', (.607, -.12, .58), .12, R(90, 0, 90))
    return muzzles, None


# ---------- 빔 검 손잡이: 칼등 쪽 레일이 길게 나온 외날 절단기. 칼날은 게임에서 빛으로 그린다 ----------
# 칼날은 정면(-Y)으로 뻗고 날은 아래(-Z), 칼등은 위(+Z)다
def saber():
    m, g = 'saber', 'body'
    # 쥐는 자리
    add(loft([[V(x, -.36, z) for x, z in P] for P in [[(-.05, -.11), (.05, -.11), (.085, -.06), (.085, .06), (.05, .11), (-.05, .11), (-.085, .06), (-.085, -.06)]]]
             + [[V(x, .36, z) for x, z in [(-.05, -.12), (.05, -.12), (.09, -.06), (.09, .06), (.05, .12), (-.05, .12), (-.09, .06), (-.09, -.06)]]]),
        m, g, 'dark', .012, post=lambda b: [groove(b, (0, k, 0), (0, 1, .35), .022, .014) for k in (-.27, -.18, -.09, 0, .09, .18, .27)])
    # 뒤쪽 에너지 셀과 마개
    cyl(m, g, (0, .36, 0), (0, .46, 0), .135, 'frame', 24, .012)
    cyl(m, g, (0, .46, 0), (0, .82, 0), .118, 'white', 24, .014)
    for y in (.54, .64, .74): ring(m, g, (0, y, 0), (0, 1, 0), .125, .03, 'burner')
    hub(m, g, (0, .82, 0), (0, 1, 0), .13, .07, 'dark', 'accent')
    # 손을 가리는 보호대: 날 쪽으로 꺾여 셀까지 이어진다
    guard = [(-.5, -.1), (-.58, -.3), (-.42, -.5), (.18, -.5), (.44, -.3), (.46, -.12), (.38, -.12), (.35, -.26), (.13, -.41), (-.38, -.41), (-.47, -.27), (-.42, -.1)]
    rail(guard, -.05, .05, 'gray', .015, .97, module=m)
    rail([(-.36, -.47), (.12, -.47), (.2, -.53), (.12, -.57), (-.4, -.57), (-.47, -.52)], -.075, .075, 'white', .02, .94, module=m,
         post=lambda b: groove(b, (0, -.13, 0), (0, 1, .5), .018, .014))
    # 방출기 몸통
    body = [(-.36, -.13), (-.36, .16), (-.48, .24), (-.92, .25), (-1.0, .16), (-.98, -.12), (-.86, -.2), (-.5, -.2)]
    rail(body, -.13, .13, 'frame', .03, .92, module=m, post=lambda b: groove(b, (0, -.62, 0), (0, 1, .2), .02, .02))
    for s in (-1, 1):
        rail([(-.46, -.1), (-.46, .15), (-.55, .2), (-.86, .2), (-.8, -.13), (-.54, -.14)], s * .12, s * .18, 'white', module=m,
             post=lambda b, s=s: inset(b, facing((s, 0, 0), .9, .03), .035, -.014, 'white', 'dark'))
        rail([(-.84, .19), (-.93, .19), (-.9, -.1), (-.81, -.1)], s * .125, s * .165, 'accent', .01, .95, module=m)
        for y, z in ((-.52, .12), (-.52, -.08)): bolt(m, g, (s * .172, y, z), (s, 0, 0), .018)
        vent(m, g, (s * .172, -.66, .03), (.17, .03, .16), 4, rot=R(0, 0, 90 * s))
    # 방출구: 안쪽이 달아오른 슬롯
    add(box(V(0, -1.0, 0), (.15, .05, .27)), m, g, 'steel', .012)
    add(box(V(0, -1.022, 0), (.09, .03, .2)), m, g, 'burner', 0)
    # 칼등 레일: 칼날의 뒤를 받치며 길게 뻗는다
    spine = [(-.5, .22), (-.5, .31), (-.7, .36), (-1.5, .31), (-2.02, .215), (-2.08, .18), (-1.9, .175), (-.98, .2)]
    rail(spine, -.06, .06, 'white', .018, .9, module=m, post=lambda b: [groove(b, (0, k, 0), (0, 1, -.6), .018, .014) for k in (-1.12, -1.45)])
    rail([(-1.0, .2), (-1.88, .178), (-1.84, .15), (-1.0, .155)], -.035, .035, 'burner', .008, .95, module=m, bv=.004)
    rail([(-.72, .33), (-1.02, .345), (-1.06, .395), (-.78, .4)], -.045, .045, 'accent', .012, .9, module=m)
    # 아래쪽 짧은 받침
    rail([(-.88, -.2), (-1.0, -.12), (-1.2, -.15), (-1.26, -.19), (-1.1, -.25), (-.9, -.27)], -.05, .05, 'dark', .014, .9, module=m)
    text(m, g, 'KARN-1', (-.0765, .02, -.52), .06, R(90, 0, -90))
    return [], None


def palette_material():
    n = len(MATS); cell = 4
    srgb = lambda c: c * 12.92 if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055

    def image(name, fn, encode):
        im = bpy.data.images.new(name, n * cell, 2 * cell, alpha=False)
        im.colorspace_settings.name = 'sRGB' if encode else 'Non-Color'
        px = []
        for y in range(2 * cell):
            for x in range(n * cell):
                c = fn(MATS[x // cell], y // cell)
                px += [*(srgb(v) if encode else v for v in c), 1.]
        im.pixels = px; im.pack()
        return im

    base = image('weapon_base', lambda k, worn: PALETTE[k][3] if worn and PALETTE[k][3] else PALETTE[k][0], True)
    orm = image('weapon_orm', lambda k, worn: (1., max(.22, PALETTE[k][2] - .12 * worn), min(1., PALETTE[k][1] + .5 * worn * (PALETTE[k][3] is not None))), False)
    emit = image('weapon_emit', lambda k, worn: tuple(v * PALETTE[k][5] for v in PALETTE[k][4]) if PALETTE[k][4] else (0, 0, 0), True)

    mat = bpy.data.materials.new('Weapon'); mat.use_nodes = True
    nt = mat.node_tree; b = nt.nodes['Principled BSDF']; L = nt.links.new
    def tex(im):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; t.interpolation = 'Closest'; return t.outputs[0]
    L(tex(base), b.inputs['Base Color'])
    sp = nt.nodes.new('ShaderNodeSeparateColor'); L(tex(orm), sp.inputs[0])
    L(sp.outputs[1], b.inputs['Roughness']); L(sp.outputs[2], b.inputs['Metallic'])
    L(tex(emit), b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 4
    return mat


def to_palette(ob, mat):
    """면의 재질 번호와 마모 여부를 팔레트 UV로 바꾸고 재질을 하나로 합친다"""
    me = ob.data; n = len(MATS)
    names = [s.name.split('.')[0] for s in me.materials]
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    uv = me.uv_layers.new(name='UVMap').data
    wear = me.attributes.get('wear')
    for p in me.polygons:
        name = names[p.material_index]
        worn = 1 if wear and wear.data[p.index].value > .5 and PALETTE[name][3] else 0
        for li in p.loop_indices: uv[li].uv = ((MATS.index(name) + .5) / n, .25 + .5 * worn)
    me.materials.clear(); me.materials.append(mat)
    me.polygons.foreach_set('material_index', [0] * len(me.polygons))
    if 'wear' in me.attributes: me.attributes.remove(me.attributes['wear'])


def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.object
    wn = o.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 80
    bpy.ops.object.modifier_apply(modifier='WN')
    o.name = o.data.name = name
    return o


def empty(name, at, parent, rot=None):
    e = bpy.data.objects.new(name, None); e.empty_display_size = .15
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    e.location = at
    if rot: e.rotation_mode = 'QUATERNION'; e.rotation_quaternion = rot
    return e


def build(fn, mat):
    name = fn.__name__
    hs.PARTS.clear()
    muzzles, spin = fn()
    root = empty(name, (0, 0, 0), None)
    groups = {}
    for ob, _, group in hs.PARTS: groups.setdefault(group, []).append(ob)
    objects = [root]
    for group, obs in groups.items():
        o = join(obs, f'{name}_{group}')
        to_palette(o, mat)
        if group == 'spin':
            # 압축 단계의 양자화가 메시 노드의 변환을 바꾸므로 회전축은 빈 노드로 따로 둔다
            pivot = empty('Spin', spin, root)
            o.data.transform(Matrix.Translation(-V(*spin)))
            o.parent = pivot
            objects += [pivot, o]
        else:
            o.parent = root
            objects.append(o)
    # Blender의 로컬 -Z가 glTF의 로컬 -Y(발사 방향)가 된다
    aim = V(0, 0, -1).rotation_difference(V(0, -1, 0))
    objects += [empty(n, at, root, aim) for n, at in muzzles]
    return objects


def preview(out, groups):
    s = bpy.context.scene
    s.render.engine = 'BLENDER_EEVEE'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.16, .18, .22, 1)
    for loc, power in (((-6, -6, 8), 900), ((7, -2, 3), 350), ((0, 7, 5), 500)):
        l = bpy.data.lights.new('l', 'AREA'); l.size = 4; l.energy = power
        o = bpy.data.objects.new('l', l); s.collection.objects.link(o); o.location = loc
        o.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.type = 'ORTHO'
    s.render.resolution_x, s.render.resolution_y = 1400, 900
    for i, objs in enumerate(groups): objs[0].location = (0, 0, ((len(groups) - 1) / 2 - i) * 1.5)
    for tag, loc, scale in (('side', (-10, -.6, 0), 1.75 * (len(groups) + 1)), ('q', (-7, -8, 4), 1.85 * (len(groups) + 1))):
        cam.location = loc; cam.data.ortho_scale = scale
        cam.rotation_euler = (Vector((0, -.6, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        s.render.filepath = os.path.join(out, f'weapons_{tag}.png')
        bpy.ops.render.render(write_still=True)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--preview'); ap.add_argument('--only')
    args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = palette_material()
    out = os.path.join(REPO, 'assets', 'weapons', 'glb'); os.makedirs(out, exist_ok=True)
    groups = []
    for fn in (rifle, cannon, pod, saber):
        if args.only and fn.__name__ != args.only: continue
        objs = build(fn, mat); groups.append(objs)
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{fn.__name__}.glb'), export_format='GLB', use_selection=True,
                                  export_yup=True, export_apply=False, export_tangents=False, export_animations=False)
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs if o.type == 'MESH')
        print('WEAPON', fn.__name__, 'TRIS', tris, flush=True)
    if args.preview: preview(args.preview, groups)


main()
