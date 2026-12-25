"""PO-374: tone the daylight photographs so white text stays readable without a veil over them.

usage: python -I scripts/tone_sky_photos.py <in dir> <out dir> [id ...]     (needs Pillow and numpy)
Reads sky-NN-{d,m}.webp (a photograph as taken), writes day-NN-{d,m}.webp. Only the bright parts come down: the
brightest spot lands on luminance CAP (white text on it keeps 4.5:1), the sky keeps most of its light, and whites lean
to sky blue instead of grey. Home keeps its own photograph (sky-07): its words stand on a dark lower edge.
"""
import glob, os, sys
import numpy as np
from PIL import Image

CAP, GAMMA, SAT = .165, .55, 1.1
W = np.array([.2126, .7152, .0722], np.float32)
BLUE = np.array([.5, .95, 1.95], np.float32)


def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def srgb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, 1) ** (1 / 2.4) - .055)


def tone(im):
    a = lin(np.asarray(im.convert('RGB'), np.float32) / 255)
    light = a @ W
    top = np.quantile(light[::4, ::4], .997)
    want = np.minimum(CAP * np.clip(light / top, 0, 1) ** GAMMA, light)
    keep = want / np.maximum(light, 1e-4)
    o = a * keep[..., None]
    grey = 1 - (a.max(-1) - a.min(-1)) / np.maximum(a.max(-1), 1e-4)  # 1 = white or grey, 0 = pure colour
    o *= 1 + (BLUE - 1) * (np.clip(grey, 0, .9) * (1 - keep) * 1.05).clip(0, 1)[..., None]
    y = (o @ W)[..., None]
    o = np.clip(y + (o - y) * SAT, 0, 1)
    o *= (want / np.maximum(o @ W, 1e-4)).clip(0, 4)[..., None]
    noise = np.random.default_rng(1).uniform(-.5, .5, o.shape[:2])[..., None]  # hides bands in a smooth sky
    return Image.fromarray((srgb(o) * 255 + .5 + noise).clip(0, 255).astype(np.uint8))


if __name__ == '__main__':
    src, out, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
    for f in sorted(glob.glob(os.path.join(src, 'sky-*-[dm].webp'))):
        n = os.path.basename(f)[4:-5]
        if n.startswith('07') or (ids and n[:2] not in ids):
            continue
        to = os.path.join(out, f'day-{n}.webp')
        tone(Image.open(f)).save(to, quality=84, method=5)
        print(n, os.path.getsize(f) // 1024, '->', os.path.getsize(to) // 1024, 'KB')
