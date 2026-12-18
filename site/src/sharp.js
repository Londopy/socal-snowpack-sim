import { decodeHeights } from "./tiff.js";

// Heights finer than the terrain tiles go, asked of the USGS 3DEP elevation service as the
// camera closes in. One request covers a zoom 16 tile: a small one at 4 m for that tile itself,
// and a large one at 1 m, about 1.3 MB, that the zoom 17 and 18 tiles inside it are cut from.
// Each comes with a ring of ground beyond the tile, so slopes and shading at its edge are read
// from real heights.

const WORLD = 2 * Math.PI * 6378137;
const SERVICE = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage";
export const BLOCK_Z = 16;
const ACROSS = 512;
const RING_M = 32;
const AT_ONCE = 3;
const KEEP = 16;
const RETRY_MS = 30000;
const RETRY_MAX_MS = 600000;
const TIMEOUT_MS = 20000;
const BIG_TIMEOUT_MS = 45000;
const TIMED_OUT = new Error("the request timed out");

// the block a tile is cut from: which zoom 16 tile, and how many metres between its samples
export function blockFor(z, x, y) {
  const up = z - BLOCK_Z;
  return { x: x >> up, y: y >> up, stride: up ? 1 : 4 };
}

// Samples sit on the nodes of a grid that divides the tile into 512 / stride, so pixel centres
// must land on them: the box asked for reaches half a pixel past the outermost node
export function blockBox(x, y, stride) {
  const span = WORLD / 2 ** BLOCK_Z;
  const ring = RING_M / stride;
  const d = (span * stride) / ACROSS;
  const west = x * span - WORLD / 2;
  const north = WORLD / 2 - y * span;
  const pad = (ring + 0.5) * d;
  return { size: ACROSS / stride + 1 + 2 * ring, ring, bbox: [west - pad, north - span - pad, west + span + pad, north + pad] };
}

// The n x n heights of tile z/x/y out of its block, and beyond(i, j) for the ground off the
// tile's edge. Where the block is finer than the tile each height is the mean of the samples
// round it, since picking every other one would alias
export function cut(block, z, x, y, n) {
  const { heights, size, ring, stride } = block;
  const m = 2 ** (z - BLOCK_Z);
  const per = ACROSS / stride / m;
  const step = per / (n - 1);
  const half = step > 1 ? step / 2 : 0;
  const i0 = ring + (x - (x >> (z - BLOCK_Z)) * m) * per;
  const j0 = ring + (y - (y >> (z - BLOCK_Z)) * m) * per;
  const last = size - 1;
  const at = (i, j) => {
    const ci = i0 + i * step;
    const cj = j0 + j * step;
    let sum = 0;
    for (let b = cj - half; b <= cj + half; b++) {
      const row = Math.min(Math.max(b, 0), last) * size;
      for (let a = ci - half; a <= ci + half; a++) sum += heights[row + Math.min(Math.max(a, 0), last)];
    }
    return sum / (2 * half + 1) ** 2;
  };
  const H = new Float32Array(n * n);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      H[j * n + i] = at(i, j);
      const h = H[j * n + i];
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return { H, min, max, beyond: at };
}

// null where USGS has no ground: it sends empty strips, or a large negative number, for those.
// Anything else that could not be a height on Earth counts the same
async function fetchHeights(bbox, size, signal) {
  const q = new URLSearchParams({
    bbox: bbox.join(","),
    bboxSR: "3857",
    imageSR: "3857",
    size: `${size},${size}`,
    format: "tiff",
    pixelType: "F32",
    interpolation: "RSP_BilinearInterpolation",
    f: "image",
  });
  const res = await fetch(`${SERVICE}?${q}`, { signal });
  if (!res.ok) throw new Error(`the USGS elevation service answered ${res.status}`);
  const got = decodeHeights(await res.arrayBuffer());
  if (!got) return null;
  if (got.size !== size) throw new Error(`the USGS elevation service sent ${got.size} px, not ${size}`);
  for (const h of got.heights) if (!(h > -500 && h < 9000)) return null;
  return got.heights;
}

export class Sharp {
  constructor(load = fetchHeights) {
    this.load = load;
    this.blocks = new Map();
    this.queue = [];
    this.running = 0;
  }

  // The heights of one tile of zoom 16 to 18 as { H, min, max, beyond }, or null where USGS
  // has none. A block is fetched once however many tiles wait on it, dropped if they all stop
  // waiting, and after a failure not asked for again for half a minute, then twice as long
  // each time it fails again, so a link too slow for it does not keep paying for the attempt
  async heights(z, x, y, n, signal) {
    const at = blockFor(z, x, y);
    const key = `${at.stride}/${at.x}/${at.y}`;
    let b = this.blocks.get(key);
    if (!b) this.blocks.set(key, (b = { ...at, ...blockBox(at.x, at.y, at.stride), waiting: 0 }));
    b.usedAt = performance.now();
    if (b.none) return null;
    if (!b.heights) {
      if (b.failedAt && b.usedAt - b.failedAt < Math.min(RETRY_MS * 2 ** (b.misses - 1), RETRY_MAX_MS)) throw b.error;
      const left = new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
      b.waiting++;
      try {
        await Promise.race([(b.fetching ??= this.fetch(b)), left]);
      } finally {
        b.waiting--;
        if (!b.waiting) b.ctl?.abort();
      }
      if (b.none) return null;
    }
    return cut(b, z, x, y, n);
  }

  async fetch(b) {
    try {
      if (this.running < AT_ONCE) this.running++;
      else await new Promise((go) => this.queue.push(go));
      b.ctl = new AbortController();
      if (!b.waiting) b.ctl.abort();
      const timer = setTimeout(() => b.ctl.abort(TIMED_OUT), b.stride > 1 ? TIMEOUT_MS : BIG_TIMEOUT_MS);
      try {
        b.ctl.signal.throwIfAborted();
        const heights = await this.load(b.bbox, b.size, b.ctl.signal);
        if (heights) b.heights = heights;
        else b.none = true;
        b.failedAt = 0;
        b.misses = 0;
        this.trim();
      } catch (err) {
        const late = b.ctl.signal.reason === TIMED_OUT;
        if (!b.ctl.signal.aborted || late) {
          b.failedAt = performance.now();
          b.misses = (b.misses || 0) + 1;
          b.error = late ? TIMED_OUT : err;
        }
        throw late ? TIMED_OUT : err;
      } finally {
        clearTimeout(timer);
        b.ctl = null;
        // the place in line goes straight to whoever is next, so it cannot be taken twice
        const next = this.queue.shift();
        if (next) next();
        else this.running--;
      }
    } finally {
      b.fetching = null;
    }
  }

  trim() {
    const held = [...this.blocks.values()].filter((b) => b.heights && !b.waiting).sort((a, b) => a.usedAt - b.usedAt);
    for (const b of held.slice(0, Math.max(held.length - KEEP, 0))) this.blocks.delete(`${b.stride}/${b.x}/${b.y}`);
  }
}
