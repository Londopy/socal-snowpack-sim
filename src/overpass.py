"""Ask OpenStreetMap's Overpass service a question once and keep the answer.

What it returns is (c) OpenStreetMap contributors under the Open Database License,
https://www.openstreetmap.org/copyright.
"""
import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

URL = "https://overpass-api.de/api/interpreter"
# seconds to wait after each failed try; the last try has nothing after it
RETRY_WAITS_S = (20, 60, 120, None)
ATTRIBUTION = "(c) OpenStreetMap contributors, Open Database License, https://www.openstreetmap.org/copyright"


def box(bbox, unmerc):
    """A web-mercator bbox as Overpass wants it: south, west, north, east in degrees."""
    south, west = unmerc(bbox[0], bbox[1])
    north, east = unmerc(bbox[2], bbox[3])
    return "%.4f,%.4f,%.4f,%.4f" % (south, west, north, east)


def ask(query, cache_dir):
    """The elements Overpass finds for a query, from cache_dir if it has been asked before."""
    cache = os.path.join(cache_dir, hashlib.sha1(query.encode()).hexdigest()[:12] + ".json")
    if not os.path.exists(cache):
        # Overpass turns away requests that do not name a client
        req = urllib.request.Request(URL, data=urllib.parse.urlencode({"data": query}).encode(),
                                     headers={"User-Agent": "map-data-export/1.0"})
        for wait in RETRY_WAITS_S:
            try:
                with urllib.request.urlopen(req, timeout=240) as r:
                    raw = r.read()
                break
            except (urllib.error.URLError, TimeoutError) as err:
                # the public server is shared: it answers 429, 502 or 504 when it is busy, and
                # a long query can lose its connection. Any other answer will not change
                if wait is None or (isinstance(err, urllib.error.HTTPError) and err.code not in (429, 502, 504)):
                    raise
                time.sleep(wait)
        # a query that ran out of time still answers 200, with a remark and whatever it had
        reply = json.loads(raw)
        if "remark" in reply or "elements" not in reply:
            raise RuntimeError(f"Overpass did not finish the query: {reply.get('remark', 'no elements in the reply')}")
        os.makedirs(cache_dir, exist_ok=True)
        with open(cache, "wb") as f:
            f.write(raw)
    with open(cache, encoding="utf-8") as f:
        return json.load(f)["elements"]
