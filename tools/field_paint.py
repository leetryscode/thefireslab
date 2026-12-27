"""Static field artwork and placement for bake_surfaces.py.

Pitch outlines © OpenStreetMap contributors, ODbL 1.0. The markings are
illustrative, not a survey of individual facilities.
"""
from collections import Counter

import numpy as np
import osmium
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely import Polygon, box


def artwork(atlas):
    # Coordinates in 4x pixels. Keep gutters for hardware mip filtering.
    image = Image.new("RGB", (1024, 1024), "#748e66")
    d = ImageDraw.Draw(image)
    chalk = "#ece6cf"
    for x in range(0, 1800, 74):
        d.line([(x, 0), (x - 660, 660)], "#6e8963", 32)
    # Home at 320,540. The outfield points up. Dirt arc, cut grass,
    # running lanes, batter's circle, bases and mound.
    dirt = "#b38264"
    d.pieslice((55, 275, 585, 805), 225, 315, fill=dirt)
    d.arc((55, 275, 585, 805), 225, 315, "#a67759", 6)
    d.polygon([(320, 516), (239, 435), (320, 354), (401, 435)], "#75905c")
    for x, y, r in [(320, 540, 28), (320, 435, 16), (215, 435, 20), (425, 435, 20)]:
        d.ellipse((x-r, y-r, x+r, y+r), dirt)
    d.line([(14, 234), (320, 540), (626, 234)], chalk, 3)
    for x, y in [(320, 540), (320, 330), (215, 435), (425, 435), (320, 435)]:
        d.rectangle((x-4, y-4, x+4, y+4), chalk)
    # Tennis: baselines, doubles lanes, service boxes and net.
    d.rectangle((640, 0, 1023, 325), "#668b79")
    d.rectangle((674, 32, 990, 294), "#547d90", chalk, 4)
    for y in [65, 261]:
        d.line((674, y, 990, y), chalk, 4)
    for x in [740, 924]:
        d.line((x, 65, x, 261), chalk, 4)
    d.line((740, 163, 924, 163), chalk, 4)
    d.line((832, 27, 832, 299), "#334f54", 6)
    # Basketball: painted keys, half-court line and arcs.
    d.rectangle((640, 326, 1023, 639), "#a97963")
    d.rectangle((660, 346, 1004, 619), "#688681", chalk, 4)
    d.line((832, 346, 832, 619), chalk, 4)
    d.ellipse((809, 449, 855, 515), outline=chalk, width=4)
    for x, sign in [(660, 1), (1004, -1)]:
        k = x + 70 * sign
        d.rectangle((min(k, x), 438, max(k, x), 526), "#b08466", chalk, 4)
        d.ellipse((k-20, 450, k+20, 514), outline=chalk, width=3)
        start = -90 if sign == 1 else 90
        d.arc((x-107, 364, x+107, 600), start, start + 180, chalk, 4)
    # Gridiron: end zones, five-yard intervals and hash marks.
    d.rectangle((0, 640, 1023, 1023), "#668359")
    d.rectangle((32, 664, 992, 1000), "#456956")
    for i in range(20):
        x = 112 + 40 * i
        d.rectangle((x, 664, x+40, 1000), "#74925a" if i % 2 else "#799860")
        d.line((x, 664, x, 1000), chalk, 3)
        for j in range(1, 5):
            for y in [777, 877]:
                d.line((x+8*j, y, x+8*j, y+10), chalk, 2)
    d.line((912, 664, 912, 1000), chalk, 3)
    d.rectangle((32, 664, 992, 1000), outline=chalk, width=5)
    # Pack the track beside the gridiron, keeping the same 512 x 256 atlas.
    grid = image.crop((0, 640, 1024, 1024))
    image.paste(grid.resize((896, 384), Image.Resampling.LANCZOS), (0, 640))
    d.rectangle((896, 640, 1023, 895), "#a05d50")
    for lane in range(8):
        x = 912 + lane * 12
        d.rectangle((x, 640, x + 11, 895), "#a35f51" if lane % 2 else "#99584e")
        d.line((x, 640, x, 895), "#e8cbb3", 2 if lane else 4)
        d.line((x, 668 + lane * 6, x + 11, 668 + lane * 6), chalk, 2)
    d.line((1008, 640, 1008, 895), chalk, 4)
    d.line((912, 854, 1008, 854), chalk, 3)
    d.rectangle((896, 896, 1023, 1023), "#758e60")
    # Bake the fading and wear here, with no noise function on the GPU.
    rng = np.random.default_rng(23)
    tone = rng.normal(0, 2, (256, 256))
    for size, strength in [(13, 4), (55, 2)]:
        noise = Image.fromarray(rng.normal(0, strength, (size, size)).astype("f"))
        tone += np.asarray(noise.resize((256, 256), Image.Resampling.BICUBIC))
    pixels = np.asarray(image.resize((256, 256), Image.Resampling.LANCZOS))
    atlas.paste(Image.fromarray(np.clip(pixels + tone[:, :, None], 0, 255).astype("uint8")), (256, 0))


def diamond(poly):
    # Find the two foul sides, even where a curved backstop separates
    # them. Reject near-rectangles and ambiguous small, partial infields.
    if not 2300 < poly.area < 19000 or poly.area > .9 * poly.minimum_rotated_rectangle.area:
        return
    points = np.array(poly.simplify(1.5).exterior.coords)
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    i, j = np.argsort(lengths)[-2:]
    if lengths[i] < .36 * np.sqrt(poly.area):
        return
    one, two = points[i:i+2], points[j:j+2]
    gaps = np.linalg.norm(one[:, None] - two[None, :], axis=2)
    a, b = np.unravel_index(gaps.argmin(), gaps.shape)
    if gaps[a, b] > .72 * np.sqrt(poly.area):
        return
    u, v = (one[1-a] - one[a]) / lengths[i], (two[1-b] - two[b]) / lengths[j]
    if abs(u @ v) > .55:
        return
    forward = (u + v) / np.linalg.norm(u + v)
    return np.array([[forward[1], -forward[0]], -forward])


def school_track(patch, oval, field):
    """The school oval maps the grass inside the track, not a second pitch."""
    corners = np.array(oval.minimum_rotated_rectangle.exterior.coords)
    centre = corners[:4].mean(axis=0)
    edges = np.diff(corners, axis=0)[:2]
    lengths = np.linalg.norm(edges, axis=1)
    radius = min(lengths) / 2
    arm = max(lengths) / 2 - radius
    along = edges[lengths.argmax()] / max(lengths)
    across = np.array([-along[1], along[0]])
    ends = centre + np.array([[-arm], [arm]]) * along
    # These coordinates are shared by the turf and the lanes, avoiding
    # overlaps and gaps on the bends. The field itself keeps its original UVs.
    angles = np.linspace(-np.pi / 2, np.pi / 2, 33)
    arc = np.outer(np.cos(angles), along) + np.outer(np.sin(angles), across)
    normals = np.vstack((arc, -arc))
    origins = np.repeat(ends[::-1], len(arc), axis=0)
    inner = origins + normals * radius
    outer = origins + normals * (radius + 8 * 1.22)
    grass = Polygon(inner)
    assert grass.contains(field)
    matrix = np.diag([0.16, 0.30]) @ np.array([along, across])
    patch(grass.difference(field), [*matrix.flat, *([496, 240] - matrix @ centre)])
    # A short strip of lane paint repeated around the entire oval. Project
    # across each chord so every lane continues at the same radius.
    for i in range(len(inner)):
        j = (i + 1) % len(inner)
        quad = Polygon([inner[i], inner[j], outer[j], outer[i]])
        chord = inner[j] - inner[i]
        outward = normals[i] + normals[j]
        u = outward * (24 / (outward @ (outer[i] - inner[i])))
        # Use the start/finish marks only on the straights.
        straight = j % len(arc) == 0
        v = chord * ((56 if straight else 3) / (chord @ chord))
        matrix = np.array([u, v])
        patch(quad, [*matrix.flat, *([484, 164 if straight else 194] - matrix @ inner[i])])


class Pitches(osmium.SimpleHandler):
    rects = {
        # atlas x,y,w,h (4x pixels), regulation length and width in metres
        "tennis": (660, 16, 344, 294, 23.77, 10.97),
        "basketball": (660, 346, 344, 273, 28, 15),
        "american_football": (28, 664, 840, 336, 109.73, 48.77)
    }

    def __init__(self, patch):
        super().__init__()
        self.patch = patch
        self.count = Counter()
        self.utm = Transformer.from_crs(4326, 26904, always_xy=True)
        # Avoid the northwest imagery fade. Keep only complete venues.
        self.bounds = box(-3750, -3200, 4700, 3100).difference(
            Polygon([(-3750, -3200), (-2100, -3200), (-3750, -1450)]))
        self.placed = []
        self.oval = self.infield = None

    def finish(self):
        if self.oval is not None and self.infield is not None:
            school_track(self.patch, self.oval, self.infield)
            self.count["track"] += 1

    def way(self, w):
        sport = w.tags.get("sport")
        if sport not in self.rects and sport not in ("baseball", "softball"):
            return
        if w.tags.get("leisure") != "pitch" or not w.is_closed() or w.tags.get("indoor") == "yes":
            return
        if len(w.nodes) < 4 or not all(n.location.valid() for n in w.nodes):
            return
        p = np.array([self.utm.transform(n.lon, n.lat) for n in w.nodes])
        p = (p - [621000, 2355000]) * [1, -1]
        poly = Polygon(p)
        if not self.bounds.contains(poly) or not poly.is_valid or poly.area < 150:
            return
        # Both ways are tagged american_football. Only this paired site has
        # a confirmed oval in the photo. Do not infer tracks at other schools.
        if w.id == 607633023:
            self.oval = poly
            return
        school_field = w.id == 816439416
        if sport in self.rects:
            x, y, w, h, length, width = self.rects[sport]
            box = np.array(poly.minimum_rotated_rectangle.exterior.coords)
            sides = np.diff(box, axis=0)[:2]
            sizes = np.linalg.norm(sides, axis=1)
            if sizes[1] > sizes[0]:
                sides, sizes = sides[::-1], sizes[::-1]
            ratios = sizes / [length, width]
            if min(ratios) < .76 or max(ratios) > 1.58 or poly.area < .94 * sizes.prod():
                return
            # Do not stamp one huge court across a grouped facility.
            centre = box[:4].mean(axis=0)
            axes = sides / sizes[:, None]
            scale = np.minimum(sizes * .99, [length, width])
            poly = Polygon(centre + (np.array([[-1,-1], [1,-1], [1,1], [-1,1]]) * scale / 2) @ axes)
            matrix = axes * (np.array([w, h]) / scale / 4)[:, None]
            offset = [256 + (x + w/2) / 4, (y + h/2) / 4] - matrix @ centre
        else:
            axes = diamond(poly)
            if axes is None:
                return
            local = p @ axes.T
            centre = (local.min(axis=0) + local.max(axis=0)) / 2
            scale = 152 / np.ptp(local, axis=0)
            matrix = axes * scale[:, None]
            offset = [336, 80] - centre * scale
        # Shared outfields are common. Clip the second outfield; don't
        # double-stamp a multi-sport court mapped with two separate ways.
        for other in self.placed:
            if poly.intersects(other):
                clipped = poly.difference(other)
                if clipped.area < poly.area * .8 or clipped.geom_type != "Polygon":
                    return
                poly = clipped
        self.placed.append(poly)
        if school_field:
            self.infield = poly
        self.patch(poly, [*matrix.flat, *offset])
        self.count[sport] += 1
