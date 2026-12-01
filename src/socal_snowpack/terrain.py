"""Elevation around a peak from public terrain tiles, with slope, aspect and the peak's zone.

Elevation source: AWS Open Data "Terrain Tiles" (Terrarium PNG), which in the
US are built from USGS 3DEP. Zoom 13 is about 16 m per pixel at this latitude,
zoom 14 about 8 m. Needs pillow (the "terrain" extra).
"""
import io
import math
import os
import urllib.request

import numpy as np
from PIL import Image

ZOOM = 13
HALF_WIDTH_M = 3600.0
ZONE_RADIUS_M = 1500.0
ZONE_DROP_M = 750.0
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"


def tile_xy(lat, lon, z=ZOOM):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def decode_terrarium(png):
    """Elevation in metres from a Terrarium PNG's bytes."""
    im = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.float64)
    return im[:, :, 0] * 256.0 + im[:, :, 1] + im[:, :, 2] / 256.0 - 32768.0


def fetch_tile(x, y, z, cache_dir):
    """One tile's elevation grid, downloaded once and kept in cache_dir."""
    cache = os.path.join(cache_dir, f"{z}_{x}_{y}.png")
    if not os.path.exists(cache):
        os.makedirs(cache_dir, exist_ok=True)
        with urllib.request.urlopen(URL.format(z=z, x=x, y=y), timeout=60) as r:
            raw = r.read()
        with open(cache, "wb") as f:
            f.write(raw)
    with open(cache, "rb") as f:
        return decode_terrarium(f.read())


def slope_aspect(dem, res):
    """Slope (degrees) and aspect (direction the slope faces, degrees clockwise from north)."""
    k = np.array([1, 2, 1], dtype=float) / 4.0          # light smoothing against quantisation
    sm = np.apply_along_axis(lambda v: np.convolve(v, k, mode="same"), 0, dem)
    sm = np.apply_along_axis(lambda v: np.convolve(v, k, mode="same"), 1, sm)
    d_row, d_col = np.gradient(sm, res)
    gx, gy = d_col, -d_row                              # east, north
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    aspect = (np.degrees(np.arctan2(-gx, -gy)) + 360.0) % 360.0
    return slope, aspect


def build(lat, lon, cache_dir, zoom=ZOOM, half_width_m=HALF_WIDTH_M):
    """DEM, slope and aspect in a square window on the peak, the cell size in metres, and
    the summit's (row, col) after snapping to the highest cell within 150 m."""
    res = 156543.03392 * math.cos(math.radians(lat)) / 2 ** zoom
    x, y = tile_xy(lat, lon, zoom)
    half_px = half_width_m / res
    x0, x1 = int((x * 256 - half_px) // 256), int((x * 256 + half_px) // 256)
    y0, y1 = int((y * 256 - half_px) // 256), int((y * 256 + half_px) // 256)
    dem = np.vstack([np.hstack([fetch_tile(tx, ty, zoom, cache_dir) for tx in range(x0, x1 + 1)])
                     for ty in range(y0, y1 + 1)])
    r, c = (y - y0) * 256.0, (x - x0) * 256.0
    w = int(150 / res)
    r0, c0 = int(r), int(c)
    sub = dem[r0 - w:r0 + w + 1, c0 - w:c0 + w + 1]
    i, j = np.unravel_index(np.argmax(sub), sub.shape)
    r, c = r0 - w + i, c0 - w + j
    h = int(half_px)
    win = (slice(max(r - h, 0), r + h + 1), slice(max(c - h, 0), c + h + 1))
    dem = dem[win]
    slope, aspect = slope_aspect(dem, res)
    return dem, slope, aspect, res, (r - win[0].start, c - win[1].start)


def zone_mask(dem, res, peak_rc, floor_m, radius_m=ZONE_RADIUS_M, drop_m=ZONE_DROP_M):
    """Cells that count as the peak's own terrain: near the summit and not far below it."""
    rr, cc = np.indices(dem.shape)
    dist = np.hypot(rr - peak_rc[0], cc - peak_rc[1]) * res
    top = dem[int(peak_rc[0]), int(peak_rc[1])]
    return (dist <= radius_m) & (dem >= max(floor_m, top - drop_m))
