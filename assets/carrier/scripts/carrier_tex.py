"""전함 표면에 반복해서 까는 타일 텍스처를 numpy로 만든다. 상하좌우가 이어진다.
plate: 40m 타일의 도장 장갑판(패널 선, 볼트, 해치, 루버). mech: 16m 타일의 노출 기계(배관, 블록, 핀).
색은 밝은 회색으로 두고 실제 도장색은 모델의 정점 색이 곱해 준다.
Blender 내장 파이썬으로 실행: python carrier_tex.py <출력 폴더>"""
import sys, os, zlib, struct
import numpy as np


def save(path, a):
    """[0,1] 배열(아래 행이 먼저)을 8비트 PNG로 저장한다"""
    a = (np.clip(a[::-1], 0, 1) * 255 + .5).astype('u1'); h, w, c = a.shape
    raw = np.concatenate([np.zeros((h, 1), 'u1'), a.reshape(h, -1)], 1).tobytes()
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 4)) + ch(b'IEND', b''))


class Tile:
    def __init__(s, n, size, seed):
        s.n, s.size, s.px = n, size, n / size
        s.r = np.random.default_rng(seed)
        s.H = np.zeros((n, n), 'f4'); s.T = np.ones((n, n), 'f4'); s.E = np.zeros((n, n), 'f4')   # 높이(m), 색조, 모서리

    def noise(s, scale, beta=1.8, stretch=(1, 1)):
        """주기적인 잡음. scale은 가장 큰 무늬의 크기(m). 0~1로 맞춘다"""
        f = np.fft.fftfreq(s.n) * s.n
        k = np.hypot(f[:, None] * stretch[0], f[None, :] * stretch[1]); k0 = s.size / scale
        amp = 1 / np.maximum(k, k0) ** beta; amp[0, 0] = 0
        a = np.fft.ifft2(np.fft.fft2(s.r.standard_normal((s.n, s.n))) * amp).real
        a = (a - a.mean()) / a.std(); return np.clip(a * .2 + .5, 0, 1).astype('f4')

    def rect(s, x, y, w, h):
        """미터 사각형의 (격자 인덱스, 가장자리까지의 거리 m)"""
        i = np.arange(round(x * s.px), round((x + w) * s.px)); j = np.arange(round(y * s.px), round((y + h) * s.px))
        if not len(i) or not len(j): return None, None
        dx = np.minimum(i - i[0], i[-1] - i) + .5; dy = np.minimum(j - j[0], j[-1] - j) + .5
        return np.ix_(j % s.n, i % s.n), np.minimum(dx[None, :], dy[:, None]) / s.px

    def plate(s, x, y, w, h, up, edge=.05):
        """가장자리가 비스듬한 판을 올리거나(up>0) 판다"""
        ix, d = s.rect(x, y, w, h)
        if ix is None: return
        s.H[ix] += up * np.clip(d / edge, 0, 1); s.E[ix] = np.maximum(s.E[ix], np.clip(1 - d / .09, 0, 1))

    def seam(s, x, y, w, h, wid=.045, depth=.07):
        """사각형 둘레에 홈을 판다"""
        ix, d = s.rect(x, y, w, h)
        if ix is None: return
        s.H[ix] -= depth * np.clip(1.6 - d / wid, 0, 1); s.T[ix] *= 1 - .62 * np.clip(1.5 - d / wid, 0, 1)
        s.E[ix] = np.maximum(s.E[ix], np.clip(1 - np.abs(d - wid * 2.2) / .07, 0, 1))

    def dot(s, x, y, r=.045, up=.025):
        k = int(np.ceil(r * s.px)) + 1; c = np.arange(-k, k + 1); i, j = round(x * s.px), round(y * s.px)
        d = np.hypot(c[None, :], c[:, None]) / s.px; ix = np.ix_((c + j) % s.n, (c + i) % s.n)
        s.H[ix] += up * np.clip((r - d) * s.px + .5, 0, 1); s.T[ix] *= 1 - .25 * np.clip((r * 1.5 - d) * s.px, 0, 1) * (d > r * .8)

    def normal(s, k=1.):
        gx = (np.roll(s.H, -1, 1) - np.roll(s.H, 1, 1)) * s.px / 2 * k; gy = (np.roll(s.H, -1, 0) - np.roll(s.H, 1, 0)) * s.px / 2 * k
        v = np.stack([-gx, -gy, np.ones_like(gx)], -1); return v / np.linalg.norm(v, axis=-1, keepdims=True) * .5 + .5


def cuts(r, total, a, b):
    """total을 a~b 길이의 조각으로 나눈 경계"""
    w = []
    while sum(w) < total: w.append(r.uniform(a, b))
    w = np.array(w) * total / sum(w); return np.concatenate([[0], np.cumsum(w)])


def plate(out, n=2048):
    t = Tile(n, 40., 7); r = t.r
    def panel(x, y, w, h, deep=0):
        if deep < 2 and (w > 7 or h > 4.5 or r.random() < .22) and min(w, h) > 1.4:
            k = r.choice([.5, .33, .62, .4])
            if w > h * 1.1: panel(x, y, w * k, h, deep + 1); panel(x + w * k, y, w * (1 - k), h, deep + 1)
            else: panel(x, y, w, h * k, deep + 1); panel(x, y + h * k, w, h * (1 - k), deep + 1)
            return
        ix, _ = t.rect(x, y, w, h); t.T[ix] *= r.uniform(.87, 1.06) if r.random() > .08 else r.uniform(.68, .8); t.H[ix] += r.uniform(-.015, .015); t.seam(x, y, w, h)
        m = .22; q = r.random()
        if min(w, h) < 1: return
        if q < .34:     # 볼트 줄
            for a in np.arange(x + m, x + w - m + .01, .42): t.dot(a, y + m); t.dot(a, y + h - m)
            for b in np.arange(y + m + .42, y + h - m, .42): t.dot(x + m, b); t.dot(x + w - m, b)
        elif q < .5 and w > 2.2 and h > 1.6: t.plate(x + .4, y + .4, w - .8, h - .8, .05)      # 덧댄 판
        elif q < .6 and w > 2 and h > 1.6: t.plate(x + .35, y + .35, w - .7, h - .7, -.06)     # 낮은 판
        if w > 2.4 and h > 2 and r.random() < .3:
            k = r.random(); cx, cy = x + w * r.uniform(.3, .7), y + h / 2
            if k < .4:      # 출입 해치와 손잡이
                t.seam(cx - .75, cy - .5, 1.5, 1., .03, .06); t.plate(cx - .68, cy - .43, 1.36, .86, .03); t.plate(cx + .3, cy - .16, .08, .32, .05, .02)
                for a in (-.55, .55): t.dot(cx + a, cy - .34, .05, .03); t.dot(cx + a, cy + .34, .05, .03)
            elif k < .75:   # 루버
                L = min(w * .5, 2.6); t.plate(cx - L / 2, cy - .62, L, 1.24, -.05)
                for a in np.arange(-.5, .5, .2): t.plate(cx - L / 2 + .1, cy + a, L - .2, .12, .09, .05); ix, d = t.rect(cx - L / 2 + .1, cy + a + .12, L - .2, .07); t.T[ix] *= .45
            else:           # 작은 점검창 여러 개
                for a in range(int(min(4, w // .8))): t.seam(x + .5 + a * .7, cy - .25, .5, .5, .025, .05)
    y = cuts(r, 40, 3, 7.5)
    for a, b in zip(y, y[1:]):
        o = r.uniform(0, 40); x = cuts(r, 40, 5, 13)
        for c, d in zip(x, x[1:]): panel(o + c, a, d - c, b - a)
    big, mid, fine = t.noise(12), t.noise(2.5, 1.5), t.noise(.5, 1.)
    flow = t.noise(6, 1.5, (.6, 7)); scr = t.noise(3, 1.1, (1, 12))
    chip = np.clip((t.E * .32 + mid * .55 + fine * .45 - .84) * 9, 0, 1); chip = np.maximum(chip, np.clip((mid * .5 + fine * .5 - .735) * 14, 0, 1) * .6)
    grime = np.clip((flow - .5) * .8, 0, .2) + np.clip((big - .55) * .5, 0, .2)
    c = .86 * t.T * (1 - grime) * (.96 + .08 * fine); c = c * (1 - chip) + .42 * chip * (1 + .0 * c)
    tint = np.stack([c * (1 - .0 * grime), c * (1 - .03 * grime), c * (1 - .09 * grime)], -1)
    save(os.path.join(out, 'carrier_plate_basecolor.png'), tint)
    rough = np.clip(.47 + (mid - .5) * .25 + grime * .35 - np.clip((scr - .62) * 1.2, 0, .12) - chip * .1, .2, .95)
    save(os.path.join(out, 'carrier_plate_orm.png'), np.stack([np.ones_like(c), rough, chip * .75], -1))
    t.H -= chip * .006; save(os.path.join(out, 'carrier_plate_normal.png'), t.normal(1.25))


def mech(out, n=1024):
    t = Tile(n, 16., 11); r = t.r; tone = lambda ix, a, b: t.T.__setitem__(ix, t.T[ix] * r.uniform(a, b))
    y = cuts(r, 16, .9, 2.4)
    for a, b in zip(y, y[1:]):
        h = b - a; q = r.random()
        if q < .36:     # 나란한 배관과 고정쇠
            k = max(2, int(h / r.uniform(.3, .6))); w = h / k
            for i in range(k):
                ix, _ = t.rect(0, a + i * w, 16, w); m = ix[0].shape[0]; p = np.linspace(-1, 1, m)[:, None]
                t.H[ix] += np.sqrt(np.clip(1 - p * p, 0, 1)) * w * .5; t.T[ix] *= (.35 + .65 * np.clip((1 - np.abs(p)) * 3, 0, 1)) * r.uniform(.6, 1.15)
            for x in np.arange(r.uniform(0, 2), 16, r.uniform(1.6, 3)): t.plate(x, a, .28, h, .08, .04); ix, _ = t.rect(x, a, .28, h); tone(ix, .7, .8)
            continue
        o = r.uniform(0, 16); x = cuts(r, 16, .8, 3.2)
        for c, d in zip(x, x[1:]):
            w = d - c; k = r.random(); ix, _ = t.rect(o + c, a, w, h); tone(ix, .6, 1.15); t.seam(o + c, a, w, h, .05, .18)
            if k < .3:    # 방열 핀
                for e in np.arange(.15, w - .15, .22): t.plate(o + c + e, a + .15, .11, h - .3, .16, .03); ix, _ = t.rect(o + c + e + .11, a + .15, .11, h - .3); t.T[ix] *= .5
            elif k < .75: # 겹쳐 쌓은 블록
                t.plate(o + c + .1, a + .1, w - .2, h - .2, r.uniform(.05, .22))
                for _ in range(r.integers(1, 4)):
                    u, v = r.uniform(.2, .5) * w, r.uniform(.2, .5) * h; X, Y = o + c + r.uniform(.1, .45) * w, a + r.uniform(.1, .45) * h
                    t.plate(X, Y, u, v, r.uniform(.05, .18)); ix, _ = t.rect(X, Y, u, v); tone(ix, .75, 1.25)
            else:
                t.plate(o + c + .12, a + .12, w - .24, h - .24, -.12)
                for e in np.arange(.25, w - .2, .3): t.dot(o + c + e, a + .22, .05, .04); t.dot(o + c + e, a + h - .22, .05, .04)
    mid, fine, big = t.noise(1.6, 1.5), t.noise(.4, 1.), t.noise(6)
    chip = np.clip((t.E * .35 + mid * .55 + fine * .45 - .8) * 7, 0, 1); grime = np.clip((big - .42) * 1.2, 0, .5)
    c = .62 * t.T * (1 - grime) * (.9 + .2 * fine); c = np.clip(c * (1 - chip) + .85 * chip, 0, 1)
    save(os.path.join(out, 'carrier_mech_basecolor.png'), np.stack([c, c * (1 - .03 * grime), c * (1 - .1 * grime)], -1))
    save(os.path.join(out, 'carrier_mech_orm.png'), np.stack([np.ones_like(c), np.clip(.5 + (mid - .5) * .3 + grime * .3 - chip * .18, .2, .95), np.clip(.55 + chip * .4 - grime * .5, 0, 1)], -1))
    save(os.path.join(out, 'carrier_mech_normal.png'), t.normal(.8))


if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True); (mech if len(sys.argv) > 2 and sys.argv[2] == 'mech' else plate)(sys.argv[1])
