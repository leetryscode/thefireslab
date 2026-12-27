"""Rebuild trainer/data/urban.png after city.json, streets.json or photo.jpg changes.

Run `python tools/bake_island.py` with NumPy and Pillow. No source lidar,
network requests or runtime dependencies. This is display data only.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

DATA = Path(__file__).resolve().parents[1] / "trainer" / "data"
SIZE = (4096, 3412)
MASK = (1024, 853)
SX, SZ = SIZE[0] / 119900, SIZE[1] / 99900  # pixels per decimetre


def project(x, z):
    return round(2048 + x * SX), round(1706 + z * SZ)


def down(image):
    return image.resize(MASK, Image.Resampling.BOX)


def unit(image):
    return np.asarray(image, dtype=np.float32) / 255


def bake():
    city = json.loads((DATA / "city.json").read_bytes())
    streets = json.loads((DATA / "streets.json").read_bytes())
    warehouses = {(x, z, top) for x, z, top, style in streets["facades"] if style == "shed"}
    hardstand = Image.new("L", SIZE)
    yard = ImageDraw.Draw(hardstand)
    for ax, az, bx, bz, _ in streets["rows"]:
        yard.line([project(ax, az), project(bx, bz)], fill=255, width=4)
    photo = Image.open(DATA / "photo.jpg")
    assert photo.size == SIZE
    footprint, shadow, trees = (Image.new("L", SIZE) for _ in range(3))
    roof, cast, canopy = (ImageDraw.Draw(im) for im in (footprint, shadow, trees))
    for base, top, rgb, *rings in city["b"]:
        if rgb & (1 << 24):  # open bridge deck, not a building
            continue
        # Orthographic projection onto the local ground plane, opposite SUN_POSITION.
        height = max(0, top - base)
        dx, dz = height * SX * 6 / 7, height * SZ * 4 / 7
        for i, ring in enumerate(rings):
            pts = [project(x, z) for x, z in zip(ring[::2], ring[1::2])]
            roof.polygon(pts, fill=0 if i else 255)
            if not i and (ring[0], ring[1], top) in warehouses:
                yard.line(pts + pts[:1], fill=255, width=14, joint="curve")
            # Sweep the perimeter, including courtyards. The roof itself hides its footprint.
            for (x, y), (a, b) in zip(pts, pts[1:] + pts[:1]):
                cast.polygon([(x, y), (a, b), (a + dx, b + dz), (x + dx, y + dz)], fill=255)
    trunks = Image.new("L", SIZE)
    roots = ImageDraw.Draw(trunks)
    for x, z, h, r in np.asarray(city["t"]).reshape(-1, 4):
        cx, cy = project(x + h * .58, z + h * .38)
        radius = max(1, round(r * SX))
        canopy.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=255)
        # A softer shadow at the trunk joins the crown to the ground even
        # on sparse LITE trees. Both terms switch off with the tree layer.
        x0, y0 = project(x, z)
        roots.line([(x0, y0), (cx, cy)], fill=255, width=radius+1)

    # Red replaces the old run-time urban coverage mask. Preserve parks, reef and canals.
    density = unit(down(footprint).filter(ImageFilter.GaussianBlur(5)))
    red, green, blue = np.asarray(down(photo), dtype=np.int16).transpose(2, 0, 1)
    urban = np.clip((density - .06) / .16, 0, 1)
    # Softly blend back to the actual photo at the edges of grass and bare earth.
    # Carry the apron through the gaps between parking strips, even in open lots.
    paving = unit(down(hardstand).filter(ImageFilter.GaussianBlur(.7)))
    urban = np.maximum(urban, np.minimum(1, paving * 1.6))
    grass = np.clip(np.minimum(green - red - 2, green - blue) / 13, 0, 1)
    urban *= 1 - .92 * grass
    urban = unit(Image.fromarray((urban * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(.95)))
    urban[(blue > red + 12) & (green > red)] = 0
    # Green = contact, narrow streets and cast light. Blue = canopy, independently switchable.
    roots_shade = unit(down(trunks.filter(ImageFilter.GaussianBlur(.9))))
    contact = unit(down(footprint).filter(ImageFilter.GaussianBlur(.85)))
    occlusion = unit(down(shadow.filter(ImageFilter.GaussianBlur(1.2))))
    shade = np.clip(.56 * occlusion + .22 * contact + .16 * density, 0, .84)
    leaves = np.minimum(1, .95 * unit(down(trees.filter(ImageFilter.GaussianBlur(1)))) + .42 * roots_shade)
    # Quantisation keeps this cheaper to transfer than a photographic texture.
    channels = np.stack([urban, shade, leaves], axis=2)
    packed = (np.rint(channels * 31) * (255 / 31)).astype("uint8")
    out = DATA / "urban.png"
    Image.fromarray(packed).save(out, optimize=True)
    print(out.name, out.stat().st_size, "bytes", MASK)


if __name__ == "__main__":
    bake()
