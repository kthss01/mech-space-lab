"""비행선용 절차적 PBR 재질. 메카의 재질과 같은 원리를 쓰되 무늬 크기를 30m 기체에 맞추고
판마다 다른 색조, 진행 방향으로 흐른 얼룩, 엔진 둘레 그을음, 경고 띠를 더한다."""
import bpy

# 이름: (색, 금속도, 거칠기, 마모 시 드러나는 색, 마모 세기, 발광색, 발광 세기)
SPEC = {
    'white':  ((.5, .51, .5), .0, .46, (.3, .31, .32), .8, None, 0),
    'gray':   ((.15, .175, .2), .1, .48, (.4, .41, .42), .8, None, 0),
    'dark':   ((.045, .054, .068), .25, .5, (.34, .35, .37), .75, None, 0),
    'accent': ((.62, .1, .014), .0, .43, (.33, .32, .31), .85, None, 0),
    'frame':  ((.06, .063, .07), .7, .52, (.36, .36, .37), .6, None, 0),
    'steel':  ((.42, .42, .43), 1., .3, (.65, .65, .65), .4, None, 0),
    'heat':   ((.27, .215, .19), .9, .4, (.3, .27, .25), .4, None, 0),
    'cushion': ((.09, .06, .045), .0, .75, (.16, .12, .1), .4, None, 0),
    'hazard': ((.68, .4, .03), .0, .5, (.3, .3, .3), .9, None, 0),
    'visor':  ((.006, .012, .018), .4, .08, None, 0, None, 0),
    'decal':  ((.045, .05, .06), .0, .5, None, 0, None, 0),
    'glow':   ((.02, .1, .13), .0, .3, None, 0, (.12, .8, 1.), 5.),
    'screen': ((.01, .03, .04), .0, .2, None, 0, (.1, .5, .62), 1.5),
    'burner': ((.05, .03, .02), .3, .5, None, 0, (1., .36, .08), 2.2),
    'lamp':   ((.6, .6, .55), .0, .2, None, 0, (1., .9, .72), 5.),
    'navred': ((.3, .01, .01), .0, .2, None, 0, (1., .03, .02), 5.),
    'navgreen': ((.01, .25, .05), .0, .2, None, 0, (.03, 1., .2), 5.),
}


def create(ao_image=None):
    """ao_image: 먼저 구운 AO. 있으면 틈새 오염에 쓴다"""
    for name, (col, metal, rough, wear_col, wear, emi, estr) in SPEC.items():
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
        nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
        def put(sock, v):
            if isinstance(v, tuple): sock.default_value = (*v, 1)[:len(sock.default_value)]
            elif isinstance(v, (int, float)): sock.default_value = v
            else: L(v, sock)
        def op(kind, a, b=None, clamp=False):
            n = N('ShaderNodeMath'); n.operation = kind; n.use_clamp = clamp; put(n.inputs[0], a)
            if b is not None: put(n.inputs[1], b)
            return n.outputs[0]
        def rng(v, a, b, c=0., d=1.):
            n = N('ShaderNodeMapRange'); L(v, n.inputs[0])
            for i, k in enumerate((a, b, c, d)): n.inputs[i + 1].default_value = k
            return n.outputs[0]
        def mix(f, a, b):
            n = N('ShaderNodeMix'); n.data_type = 'RGBA'; put(n.inputs[0], f); put(n.inputs[6], a); put(n.inputs[7], b); return n.outputs[2]
        out = N('ShaderNodeOutputMaterial'); out.name = 'OUT'
        bsdf = N('ShaderNodeBsdfPrincipled'); bsdf.name = 'BSDF'; L(bsdf.outputs[0], out.inputs[0])
        pos = N('ShaderNodeNewGeometry').outputs['Position']
        def noise(scale, detail=4, rough_=.55, stretch=None):
            v = pos
            if stretch: s = N('ShaderNodeVectorMath'); s.operation = 'MULTIPLY'; L(pos, s.inputs[0]); s.inputs[1].default_value = stretch; v = s.outputs[0]
            n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough_
            L(v, n.inputs['Vector']); return n.outputs[0]
        base, metal_o, rough_o, bump = col, metal, rough, None
        if wear_col:
            attr = lambda k: (lambda n: (setattr(n, 'attribute_name', k), n.outputs['Fac'])[1])(N('ShaderNodeAttribute'))
            edge, tone_p = attr('wear'), attr('tone')
            xyz = N('ShaderNodeSeparateXYZ'); L(pos, xyz.inputs[0]); X, Y, Z = xyz.outputs
            if name == 'hazard':   # 사선 경고 띠
                k = op('FRACT', op('MULTIPLY', op('ADD', op('ADD', op('ABSOLUTE', X), Y), Z), 1.9)); base = mix(op('GREATER_THAN', k, .5), col, (.03, .032, .036))
            if ao_image: im = N('ShaderNodeTexImage'); im.image = ao_image; cav = rng(im.outputs[0], .72, .1)
            else: cav = rng(X, 1e6, 1e6 + 1)
            n1, n2, fine = noise(3.2, 7, .7), noise(.55, 4), noise(26, 3, .6)
            flow = noise(1, 5, .62, (3.4, .32, 3.4)); drip = noise(1, 5, .6, (5, 5, .45))
            open_ = rng(cav, .0, .5, 1, 0)
            chip = rng(op('ADD', op('MULTIPLY', edge, .4), op('MULTIPLY', n1, .9)), .84, .91)     # 모서리 도막 벗겨짐
            chip = op('MULTIPLY', op('MULTIPLY', chip, open_), wear)
            chip = op('MAXIMUM', chip, op('MULTIPLY', rng(noise(8, 6, .75), .735, .77), .5 * wear))   # 평면의 드문 긁힘
            tone = op('MULTIPLY', rng(n2, .3, .7, .88, 1.08), rng(tone_p, 0, 1, .84, 1.1))
            c = N('ShaderNodeVectorMath'); c.operation = 'SCALE'; put(c.inputs[0], base if not isinstance(base, tuple) else col); L(tone, c.inputs['Scale'])
            grime = op('ADD', op('MULTIPLY', cav, .6), op('ADD', op('MULTIPLY', rng(flow, .5, .74), .42), op('MULTIPLY', rng(drip, .56, .8), .2)), True)
            soot = op('MULTIPLY', rng(Y, 7.6, 11.5), rng(op('ADD', n2, op('MULTIPLY', n1, .4)), .45, .85, .25, .85))   # 엔진 쪽 그을음
            soot = op('MULTIPLY', soot, .45 if name in ('heat', 'steel') else 1.)
            soot = op('MAXIMUM', soot, op('MULTIPLY', rng(Y, -13.2, -15.6), .3))
            belly = op('MULTIPLY', rng(Z, 3.6, 2.2), rng(n1, .4, .7, .12, .45))                                # 착륙 먼지
            dirt = tuple(v * .2 + .012 for v in col)
            base = mix(op('MULTIPLY', soot, .8), mix(grime, c.outputs[0], dirt), (.022, .02, .019))
            base = mix(op('MULTIPLY', belly, .6), base, (.13, .105, .08)); base = mix(chip, base, wear_col)
            metal_o = op('ADD', metal, op('MULTIPLY', chip, .9 * (1 - metal)), True)
            r = op('ADD', rng(n1, .3, .7, rough - .07, rough + .11), op('MULTIPLY', op('MAXIMUM', grime, soot), .28)); rough_o = op('SUBTRACT', r, op('MULTIPLY', chip, .12), True)
            bump = op('ADD', op('MULTIPLY', chip, -.5), op('MULTIPLY', fine, .1))
        put(bsdf.inputs['Base Color'], base); put(bsdf.inputs['Metallic'], metal_o); put(bsdf.inputs['Roughness'], rough_o)
        if bump is not None:
            b = N('ShaderNodeBump'); b.inputs['Strength'].default_value = .3; b.inputs['Distance'].default_value = .015; L(bump, b.inputs['Height']); L(b.outputs[0], bsdf.inputs['Normal'])
        if emi: bsdf.inputs['Emission Color'].default_value = (*emi, 1); bsdf.inputs['Emission Strength'].default_value = estr


def glass():
    """조종석 유리. 베이크하지 않고 그대로 내보낸다"""
    m = bpy.data.materials.get('Glass') or bpy.data.materials.new('Glass'); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (.3, .46, .5, 1); b.inputs['Metallic'].default_value = 1.; b.inputs['Roughness'].default_value = .05; b.inputs['Alpha'].default_value = .42   # 반사까지 불투명도만큼 줄어들므로 코팅 유리처럼 금속으로 둔다
    m.surface_render_method = 'BLENDED'; m.use_backface_culling = True
    return m
