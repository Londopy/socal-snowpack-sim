// What a tile's shader reads per pixel, since the mesh is too coarse to carry it: the slope,
// the fine detail of the ground, and the height that contour lines are drawn from.

// azimuth 315, elevation 45, as x east, y up, z south
const LIGHT = [-0.5, 0.70711, -0.5];

export const LEVEL = 0.69;

// Four numbers for each node of an n x n grid of heights `step` metres apart: the rise per
// metre east and south read `span` nodes either side, which is the slope the layers class;
// the detail, LEVEL plus the light a north-west sun gives the ground read `fine` nodes either
// side less what it gives the ground read `broad` nodes either side, so small shapes show and
// no face is darker for the way it points; and the height above `base`. at(i, j) is the height
// at a node, and answers up to `pad` nodes off the edge. Past that a difference is taken over
// what there is
export function groundData(at, n, step, { span, fine, broad, pad, base }) {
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
  const lit = ([x, z]) => Math.max((-x * LIGHT[0] + LIGHT[1] - z * LIGHT[2]) / Math.hypot(x, 1, z), 0);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [sx, sz] = rise(i, j, span);
      const o = (j * n + i) * 4;
      out[o] = sx;
      out[o + 1] = sz;
      out[o + 2] = Math.min(Math.max(LEVEL + lit(rise(i, j, fine)) - lit(rise(i, j, broad)), 0), 1);
      out[o + 3] = at(i, j) - base;
    }
  }
  return out;
}

// How many nodes either side to read, for a tile whose mesh cells are `cell` metres and whose
// slope is read `reach` metres either side, on a grid `step` metres apart. Under 1.5 m the
// fine shape is read two nodes either side, since one picks up lidar speckle
export function groundSteps(reach, step) {
  const span = Math.max(1, Math.round(reach / step));
  return { span, fine: step < 1.5 ? 2 : 1, broad: 4 * span };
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
      const v = Math.min(Math.max((north + j * step - rect[1]) / cell, 0), n - 1.001);
      const b = Math.floor(v);
      const fv = v - b;
      for (let i = i0; i <= i1; i++) {
        const u = Math.min(Math.max((west + i * step - rect[0]) / cell, 0), n - 1.001);
        const a = Math.floor(u);
        const fu = u - a;
        const k = b * n + a;
        out[j * size + i] = (H[k] * (1 - fu) + H[k + 1] * fu) * (1 - fv) + (H[k + n] * (1 - fu) + H[k + n + 1] * fu) * fv;
      }
    }
  }
  return out;
}

const single = new Float32Array(1);
const bits = new Uint32Array(single.buffer);

// The numbers as half floats, each rounded to the nearest one. A half float holds a height a
// thousand metres above its base to a metre, so which way it rounds shows in the contours
export function toHalf(data) {
  const out = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    single[0] = data[i];
    const x = bits[0];
    const sign = (x >>> 16) & 0x8000;
    const exp = ((x >>> 23) & 0xff) - 112;
    const man = x & 0x7fffff;
    if (exp >= 31) out[i] = sign | 0x7c00;
    else if (exp > 0) out[i] = sign | ((exp << 10) + ((man + 0x1000) >> 13));
    else if (exp >= -10) out[i] = sign | (((man | 0x800000) >> (1 - exp)) + 0x1000) >> 13;
    else out[i] = sign;
  }
  return out;
}
