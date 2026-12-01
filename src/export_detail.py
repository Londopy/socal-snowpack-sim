"""Export high-detail map tiles for the areas in AREAS, for the 3D site.

The viewer streams elevation tiles down to zoom 15 (about 8 m) and basemap tiles
down to zoom 16. The USGS services with finer data answer in ten seconds or more,
far too slow to stream, so the finer level is baked here. For every zoom-15 tile
that touches an area this writes its four zoom-16 children under
site/public/data/detail/16/<x>/:

  <y>.png        elevation, Terrarium-encoded, from the 3DEP bare-earth DEM
  <y>.jpg        aerial photo, from USGS NAIP Plus, about 1 m per pixel
  <y>_s.jpg      lidar hillshade from 3DEP, about 1 m per pixel

and lists the zoom-15 parents in site/public/data/detail/index.json.
Downloads are cached in data/detail/; delete it to fetch them again.

Usage:  python src/export_detail.py
"""
import io
import json
import math
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from export_site import TILES, bilinear, merc, terrarium_png, unmerc
from socal_snowpack.terrain import fetch_tile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data", "detail")
CACHE = os.path.join(ROOT, "data", "detail")
ELEVATION = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
PHOTO = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage"
WORLD = 2 * math.pi * 6378137.0
PARENT_Z = 15
DEM_PX = 256
IMG_PX = 512
# the hillshade is asked for with a margin and cropped, so its edges match the next tile's
SHADE_PAD = 32
# width of the rim where the baked terrain eases into the streamed terrain around it
FEATHER_M = 150.0
# seconds to wait after each failed try; the last try has nothing after it
RETRY_WAITS_S = (20, 60, 120, None)
# name, latitude, longitude, half-width in metres
AREAS = [
    ("Mt. Baldy and Baldy Bowl", 34.2865, -117.6425, 2000.0),
    ("Devil's Backbone to Baldy Notch", 34.2790, -117.6140, 900.0),
]


def tile_bbox(z, x, y):
    span = WORLD / 2 ** z
    return [x * span - WORLD / 2, WORLD / 2 - (y + 1) * span, (x + 1) * span - WORLD / 2, WORLD / 2 - y * span]


def parents(lat, lon, half_m):
    """The zoom-15 tiles touching a square of ground centred on a point."""
    cx, cy = merc(lat, lon)
    half = half_m / math.cos(math.radians(lat))
    n = 2 ** PARENT_Z / WORLD
    xs = range(int((cx - half + WORLD / 2) * n), int((cx + half + WORLD / 2) * n) + 1)
    ys = range(int((WORLD / 2 - cy - half) * n), int((WORLD / 2 - cy + half) * n) + 1)
    return [(x, y) for y in ys for x in xs]


def fetch(url, name, box, size, **params):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        q = urllib.parse.urlencode({"bbox": ",".join("%.3f" % v for v in box), "bboxSR": 3857, "imageSR": 3857,
                                    "size": "%d,%d" % (size, size), "f": "image", **params})
        for wait in RETRY_WAITS_S:
            try:
                with urllib.request.urlopen(url + "?" + q, timeout=240) as r:
                    raw = r.read()
                    kind = r.headers.get("Content-Type", "")
                break
            except (urllib.error.URLError, TimeoutError) as err:
                # these services render on demand and answer 504 when they are busy
                if wait is None:
                    raise RuntimeError(f"{url} failed for {name} after {len(RETRY_WAITS_S)} tries: {err}") from err
                time.sleep(wait)
        if not kind.startswith("image/"):
            raise RuntimeError(f"{url} returned {kind} for {name}: {raw[:200]!r}")
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "wb") as f:
            f.write(raw)
    with open(path, "rb") as f:
        return Image.open(io.BytesIO(f.read()))


def quarters(a):
    """A parent tile's image cut into its four children, keyed by (dx, dy)."""
    h = a.shape[0] // 2
    return {(dx, dy): a[dy * h:(dy + 1) * h, dx * h:(dx + 1) * h] for dy in (0, 1) for dx in (0, 1)}


def feather(tiles, x, y, n, size_m):
    """How much of the lidar to keep across one parent tile: all of it inside the baked area,
    easing to none along the area's outer edge."""
    c = (np.arange(n) + 0.5) / n * size_m
    east, south = np.meshgrid(c, c)
    edge = np.full((n, n), np.inf)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            if (x + dx, y + dy) in tiles:
                continue
            gap_x = {-1: east, 0: 0.0, 1: size_m - east}[dx]
            gap_y = {-1: south, 0: 0.0, 1: size_m - south}[dy]
            edge = np.minimum(edge, np.hypot(gap_x, gap_y))
    return np.clip(edge / FEATHER_M, 0.0, 1.0)


def streamed(x, y, n):
    """The elevation the viewer streams for a parent tile, resampled to n pixels a side."""
    low = fetch_tile(x, y, PARENT_Z, TILES)
    px = (np.arange(n) + 0.5) * low.shape[0] / n - 0.5
    return bilinear(low, px[None, :].repeat(n, 0), px[:, None].repeat(n, 1))


def export_parent(xy, tiles):
    x, y = xy
    box = tile_bbox(PARENT_Z, x, y)
    stem = f"{PARENT_Z}_{x}_{y}"
    dem = np.asarray(fetch(ELEVATION, stem + "_dem.tif", box, 2 * DEM_PX, format="tiff", pixelType="F32",
                           interpolation="RSP_BilinearInterpolation"), dtype=np.float64)
    if not np.isfinite(dem).all() or dem.min() < -100 or dem.max() > 4000:
        raise RuntimeError(f"elevation for tile {x},{y} is outside what these mountains hold: {dem.min()} to {dem.max()}")
    # the lidar sits a few metres off the streamed tiles, up to 20 m on steep ground, which
    # would leave a step all round the baked area
    lat = unmerc(0.0, (box[1] + box[3]) / 2)[0]
    keep = feather(tiles, x, y, dem.shape[0], (box[2] - box[0]) * math.cos(math.radians(lat)))
    dem = keep * dem + (1 - keep) * streamed(x, y, dem.shape[0])
    photo = np.asarray(fetch(PHOTO, stem + "_photo.jpg", box, 2 * IMG_PX, format="jpgpng").convert("RGB"))
    pad = (box[2] - box[0]) * SHADE_PAD / (2 * IMG_PX)
    wide = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad]
    shade = np.asarray(fetch(ELEVATION, stem + "_shade.jpg", wide, 2 * (IMG_PX + SHADE_PAD), format="jpg",
                             renderingRule=json.dumps({"rasterFunction": "Hillshade Multidirectional"})).convert("L"))
    shade = shade[SHADE_PAD:-SHADE_PAD, SHADE_PAD:-SHADE_PAD]
    size = 0
    for (dx, dy), part in quarters(dem).items():
        folder = os.path.join(OUT, str(PARENT_Z + 1), str(2 * x + dx))
        os.makedirs(folder, exist_ok=True)
        stem16 = os.path.join(folder, str(2 * y + dy))
        terrarium_png(part, stem16 + ".png")
        Image.fromarray(quarters(photo)[dx, dy]).save(stem16 + ".jpg", quality=84, optimize=True)
        Image.fromarray(quarters(shade)[dx, dy]).save(stem16 + "_s.jpg", quality=80, optimize=True)
        size += sum(os.path.getsize(stem16 + ext) for ext in (".png", ".jpg", "_s.jpg"))
    return size


def main():
    tiles = sorted({xy for _, lat, lon, half in AREAS for xy in parents(lat, lon, half)})
    with ThreadPoolExecutor(2) as pool:
        size = sum(pool.map(lambda xy: export_parent(xy, set(tiles)), tiles))
    with open(os.path.join(OUT, "index.json"), "w") as f:
        json.dump(dict(zoom=PARENT_Z, tiles=[list(t) for t in tiles]), f, separators=(",", ":"))
    print(f"{len(tiles)} zoom-{PARENT_Z} tiles, {4 * len(tiles)} baked, {size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
