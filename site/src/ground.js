// What a tile's shader reads per pixel, since the mesh is too coarse to carry it: the slope,
// a fine hillshade, and the height that contour lines are drawn from.

// azimuth 315, elevation 45, as x east, y up, z south
const LIGHT = [-0.5, 0.70711, -0.5];

// Four numbers for each node of an n x n grid of heights `step` metres apart: the rise per
// metre east and south read `span` nodes either side, which is the slope the layers class;
// the light a north-west sun gives the ground read `fine` nodes either side; and the height
// above `base`. at(i, j) is the height at a node, and answers up to `pad` nodes off the edge.
// Past that a difference is taken over what there is
export function groundData(at, n, step, { span, fine, pad, base }) {
  const out = new Float32Array(n * n * 4);
  const lo = -pad;
  const hi = n - 1 + pad;
  const rise = (i, j, s) => {
    const il = Math.max(i - s, lo);
    const ir = Math.min(i + s, hi);
    const ju = Math.max(j - s, lo);
    const jd = Math.min(j + s, hi);
    return [(at(ir, j) - at(il, j)) / ((ir - il) * step), (at(i, jd) - at(i, ju)) / ((jd - ju) * step)];
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [sx, sz] = rise(i, j, span);
      const [fx, fz] = rise(i, j, fine);
      const o = (j * n + i) * 4;
      out[o] = sx;
      out[o + 1] = sz;
      out[o + 2] = Math.max((-fx * LIGHT[0] + LIGHT[1] - fz * LIGHT[2]) / Math.hypot(fx, 1, fz), 0);
      out[o + 3] = at(i, j) - base;
    }
  }
  return out;
}

// How many nodes either side to read, for a tile whose mesh cells are `cell` metres and whose
// slope is read `reach` metres either side, on a grid `step` metres apart. Under 1.5 m the
// hillshade is read two nodes either side, since one picks up lidar speckle
export function groundSteps(reach, step) {
  return { span: Math.max(1, Math.round(reach / step)), fine: step < 1.5 ? 2 : 1 };
}

// The heights of a square part of the ground on a grid of size x size, `step` metres apart
// from (west, north), for shadows finer than the sheet can cast. Each piece is a tile's n x n
// heights H over rect [west, north, east, south]; pieces are written in turn, so the finer
// ones go last. Ground no piece covers is left at `none`
export function patch(pieces, west, north, size, step, none) {
  const out = new Float32Array(size * size).fill(none);
  for (const { H, n, rect } of pieces) {
    const cell = (rect[2] - rect[0]) / (n - 1);
    const i0 = Math.max(Math.ceil((rect[0] - west) / step), 0);
    const i1 = Math.min(Math.floor((rect[2] - west) / step), size - 1);
    const j0 = Math.max(Math.ceil((rect[1] - north) / step), 0);
    const j1 = Math.min(Math.floor((rect[3] - north) / step), size - 1);
    for (let j = j0; j <= j1; j++) {
      const v = Math.min((north + j * step - rect[1]) / cell, n - 1.001);
      const b = Math.floor(v);
      const fv = v - b;
      for (let i = i0; i <= i1; i++) {
        const u = Math.min((west + i * step - rect[0]) / cell, n - 1.001);
        const a = Math.floor(u);
        const fu = u - a;
        const k = b * n + a;
        out[j * size + i] = (H[k] * (1 - fu) + H[k + 1] * fu) * (1 - fv) + (H[k + n] * (1 - fu) + H[k + n + 1] * fu) * fv;
      }
    }
  }
  return out;
}
