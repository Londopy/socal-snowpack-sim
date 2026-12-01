"""Run AvaFrame's dense-flow model (com1DFA) on Baldy Bowl and export the flow for the viewer.

Releases the headwall zone picked by export_bowl.py at a few slab thicknesses on a
domain that runs well down the drainage, and keeps the flow thickness every couple
of seconds. The release is still hypothetical; only the flow after it is computed.

AvaFrame pins numpy below 2, so it runs from its own virtualenv:
    python -m venv data/avaframe-venv
    data/avaframe-venv/Scripts/python -m pip install avaframe==2.2
    data/avaframe-venv/Scripts/python src/run_avaframe.py    (after export_bowl.py)
"""
import configparser
import glob
import json
import math
import os
import shutil

import numpy as np
from PIL import Image

import export_bowl as bowl
from export_site import terrarium_png

# how far the domain reaches past the bowl window, in metres; the flow leaves the
# bowl to the south-east and runs down the gully below it
WEST_M, EAST_M, SOUTH_M = 600, 2400, 4200
THICKNESSES_M = (0.4, 0.8, 1.2)
FRAME_STEP_S = 2
T_END_S = 400
OUT_CELL_M = 10
CM_PER_STEP = 4  # flow thickness in 4 cm steps, so a byte holds up to 10.2 m
TERRAIN_CELL_M = 9
LIDAR_PX = 2048


def domain_box():
    k = math.cos(math.radians(bowl.CENTER[0]))
    b = bowl.bbox()
    return [b[0] - WEST_M / k, b[1] - SOUTH_M / k, b[2] + EAST_M / k, b[3]]


def domain_size():
    return 2 * bowl.HALF_M + WEST_M + EAST_M, 2 * bowl.HALF_M + SOUTH_M


def write_asc(path, a, cell):
    with open(path, "w") as f:
        f.write(f"ncols {a.shape[1]}\nnrows {a.shape[0]}\nxllcorner 0\nyllcorner 0\n"
                f"cellsize {cell}\nnodata_value -9999\n")
        np.savetxt(f, a, fmt="%.3f")


def read_asc(path):
    with open(path) as f:
        head = {k.lower(): float(v) for k, v in (next(f).split() for _ in range(6))}
        return np.nan_to_num(np.loadtxt(f)), head


def run(z, zone, cell, thickness):
    from avaframe.com1DFA import com1DFA
    from avaframe.in3Utils import cfgUtils, logUtils

    ava = os.path.join(bowl.CACHE, "avaframe", f"th{round(thickness * 100):03d}")
    shutil.rmtree(ava, ignore_errors=True)
    os.makedirs(os.path.join(ava, "Inputs", "REL"))
    write_asc(os.path.join(ava, "Inputs", "dem.asc"), z, cell)
    write_asc(os.path.join(ava, "Inputs", "REL", "headwall.asc"), np.where(zone, thickness, 0.0), cell)
    cfg_main = cfgUtils.getGeneralConfig()
    cfg_main["MAIN"]["avalancheDir"] = ava
    logUtils.initiateLogger(ava, "runAvaFrame")
    cfg = cfgUtils.getModuleConfig(com1DFA, ava, toPrint=False)
    cfg["GENERAL"]["simTypeList"] = "null"
    cfg["GENERAL"]["resType"] = "pft|pfv|FT"
    cfg["GENERAL"]["tSteps"] = f"0:{FRAME_STEP_S}"
    cfg["GENERAL"]["tEnd"] = str(T_END_S)
    com1DFA.com1DFAMain(cfg_main, cfgInfo=cfg)
    return os.path.join(ava, "Outputs", "com1DFA")


def check(out):
    mass = np.loadtxt(glob.glob(os.path.join(out, "mass_*.txt"))[0], delimiter=",", skiprows=1)
    lost = 1 - mass[-1, 1] / mass[0, 1]
    if lost > 0.01:
        raise RuntimeError(f"{lost:.0%} of the snow left the AvaFrame domain; widen WEST_M, EAST_M or SOUTH_M")
    if mass[-1, 0] >= T_END_S - 1:
        raise RuntimeError(f"the flow was still moving at {T_END_S} s; raise T_END_S")


def to_out_grid(a, head, shape):
    """AvaFrame writes on its own 5 m mesh; average it onto the domain's fixed 10 m grid."""
    cs = head["cellsize"]
    rows, cols = shape
    top = head["yllcorner"] + a.shape[0] * cs
    out = np.zeros(shape)
    # four points a quarter cell off the centre land in the four mesh cells under it
    for dy in (-0.25, 0.25):
        ys = (np.arange(rows) + 0.5 + dy) * OUT_CELL_M  # metres south of the domain's north edge
        i = np.clip(((top - (domain_size()[1] - ys)) / cs).astype(int), 0, a.shape[0] - 1)
        for dx in (-0.25, 0.25):
            xs = (np.arange(cols) + 0.5 + dx) * OUT_CELL_M
            j = np.clip(((xs - head["xllcorner"]) / cs).astype(int), 0, a.shape[1] - 1)
            out += a[np.ix_(i, j)] / 4
    return out


def pack(out, thickness, z, zone, cell):
    steps = []
    for path in glob.glob(os.path.join(out, "peakFiles", "timeSteps", "*_FT_t*.asc")):
        steps.append((float(path.rsplit("_t", 1)[1][:-4]), path))
    if not steps:
        raise RuntimeError(f"AvaFrame wrote no flow-thickness steps under {out}")
    steps.sort()
    w, h = domain_size()
    shape = (round(h / OUT_CELL_M), round(w / OUT_CELL_M))
    stack = np.stack([to_out_grid(*read_asc(p), shape) for _, p in steps])
    peak = stack.max(axis=0)
    rr, cc = np.nonzero(peak > 0.05)
    pad = 6
    r0, r1 = max(rr.min() - pad, 0), min(rr.max() + pad + 1, shape[0])
    c0, c1 = max(cc.min() - pad, 0), min(cc.max() + pad + 1, shape[1])
    crop = stack[:, r0:r1, c0:c1]
    if crop.max() * 100 / CM_PER_STEP > 255:
        raise RuntimeError(f"flow {crop.max():.1f} m deep does not fit a byte at {CM_PER_STEP} cm steps; raise CM_PER_STEP")
    q = np.round(crop * 100 / CM_PER_STEP).astype(np.uint8)
    rows, cols = q.shape[1:]
    per_row = max(1, 4096 // cols)
    atlas = np.zeros((math.ceil(len(q) / per_row) * rows, per_row * cols), np.uint8)
    for k, tile in enumerate(q):
        a, b = divmod(k, per_row)
        atlas[a * rows:(a + 1) * rows, b * cols:(b + 1) * cols] = tile
    name = f"flow_{round(thickness * 100):03d}.png"
    Image.fromarray(atlas, "L").save(os.path.join(bowl.OUT, name), optimize=True)

    # run-out on the 10 m grid: farthest flowing cell from the middle of the release, and the lowest one
    zr, zc = np.nonzero(zone)
    fr, fc = np.nonzero(peak > 0.05)
    dist = np.hypot(fr * OUT_CELL_M - zr.mean() * cell, fc * OUT_CELL_M - zc.mean() * cell)
    ground = z[np.clip((fr + 0.5) * OUT_CELL_M / cell, 0, z.shape[0] - 1).astype(int),
               np.clip((fc + 0.5) * OUT_CELL_M / cell, 0, z.shape[1] - 1).astype(int)]
    # the model's own peak; the 2 s snapshots on a 10 m grid miss the deepest moments
    deepest, _ = read_asc(glob.glob(os.path.join(out, "peakFiles", "*_pft.asc"))[0])
    used = configparser.ConfigParser()
    used.read(glob.glob(os.path.join(out, "configurationFiles", "headwall_*.ini"))[0])
    mass = np.loadtxt(glob.glob(os.path.join(out, "mass_*.txt"))[0], delimiter=",", skiprows=1)
    # AvaFrame ends a run itself once the flow's kinetic energy falls below 1% of its peak
    return dict(thickness_m=thickness, file=name, frames=len(q), per_row=per_row, rows=int(rows), cols=int(cols),
                origin_cells=[int(r0), int(c0)], times_s=[t for t, _ in steps], max_m=round(float(deepest.max()), 1),
                runout_m=round(float(dist.max()), -1), drop_m=round(float(z[zone].max() - ground.min()), -1),
                toe_m=round(float(ground.min())), stopped_s=round(steps[-1][0]),
                friction=used["GENERAL"]["frictModel"], volume_m3=round(mass[0, 1] / float(used["GENERAL"]["rho"]), -2))


def export_terrain(z):
    w, h = domain_size()
    small = Image.fromarray(z.astype(np.float32), "F").resize((round(w / TERRAIN_CELL_M), round(h / TERRAIN_CELL_M)), Image.BILINEAR)
    terrarium_png(np.asarray(small, dtype=np.float64), os.path.join(bowl.OUT, "domain.png"))
    lidar_h = round(LIDAR_PX * h / w) if w > h else LIDAR_PX
    lidar_w = LIDAR_PX if w > h else round(LIDAR_PX * w / h)
    shade = bowl.fetch("domain_lidar.jpg", {"size": f"{lidar_w},{lidar_h}", "format": "jpg",
                                            "renderingRule": json.dumps({"rasterFunction": "Hillshade Multidirectional"})},
                       domain_box())
    shade.convert("L").save(os.path.join(bowl.OUT, "domain_lidar.jpg"), quality=82, optimize=True)


def main():
    w, h = domain_size()
    cell = 2 * bowl.HALF_M / bowl.GRID
    z = np.asarray(bowl.fetch("domain.tif", {"size": f"{round(w / cell)},{round(h / cell)}", "format": "tiff",
                                              "pixelType": "F32", "noData": -9999,
                                              "interpolation": "RSP_BilinearInterpolation"}, domain_box()), dtype=np.float64)
    if (z < -1000).any():
        raise RuntimeError("3DEP grid for the AvaFrame domain has missing cells")
    head = z[: bowl.GRID, WEST_M // 3: WEST_M // 3 + bowl.GRID]
    zone_bowl, _, _ = bowl.release_zone(head, cell)
    zone = np.zeros(z.shape, bool)
    zone[: bowl.GRID, WEST_M // 3: WEST_M // 3 + bowl.GRID] = zone_bowl
    export_terrain(z)
    runs = []
    for th in THICKNESSES_M:
        out = run(z, zone, cell, th)
        check(out)
        runs.append(pack(out, th, z, zone, cell))
        print(f"release {th} m: {runs[-1]}")
    meta = dict(model="AvaFrame com1DFA 2.2", bbox=[round(v, 1) for v in domain_box()],
                size_m=[w, h], cell_m=OUT_CELL_M, cm_per_step=CM_PER_STEP, bowl_offset_m=[WEST_M, 0], runs=runs)
    with open(os.path.join(bowl.OUT, "flow.json"), "w") as f:
        json.dump(meta, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
