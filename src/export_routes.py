"""Export unofficial routes for the 3D site from a KML file.

The routes come from the Mt. Baldy closure routes project (londo.me/baldy-closure-routes):
approaches that are not on any official trail map, most of them traced by computer on a
lidar elevation model rather than recorded with a GPS. Trails the KML marks as closed are
left out, because the map already draws them as trails. The KML's polygon, the approximate
closure area, is kept as an outline. Writes site/public/data/routes.json in the same packed form as lines.json.

Usage:  python src/export_routes.py path/to/baldy_closure_routes.kml        (after export_site.py)
"""
import json
import os
import sys
import xml.etree.ElementTree as ET

from export_lines import STEP_M, TOLERANCE_M, pack, runs_inside, simplify
from export_site import merc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
KML = "{http://www.opengis.net/kml/2.2}"
CLASSES = ["route", "closure"]


def wanted(name, description):
    """Off-trail and traced lines, and official lines that are part of a numbered route."""
    return "Closed by Forest Order" not in description or "traced" in name


def routes(kml):
    """Each kept line as (name, class, [(x, y), ...]) in web-mercator metres. Lines are
    routes; the ring round a polygon is the closure area's outline."""
    for mark in ET.parse(kml).getroot().iter(KML + "Placemark"):
        name = (mark.findtext(KML + "name") or "").strip()
        if not wanted(name, mark.findtext(KML + "description") or ""):
            continue
        for tag, cls in (("LineString", "route"), ("LinearRing", "closure")):
            for line in mark.iter(KML + tag):
                pts = []
                for point in (line.findtext(KML + "coordinates") or "").split():
                    lon, lat = point.split(",")[:2]
                    pts.append(merc(float(lat), float(lon)))
                if len(pts) > 1:
                    yield name, cls, pts


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: python src/export_routes.py path/to/routes.kml")
    bbox = json.load(open(os.path.join(OUT, "site.json")))["region"]["bbox"]
    names, lines = set(), []
    for name, cls, pts in routes(sys.argv[1]):
        for run in runs_inside(pts, bbox):
            packed = pack(simplify(run, TOLERANCE_M), bbox, cls, CLASSES)
            if packed:
                lines.append(packed)
                names.add(name)
    with open(os.path.join(OUT, "routes.json"), "w") as f:
        json.dump(dict(step=STEP_M, origin=[bbox[0], bbox[3]], classes=CLASSES, lines=lines), f, separators=(",", ":"))
    print(f"{len(lines)} lines from {len(names)} placemarks")


if __name__ == "__main__":
    main()
