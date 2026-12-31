"""절차적 PBR 재질. 모서리 마모, 틈새 오염, 색 편차를 넣고 bake.py가 텍스처로 굽는다."""
import bpy

# 이름: (색, 금속도, 거칠기, 마모 시 드러나는 색, 마모 세기, 발광색, 발광 세기)
SPEC = {
    'white':  ((.5, .515, .52), .0, .42, (.33, .34, .35), .8, None, 0),
    'dark':   ((.052, .062, .078), .25, .46, (.36, .37, .39), .75, None, 0),
    'gray':   ((.17, .195, .225), .1, .44, (.4, .41, .42), .8, None, 0),
    'accent': ((.66, .105, .012), .0, .4, (.35, .34, .33), .85, None, 0),
    'frame':  ((.085, .088, .095), .85, .48, (.38, .38, .39), .7, None, 0),
    'steel':  ((.46, .46, .47), 1., .27, (.7, .7, .7), .4, None, 0),
    'glow':   ((.02, .1, .13), .0, .3, None, 0, (.12, .8, 1.), 5.),
    'burner': ((.05, .03, .02), .3, .5, None, 0, (1., .36, .08), 2.2),
    'visor':  ((.006, .012, .018), .4, .08, None, 0, None, 0),
    'decal':  ((.045, .05, .06), .0, .5, None, 0, None, 0),
}


def palette(over):
    """기체별 색. 예: {'white': (r, g, b)} 또는 {'glow': {'emi': (r, g, b)}}"""
    for k, v in over.items():
        c, me, ro, wc, w, e, es = SPEC[k]
        if isinstance(v, dict): SPEC[k] = (v.get('col', c), v.get('metal', me), v.get('rough', ro), v.get('wear_col', wc), v.get('wear', w), v.get('emi', e), v.get('emi_str', es))
        else: SPEC[k] = (v, me, ro, wc, w, e, es)


def create(ao_image=None):
    """ao_image: 먼저 구운 AO. 있으면 틈새 오염에 쓴다"""
    for name, (col, metal, rough, wear_col, wear, emi, estr) in SPEC.items():
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
        nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
        def math_(op, a, b=None, clamp=False):
            n = N('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
            for i, v in enumerate((a, b)):
                if v is None: continue
                if isinstance(v, (int, float)): n.inputs[i].default_value = v
                else: L(v, n.inputs[i])
            return n.outputs[0]
        def rng(v, a, b, c=0., d=1.):
            n = N('ShaderNodeMapRange'); L(v, n.inputs[0])
            for i, k in enumerate((a, b, c, d)): n.inputs[i + 1].default_value = k
            return n.outputs[0]
        def mix(f, a, b):
            n = N('ShaderNodeMix'); n.data_type = 'RGBA'
            for sock, v in ((n.inputs[0], f), (n.inputs[6], a), (n.inputs[7], b)):
                if isinstance(v, tuple): sock.default_value = (*v, 1)
                elif isinstance(v, (int, float)): sock.default_value = v
                else: L(v, sock)
            return n.outputs[2]
        out = N('ShaderNodeOutputMaterial'); out.name = 'OUT'
        bsdf = N('ShaderNodeBsdfPrincipled'); bsdf.name = 'BSDF'; L(bsdf.outputs[0], out.inputs[0])
        pos = N('ShaderNodeNewGeometry')
        def noise(scale, detail=4, rough_=.55, vec=None):
            n = N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough_
            L(vec or pos.outputs['Position'], n.inputs['Vector']); return n.outputs[0]
        base, metal_o, rough_o = col, metal, rough
        bump_h = None
        if wear_col:
            at = N('ShaderNodeAttribute'); at.attribute_name = 'wear'; edge = at.outputs['Fac']
            if ao_image:
                im = N('ShaderNodeTexImage'); im.image = ao_image; cav = rng(im.outputs[0], .75, .12)
            else: cav = rng(pos.outputs['Position'], 1e6, 1e6 + 1)
            n1 = noise(15, 6, .72); n2 = noise(2.1, 3); n3 = noise(60, 3, .6)
            st = N('ShaderNodeVectorMath'); st.operation = 'MULTIPLY'; L(pos.outputs['Position'], st.inputs[0]); st.inputs[1].default_value = (16, 16, 1.1); streak = noise(1, 5, .6, st.outputs[0])
            chip = rng(math_('ADD', math_('MULTIPLY', edge, .4), math_('MULTIPLY', n1, .9)), .9, .96)   # 모서리 도막 벗겨짐
            open_ = rng(cav, .0, .5, 1, 0); chip = math_('MULTIPLY', math_('MULTIPLY', chip, open_), wear)
            spots = math_('MULTIPLY', rng(noise(23, 5, .75), .76, .8), .22 * wear)  # 평면의 드문 긁힘
            chip = math_('MAXIMUM', chip, spots)
            tn = N('ShaderNodeAttribute'); tn.attribute_name = 'tone'
            tone = math_('MULTIPLY', rng(n2, .3, .7, .92, 1.06), rng(tn.outputs['Fac'], 0, 1, .9, 1.06))
            c = N('ShaderNodeVectorMath'); c.operation = 'SCALE'; c.inputs[0].default_value = col; L(tone, c.inputs['Scale'])
            grime = math_('ADD', math_('MULTIPLY', cav, .62), math_('MULTIPLY', rng(streak, .55, .8), .16), True)
            base = mix(grime, c.outputs[0], tuple(v * .22 + .012 for v in col))
            base = mix(chip, base, wear_col)
            metal_o = math_('ADD', metal, math_('MULTIPLY', chip, .9 * (1 - metal)), True)
            r = math_('ADD', rng(n1, .3, .7, rough - .06, rough + .1), math_('MULTIPLY', grime, .25)); rough_o = math_('SUBTRACT', r, math_('MULTIPLY', chip, .12), True)
            bump_h = math_('ADD', math_('MULTIPLY', chip, -.5), math_('MULTIPLY', n3, .1))
        for sock, v in (('Base Color', base), ('Metallic', metal_o), ('Roughness', rough_o)):
            i = bsdf.inputs[sock]
            if isinstance(v, tuple): i.default_value = (*v, 1)
            elif isinstance(v, (int, float)): i.default_value = v
            else: L(v, i)
        if bump_h is not None:
            bp = N('ShaderNodeBump'); bp.inputs['Strength'].default_value = .25; bp.inputs['Distance'].default_value = .006; L(bump_h, bp.inputs['Height']); L(bp.outputs[0], bsdf.inputs['Normal'])
        if emi: bsdf.inputs['Emission Color'].default_value = (*emi, 1); bsdf.inputs['Emission Strength'].default_value = estr
