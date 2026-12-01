"""Export ski runs and lifts for the 3D site from OpenStreetMap.

Writes site/public/data/ski.json in the same packed form as lines.json. Downhill runs are
classed by the difficulty OpenStreetMap gives them, and the few it gives none are left out.
Lifts it marks abandoned go in the "old" class, with the runs of closed areas traced by
hand in src/old_ski_runs.json.

The OpenStreetMap data is (c) OpenStreetMap contributors and stays under the Open Database
License, https://www.openstreetmap.org/copyright, unlike the rest of this repo's data and code.
The reply is cached in data/ski/; delete it to ask again.

Usage:  python src/export_ski.py        (after export_site.py)
"""
import hashlib
import json
import os
import urllib.parse
import urllib.request

from export_lines import STEP_M, TOLERANCE_M, pack, runs_inside, simplify
from export_site import merc, unmerc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
CACHE = os.path.join(ROOT, "data", "ski")
OLD_RUNS = os.path.join(ROOT, "src", "old_ski_runs.json")
OVERPASS = "https://overpass-api.de/api/interpreter"
CLASSES = ["easy", "intermediate", "advanced", "lift", "old"]
DIFFICULTY = {"novice": "easy", "easy": "easy", "intermediate": "intermediate", "advanced": "advanced",
              "expert": "advanced", "freeride": "advanced", "extreme": "advanced"}
LIFTS = "chair_lift|gondola|cable_car|mixed_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet"
ATTRIBUTION = "(c) OpenStreetMap contributors, Open Database License, https://www.openstreetmap.org/copyright"


def fetch(bbox):
    south, west = unmerc(bbox[0], bbox[1])
    north, east = unmerc(bbox[2], bbox[3])
    box = "%.4f,%.4f,%.4f,%.4f" % (south, west, north, east)
    query = (f'[out:json][timeout:120];(way["piste:type"="downhill"]({box});'
             f'way["aerialway"~"^({LIFTS})$"]({box}););out tags geom;')
    cache = os.path.join(CACHE, hashlib.sha1(query.encode()).hexdigest()[:12] + ".json")
    if not os.path.exists(cache):
        # Overpass turns away requests that do not name a client
        req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": query}).encode(),
                                     headers={"User-Agent": "map-data-export/1.0"})
        with urllib.request.urlopen(req, timeout=180) as r:
            raw = r.read()
        # a query that ran out of time still answers 200, with a remark and whatever it had
        reply = json.loads(raw)
        if "remark" in reply or "elements" not in reply:
            raise RuntimeError(f"Overpass did not finish the query: {reply.get('remark', 'no elements in the reply')}")
        os.makedirs(CACHE, exist_ok=True)
        with open(cache, "wb") as f:
            f.write(raw)
    with open(cache, encoding="utf-8") as f:
        return json.load(f)["elements"]


def classify(tags):
    """The class a way is drawn in, or None to leave it out."""
    if "aerialway" in tags:
        return "old" if tags.get("abandoned") == "yes" or tags.get("disused") == "yes" else "lift"
    return DIFFICULTY.get(tags.get("piste:difficulty"))


def old_areas():
    """The closed areas traced by hand: each has a label and its runs as [(lat, lon), ...]."""
    with open(OLD_RUNS, encoding="utf-8") as f:
        return json.load(f)["areas"]


def old_runs():
    return [run for area in old_areas() for run in area["runs"]]


def label_point(area):
    """Where an area's name goes: the middle of the box round its runs."""
    lats = [lat for run in area["runs"] for lat, _ in run]
    lons = [lon for run in area["runs"] for _, lon in run]
    return round((min(lats) + max(lats)) / 2, 5), round((min(lons) + max(lons)) / 2, 5)


def main():
    bbox = json.load(open(os.path.join(OUT, "site.json")))["region"]["bbox"]
    counts = dict.fromkeys(CLASSES, 0)
    lines = []
    ways = [(classify(w["tags"]), [(p["lat"], p["lon"]) for p in w["geometry"]]) for w in fetch(bbox)]
    ways += [("old", run) for run in old_runs()]
    for cls, points in ways:
        if cls is None:
            continue
        pts = [merc(lat, lon) for lat, lon in points]
        for run in runs_inside(pts, bbox):
            packed = pack(simplify(run, TOLERANCE_M), bbox, cls, CLASSES)
            if packed:
                lines.append(packed)
                counts[cls] += 1
    with open(os.path.join(OUT, "ski.json"), "w") as f:
        areas = [dict(label=a["label"], lat=label_point(a)[0], lon=label_point(a)[1]) for a in old_areas()]
        json.dump(dict(attribution=ATTRIBUTION, step=STEP_M, origin=[bbox[0], bbox[3]], classes=CLASSES, areas=areas, lines=lines), f,
                  separators=(",", ":"))
    print(", ".join(f"{n} {c}" for c, n in counts.items()))


if __name__ == "__main__":
    main()
