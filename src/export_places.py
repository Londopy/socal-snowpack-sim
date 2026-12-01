"""Export trailheads, parking, campsites and the like for the 3D site from OpenStreetMap.

Writes site/public/data/places.json: each place is [kind, name, latitude, longitude], with
kind an index into KINDS and an empty name where OpenStreetMap has none. Parking is only
kept where it serves a trailhead: within 300 m of one, or named like one. Campsites, picnic
sites and ranger stations are only kept if they have a name, which leaves out back gardens
and unnamed tables.

The data is (c) OpenStreetMap contributors and stays under the Open Database License,
unlike the rest of this repo's data and code. The reply is cached in data/places/.

Usage:  python src/export_places.py        (after export_site.py)
"""
import json
import math
import os

import overpass
from export_site import unmerc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
CACHE = os.path.join(ROOT, "data", "places")
KINDS = ["trailhead", "parking", "camp", "picnic", "hut", "ranger"]
TOURISM = {"camp_site": "camp", "picnic_site": "picnic", "alpine_hut": "hut", "wilderness_hut": "hut"}
NEEDS_NAME = {"camp", "picnic", "ranger"}
NO_ENTRY = {"private", "customers", "no"}
# two entries of one kind this close together are one place mapped twice
SAME_PLACE_M = 120.0


def query(box):
    return (
        '[out:json][timeout:180];'
        f'(nwr["highway"="trailhead"]({box});nwr["information"="trailhead"]({box});)->.th;'
        f'(nwr["tourism"~"^(camp_site|picnic_site|alpine_hut|wilderness_hut)$"]({box});'
        f'nwr["amenity"="ranger_station"]({box});)->.other;'
        'nwr["amenity"="parking"](around.th:300)->.near;'
        f'nwr["amenity"="parking"]["name"~"Trailhead|Trail$|Trail |Staging|Sno-?Park|Saddle"]({box})->.named;'
        '(.th;.other;.near;.named;);out tags center;')


def classify(tags):
    """The kind a feature is drawn as, or None to leave it out."""
    if tags.get("highway") == "trailhead" or tags.get("information") == "trailhead":
        kind = "trailhead"
    elif tags.get("amenity") == "parking":
        kind = None if tags.get("access") in NO_ENTRY else "parking"
    elif tags.get("amenity") == "ranger_station":
        kind = "ranger"
    else:
        kind = TOURISM.get(tags.get("tourism"))
    if kind in NEEDS_NAME and not tags.get("name"):
        return None
    return kind


def metres_apart(a, b):
    north = (a[0] - b[0]) * 111320.0
    east = (a[1] - b[1]) * 111320.0 * math.cos(math.radians(a[0]))
    return math.hypot(north, east)


def merge(places):
    """Drop a place that repeats one already kept: same kind, and the same name or no name of
    its own, within SAME_PLACE_M. Named places are looked at first, so they are the ones kept."""
    kept = []
    for place in sorted(places, key=lambda p: (p[1] == "", p[0], p[1])):
        kind, name, lat, lon = place
        twin = any(k == kind and (n == name or name == "") and metres_apart((lat, lon), (la, lo)) < SAME_PLACE_M
                   for k, n, la, lo in kept)
        if not twin:
            kept.append(place)
    return sorted(kept)


def rows(elements):
    """Each kept element as (kind index, name, lat, lon). A node has its own position; a way
    or relation has the centre Overpass was asked for."""
    out = []
    for el in elements:
        kind = classify(el["tags"])
        at = el.get("center") or el
        if kind is None or "lat" not in at:
            continue
        out.append((KINDS.index(kind), el["tags"].get("name", "").strip(), round(at["lat"], 5), round(at["lon"], 5)))
    return out


def main():
    bbox = json.load(open(os.path.join(OUT, "site.json")))["region"]["bbox"]
    places = merge(rows(overpass.ask(query(overpass.box(bbox, unmerc)), CACHE)))
    with open(os.path.join(OUT, "places.json"), "w", encoding="utf-8") as f:
        json.dump(dict(attribution=overpass.ATTRIBUTION, kinds=KINDS, places=places), f, separators=(",", ":"),
                  ensure_ascii=False)
    print(", ".join(f"{sum(1 for p in places if p[0] == i)} {k}" for i, k in enumerate(KINDS)))


if __name__ == "__main__":
    main()
