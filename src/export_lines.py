"""Export trails and roads for the 3D site from the USGS National Map.

Writes site/public/data/lines.json. Each line is its class followed by integer steps of
STEP_M web-mercator metres: the first pair is measured east and south from the region
sheet's north-west corner, the rest from the point before. City streets are left out;
local roads are kept only where the Forest Service is their source.

Pages from the service are cached in data/lines/; delete it to download them again.

Usage:  python src/export_lines.py        (after export_site.py)
"""
import hashlib
import json
import os
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
CACHE = os.path.join(ROOT, "data", "lines")
SERVICE = "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer"
PAGE = 2000
STEP_M = 2.0
TOLERANCE_M = 3.0
CLASSES = ["highway", "road", "track", "trail"]
# layer id, filter, class
SOURCES = [
    (29, "1=1", "highway"),
    (30, "1=1", "highway"),
    (31, "1=1", "road"),
    (32, "source_originator = 'U.S. Forest Service'", "road"),
    (35, "1=1", "track"),
    (37, "1=1", "trail"),
]


def fetch_page(layer, where, bbox, offset):
    q = urllib.parse.urlencode({
        "where": where, "geometry": ",".join("%.1f" % v for v in bbox),
        "geometryType": "esriGeometryEnvelope", "inSR": 3857, "outSR": 3857,
        "spatialRel": "esriSpatialRelIntersects", "outFields": "objectid",
        "orderByFields": "objectid", "geometryPrecision": 1,
        "resultOffset": offset, "resultRecordCount": PAGE, "f": "json"})
    # the whole query is in the name, so a changed filter or sheet never reuses an old page
    cache = os.path.join(CACHE, f"{layer}_{hashlib.sha1(q.encode()).hexdigest()[:12]}.json")
    if not os.path.exists(cache):
        with urllib.request.urlopen(f"{SERVICE}/{layer}/query?{q}", timeout=180) as r:
            page = json.load(r)
        if "error" in page:
            raise RuntimeError(f"USGS layer {layer} at offset {offset}: {page['error']}")
        os.makedirs(CACHE, exist_ok=True)
        with open(cache, "w") as f:
            json.dump(page, f)
    with open(cache) as f:
        return json.load(f)


def fetch_paths(layer, where, bbox):
    paths = []
    offset = 0
    while True:
        page = fetch_page(layer, where, bbox, offset)
        for feature in page["features"]:
            paths.extend(feature.get("geometry", {}).get("paths", []))
        if not page.get("exceededTransferLimit"):
            return paths
        offset += len(page["features"])


def simplify(pts, tol):
    """Douglas-Peucker: drop points closer than tol to the line through the points kept."""
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        span = dx * dx + dy * dy
        far, worst = -1, tol * tol
        for i in range(a + 1, b):
            px, py = pts[i][0] - ax, pts[i][1] - ay
            if span:
                t = max(0.0, min(1.0, (px * dx + py * dy) / span))
                px, py = px - t * dx, py - t * dy
            d = px * px + py * py
            if d > worst:
                far, worst = i, d
        if far >= 0:
            keep[far] = True
            stack += [(a, far), (far, b)]
    return [p for p, k in zip(pts, keep) if k]


def runs_inside(pts, bbox):
    """The stretches of a path that lie on the sheet, each with the point just off either end
    so a line reaches the sheet edge instead of stopping a segment short of it."""
    x0, y0, x1, y1 = bbox
    inside = [x0 <= x <= x1 and y0 <= y <= y1 for x, y in pts]
    run = []
    for i, p in enumerate(pts):
        if inside[i] or (i > 0 and inside[i - 1]) or (i + 1 < len(pts) and inside[i + 1]):
            run.append(tuple(p))
            continue
        if len(run) > 1:
            yield run
        run = []
    if len(run) > 1:
        yield run


def pack(pts, bbox, cls, classes=CLASSES):
    """One line as [class, x, y, dx, dy, ...] in steps from the sheet's north-west corner."""
    x0, _, _, y1 = bbox
    steps = [(round((x - x0) / STEP_M), round((y1 - y) / STEP_M)) for x, y in pts]
    out = [classes.index(cls), *steps[0]]
    last = steps[0]
    for s in steps[1:]:
        if s == last:
            continue
        out += [s[0] - last[0], s[1] - last[1]]
        last = s
    return out if len(out) > 3 else None


def main():
    bbox = json.load(open(os.path.join(OUT, "site.json")))["region"]["bbox"]
    lines = []
    for layer, where, cls in SOURCES:
        paths = fetch_paths(layer, where, bbox)
        n = len(lines)
        for path in paths:
            for run in runs_inside(path, bbox):
                packed = pack(simplify(run, TOLERANCE_M), bbox, cls)
                if packed:
                    lines.append(packed)
        print(f"layer {layer:2d} {cls:8s} {len(paths):6d} paths, {len(lines) - n:6d} lines kept")
    with open(os.path.join(OUT, "lines.json"), "w") as f:
        json.dump(dict(step=STEP_M, origin=[bbox[0], bbox[3]], classes=CLASSES, lines=lines), f, separators=(",", ":"))


if __name__ == "__main__":
    main()
