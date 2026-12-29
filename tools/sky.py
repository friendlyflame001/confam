"""Draws src/web/sky.webp: clouds in the top half, ground texture in the bottom half.
Worked out on the sphere, so the left and right edges meet. Run: python3 tools/sky.py"""
import numpy as np
from PIL import Image

W, H = 1024, 512

def hash3(x, y, z):
    v = np.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453
    return v - np.floor(v)

def noise(x, y, z):
    i, j, k = np.floor(x), np.floor(y), np.floor(z)
    a, b, c = (t * t * (3 - 2 * t) for t in (x - i, y - j, z - k))
    mix = lambda p, q, t: p + (q - p) * t
    face = lambda k: mix(mix(hash3(i, j, k), hash3(i + 1, j, k), a), mix(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), a), b)
    return mix(face(k), face(k + 1), c)

def fbm(x, y, z, n):
    v, a = 0, .5
    for _ in range(n):
        v = v + a * noise(x, y, z)
        x, y, z, a = x * 2.03 + 7.1, y * 2.03 + 7.1, z * 2.03 + 7.1, a * .5
    return v

lon, lat = np.meshgrid(np.arange(W) / W * 2 * np.pi, np.arange(H) / H * np.pi)
x, y, z = -np.sin(lat) * np.cos(lon), np.cos(lat), np.sin(lat) * np.sin(lon)
q = 1.6 * fbm(x * 4.4, y * 4.4, z * 4.4, 3)
cloud = np.clip((fbm(x * 2.6 + q, y * 2.6 + q, z * 2.6 + q, 5) - .5) / .28, 0, 1)
ground = np.clip(fbm(x * 9, y * 9, z * 9, 4), 0, 1)
Image.fromarray((np.vstack([cloud, ground]) * 255).astype(np.uint8)).convert("RGB").save("src/web/sky.webp", quality=72, method=6)
