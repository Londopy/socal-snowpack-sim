"""Export backcountry ski runs for the 3D site.

Nobody publishes these as map data, so each run in src/backcountry_runs.json is a name, the
point it starts from and where that came from. The line drawn for it is computed here: from
the start it follows the steepest way down the terrain until the ground levels out, or it
reaches the height the run is said to end at. It is the fall line, not anyone's track.
Writes site/public/data/backcountry.json.

Usage:  python src/export_backcountry.py        (after export_site.py)
"""
import json
import math
import os

import numpy as np

from export_lines import simplify
from export_site import PEAK_ZOOM, merc, sample_grid, unmerc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "public", "data")
RUNS = os.path.join(ROOT, "src", "backcountry_runs.json")
FT = 3.28084
# the ground looked at round each start, and the size of a cell of it
HALF_M = 3000.0
CELL_M = 10.0
# a run is over where the ground eases to this, and never longer than that
FLAT_DEG = 12.0
LONGEST_M = 4500.0
TOLERANCE_M = 6.0


def height(elev, r, c):
    """Height at a point between cells."""
    i, j = int(r), int(c)
    fr, fc = r - i, c - j
    top = elev[i, j] * (1 - fc) + elev[i, j + 1] * fc
    low = elev[i + 1, j] * (1 - fc) + elev[i + 1, j + 1] * fc
    return float(top * (1 - fr) + low * fr)


def fall_line(elev, cell, start, floor=None, longest=LONGEST_M, flat_deg=FLAT_DEG):
    """The way down from start, as (row, col) points one cell apart. It ends at `floor`
    metres, where the ground eases below flat_deg, in a hollow, at the grid's edge, or
    after `longest` metres."""
    rows, cols = elev.shape
    r, c = start
    line = [(float(r), float(c))]
    while (len(line) - 1) * cell < longest:
        if not (1 <= r < rows - 2 and 1 <= c < cols - 2):
            break
        here = height(elev, r, c)
        if floor is not None and here <= floor:
            break
        down_r = (height(elev, r + 0.5, c) - height(elev, r - 0.5, c)) / cell
        down_c = (height(elev, r, c + 0.5) - height(elev, r, c - 0.5)) / cell
        steep = math.hypot(down_r, down_c)
        if math.degrees(math.atan(steep)) < flat_deg:
            break
        r, c = r - down_r / steep, c - down_c / steep
        if not (0 <= r < rows - 1 and 0 <= c < cols - 1) or height(elev, r, c) >= here:
            break
        line.append((r, c))
    return line


def figures(line, heights, cell):
    """Length, drop and the steepest hundred metres of a line whose points are a cell apart."""
    span = min(max(1, round(100.0 / cell)), len(heights) - 1)
    steepest = max((heights[i] - heights[i + span]) / (span * cell) for i in range(len(heights) - span)) if span else 0.0
    return {
        "top_ft": round(heights[0] * FT),
        "bottom_ft": round(heights[-1] * FT),
        "drop_ft": round((heights[0] - heights[-1]) * FT),
        "length_m": round((len(line) - 1) * cell),
        "steepest_deg": round(math.degrees(math.atan(steepest))),
    }


def trace(run):
    """One run's line as [lat, lon] points, and its figures."""
    lat, lon = run["top"]
    x, y = merc(lat, lon)
    # mercator metres are longer than ground metres this far north
    k = 1 / math.cos(math.radians(lat))
    n = int(2 * HALF_M / CELL_M) + 1
    elev = sample_grid(x - HALF_M * k, y - HALF_M * k, x + HALF_M * k, y + HALF_M * k, PEAK_ZOOM, n, n)
    floor = run["bottom_ft"] / FT if "bottom_ft" in run else None
    line = fall_line(elev, CELL_M, ((n - 1) / 2, (n - 1) / 2), floor)
    heights = [height(elev, r, c) for r, c in line]
    step = CELL_M * k
    pts = simplify([(x + (c - (n - 1) / 2) * step, y - (r - (n - 1) / 2) * step) for r, c in line], TOLERANCE_M * k)
    return [[round(v, 5) for v in unmerc(px, py)] for px, py in pts], figures(line, heights, CELL_M)


def main():
    with open(RUNS, encoding="utf-8") as f:
        listed = json.load(f)
    runs = []
    for run in listed["runs"]:
        line, facts = trace(run)
        runs.append({"name": run["name"], "peak": run["peak"], **facts, "line": line, "sources": run["sources"]})
        print(f"{run['name']:32s} {facts['top_ft']:6d} to {facts['bottom_ft']:6d} ft, {facts['length_m']:5d} m, steepest {facts['steepest_deg']} deg")
    with open(os.path.join(OUT, "backcountry.json"), "w", encoding="utf-8") as f:
        json.dump({"about": listed["about"], "runs": runs}, f, separators=(",", ":"), ensure_ascii=False)


if __name__ == "__main__":
    main()
