"""Terrain analysis: download public elevation tiles around each peak and
compute slope angle and aspect.

Usage:  python src/terrain.py        (writes data/<slug>.npz)
"""
import os

import numpy as np

from socal_snowpack.peaks import PEAKS
from socal_snowpack.terrain import build

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")


def main():
    os.makedirs(DATA, exist_ok=True)
    for slug, name, rng, lat, lon, listed in PEAKS:
        dem, slope, aspect, res, (r, c) = build(lat, lon, os.path.join(DATA, "tiles"))
        top_ft = dem[r, c] * 3.28084
        flag = "" if abs(top_ft - listed) < 60 else "   <-- CHECK COORDINATES"
        print(f"{name:28s} DEM high point {top_ft:7.0f} ft   listed {listed} ft{flag}")
        np.savez_compressed(os.path.join(DATA, slug + ".npz"), dem=dem.astype(np.float32),
                            slope=slope.astype(np.float32), aspect=aspect.astype(np.float32),
                            res=res, peak=np.array([r, c]))


if __name__ == "__main__":
    main()
