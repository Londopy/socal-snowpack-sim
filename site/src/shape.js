// The shape of the ground round each height sample, worked out once when a mesh is built:
// how closed in it is by higher ground, and how its fine shape stands against its broad one.

// azimuth 315, elevation 45, as x east, y up, z south
const LIGHT = [-0.5, 0.70711, -0.5];
const DIRS = Array.from({ length: 6 }, (_, d) => [Math.cos((d * Math.PI) / 3), Math.sin((d * Math.PI) / 3)]);
const REACH = [1, 2, 4, 8];
// lidar speckle stands this far above ground that is really even
const SPECKLE_M = 0.15;

// For cells `cell` metres wide: k, the cells in a step of about 4 m, which slope and enclosure
// are read in so that 1 m ground gives the same answers as 4 m ground; and how many cells
// either side the fine and broad normals are read. Cells under 6 m carry lidar speckle, which
// a normal read one cell either side picks up
export function stepsFor(cell) {
  const k = Math.max(1, Math.round(4 / cell));
  const fine = cell < 6 ? 2 : 1;
  return { k, fine, broad: 4 * Math.max(k, fine) };
}

// For rows j0 to j1 of a height grid, two numbers per sample into `out`: relief, the light a
// north-west sun gives the fine shape less what it gives the broad shape, so ribs and gullies
// stand out whichever way the face under them points; and enclosure, 0 on open ground and more
// where the ground round the sample rises above the plane of its slope. Enclosure takes the
// highest lift at 1, 2, 4 and 8 steps of k in each of 6 directions, as the sine of its angle.
// Where a step is several cells it looks 1 and 2 cells out as well, for the runnels and rock
// steps a few metres across that fine ground has and coarse ground cannot show.
// A grid is { H, w, h, dx, dz } with dx and dz the metres between samples, and beyond(i, j)
// for a height off its edge; without one the edge sample stands in
export function shape(grid, { k, fine, broad }, out, j0 = 0, j1 = grid.h) {
  const { H, w, h, dx, dz, beyond } = grid;
  const at = (i, j) => {
    if (i >= 0 && j >= 0 && i < w && j < h) return H[j * w + i];
    return beyond ? beyond(i, j) : H[Math.min(Math.max(j, 0), h - 1) * w + Math.min(Math.max(i, 0), w - 1)];
  };
  const between = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  };
  // the rise per metre east and south, read s cells either side
  const rise = (i, j, s) => [(at(i + s, j) - at(i - s, j)) / (2 * s * dx), (at(i, j + s) - at(i, j - s)) / (2 * s * dz)];
  const lit = ([ex, ez]) => Math.max((-ex * LIGHT[0] + LIGHT[1] - ez * LIGHT[2]) / Math.hypot(ex, 1, ez), 0);
  for (let j = j0; j < j1; j++) {
    for (let i = 0; i < w; i++) {
      const here = H[j * w + i];
      const [ex, ez] = rise(i, j, k);
      let sum = 0;
      for (const [cx, cz] of DIRS) {
        let most = 0;
        for (const m of REACH) {
          // the far samples are one of a wide ring, so the nearest sample will do
          const qx = m < 4 ? i + cx * k * m : Math.round(i + cx * k * m);
          const qz = m < 4 ? j + cz * k * m : Math.round(j + cz * k * m);
          const ax = (qx - i) * dx;
          const az = (qz - j) * dz;
          const high = m < 4 ? between(qx, qz) : at(qx, qz);
          most = Math.max(most, (high - here - ex * ax - ez * az) / Math.hypot(ax, az));
        }
        for (let m = 1; m < k && m <= 2; m++) {
          const ax = cx * m * dx;
          const az = cz * m * dz;
          most = Math.max(most, (between(i + cx * m, j + cz * m) - here - ex * ax - ez * az - SPECKLE_M) / Math.hypot(ax, az));
        }
        sum += most / Math.sqrt(1 + most * most);
      }
      const o = (j * w + i) * 2;
      out[o] = lit(rise(i, j, fine)) - lit(rise(i, j, broad));
      out[o + 1] = sum / 6;
    }
  }
  return out;
}
