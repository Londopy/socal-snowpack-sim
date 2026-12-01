"""Export the named summits on the region sheet for the 3D site.

Names and positions are the USGS Geographic Names Information System's "Summit" features.
GNIS points can sit well off the top, so each is moved to the highest ground within 150 m,
which also gives its height. The 34 peaks the model covers are left out; the map already
names them. A few tops that GNIS has no name for are added from UNLISTED. Writes
site/public/data/summits.json, highest first.

Usage:  python src/export_summits.py        (after export_site.py)
"""
import json
import math
import os
import urllib.parse
import urllib.request

from export_site import snap_summit, unmerc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
CACHE = os.path.join(ROOT, "data", "summits")
SERVICE = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/5/query"
PAGE = 2000
FT = 3.28084
# a GNIS summit this close to one of the model's peaks is that peak under another name
SAME_PEAK_M = 500.0
# Tops with a name in common use that GNIS does not list, each with a point near the top.
# West Baldy is the 9,988 ft top on the ridge west of Mt. San Antonio's summit
UNLISTED = [("West Baldy", [(34.2872, -117.6536)])]


def fetch_page(bbox, offset):
    cache = os.path.join(CACHE, "%d_%d_%d_%d_%d.json" % (*[round(v) for v in bbox], offset))
    if not os.path.exists(cache):
        q = urllib.parse.urlencode({
            "where": "gaz_featureclass = 'Summit'", "geometry": ",".join("%.1f" % v for v in bbox),
            "geometryType": "esriGeometryEnvelope", "inSR": 3857, "outSR": 4326,
            "spatialRel": "esriSpatialRelIntersects", "outFields": "gaz_id,gaz_name",
            "orderByFields": "gaz_id", "resultOffset": offset, "resultRecordCount": PAGE, "f": "json"})
        with urllib.request.urlopen(SERVICE + "?" + q, timeout=180) as r:
            page = json.load(r)
        if "error" in page:
            raise RuntimeError(f"USGS place names at offset {offset}: {page['error']}")
        os.makedirs(CACHE, exist_ok=True)
        with open(cache, "w") as f:
            json.dump(page, f)
    with open(cache) as f:
        return json.load(f)


def fetch_summits(bbox):
    """Each summit as (name, [(lat, lon), ...]); a few names have more than one point.
    The service repeats some records, so each id is kept once."""
    out = {}
    offset = 0
    while True:
        page = fetch_page(bbox, offset)
        for feature in page["features"]:
            points = feature["geometry"].get("points") or [[feature["geometry"]["x"], feature["geometry"]["y"]]]
            out[feature["attributes"]["gaz_id"]] = (feature["attributes"]["gaz_name"], [(lat, lon) for lon, lat in points])
        if not page.get("exceededTransferLimit"):
            return list(out.values())
        offset += len(page["features"])


def metres_apart(a, b):
    """Ground distance between two (lat, lon) points close enough for a flat map to do."""
    north = (a[0] - b[0]) * 111320.0
    east = (a[1] - b[1]) * 111320.0 * math.cos(math.radians(a[0]))
    return math.hypot(north, east)


def is_known(point, known):
    return any(metres_apart(point, k) < SAME_PEAK_M for k in known)


def main():
    meta = json.load(open(os.path.join(OUT, "site.json")))
    bbox = meta["region"]["bbox"]
    known = [(p["lat"], p["lon"]) for p in meta["peaks"]]
    south, west = unmerc(bbox[0], bbox[1])
    north, east = unmerc(bbox[2], bbox[3])
    summits = []
    for name, points in [*fetch_summits(bbox), *UNLISTED]:
        # the top is the highest of a name's points once each has been moved onto high ground
        (lat, lon), top = max((snap_summit(lat, lon) for lat, lon in points), key=lambda s: s[1])
        if not (south <= lat <= north and west <= lon <= east) or is_known((lat, lon), known):
            continue
        summits.append([name, round(lat, 5), round(lon, 5), round(top * FT)])
    summits.sort(key=lambda s: -s[3])
    with open(os.path.join(OUT, "summits.json"), "w", encoding="utf-8") as f:
        json.dump(dict(source="USGS Geographic Names Information System", unlisted=[name for name, _ in UNLISTED],
                       summits=summits), f, separators=(",", ":"), ensure_ascii=False)
    print(f"{len(summits)} summits, {summits[0][0]} {summits[0][3]} ft down to {summits[-1][0]} {summits[-1][3]} ft")


if __name__ == "__main__":
    main()
