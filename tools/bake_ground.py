"""python tools/bake_ground.py path/to/hawaii-261031.osm.pbf

Offline Hybrid paint for Honolulu. Needs Pillow, NumPy, scipy, osmium and
pyproj. Rebuild after changing the DEM, roads, street rows or lidar.
Land use and paths © OpenStreetMap contributors, ODbL 1.0. This is
illustrative surface art, never input to the terrain or simulation.
"""
import base64
import gzip
import json
import sys
from collections import Counter

import numpy as np
import osmium
from PIL import Image, ImageDraw, ImageFilter
from PIL.ImageChops import lighter
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt

from bake_island import DATA, SIZE, SX, SZ

UTM = Transformer.from_crs(4326, 26904, always_xy=True)
SCALE = 3  # rasterise edges at about one metre, then filter to the existing map
BIG = tuple(n * SCALE for n in SIZE)


def local(x, z):
    return round(BIG[0]/2 + x*SX*SCALE), round(BIG[1]/2 + z*SZ*SCALE)


def points(ring):
    return [local(x, z) for x, z in zip(ring[::2], ring[1::2])]


def kind(t):
    if t.get("location") == "underground" or t.get("layer", "0").startswith("-") or t.get("bridge"):
        return
    if t.get("highway") in ("footway", "pedestrian", "cycleway", "path", "steps"):
        if t.get("surface") in ("ground", "dirt", "gravel", "unpaved", "sand"):
            return "trail"
        return "walk"
    if t.get("service") == "driveway":
        return "drive"
    if t.get("building"):
        return
    land, leisure, natural = t.get("landuse"), t.get("leisure"), t.get("natural")
    if natural in ("water", "wetland", "beach", "sand", "wood", "scrub", "bare_rock") or land == "forest":
        return "reserve"
    if t.get("amenity") == "parking" and t.get("parking", "surface") == "surface":
        return "lot"
    if leisure == "pitch" and t.get("sport") in ("basketball", "tennis", "volleyball"):
        return "court"
    if leisure in ("pitch", "track"):
        return "field"
    if (leisure in ("park", "golf_course", "garden", "sports_centre", "recreation_ground")
            or land in ("grass", "meadow", "recreation_ground", "cemetery") or natural == "grassland"):
        return "park"
    if t.get("amenity") in ("school", "college", "university", "kindergarten"):
        return "school"
    if land in ("commercial", "retail", "industrial", "residential"):
        return land
    if t.get("amenity") in ("hospital", "marketplace") or t.get("place") == "square":
        return "commercial"


class Land(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.features = []

    def way(self, w):
        # The McKinley tennis surround is mapped as a fence, not a pitch.
        k = "court" if w.id == 607633024 else kind(w.tags)
        if not k or len(w.nodes) < 2 or not all(n.location.valid() for n in w.nodes):
            return
        if k not in ("drive", "walk", "trail") and (not w.is_closed() or len(w.nodes) < 4):
            return
        xy = [UTM.transform(n.lon, n.lat) for n in w.nodes]
        x, y = zip(*xy)
        if max(x) < 615000 or min(x) > 627000 or max(y) < 2350000 or min(y) > 2360000:
            return
        # Large mountain reserves are not lawns.
        if k == "park" and (max(x)-min(x)) * (max(y)-min(y)) > 2_000_000:
            return
        self.features.append((k, [local((a-621000)*10, (2355000-b)*10) for a, b in xy]))


def down(im):
    return im.resize(SIZE, Image.Resampling.LANCZOS)


def mask(features, *kinds, stroke=0):
    im = Image.new("L", BIG)
    d = ImageDraw.Draw(im)
    for k, pts in features:
        if k not in kinds:
            continue
        if stroke:
            d.line(pts, 255, width=stroke, joint="curve")
        else:
            d.polygon(pts, 255)
    return down(im)


def dry_land(reserve):
    # Do not bake over the beach, open water or a canal. Leave an extra
    # dry cell at the water mask boundary, even where a park spans the sea.
    dem = json.loads((DATA / "dem.json").read_bytes())
    dm = np.frombuffer(gzip.decompress(base64.b64decode(dem["data"])), "<i2").reshape(1000, 1200)
    dry = Image.fromarray(np.uint8(dm >= 4)*255).filter(ImageFilter.MinFilter(3))
    dry = dry.resize(SIZE, Image.Resampling.NEAREST)
    fp = Image.new("L", SIZE)
    ImageDraw.Draw(fp).polygon([(1457, 0), (2531, 0), (4095, 679), (4095, 2300),
                                (3392, 3411), (3030, 3411), (0, 1692), (0, 1668)], 255)
    # Feather before the simulator's darker margin. No hard photographic cut.
    margin = np.asarray(fp.resize((1024, 853))) > 128
    margin[[0, -1], :] = False
    margin[:, [0, -1]] = False
    edge = np.clip((distance_transform_edt(margin) * 11.71 - 420) / 400, 0, 1)
    fade = Image.fromarray(np.uint8(edge * 255)).resize(SIZE)
    return np.minimum(np.minimum(np.asarray(dry), fade), 255 - np.asarray(reserve))


def buildings(city):
    roof, apron, homes, cast = (Image.new("L", BIG) for _ in range(4))
    fill, line, house, shadow = map(ImageDraw.Draw, (roof, apron, homes, cast))
    for base, top, flags, outer, *holes in city["b"]:
        if flags & (1 << 24):
            continue  # bridge
        pts = points(outer)
        x, y = zip(*pts)
        span = max(max(x)-min(x), max(y)-min(y))
        small = top-base < 100 and span < 28
        fill.polygon(pts, 255)
        if small:
            house.polygon(pts, 255)
        # Project the individual walls opposite SUN_POSITION, including
        # hole edges: a convex hull would darken open courtyards.
        dx = round((top-base)*SX*SCALE*6/7)
        dz = round((top-base)*SZ*SCALE*4/7)
        for i, ring in enumerate([pts, *map(points, holes)]):
            if i:
                fill.polygon(ring, 0)
            line.line(ring+[ring[0]], 255, width=3 if small else 6, joint="curve")
            for (x, z), (a, b) in zip(ring, ring[1:]+ring[:1]):
                shadow.polygon([(x, z), (a, b), (a+dx, b+dz), (x+dx, z+dz)], 255)
    return down(roof), down(apron), down(homes), down(cast)


def shade(rgb, roof, cast):
    # These are sRGB multipliers. Leave a little of the existing broad
    # linear-space shade for the transitions onto uncovered ground.
    direct = np.asarray(cast.filter(ImageFilter.GaussianBlur(.55)), dtype="f")/255
    contact = np.asarray(roof.filter(ImageFilter.GaussianBlur(1.05)), dtype="f")/255
    strength = np.minimum(.34, direct*.19 + contact*.22)
    return Image.merge("RGB", [Image.fromarray(np.uint8(np.asarray(c)*(1-strength*k)))
                               for c, k in zip(rgb.split(), (1, .94, .80))])


def circulation():
    roads = json.loads((DATA / "roads.json").read_bytes())["r"]
    rows = json.loads((DATA / "streets.json").read_bytes())["rows"]
    ribbons, parking = Image.new("L", BIG), Image.new("L", BIG)
    curb, bays = ImageDraw.Draw(ribbons), ImageDraw.Draw(parking)
    for w, cls, ring in roads:
        curb.line(points(ring), 255, width=round(w*SX*SCALE)+(5 if cls < 2 else 2), joint="curve")
    for x, z, a, b, _ in rows:
        bays.line([local(x, z), local(a, b)], 255, width=7)
    return down(ribbons), down(parking)


def bake(features):
    city = json.loads((DATA / "city.json").read_bytes())
    roof, apron, homes, cast = buildings(city)
    streets, bays = circulation()
    district = mask(features, "commercial", "retail", "industrial")
    lots = lighter(mask(features, "lot"), bays)
    drive = mask(features, "drive", stroke=4)
    residential = mask(features, "residential")
    # Fill unmapped blocks using the surrounding roof mix, not a fixed
    # downtown rectangle. Low-density hillside streets fade back to forest.
    density = np.asarray(roof.filter(ImageFilter.GaussianBlur(14)))
    detached = np.asarray(homes.filter(ImageFilter.GaussianBlur(14)))
    extent = np.uint8(np.clip((density.astype("f")-5)*11, 0, 255))
    lawns = np.uint8(np.clip((detached.astype("f")-.24*density)*10, 0, 255))
    lawns = np.maximum(lawns, residential)
    cover = np.maximum.reduce([extent, np.asarray(district), np.asarray(residential),
                               np.asarray(lots), np.asarray(roof), np.asarray(apron)])
    cover = np.maximum(cover, np.asarray(streets.filter(ImageFilter.GaussianBlur(2))))
    green = mask(features, "park", "school")
    field = mask(features, "field")
    court = mask(features, "court")
    walks = lighter(mask(features, "walk", stroke=3), mask(features, "school", stroke=5))
    trails = mask(features, "trail", stroke=2)
    # Paths through the forest shouldn't replace the surrounding canopy
    # with concrete. Include paths only where the ground itself is redrawn.
    cover = np.maximum.reduce([cover, np.asarray(green), np.asarray(field), np.asarray(court)])
    rng = np.random.default_rng(121)

    def noise(scale):
        a = rng.standard_normal((SIZE[1]//scale, SIZE[0]//scale), dtype="f")
        return np.asarray(Image.fromarray(a).resize(SIZE, Image.Resampling.BICUBIC))

    # Keep the palette varied at lawn, block and neighbourhood scales.
    sun = np.clip(.4 + noise(62)*.16 + noise(12)*.10, 0, 1)
    grain = noise(1)*3.5 + noise(4)*2.1 + noise(19)*3.4
    rgb = Image.new("RGB", SIZE)

    def paint(colour, area=None, dry=(0, 0, 0)):
        layers = [Image.fromarray(np.uint8(np.clip(c + grain + sun*d, 0, 255)))
                  for c, d in zip(colour, dry)]
        rgb.paste(Image.merge("RGB", layers), (0, 0), area)

    paint((155, 154, 145))
    paint((99, 127, 87), Image.fromarray(lawns), (59, 35, 15))
    paint((158, 154, 144), district)
    paint((143, 144, 141), mask(features, "industrial"))
    paint((99, 133, 86), green, (62, 31, 18))
    paint((105, 138, 91), field, (43, 19, 10))
    paint((169, 143, 109), trails)
    paint((182, 177, 163), lighter(lighter(streets, apron), walks))
    paint((135, 135, 129), drive)
    paint((108, 111, 112), lots)
    paint((82, 123, 112), court)
    # A little pre-emphasis on transitions helps the 2.93 m map hold narrow
    # paths under bilinear filtering without sharpening the aerial photo.
    rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.2, percent=55, threshold=7))
    rgb = shade(rgb, roof, cast)
    cover = np.minimum(cover, dry_land(mask(features, "reserve")))
    # Quantise the feather only. Zero alpha leaves the original pixels intact.
    alpha = np.uint8(np.rint(cover / 17.) * 17)
    rgb.putalpha(Image.fromarray(alpha))
    dest = DATA / "ground.webp"
    rgb.save(dest, quality=83, method=5)
    area = alpha.mean()/255 * 11990*9990/1e6
    print(dest.name, dest.stat().st_size, "bytes,", round(area, 2), "km² equivalent coverage")


if __name__ == "__main__":
    land = Land()
    land.apply_file(sys.argv[1], locations=True)
    counts = Counter(k for k, _ in land.features)
    print(counts)
    if counts["lot"] < 100 or counts["school"] < 5 or counts["park"] < 100:
        raise ValueError("Expected Honolulu land-use data")
    bake(land.features)
