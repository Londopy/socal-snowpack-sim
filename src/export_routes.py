"""Export unofficial routes for the 3D site from a KML file.

The routes come from the Mt. Baldy closure routes project (londo.me/baldy-closure-routes):
approaches that are not on any official trail map, most of them traced by computer on a
lidar elevation model rather than recorded with a GPS. The closed trails and road in the KML
have no number and are left out. Each route keeps its number, name
and the colour the KML gives it, with its lines as [lat, lon] corners. The KML's polygon, the
approximate closure area, is kept as an outline in the same packed form as lines.json. Writes
site/public/data/routes.json.

Usage:  python src/export_routes.py path/to/baldy_closure_routes.kml        (after export_site.py)
"""
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

from export_lines import STEP_M, TOLERANCE_M, pack, runs_inside, simplify
from export_site import merc, unmerc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
KML = "{http://www.opengis.net/kml/2.2}"
CLASSES = ["closure"]


def colours(root):
    """Line colour by style id. KML writes a colour as aabbggrr."""
    out = {}
    for style in root.iter(KML + "Style"):
        c = style.findtext(f"{KML}LineStyle/{KML}color")
        if c:
            out[style.get("id")] = f"#{c[6:8]}{c[4:6]}{c[2:4]}"
    return out


def routes(kml):
    """Each kept line as (name, colour, class, [(x, y), ...]) in web-mercator metres. Lines
    with a numbered name ("4. San Antonio Ridge: ...") are routes; the ring round a polygon is
    the closure area's outline. Closed trails and the closed road have no number."""
    root = ET.parse(kml).getroot()
    colour = colours(root)
    for mark in root.iter(KML + "Placemark"):
        name = (mark.findtext(KML + "name") or "").strip()
        style = (mark.findtext(KML + "styleUrl") or "").lstrip("#")
        for tag, cls in (("LineString", "route"), ("LinearRing", "closure")):
            for line in mark.iter(KML + tag):
                pts = []
                for point in (line.findtext(KML + "coordinates") or "").split():
                    lon, lat = point.split(",")[:2]
                    pts.append(merc(float(lat), float(lon)))
                if len(pts) > 1 and (cls == "closure" or re.match(r"\d+\. ", name)):
                    yield name, colour.get(style), cls, pts


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: python src/export_routes.py path/to/routes.kml")
    bbox = json.load(open(os.path.join(OUT, "site.json")))["region"]["bbox"]
    named, lines = {}, []
    for name, colour, cls, pts in routes(sys.argv[1]):
        for run in runs_inside(pts, bbox):
            run = simplify(run, TOLERANCE_M)
            if cls == "closure":
                packed = pack(run, bbox, cls, CLASSES)
                if packed:
                    lines.append(packed)
                continue
            if len(run) < 2:
                continue
            num = re.match(r"(\d+)\. (.+)", name)
            route = named.setdefault(name, dict(num=int(num[1]), name=num[2], colour=colour, lines=[]))
            route["lines"].append([[round(v, 5) for v in unmerc(x, y)] for x, y in run])
    listed = sorted(named.values(), key=lambda r: r["num"])
    with open(os.path.join(OUT, "routes.json"), "w") as f:
        json.dump(dict(step=STEP_M, origin=[bbox[0], bbox[3]], classes=CLASSES, lines=lines, routes=listed), f, separators=(",", ":"))
    print(f"{len(listed)} routes and {len(lines)} closure outlines")


if __name__ == "__main__":
    main()
