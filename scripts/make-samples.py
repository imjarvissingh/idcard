"""Builds a made-up batch of "phone photos" for testing. No real person appears in any of them.

Faces: github.com/faker-js/assets-person-portrait, AI-generated, CC0 1.0.
Needs: pip install numpy pillow pillow-heif
Use:   python scripts/make-samples.py FACES_DIR OUT_DIR [how_many]
"""
import json
import multiprocessing
import pathlib
import random
import sys

import numpy as np
import pillow_heif
from PIL import Image, ImageDraw, ImageFilter

pillow_heif.register_heif_opener()
faces, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
count = int(sys.argv[3]) if len(sys.argv) > 3 else 60
rng = random.Random(7)
WALLS = {"5-D": (226, 214, 188), "5-E": (206, 214, 218), "5-F": (232, 222, 200)}


def plain(img):
    """Mean colour of the top corners if both are calm and alike, else None."""
    a = np.asarray(img, float)
    l, r = a[8:120, 6:60].reshape(-1, 3), a[8:120, -60:-6].reshape(-1, 3)
    if max(l.std(0).max(), r.std(0).max()) > 14 or abs(l.mean(0) - r.mean(0)).max() > 26:
        return None
    return (l.mean(0) + r.mean(0)) / 2


def linear(a):
    a = a / 255
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(l):
    l = np.clip(l, 0, 1)
    return 255 * np.where(l <= 0.0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - 0.055)


def shoot(face, wall_was, wall, scale, dx, tilt, exposure):
    """Stands the person in front of the class wall, at a distance, tilt and exposure."""
    W, H = 1200, 1600
    a = linear(np.asarray(face, float)) * (linear(np.array(wall, float)) / linear(wall_was)) ** 0.35
    p = Image.fromarray(srgb(a).astype("uint8")).resize((int(512 * scale),) * 2, Image.LANCZOS)
    arr = np.asarray(p, float)
    bg = np.concatenate([arr[8:60, 6:40].reshape(-1, 3), arr[8:60, -40:-6].reshape(-1, 3)]).mean(0)
    canvas = Image.new("RGB", (W * 2, H * 2), tuple(int(v) for v in bg))
    mask = Image.new("L", p.size, 255)
    soft = int(40 * scale)
    m = np.ones(p.size[::-1])
    ramp = np.linspace(0, 1, soft)
    m[:, :soft] *= ramp
    m[:, -soft:] *= ramp[::-1]
    m[:soft] *= ramp[:, None]
    mask = Image.fromarray((m * 255).astype("uint8"))
    x = W + int(dx * W) - p.width // 2
    y = H // 2 + H - p.height + 60
    canvas.paste(p, (x, y), mask)
    canvas = canvas.rotate(tilt, Image.BICUBIC, center=(W, y + p.height * 0.45), fillcolor=tuple(int(v) for v in bg))
    shot = canvas.crop((W // 2, H // 2, W // 2 + W, H // 2 + H))
    lit = srgb(linear(np.asarray(shot, float)) * exposure)
    noise = np.random.default_rng(int(1000 * scale)).normal(0, 1.5, lit.shape)
    return Image.fromarray(np.clip(lit + noise, 0, 255).astype("uint8"))


picked = []
for f in sorted(faces.glob("*.jpg")):
    img = Image.open(f).convert("RGB")
    wall = plain(img)
    if wall is not None:
        picked.append((f, img, wall))
rng.shuffle(picked)
jobs = []
for n in range(count):
    how = dict(scale=rng.uniform(0.9, 2.3), dx=rng.uniform(-0.12, 0.12), tilt=rng.uniform(-14, 14), exposure=rng.uniform(0.6, 1.25))
    jobs.append((n, how))


def make(job):
    n, how = job
    f, img, was = picked[n % len(picked)]
    folder = list(WALLS)[n % 3]
    (out / folder).mkdir(parents=True, exist_ok=True)
    shot = shoot(img, was, WALLS[folder], **how)
    name, kind = f"IMG_{2000 + n}", n % 6
    if kind == 1:  # Sideways pixels plus a rotation tag, as phones save them.
        exif = Image.Exif()
        exif[0x0112] = 6
        path = out / folder / f"{name}.jpg"
        shot.transpose(Image.ROTATE_90).save(path, quality=92, exif=exif)
    elif kind == 2:
        path = out / folder / f"{name}.HEIC"
        shot.save(path, quality=85)
    elif kind == 3:
        path = out / folder / f"{name}.png"
        shot.save(path)
    else:
        path = out / folder / f"{name}.jpg"
        shot.save(path, quality=92)
    return {"file": f"{folder}/{path.name}", "face": f.name, **how}


with multiprocessing.get_context("fork").Pool(3) as pool:
    truth = pool.map(make, jobs)

# Photos that should be caught.
f, img, was = picked[1]
odd = out / "Odd ones"
odd.mkdir(parents=True, exist_ok=True)
wall = WALLS["5-D"]
good = shoot(img, was, wall, 1.6, 0, 0, 1)
good.filter(ImageFilter.GaussianBlur(7)).save(odd / "blurry.jpg", quality=92)
shoot(img, was, wall, 0.3, 0, 0, 1).save(odd / "too far.jpg", quality=92)
good.crop((0, 0, 560, 1600)).save(odd / "face cut off.jpg", quality=92)
board = Image.new("RGB", (1600, 1200), (24, 60, 44))
d = ImageDraw.Draw(board)
d.rectangle((40, 40, 1560, 1160), outline=(150, 110, 70), width=30)
d.text((560, 420), "CLASS 5F", fill=(240, 240, 235), font_size=130)
board.save(odd / "class board.jpg", quality=92)
two = Image.new("RGB", (1600, 1200), wall)
other = picked[3]
for k, (i, w) in enumerate([(img, was), (other[1], other[2])]):
    two.paste(shoot(i, w, wall, 1.4, 0, 0, 1).crop((200, 400, 1000, 1600)), (k * 800, 0))
two.save(odd / "two students.jpg", quality=92)
(odd / "not a photo.jpg").write_bytes(b"this is a text file with the wrong ending")
(odd / "class list.xlsx").write_bytes(b"PK")
(out / "truth.json").write_text(json.dumps(truth, indent=1))
print(len(picked), "plain-wall faces,", count, "photos")
