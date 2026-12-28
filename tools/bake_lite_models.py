"""Build embedded-texture LITE variants for the Sandbox (Python 3 + Pillow).

Run `python tools/bake_lite_models.py` from the repo, or add --check to
verify the shipped variants without writing. Keep licensed assets inside
the trainer; never extract loose images. See trainer/data/CREDITS.txt.
"""
import argparse
import io
import json
import struct
from pathlib import Path

from PIL import Image


DATA = Path(__file__).resolve().parents[1] / "trainer" / "data"
# Keep the single-atlas m07 and m18 at full detail. m13 is vertex-coloured.
MODELS = (1, 2, 3, 4, 5, 6, 12, 14, 15, 16, 17, 19)


def unpack(data):
    magic, version, total, size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, kind) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Expected GLB 2.0")
    doc = json.loads(data[20:20 + size])
    length, kind = struct.unpack_from("<I4s", data, 20 + size)
    binary = data[28 + size:]
    if (kind != b"BIN\0" or length != len(binary) or len(doc["buffers"]) != 1
            or "uri" in doc["buffers"][0] or not 0 <= length - doc["buffers"][0]["byteLength"] <= 3):
        raise ValueError("Expected one embedded BIN chunk")
    return doc, binary


def chunk(kind, data, pad):
    data += pad * (-len(data) % 4)
    return struct.pack("<I4s", len(data), kind) + data


def limits(doc):
    # Use the higher budget for maps shared across roles. Keep transparency
    # masks and indexed artwork exact; thin cutouts are easy to lose.
    colour = set()
    for material in doc["materials"]:
        pbr = material.get("pbrMetallicRoughness", {})
        for slot in (pbr.get("baseColorTexture"), material.get("emissiveTexture")):
            if slot:
                colour.add(doc["textures"][slot["index"]]["source"])
    return {im["bufferView"]: 512 if i in colour else 256
            for i, im in enumerate(doc["images"]) if im["mimeType"] == "image/jpeg"}


def resize(data, limit):
    with Image.open(io.BytesIO(data)) as im:
        if im.format != "JPEG" or im.mode != "RGB":
            raise ValueError("Unexpected colour format")
        if max(im.size) <= limit:
            return data
        # Preserve independent channels in packed normal/roughness maps.
        small = im.resize(target_size(im.size, limit), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        small.save(out, "JPEG", quality=92, subsampling=0, optimize=True)
        return out.getvalue()


def target_size(size, limit):
    return tuple(max(1, round(x * min(1, limit / max(size)))) for x in size)


def bake(source):
    doc, binary = unpack(source)
    caps = limits(doc)
    out = bytearray()
    end = 0
    # Repack in original order. Never change a view index, stride or accessor.
    for i, view in sorted(enumerate(doc["bufferViews"]), key=lambda pair: pair[1].get("byteOffset", 0)):
        start = view.get("byteOffset", 0)
        # Original exports align image payloads to eight bytes.
        if view["buffer"] != 0 or start < end or start - end > 7 or start % 4:
            raise ValueError("Unexpected GLB layout")
        end = start + view["byteLength"]
        payload = binary[start:end]
        if i in caps:
            payload = resize(payload, caps[i])
        out.extend(bytes(-len(out) % 4))
        view.update(byteOffset=len(out), byteLength=len(payload))
        out.extend(payload)
    if not 0 <= len(binary) - end <= 7:
        raise ValueError("Unreferenced binary payload")
    doc["buffers"][0]["byteLength"] = len(out)
    body = chunk(b"JSON", json.dumps(doc, separators=(",", ":")).encode(), b" ")
    body += chunk(b"BIN\0", bytes(out), b"\0")
    return struct.pack("<4sII", b"glTF", 2, len(body) + 12) + body


def verify(source, variant):
    original, before = unpack(source)
    lite, after = unpack(variant)
    caps = limits(original)
    images = {im["bufferView"] for im in original["images"]}
    old, new = original.pop("bufferViews"), lite.pop("bufferViews")
    original["buffers"][0].pop("byteLength")
    lite["buffers"][0].pop("byteLength")
    if original != lite or len(old) != len(new):
        raise ValueError("Changed model structure or material bindings")
    totals = [0, 0]
    for i, (a, b) in enumerate(zip(old, new)):
        parts = []
        for view, data in ((a, before), (b, after)):
            offset, size = view.pop("byteOffset", 0), view.pop("byteLength")
            if offset % 4 or offset + size > len(data):
                raise ValueError("Invalid buffer view")
            parts.append(data[offset:offset + size])
        if a != b or (i not in caps and parts[0] != parts[1]):
            raise ValueError(f"Changed non-resizable data in view {i}")
        if i in images:
            sizes = []
            for j, part in enumerate(parts):
                with Image.open(io.BytesIO(part)) as im:
                    im.load()
                    sizes.append(im.size)
                    totals[j] += im.width * im.height * 4
            if i in caps and sizes[1] != target_size(sizes[0], caps[i]):
                raise ValueError(f"Incorrect resolution in view {i}")
    return totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for number in MODELS:
        name = f"m{number:02}.bin"
        source = (DATA / name).read_bytes()
        path = DATA / "lite" / name
        variant = path.read_bytes() if args.check else bake(source)
        old, new = verify(source, variant)
        if not args.check:
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(variant)
        print(f"{name}: {len(source):,} -> {len(variant):,} bytes; RGBA {old/1e6:.2f} -> {new/1e6:.2f} MB")


if __name__ == "__main__":
    main()
