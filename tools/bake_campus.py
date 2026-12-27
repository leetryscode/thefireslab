"""python tools/bake_campus.py path/to/hawaii-261031.osm.pbf

McKinley ground experiment. Same dependencies and dry triangle layout as
bake_surfaces.py. Run separately; never overwrite the island's sports atlas.
Campus and circulation data © OpenStreetMap contributors, ODbL 1.0.
"""
import json
import sys

import numpy as np
import osmium
from PIL import Image, ImageDraw, ImageFilter
from pyproj import Transformer
from shapely import LineString, Polygon, box, union_all
from shapely.affinity import translate

from bake_surfaces import DATA, patch, save

N = 512
AREA = box(-1850, -970, -1270, -270)
UTM = Transformer.from_crs(4326, 26904, always_xy=True)


class Campus(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.site = None
        self.paths, self.parking, self.courts = [], [], []

    def way(self, way):
        t = way.tags
        if way.id == 66833120:
            kind = "site"
        elif t.get("highway") in ("footway", "path", "pedestrian", "cycleway"):
            kind = "path"
        elif t.get("amenity") == "parking":
            kind = "parking"
        elif way.id == 607633024:
            kind = "courts"
        else:
            return
        if len(way.nodes) < 2 or not all(n.location.valid() for n in way.nodes):
            return
        p = np.array([UTM.transform(n.lon, n.lat) for n in way.nodes])
        p = (p - [621000, 2355000]) * [1, -1]
        if not AREA.intersects(LineString(p)):
            return
        if kind == "path":
            self.paths.append(LineString(p))
        elif way.is_closed() and len(p) >= 4:
            shape = Polygon(p).buffer(0)
            if kind == "site":
                self.site = shape
            elif kind == "parking":
                self.parking.append(shape)
            else:
                self.courts.append(shape)


def local_features():
    city = json.loads((DATA / "city.json").read_bytes())
    buildings = []
    for base, top, flags, *rings in city["b"]:
        if flags & (1 << 24):
            continue
        if not (-21000 < rings[0][0] < -10500 and -12000 < rings[0][1] < -500):
            continue
        outline, *holes = [np.array(r).reshape(-1, 2) / 10 for r in rings]
        poly = Polygon(outline, holes).buffer(0)
        if AREA.intersects(poly):
            buildings.append((poly, (top - base) / 10))
    roads = []
    for width, _, coords in json.loads((DATA / "roads.json").read_bytes())["r"]:
        line = LineString(np.array(coords).reshape(-1, 2) / 10)
        if AREA.intersects(line):
            roads.append((line, width / 20))
    return buildings, roads


def cast_shade(buildings, coverage):
    """Sweep each outline opposite the existing (-6, 7, -4) sunlight.

    Store *transmission* in the otherwise unused WebP alpha. The patch is
    opaque: the renderer can turn the building contribution off independently.
    """
    shadows = []
    for footprint, h in buildings:
        dx, dz = h * 6 / 7, h * 4 / 7
        # Union the individual perimeter sweeps; a convex hull would fill
        # courtyards and U-shaped building entrances even in direct light.
        parts = [footprint, translate(footprint, dx, dz)]
        for poly in getattr(footprint, "geoms", [footprint]):
            for ring in [poly.exterior, *poly.interiors]:
                for (x, z), (a, b) in zip(ring.coords, ring.coords[1:]):
                    side = Polygon([(x, z), (a, b), (a+dx, b+dz), (x+dx, z+dz)])
                    if side.area > .01:
                        parts.append(side)
        shadows.append(union_all(parts))
    direct = coverage(shadows, 1.1)
    contact = coverage((p for p, _ in buildings), 2.4)
    # Quantise to limit the extra compressed payload, never transparent.
    levels = np.rint((.56 * direct + .29 * contact) * 31)
    return Image.fromarray((255 - 8 * levels).astype("uint8"))


def bake(src):
    # Align the tile with the school's long axis. A four-pixel margin keeps
    # the mip chain away from the outer edge of the image.
    bounds = np.array(src.site.minimum_rotated_rectangle.exterior.coords)
    axes = np.diff(bounds, axis=0)[:2]
    length = np.linalg.norm(axes, axis=1)
    axes = axes / length[:, None]
    matrix = axes * ((N - 8) / length)[:, None]
    offset = N / 2 - matrix @ bounds[:4].mean(axis=0)
    patch(src.site, [*matrix.flat, *offset], size=(N, N), remove_slivers=True)
    buildings, roads = local_features()

    # Supersample the hard edges offline. The browser only gets one small
    # indexed image. All widths below are ground metres, not screen pixels.
    def mask(shapes):
        layer = Image.new("L", (N * 3, N * 3))
        pen = ImageDraw.Draw(layer)
        for shape in shapes:
            for part in getattr(shape, "geoms", [shape]):
                if not isinstance(part, Polygon) or part.is_empty:
                    continue
                for i, ring in enumerate([part.exterior, *part.interiors]):
                    pts = (np.asarray(ring.coords) @ matrix.T + offset) * 3
                    pen.polygon(pts.ravel().tolist(), 0 if i else 255)
        return layer.resize((N, N), Image.Resampling.BOX)

    def coverage(shapes, blur=0):
        layer = mask(shapes)
        if blur:
            layer = layer.filter(ImageFilter.GaussianBlur(blur))
        return np.asarray(layer, dtype="f") / 255

    rows, cols = np.indices((N, N))
    world = (np.stack((cols, rows), axis=2) + .5 - offset) @ np.linalg.inv(matrix).T
    x, z = world.transpose(2, 0, 1)
    # Break up lawns with broad sun-bleached areas and fine turf variation.
    rng = np.random.default_rng(27)

    def noise(n):
        a = Image.fromarray(rng.normal(size=(n, n)).astype("f"))
        return np.asarray(a.resize((N, N), Image.Resampling.BICUBIC))

    dry = np.clip(.38 + noise(10) * .16 + noise(35) * .09, 0, 1)
    turf = [97, 132, 86] + dry[:, :, None] * [62, 29, 16]
    grain = noise(170) * 2.6 + noise(N) * 3.1
    turf += (noise(54) * 3.2 + grain)[:, :, None]

    # Rebuild the perimeter walk, gym forecourts, path margins and parking
    # aprons from boundaries, not a rectangular stamp across the block.
    walks = [p.buffer(1.18) for p in src.paths]
    walks.append(src.site.boundary.buffer(2.7, join_style="mitre"))
    walks.extend(p.buffer(2.6, join_style="mitre") for p, _ in buildings)
    walks.extend(p.buffer(w + 1.65) for p, w in roads)
    walk = coverage(walks)
    curb = coverage(p.buffer(.52) for p in walks)
    asphalt = coverage(src.parking + [p.buffer(w + .35) for p, w in roads])
    courts = coverage(src.courts)
    surround = coverage(p.buffer(1.8) for p in src.courts + src.parking)
    hard = np.maximum(curb, surround)
    # Joint grid follows the campus, with slight differences between pours.
    u, v = .935*x + .355*z, .935*z - .355*x
    joints = np.minimum(u % 4.8, v % 4.8) < .62
    age = np.sin(np.floor(u / 4.8)*43 + np.floor(v / 4.8)*11)
    slab = [177, 173, 160] + (grain * .6 + age * 4 - joints * 12)[:, :, None]
    lot = [106, 108, 106] + (noise(32) * 4 + grain)[:, :, None]

    def mix(a, b, weight):
        return a + (b - a) * weight[:, :, None]

    # Compare the exact same land uses. In mixed mode keep low-frequency
    # aerial colour on unpaved areas, excluding old roofs and deep shadows.
    aerial = Image.open(DATA / "photo.jpg").convert("RGB")
    scale = np.array(aerial.size) / [11990, 9990]
    transform = scale[:, None] * np.linalg.inv(matrix)
    origin = np.array(aerial.size) / 2 - transform @ offset
    coeffs = np.column_stack((transform, origin)).ravel()
    photo = aerial.transform((N, N), Image.Transform.AFFINE, coeffs, Image.Resampling.BILINEAR)
    photo = np.asarray(photo.filter(ImageFilter.GaussianBlur(2)), dtype="f")
    red, green, blue = photo.transpose(2, 0, 1)
    trust = np.clip((green - 65) / 55, 0, 1) * (1 - hard)
    # Reject the photographed running track, tennis paint and roof ghosts.
    trust *= np.clip((green - np.maximum(red, blue) - 2) / 10, 0, 1)
    shade = cast_shade(buildings, coverage)
    for variant in ("mixed", "full"):
        colour = turf if variant == "full" else mix(turf, photo, .66 * trust)
        colour = mix(colour, np.array([130, 131, 111]), curb)
        colour = mix(colour, slab, np.maximum(walk, surround))
        colour = mix(colour, lot, asphalt)
        colour = mix(colour, [83, 121, 108] + grain[:, :, None], courts)
        rgb = Image.fromarray(np.clip(colour, 0, 255).astype("uint8"))
        rgb.putalpha(shade)
        save("campus-" + variant + ".bin", rgb, format="WEBP", quality=87, method=6)


if __name__ == "__main__":
    source = Campus()
    source.apply_file(sys.argv[1], locations=True)
    if source.site is None or not AREA.contains(source.site) or not source.courts:
        raise ValueError("Expected the McKinley campus and tennis enclosure")
    bake(source)
