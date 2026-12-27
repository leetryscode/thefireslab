"""python tools/bake_surfaces.py path/to/hawaii-261031.osm.pbf

Requires numpy, shapely >=2.1, Pillow, osmium and pyproj.
Pitch outlines © OpenStreetMap contributors, ODbL 1.0.

Use the trainer's 10 m diagonal, never a flat plane over the hills. Only the
clipped triangles go to the browser. No coastline geometry or island texture.
"""
import base64
import gzip
import io
import json
import random
import struct
import sys
from pathlib import Path

import numpy as np
import shapely as shp
from PIL import Image, ImageDraw
from shapely.affinity import affine_transform

from field_paint import Pitches, artwork

DATA = Path(__file__).resolve().parents[1] / "trainer" / "data"
dem = json.loads((DATA / "dem.json").read_text())["data"]
height = np.frombuffer(gzip.decompress(base64.b64decode(dem)), "<i2").reshape(1000, 1200)
atlas = Image.new("RGB", (512, 256), "#898984")
vertices, indices = {}, []


def patch(poly, uv, *, size=atlas.size, remove_slivers=False):
    """uv is a local metres -> atlas pixel affine transform."""
    x, z, right, bottom = poly.bounds
    cols = np.arange(int((x + 5995) // 10), int((right + 5995) // 10) + 1)
    rows = np.arange(int((z + 4995) // 10), int((bottom + 4995) // 10) + 1)
    i, j = np.meshgrid(cols, rows)
    # Require a whole extra ring of dry samples around every cell. Below
    # 0.4 m the runtime can classify even positive DEM heights as water.
    dry = np.logical_and.reduce([height[j + b, i + a] >= 4
                                for a in range(-1, 3) for b in range(-1, 3)])
    corners = np.column_stack((i[dry] * 10 - 5995, j[dry] * 10 - 4995))
    cells = corners[:, None, :] + [[0, 0], [0, 10], [10, 0], [10, 10]]
    triangles = shp.polygons(cells[:, [[0, 1, 2], [1, 3, 2]]].reshape(-1, 3, 2))
    pieces = shp.get_parts(shp.intersection(triangles, poly))
    pieces = pieces[shp.area(pieces) > 0.002]
    faces = shp.get_parts(shp.constrained_delaunay_triangles(pieces))
    if not len(faces):
        return
    coords = shp.get_coordinates(shp.orient_polygons(faces, exterior_cw=True)).reshape(-1, 4, 2)
    xy = coords[:, :3].reshape(-1, 2)
    pixels = xy @ np.array(uv[:4]).reshape(2, 2).T + uv[4:]
    assert np.all(pixels >= 0) and np.all(pixels < size)
    # Signed 20 cm coordinates, normalized ushort texture coordinates.
    packed = np.rint(np.column_stack((xy * 5, pixels * 65535 / size))).astype(int)
    if remove_slivers:
        # A clipping sliver can collapse or reverse when snapped to 20 cm.
        triangles = packed.reshape(-1, 3, 4)
        a = triangles[:, 1, :2] - triangles[:, 0, :2]
        b = triangles[:, 2, :2] - triangles[:, 0, :2]
        packed = triangles[a[:, 0] * b[:, 1] < a[:, 1] * b[:, 0]].reshape(-1, 4)
    for v in map(tuple, packed):
        indices.append(vertices.setdefault(v, len(vertices)))


def concrete():
    # 96 m repeat, 6 m cast panels, patched slabs, truck tracks, loading
    # boxes and worn exclusion hatching. Four pixels of mip gutter.
    rng = random.Random(51)
    size = 248
    tile = Image.new("RGB", (size * 4, size * 4))
    d = ImageDraw.Draw(tile)
    def rect(x, y, w, h, colour):
        d.rectangle((x, y, x + w, y + h), fill=colour)
    for y in range(0, 992, 62):
        for x in range(0, 992, 62):
            g = rng.randint(137, 151) - (16 if rng.random() < .06 else 0)
            rect(x, y, 62, 62, (g, g - 1, g - 6))
            d.line([(x, y + 62), (x, y), (x + 62, y)], "#63625e", 2)
    for _ in range(35):
        rect(rng.randrange(970), rng.randrange(970), rng.randrange(8, 47),
             rng.randrange(6, 19), rng.choice(["#797975", "#838483", "#96958e"]))
    for y in [55, 551]:
        for dy in [0, 21, 283, 304]:
            rect(0, y + dy, 992, 5, "#7c7b77")
        for x in range(0, 992, 124):
            rect(x, y + 11, 45, 4, "#d2cdb5")
            for dy in ([58, 172] if y == 55 else [172]):
                d.rectangle((x + 3, y + dy, x + 119, y + dy + 102), outline="#c6b378", width=3)
                for k in [34, 68]:
                    rect(x + 3, y + dy + k, 14, 3, "#d4cdb5")
                    rect(x + 106, y + dy + k, 13, 3, "#d4cdb5")
        rect(0, y + 349, 992, 4, "#d2c8a4")
        if y == 55:
            for x in range(17, 164, 18):
                d.line([(x, y + 357), (x + 47, y + 404)], "#d0b368", 5)
        rect(0, y + 407, 992, 4, "#d2c8a4")
    for _ in range(7400):
        rect(rng.randrange(992), rng.randrange(992), rng.randrange(1, 10), 2, "#888882")
    small = np.asarray(tile.resize((size, size), Image.Resampling.LANCZOS))
    atlas.paste(Image.fromarray(np.pad(small, ((4, 4), (4, 4), (0, 0)), "wrap")))


def harbour():
    concrete()
    # Kaka'ako storage and loading aprons traced inside the shipped photo,
    # trainer metres. Each run follows its own pier's long axis.
    occupied = shp.Polygon()
    for points in [
        [(-3660, -407), (-3510, -690), (-3400, -616), (-3535, -390), (-3630, -390)],
        [(-3510, -690), (-3260, -1000), (-3170, -911), (-3400, -616)],
        [(-3570, -410), (-3280, -780), (-3150, -633), (-3400, -328)]
    ]:
        origin = np.array(points[0])
        axis = np.subtract(points[1], origin)
        a, b = axis / np.linalg.norm(axis)
        local = np.array([[a, b], [-b, a]])
        area = shp.Polygon(points)
        polygon = affine_transform(area.difference(occupied), [*local.flat, *(-local @ origin)])
        occupied = occupied.union(area)
        x0, z0, x1, z1 = np.array(polygon.bounds) / 96
        for i in range(int(np.floor(x0)), int(np.ceil(x1))):
            for j in range(int(np.floor(z0)), int(np.ceil(z1))):
                offset = np.array([i, j]) * 96
                part = polygon.intersection(shp.box(*offset, *(offset + 96)))
                if part.area < 1:
                    continue
                world = affine_transform(part, [*local.T.flat, *origin])
                uv = [*(local * (248 / 96)).flat, *(4 - (local @ origin + offset) * (248 / 96))]
                patch(world, uv)


def save(name="surfaces.bin", image=atlas, **options):
    assert len(vertices) < 65536
    encoded = io.BytesIO()
    image.save(encoded, **(options or {"format": "PNG", "optimize": True}))
    raw = (struct.pack("<II", len(vertices), len(indices))
           + b"".join(struct.pack("<hhHH", *v) for v in vertices)
           + np.asarray(indices, dtype="<u2").tobytes() + encoded.getvalue())
    packed = gzip.compress(raw, mtime=0)
    (DATA / name).write_bytes(packed)
    print(name, len(vertices), "vertices,", len(indices) // 3, "triangles,", len(packed), "bytes")


if __name__ == "__main__":
    harbour()
    artwork(atlas)
    fields = Pitches(patch)
    fields.apply_file(sys.argv[1], locations=True)
    fields.finish()
    print(fields.count)
    save()
