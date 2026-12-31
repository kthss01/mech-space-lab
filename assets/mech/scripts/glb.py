"""내보낸 GLB의 애니메이션 채널을 정리한다. Hatch는 해치 뼈만, 나머지 클립은 해치 뼈를 뺀 채널만 갖게 해 함께 재생할 수 있다."""
import json, struct


def _compact(j, blob):
    """아무도 쓰지 않게 된 접근자와 버퍼를 덜어 낸다"""
    refs = []   # (객체, 키): accessor 번호를 담은 자리
    for m in j.get('meshes', []):
        for p in m['primitives']:
            refs += [(p['attributes'], k) for k in p['attributes']] + ([(p, 'indices')] if 'indices' in p else [])
            for t in p.get('targets', []): refs += [(t, k) for k in t]
    refs += [(s, 'inverseBindMatrices') for s in j.get('skins', []) if 'inverseBindMatrices' in s]
    refs += [(s, k) for a in j['animations'] for s in a['samplers'] for k in ('input', 'output')]
    used = sorted({o[k] for o, k in refs}); m = {a: i for i, a in enumerate(used)}
    for o, k in refs: o[k] = m[o[k]]
    j['accessors'] = [j['accessors'][i] for i in used]
    holders = [o for o in j['accessors'] + j.get('images', []) if 'bufferView' in o]
    out = bytearray(); views = []; vm = {}
    for o in holders:
        v = o['bufferView']
        if v not in vm:
            bv = j['bufferViews'][v]; s = bv.get('byteOffset', 0); vm[v] = len(views)
            out += b'\0' * (-len(out) % 4); views.append({**bv, 'byteOffset': len(out)}); out += blob[s:s + bv['byteLength']]
        o['bufferView'] = vm[v]
    out += b'\0' * (-len(out) % 4); j['bufferViews'] = views; j['buffers'] = [{'byteLength': len(out)}]
    return bytes(out)


def split_hatch(path, hatch_bones):
    d = open(path, 'rb').read(); n = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + n]); blob = d[28 + n:]
    ids = {i for i, o in enumerate(j['nodes']) if o.get('name') in hatch_bones}
    if len(ids) != len(set(hatch_bones)): raise RuntimeError(f'해치 뼈를 찾지 못함: {hatch_bones}')
    for a in j['animations']:
        a['channels'] = [c for c in a['channels'] if (c['target'].get('node') in ids) == (a['name'] == 'Hatch')]
        if a['name'] == 'Hatch': a['channels'] = [c for c in a['channels'] if c['target']['path'] == 'rotation']
        used = sorted({c['sampler'] for c in a['channels']}); m = {s: i for i, s in enumerate(used)}
        a['samplers'] = [a['samplers'][s] for s in used]
        for c in a['channels']: c['sampler'] = m[c['sampler']]
    blob = _compact(j, blob)
    b = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); b += b' ' * (-len(b) % 4)
    open(path, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(b) + len(blob)) + struct.pack('<I4s', len(b), b'JSON') + b + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
