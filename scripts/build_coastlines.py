"""Build interface_ui/src/data/coast.json: land outlines for the Earth globe, from Natural Earth 110m land
(public domain) as packaged by world-atlas (TopoJSON).

    curl -sSL -o /tmp/land-110m.json https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json
    python3 scripts/build_coastlines.py /tmp/land-110m.json

Output: {"source", "license", "rings": [[lon, lat, lon, lat, ...], ...]} with coordinates rounded to 0.1 degree.
"""
import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "interface_ui" / "src" / "data" / "coast.json"


def decode_arcs(topo):
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:  # delta-encoded integer positions
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)
    return arcs


def ring_points(arcs, ring):
    pts = []
    for i in ring:
        seg = arcs[i] if i >= 0 else arcs[~i][::-1]  # negative index = arc traversed backwards
        pts.extend(seg if not pts else seg[1:])
    return pts


def main(path):
    topo = json.loads(Path(path).read_text())
    arcs = decode_arcs(topo)
    rings = []
    for geom in topo["objects"]["land"]["geometries"]:
        polys = geom["arcs"] if geom["type"] == "MultiPolygon" else [geom["arcs"]]
        for poly in polys:
            for ring in poly:
                pts = ring_points(arcs, ring)
                flat = []
                for lon, lat in pts:
                    flat += [round(lon, 1), round(lat, 1)]
                rings.append(flat)
    OUT.write_text(json.dumps({
        "source": "Natural Earth 110m land via world-atlas@2 (https://github.com/topojson/world-atlas)",
        "license": "Public domain",
        "rings": rings,
    }, separators=(",", ":")))
    print(f"{len(rings)} rings, {sum(len(r) // 2 for r in rings)} points -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1])
