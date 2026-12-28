"""python tools/bake_streets.py path/to/hawaii-261031.osm.pbf

Requires osmium, pyproj and shapely >= 2. Rebuild after changing roads or city.
Only display features are exported. All coordinates are trainer-local decimetres.
Street data © OpenStreetMap contributors, ODbL 1.0.
"""
import json
import sys
from pathlib import Path

import osmium
from pyproj import Transformer
from shapely import LineString, Polygon, STRtree, box, union_all
from shapely.affinity import translate

DATA = Path(__file__).resolve().parents[1] / "trainer" / "data"
UTM = Transformer.from_crs(4326, 26904, always_xy=True)
BOUNDS = box(-59950, -49950, 59950, 49950)
# Building ways, not whole city blocks. A name is attached only to lidar
# parts that lie predominantly inside the corresponding footprint.
LANDMARKS = {
    67136074: "iolani",
    61956010: "hale",
    61759072: "royal",
    61720485: "convention",
}


def local(n):
    x, y = UTM.transform(n.lon, n.lat)
    return round((x - 621000) * 10), round((2355000 - y) * 10)


class Streets(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.walks, self.aisles, self.lots = set(), [], []
        self.decks, self.sheds = [], []
        self.landmarks = {}

    def node(self, n):
        t = n.tags
        if t.get("highway") != "crossing" or t.get("crossing") in ("unmarked", "no"):
            return
        if t.get("crossing:markings", "no") not in ("no", "none") or t.get("crossing") in ("marked", "zebra"):
            self.walks.add(local(n))

    def way(self, w):
        t = w.tags
        if t.get("location") == "underground" or t.get("layer", "0").startswith("-"):
            return
        building = t.get("building")
        if w.id in LANDMARKS:
            dest = self.landmarks.setdefault(LANDMARKS[w.id], [])
        elif t.get("service") == "parking_aisle" and t.get("highway") == "service":
            dest = self.aisles
        elif building in ("parking", "garages") or t.get("parking") == "multi-storey":
            dest = self.decks
        elif building in ("industrial", "warehouse"):
            dest = self.sheds
        elif t.get("amenity") == "parking" and t.get("parking", "surface") == "surface" and not building:
            dest = self.lots
        else:
            return
        if len(w.nodes) < 2 or not all(n.location.valid() for n in w.nodes):
            return
        pts = [local(n) for n in w.nodes]
        if dest is self.aisles:
            geom = LineString(pts)
        elif len(pts) >= 4 and pts[0] == pts[-1]:
            geom = Polygon(pts).buffer(0)
        else:
            return
        if BOUNDS.intersects(geom):
            dest.append(geom)


def parking_rows(src, roads, parts):
    """Fit indicative 2.7 x 4.8 m stalls along mapped aisles, never across a road.

    Subtract the actual ribbon widths and lidar footprints. Test a whole strip
    at once, then split around obstructions. Reject duplicate/overlapping rows.
    """
    obstructions = list(parts)
    for width, _, coords in roads:
        path = LineString(list(zip(coords[::2], coords[1::2])))
        obstructions.append(path.buffer(width / 2, quad_segs=2))
    index, lots = STRtree(obstructions), STRtree(src.lots)
    used, rows = {}, []
    for aisle in src.aisles:
        pts = list(aisle.simplify(3).coords)
        for a, b in zip(pts, pts[1:]):
            line = LineString([a, b])
            if line.length < 85:
                continue
            for i in lots.query(line, predicate="intersects"):
                if i not in used:
                    lot = src.lots[i].intersection(BOUNDS)
                    cuts = index.query(lot, predicate="intersects")
                    used[i] = lot.difference(union_all(index.geometries.take(cuts)))
                dx, dz = (b[0] - a[0]) / line.length, (b[1] - a[1]) / line.length
                for side in (-1, 1):
                    nx, nz = -dz * side, dx * side
                    axis = translate(line, 47 * nx, 47 * nz)
                    # Erode the free area by the half-depth, allowing for rounded dm endpoints.
                    free = used[i].intersection(axis.buffer(30, cap_style="square")).buffer(-25)
                    inside = axis.intersection(free)
                    for run in getattr(inside, "geoms", [inside]):
                        count = int(run.length / 27)
                        if count < 3 or run.geom_type != "LineString":
                            continue
                        start = (run.length - count * 27) * .5
                        p, q = run.interpolate(start), run.interpolate(start + count * 27)
                        strip = LineString([p, q]).buffer(24, cap_style="flat")
                        if not used[i].covers(strip):
                            continue
                        used[i] = used[i].difference(strip)
                        rows.append([round(p.x), round(p.y), round(q.x), round(q.y), side * count])
    return sorted(rows)


def bake(pbf):
    src = Streets()
    src.apply_file(pbf, locations=True)
    roads = json.loads((DATA / "roads.json").read_bytes())["r"]
    city = json.loads((DATA / "city.json").read_bytes())["b"]
    parts, facades, landmarks = [], [], []
    decks, sheds = STRtree(src.decks), STRtree(src.sheds)
    named = {key: STRtree(shapes) for key, shapes in src.landmarks.items()}
    for base, top, rgb, *rings in city:
        if rgb & (1 << 24):
            continue
        outer, *holes = [list(zip(r[::2], r[1::2])) for r in rings]
        part = Polygon(outer, holes).buffer(0)
        parts.append(part)
        if part.area < 12000 or top - base > 450:
            continue
        for name, tree in named.items():
            if any(part.intersection(tree.geometries[i]).area > part.area * .6 for i in tree.query(part)):
                landmarks.append([*outer[0], top, name])
                break
        for style, tree in (("deck", decks), ("shed", sheds)):
            if any(part.intersection(tree.geometries[i]).area > part.area * .55 for i in tree.query(part)):
                # Anchor to a vertex and roof elevation, not the mutable city array order.
                facades.append([*outer[0], top, style])
                break
    nodes = {(x, z) for _, cls, f in roads if cls < 2 for x, z in zip(f[::2], f[1::2])}
    if {item[3] for item in landmarks} != set(LANDMARKS.values()):
        raise ValueError("Check Honolulu landmark ways against the current lidar")
    result = {"licence": "© OpenStreetMap contributors, ODbL 1.0", "crossings": sorted(src.walks & nodes),
              "rows": parking_rows(src, roads, parts), "facades": sorted(facades), "landmarks": sorted(landmarks)}
    out = DATA / "streets.json"
    out.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    print(out.name, out.stat().st_size, "bytes", {k: len(v) for k, v in result.items() if isinstance(v, list)})


if __name__ == "__main__":
    bake(sys.argv[1])
