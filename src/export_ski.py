"""Export ski runs and lifts for the 3D site from OpenStreetMap.

Writes site/public/data/ski.json in the same packed form as lines.json. Downhill runs are
classed by the difficulty OpenStreetMap gives them, and the few it gives none are left out.
Lifts it marks abandoned go in the "old" class, with the runs of closed areas traced by
hand in src/old_ski_runs.json. A working lift with no run near it is left out: tubing hills
and an alpine slide have conveyors and a chairlift of their own, and they are not skiing.
Nor is the Palm Springs Aerial Tramway, which goes to site/public/data/tram.json for the map
to draw on its own.

The OpenStreetMap data is (c) OpenStreetMap contributors and stays under the Open Database
License, https://www.openstreetmap.org/copyright, unlike the rest of this repo's data and code.
The reply is cached in data/ski/; delete it to ask again.

Usage:  python src/export_ski.py        (after export_site.py)
"""
import json
import os

import overpass
from export_lines import STEP_M, TOLERANCE_M, pack, runs_inside, simplify
from export_site import merc, unmerc
from export_summits import metres_apart

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
CACHE = os.path.join(ROOT, "data", "ski")
OLD_RUNS = os.path.join(ROOT, "src", "old_ski_runs.json")
CLASSES = ["easy", "intermediate", "advanced", "lift", "old"]
DIFFICULTY = {"novice": "easy", "easy": "easy", "intermediate": "intermediate", "advanced": "advanced",
              "expert": "advanced", "freeride": "advanced", "extreme": "advanced"}
LIFTS = "chair_lift|gondola|cable_car|mixed_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet"
# a working lift further than this from every run serves something other than skiing
NEAR_RUN_M = 500.0


def fetch(bbox):
    box = overpass.box(bbox, unmerc)
    query = (f'[out:json][timeout:120];(way["piste:type"="downhill"]({box});'
             f'way["aerialway"~"^({LIFTS})$"]({box}););out tags geom;')
    return overpass.ask(query, CACHE)


def classify(tags):
    """The class a way is drawn in, or None to leave it out."""
    if "aerialway" in tags:
        return "old" if tags.get("abandoned") == "yes" or tags.get("disused") == "yes" else "lift"
    return DIFFICULTY.get(tags.get("piste:difficulty"))


def ski_ways(ways):
    """The (tags, points) ways that belong on a ski map: every run, and the lifts that have a
    run within reach. Abandoned lifts stay, since their runs are the ones traced by hand.
    A cable car is the tramway, which the map draws on its own, however near a run it comes."""
    run_points = [p for tags, points in ways if "aerialway" not in tags for p in points]

    def keep(tags, points):
        if tags.get("aerialway") == "cable_car":
            return False
        if "aerialway" not in tags or classify(tags) == "old":
            return True
        return any(metres_apart(p, q) <= NEAR_RUN_M for p in points for q in run_points)

    return [(tags, points) for tags, points in ways if keep(tags, points)]


def tramway(ways):
    """The name and line of the one cable car on the sheet, the Palm Springs Aerial Tramway."""
    for tags, points in ways:
        if tags.get("aerialway") == "cable_car" and tags.get("name"):
            return {"name": tags["name"], "line": [[round(lat, 5), round(lon, 5)] for lat, lon in points]}
    raise LookupError("no named cable car in the OpenStreetMap answer, so there is no tramway to draw")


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
    everything = [(w["tags"], [(p["lat"], p["lon"]) for p in w["geometry"]]) for w in fetch(bbox)]
    # worked out before the file is opened, so a reply with no tramway leaves the old file as it was
    tram = dict(attribution=overpass.ATTRIBUTION, **tramway(everything))
    with open(os.path.join(OUT, "tram.json"), "w", encoding="utf-8") as f:
        json.dump(tram, f, separators=(",", ":"))
    found = ski_ways(everything)
    ways = [(classify(tags), points) for tags, points in found]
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
        json.dump(dict(attribution=overpass.ATTRIBUTION, step=STEP_M, origin=[bbox[0], bbox[3]], classes=CLASSES, areas=areas, lines=lines), f,
                  separators=(",", ":"))
    print(", ".join(f"{n} {c}" for c, n in counts.items()))


if __name__ == "__main__":
    main()
