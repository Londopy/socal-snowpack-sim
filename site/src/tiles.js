import * as THREE from "three";
import { heightAt, loadImage, pixels } from "./terrain.js";
import { shape, stepsFor } from "./shape.js";
import { groundData, groundSteps, patch } from "./ground.js";
import { closeUp, stitch } from "./imagery.js";
import { Sharp } from "./sharp.js";

const WORLD = 2 * Math.PI * 6378137;
const ELEVATION = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
// zoom 11 is about as fine as the region sheet itself and 15 is the finest the source goes.
// One level below that is baked into the site for a few areas, and the rest of it and two
// levels more, down to 1 m, come from USGS when sharper terrain is switched on
const MIN_Z = 11;
const MAX_Z = 15;
const SHARP_Z = 18;
const N = 129;
const SRC = 256;
// a tile's slope and hillshade are kept at the source's 256 samples, twice what its mesh has
const FINE = SRC + 1;
const MORPH_MS = 300;
const PATCH = 1024;
const PATCH_MS = 400;
const NO_GROUND = -1e5;
const TEX_PX = 512;
const BASEMAP_MAX_Z = 16;
const MAX_LOADING = 6;
const MAX_TEX_LOADING = 4;
const KEEP = 120;
const RETRY_MS = 30000;
const RETRY_MAX_MS = 600000;
const STALE_MS = 1500;
const TEX_STALE_MS = 10000;
const TIMEOUT_MS = 20000;
const TIMED_OUT = new Error("the request timed out");
const LINES_PER_FRAME = 3;

const EDGES = edges();
const GRID_INDEX = gridIndex();
const GRID_UV = gridUv();

function edges() {
  const top = [];
  const bottom = [];
  const left = [];
  const right = [];
  for (let k = 0; k < N; k++) {
    top.push(k);
    bottom.push((N - 1) * N + k);
    left.push(k * N);
    right.push(k * N + N - 1);
  }
  return [top, bottom, left, right];
}

function gridIndex() {
  const idx = [];
  for (let j = 0; j < N - 1; j++) {
    for (let i = 0; i < N - 1; i++) {
      const a = j * N + i;
      idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1);
    }
  }
  EDGES.forEach((edge, e) => {
    for (let k = 0; k < N - 1; k++) {
      const s = N * N + e * N + k;
      idx.push(edge[k], s, edge[k + 1], edge[k + 1], s, s + 1);
    }
  });
  return new Uint16Array(idx);
}

function gridUv() {
  const uv = new Float32Array((N * N + 4 * N) * 2);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      uv[(j * N + i) * 2] = i / (N - 1);
      uv[(j * N + i) * 2 + 1] = j / (N - 1);
    }
  }
  EDGES.forEach((edge, e) => {
    edge.forEach((v, k) => {
      const s = N * N + e * N + k;
      uv[s * 2] = uv[v * 2];
      uv[s * 2 + 1] = uv[v * 2 + 1];
    });
  });
  return uv;
}

function decode(px) {
  const src = new Float32Array(SRC * SRC);
  for (let i = 0; i < src.length; i++) src[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  return src;
}

// terrarium pixels sit at pixel centres; put them on an n x n grid that reaches the tile edges
function heightGrid(src, n) {
  const H = new Float32Array(n * n);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < n; j++) {
    const y = Math.min(Math.max((j * SRC) / (n - 1) - 0.5, 0), SRC - 1.001);
    const y0 = Math.floor(y);
    const fy = y - y0;
    for (let i = 0; i < n; i++) {
      const x = Math.min(Math.max((i * SRC) / (n - 1) - 0.5, 0), SRC - 1.001);
      const x0 = Math.floor(x);
      const fx = x - x0;
      const k = y0 * SRC + x0;
      const a = src[k] * (1 - fx) + src[k + 1] * fx;
      const b = src[k + SRC] * (1 - fx) + src[k + SRC + 1] * fx;
      const h = a * (1 - fy) + b * fy;
      H[j * n + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return { H, min, max };
}

// the surface of the tile above, over the quarter of it this tile covers
function fromAbove({ H, ox, oy }) {
  const F = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const v = Math.min(oy + j / 2, N - 1.001);
    const b = Math.floor(v);
    const fv = v - b;
    for (let i = 0; i < N; i++) {
      const u = Math.min(ox + i / 2, N - 1.001);
      const a = Math.floor(u);
      const fu = u - a;
      const k = b * N + a;
      F[j * N + i] = (H[k] * (1 - fu) + H[k + 1] * fu) * (1 - fv) + (H[k + N] * (1 - fu) + H[k + N + 1] * fu) * fv;
    }
  }
  return F;
}

// the grid plus a skirt hanging off each edge, which hides the small steps between
// neighbouring tiles and between levels of detail. ground(x, z) is the sheet's height there,
// which stands in beyond the tile's edge when the shape of the ground near it is worked out;
// a tile cut from a USGS block brings its own heights for there as `around`. above is the
// tile one level up, as { H, ox, oy } with the node of it this tile starts at. A tile starts
// out lying on that surface and rises to its own, so the height and normal of the surface
// above go along as the place to start from
function tileGeometry(H, [x0, z0, x1, z1], ground, around, above) {
  const count = N * N + 4 * N;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const from = new Float32Array(count);
  const dx = (x1 - x0) / (N - 1);
  const dz = (z1 - z0) / (N - 1);
  // shifted to meet the tile at its edge, since the sheet's heights are coarser than the tile's
  const beyond =
    around ||
    ((i, j) => {
      const ci = Math.min(Math.max(i, 0), N - 1);
      const cj = Math.min(Math.max(j, 0), N - 1);
      return ground(x0 + i * dx, z0 + j * dz) + H[cj * N + ci] - ground(x0 + ci * dx, z0 + cj * dz);
    });
  const shp = new Float32Array(count * 2);
  shape({ H, w: N, h: N, dx, dz, beyond }, stepsFor(dx), shp);
  const F = above ? fromAbove(above) : H;
  // read as far either side as the tile above reads its own slope
  const k = above ? 2 * stepsFor(2 * dx).k : stepsFor(dx).k;
  for (let j = 0; j < N; j++) {
    const ju = Math.max(j - k, 0);
    const jd = Math.min(j + k, N - 1);
    for (let i = 0; i < N; i++) {
      const il = Math.max(i - k, 0);
      const ir = Math.min(i + k, N - 1);
      const sx = (F[j * N + ir] - F[j * N + il]) / ((ir - il) * dx);
      const sz = (F[jd * N + i] - F[ju * N + i]) / ((jd - ju) * dz);
      const len = Math.hypot(sx, 1, sz);
      const v = (j * N + i) * 3;
      pos[v] = x0 + i * dx;
      pos[v + 1] = H[j * N + i];
      pos[v + 2] = z0 + j * dz;
      nor[v] = -sx / len;
      nor[v + 1] = 1 / len;
      nor[v + 2] = -sz / len;
      from[j * N + i] = F[j * N + i];
    }
  }
  const drop = (x1 - x0) * 0.06;
  // the skirt leans out half a cell, so that seen from straight above it still fills the
  // hairline gaps where a tile meets one with half as many heights along the edge
  const lean = [[0, -dz / 2], [0, dz / 2], [-dx / 2, 0], [dx / 2, 0]];
  EDGES.forEach((edge, e) => {
    edge.forEach((v, n) => {
      const s = (N * N + e * N + n) * 3;
      pos[s] = pos[v * 3] + lean[e][0];
      pos[s + 1] = pos[v * 3 + 1] - drop;
      pos[s + 2] = pos[v * 3 + 2] + lean[e][1];
      nor.copyWithin(s, v * 3, v * 3 + 3);
      shp.copyWithin((N * N + e * N + n) * 2, v * 2, v * 2 + 2);
      from[N * N + e * N + n] = from[v] - drop;
    });
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(GRID_UV, 2));
  geo.setAttribute("shape", new THREE.BufferAttribute(shp, 2));
  geo.setAttribute("fromY", new THREE.BufferAttribute(from, 1));
  geo.setIndex(new THREE.BufferAttribute(GRID_INDEX, 1));
  return geo;
}

// Sharper terrain for the region sheet, loaded as the camera closes in. A quadtree of
// web-mercator tiles: a tile is swapped for its four children once all four have loaded,
// and the sheet mesh is masked out wherever tiles are drawn.
export class Tiles {
  // report(kind, err) hears of each failed load, and of a later success with err null.
  // baked.parents holds the keys of zoom-15 tiles whose children are in the site's own data,
  // and baked.url(tile, ending) says where. sharp is whether to go on to USGS heights below that
  constructor(scene, place, report, baked, sharp) {
    this.scene = scene;
    this.report = report;
    this.baked = baked;
    this.sharp = sharp;
    this.usgs = new Sharp();
    this.line = Promise.resolve();
    this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.patched = null;
    this.late = [];
    this.half = [place.width / 2, place.depth / 2];
    this.ground = (x, z) => heightAt(place.dem, x / place.width + 0.5, z / place.depth + 0.5);
    this.group = new THREE.Group();
    scene.scene.add(this.group);
    this.tiles = new Map();
    this.drawn = [];
    this.shown = "";
    this.layer = null;
    this.overlays = { lines: null, ski: null, closure: null };
    this.loading = 0;
    this.texLoading = 0;
    this.frustum = new THREE.Frustum();
    this.box = new THREE.Box3();
    this.m = new THREE.Matrix4();
    this.near = new THREE.Vector3();
    const [x0, y0, x1, y1] = place.bbox;
    this.k = place.width / (x1 - x0);
    this.cx = (x0 + x1) / 2;
    this.cy = (y0 + y1) / 2;
    this.range = [place.dem.min, place.dem.max];
    // tiles coarser than the sheet itself would only make it worse
    const cell = place.width / (place.dem.width - 1);
    this.minZ = MIN_Z;
    while (this.minZ < MAX_Z && (WORLD / 2 ** this.minZ) * this.k > cell * (N - 1)) this.minZ++;
    const n = 2 ** this.minZ / WORLD;
    this.roots = [];
    for (let ty = Math.floor((WORLD / 2 - y1) * n); ty <= Math.floor((WORLD / 2 - y0) * n); ty++) {
      for (let tx = Math.floor((x0 + WORLD / 2) * n); tx <= Math.floor((x1 + WORLD / 2) * n); tx++) this.roots.push([tx, ty]);
    }
    const m = 2 ** MAX_Z / WORLD;
    this.mx0 = Math.floor((x0 + WORLD / 2) * m);
    this.my0 = Math.floor((WORLD / 2 - y1) * m);
    this.mw = Math.floor((x1 + WORLD / 2) * m) - this.mx0 + 1;
    this.mh = Math.floor((WORLD / 2 - y0) * m) - this.my0 + 1;
    this.mask = new THREE.DataTexture(new Uint8Array(this.mw * this.mh), this.mw, this.mh, THREE.RedFormat);
    this.mask.unpackAlignment = 1;
    this.mask.needsUpdate = true;
    scene.setMask(
      this.mask,
      [((x1 - x0) * m) / this.mw, ((y1 - y0) * m) / this.mh],
      [((x0 + WORLD / 2) * m - this.mx0) / this.mw, ((WORLD / 2 - y1) * m - this.my0) / this.mh],
    );
  }

  tile(z, x, y, range) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (t) return t;
    const span = WORLD / 2 ** z;
    const bbox = [x * span - WORLD / 2, WORLD / 2 - (y + 1) * span, (x + 1) * span - WORLD / 2, WORLD / 2 - y * span];
    const rect = [(bbox[0] - this.cx) * this.k, -(bbox[3] - this.cy) * this.k, (bbox[2] - this.cx) * this.k, -(bbox[1] - this.cy) * this.k];
    const up = z - MAX_Z;
    const under = up > 0 && this.baked.parents.has(`${MAX_Z}/${x >> up}/${y >> up}`);
    const baked = under && up === 1;
    t = { z, x, y, key, baked, under, bbox, rect, size: rect[2] - rect[0], min: range[0], max: range[1], tex: new Map(), over: {}, usedAt: 0, drawnAt: 0 };
    this.tiles.set(key, t);
    return t;
  }

  measure(t) {
    const cam = this.scene.camera.position;
    this.box.min.set(t.rect[0], t.min * this.exag, t.rect[1]);
    this.box.max.set(t.rect[2], t.max * this.exag, t.rect[3]);
    t.dist = this.box.clampPoint(cam, this.near).distanceTo(cam);
    t.seen = this.frustum.intersectsBox(this.box);
  }

  // true when the ground under this tile is drawn, by it or by the tiles below it
  select(t, out) {
    // a tile off the sheet has nothing to draw, so it never holds its siblings back
    const [hw, hd] = this.half;
    if (t.rect[2] <= -hw || t.rect[0] >= hw || t.rect[3] <= -hd || t.rect[1] >= hd) return true;
    t.usedAt = this.now;
    this.wanted.push(t);
    if (!t.mesh) return false;
    const deeper = t.z < MAX_Z || (this.sharp ? t.z < SHARP_Z : this.baked.parents.has(t.key));
    if (deeper && t.seen && t.dist < t.size * this.split) {
      const sub = [];
      let all = true;
      for (let k = 0; k < 4; k++) {
        const kid = this.tile(t.z + 1, t.x * 2 + (k & 1), t.y * 2 + (k >> 1), [t.min, t.max]);
        this.measure(kid);
        if (!this.select(kid, sub)) all = false;
      }
      if (all) {
        out.push(...sub);
        return true;
      }
    }
    out.push(t);
    return true;
  }

  update() {
    const cam = this.scene.camera;
    this.now = performance.now();
    this.exag = this.scene.uniforms.uExag.value;
    cam.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.copy(cam.matrixWorld).invert().premultiply(cam.projectionMatrix));
    // split a tile once it would fill about 512 px, the size of its texture
    this.split = THREE.MathUtils.clamp(this.scene.canvas.clientHeight / 312, 1.3, 3);
    this.wanted = [];
    const out = [];
    for (const [x, y] of this.roots) {
      const t = this.tile(this.minZ, x, y, this.range);
      this.measure(t);
      if (t.seen && t.dist < t.size * this.split * 2) this.select(t, out);
    }
    this.show(out);
    this.shadowGround();
    this.pump();
    this.trim();
  }

  show(out) {
    // a basemap a hidden tile replaced may still be fading out on the tiles drawn over it
    this.late = this.late.filter(([tex, at]) => this.now < at || (tex.dispose(), false));
    if (!this.still) out = this.sink(out);
    const shown = out.map((t) => t.key).join(" ");
    if (shown !== this.shown) {
      const before = new Set(this.drawn);
      for (const t of this.drawn) if (t.mesh) t.mesh.visible = false;
      const data = this.mask.image.data.fill(0);
      for (const t of out) {
        t.mesh.visible = true;
        if (!before.has(t)) this.arrive(t, before);
        // the mask has one cell per zoom-15 tile; baked tiles come in fours that fill one between them
        const s = 2 ** (MAX_Z - t.z);
        const xa = Math.max(Math.floor(t.x * s) - this.mx0, 0);
        const xb = Math.min(Math.ceil((t.x + 1) * s) - this.mx0, this.mw);
        if (xa >= xb) continue;
        for (let y = Math.max(Math.floor(t.y * s) - this.my0, 0); y < Math.min(Math.ceil((t.y + 1) * s) - this.my0, this.mh); y++) data.fill(255, y * this.mw + xa, y * this.mw + xb);
      }
      this.mask.needsUpdate = true;
      this.drawn = out;
      this.shown = shown;
      this.changed?.();
    }
    const ease = (m) => m * m * (3 - 2 * m);
    // a tile's share of its own surface heads for 0 while it sinks and 1 otherwise, from
    // wherever it is, so turning back mid-way does not jump
    const step = Math.min(this.now - (this.shownAt ?? this.now), 100) / MORPH_MS;
    this.shownAt = this.now;
    this.lenders = [];
    for (const t of out) {
      t.drawnAt = this.now;
      t.morph = t.sinking ? Math.max(t.morph - step, 0) : Math.min(t.morph + step, 1);
      t.mesh.material.uniforms.uMorph.value = ease(t.morph);
      if (t.fadeAt) {
        const f = Math.min((this.now - t.fadeAt) / MORPH_MS, 1);
        this.scene.fadeTile(t.mesh.material, ease(f));
        if (f === 1) this.faded(t);
      }
      if (this.own(t) && !t.tex.has(this.layer)) this.borrow(t);
    }
    let budget = LINES_PER_FRAME;
    for (const t of out) {
      if (!t.seen) continue;
      for (const name in this.overlays) {
        if (t.over[name]?.src === this.overlays[name]) continue;
        if (!budget--) return;
        this.drawOverlay(t, name);
      }
    }
  }

  // A tile newly drawn where the one above it was rises out of that one's surface, and its
  // basemap comes in over the part of that one's it covers
  arrive(t, before) {
    t.morph = 1;
    const up = this.tiles.get(`${t.z - 1}/${t.x >> 1}/${t.y >> 1}`);
    if (this.still || !before.has(up)) return;
    if (t.rises) t.morph = 0;
    const from = this.scene.tileTexture(up.mesh.material);
    const tex = t.tex.get(this.layer);
    if (!from || !tex) return;
    const [x, y, size] = from.part;
    from.part = [x + ((t.x & 1) * size) / 2, y + ((t.y & 1) * size) / 2, size / 2];
    this.faded(t);
    this.scene.setTileTexture(t.mesh.material, tex, [0, 0, 1], from);
    t.fadeAt = this.now;
  }

  // a fade is over, or is cut short: the basemap it came in over can go if it was the tile's own
  faded(t) {
    t.fadeAt = 0;
    t.old?.dispose();
    t.old = null;
    if (t.mesh) this.scene.fadeTile(t.mesh.material, 1);
  }

  // Zooming out, a tile is due back in place of the finer ones drawn over it. Those stay a
  // moment longer and settle onto its surface first, so the ground does not jump
  sink(out) {
    const drawn = new Set(this.drawn);
    const waiting = new Set();
    const sinking = new Set();
    const next = [];
    for (const t of out) {
      const finer = drawn.has(t) ? [] : this.drawn.filter((d) => d.z > t.z && d.x >> (d.z - t.z) === t.x && d.y >> (d.z - t.z) === t.y);
      t.dueAt ||= this.now;
      // a finer tile that has been let go has no ground left to show
      const gone = finer.some((d) => this.tiles.get(d.key) !== d);
      if (!finer.length || gone || this.now - t.dueAt >= MORPH_MS) {
        t.dueAt = 0;
        next.push(t);
        continue;
      }
      waiting.add(t);
      for (const d of finer) {
        d.sinking = true;
        d.usedAt = this.now;
        sinking.add(d);
        next.push(d);
      }
    }
    for (const t of this.waiting || []) if (!waiting.has(t)) t.dueAt = 0;
    for (const d of this.drawn) if (!sinking.has(d)) d.sinking = false;
    this.waiting = waiting;
    return next;
  }

  // Until its own basemap lands a tile shows its part of the nearest one above it, which is
  // what was on screen a moment ago. Being shown keeps that texture from being dropped. A tile
  // under a baked one has no hillshade of its own and shows the baked tile's for good
  borrow(t) {
    if (!this.loads(t)) this.lenders.push(this.tiles.get(`${MAX_Z + 1}/${t.x >> (t.z - MAX_Z - 1)}/${t.y >> (t.z - MAX_Z - 1)}`));
    for (let up = 1; t.z - up >= this.minZ; up++) {
      const above = this.tiles.get(`${t.z - up}/${t.x >> up}/${t.y >> up}`);
      const tex = above?.tex.get(this.layer);
      if (!tex) continue;
      above.drawnAt = this.now;
      const n = 2 ** up;
      this.scene.setTileTexture(t.mesh.material, tex, [(t.x % n) / n, (t.y % n) / n, 1 / n]);
      t.borrowed = true;
      return;
    }
    if (t.borrowed) this.scene.setTileTexture(t.mesh.material, null);
    t.borrowed = false;
  }

  // With the day clock on, the heights of the tiles round the middle of the view go to the
  // shader as one grid, so shadows are cast by the ground on screen and not only by the sheet.
  // It is made again when the tiles change or the view has moved or zoomed some way
  shadowGround() {
    const at = this.scene.controls.target;
    const here = this.scene.uniforms.uClock.value && this.finest(at.x, at.z);
    if (!here) {
      if (this.patched) this.scene.setFine(null);
      this.patched = null;
      return;
    }
    const cell = ((WORLD / 2 ** here.zoom) * this.k) / (N - 1);
    const step = Math.max(cell, this.scene.camera.position.distanceTo(at) / PATCH);
    const p = this.patched;
    if (p) {
      const same = p.shown === this.shown && Math.hypot(at.x - p.x, at.z - p.z) < 0.12 * p.step * PATCH && step < p.step * 1.3 && step > p.step / 1.3;
      if (same || this.now - p.at < PATCH_MS) return;
    }
    const west = Math.round((at.x - (step * PATCH) / 2) / step) * step;
    const north = Math.round((at.z - (step * PATCH) / 2) / step) * step;
    const pieces = this.drawn.map((t) => ({ H: t.H, n: N, rect: t.rect }));
    this.scene.setFine(patch(pieces, west, north, PATCH, step, NO_GROUND), PATCH, west, north, step * (PATCH - 1));
    this.patched = { x: at.x, z: at.z, step, shown: this.shown, at: this.now };
  }

  // until a tile has its own, the shader drapes the coarser lines and basemap of the sheet over it
  drawOverlay(t, name) {
    t.over[name]?.tex?.dispose();
    const src = this.overlays[name];
    const canvas = src?.draw(t.bbox, TEX_PX);
    const tex = canvas ? this.scene.finishTexture(new THREE.CanvasTexture(canvas), THREE.NoColorSpace) : null;
    t.over[name] = { src, tex };
    this.scene.setTileOverlay(t.mesh.material, name, tex);
  }

  pump() {
    for (const t of this.tiles.values()) {
      if (t.abort && this.now - t.usedAt > STALE_MS) t.abort.abort();
      if (t.texAbort && this.now - t.drawnAt > STALE_MS) t.texAbort.abort();
    }
    const ground = this.wanted.filter((t) => !t.mesh && !t.abort && !t.none && !(t.failedAt && this.now - t.failedAt < RETRY_MS));
    ground.sort((a, b) => a.dist - b.dist);
    for (const t of ground) {
      // these wait in a line of their own, a few blocks at a time
      if (t.z > MAX_Z && !t.baked) this.loadSharp(t);
      else if (this.loading < MAX_LOADING) this.loadGround(t);
    }
    // a tile showing the basemap because its air photo did not come asks for the photo again
    const lacks = (t) => (t.tex.has(this.layer) ? t.blurry && !this.photoWait(t) : !(t.texFailedAt && this.now - t.texFailedAt < RETRY_MS));
    // a baked tile hidden under finer ones still lends them its hillshade, so it loads it too
    const lenders = [...new Set(this.lenders)].filter((t) => t?.mesh);
    for (const t of lenders) t.drawnAt = this.now;
    const bare = [...this.drawn.filter((t) => t.seen && this.loads(t)), ...lenders].filter((t) => !t.texAbort && lacks(t));
    bare.sort((a, b) => a.dist - b.dist);
    for (const t of bare) {
      if (this.texLoading >= MAX_TEX_LOADING) break;
      this.loadTexture(t, this.layer);
    }
  }

  async loadGround(t) {
    const ctl = (t.abort = new AbortController());
    const timer = setTimeout(() => ctl.abort(TIMED_OUT), TIMEOUT_MS);
    this.loading++;
    try {
      const url = t.baked ? this.baked.url(t, ".png") : ELEVATION.replace("{z}", t.z).replace("{x}", t.x).replace("{y}", t.y);
      const img = await loadImage(url, ctl.signal);
      if (this.disposed || this.tiles.get(t.key) !== t) return;
      const src = decode(pixels(img));
      const fine = heightGrid(src, FINE).H;
      const last = FINE - 1;
      const at = (i, j) => fine[Math.min(Math.max(j, 0), last) * FINE + Math.min(Math.max(i, 0), last)];
      this.build(t, { ...heightGrid(src, N), fine: { n: FINE, at }, pad: 0 });
      if (t.failedAt) this.report("terrain", null);
    } catch (err) {
      const late = ctl.signal.reason === TIMED_OUT;
      if (err.name === "AbortError" && !late) return;
      t.failedAt = performance.now();
      this.report("terrain", late ? TIMED_OUT : err);
    } finally {
      clearTimeout(timer);
      t.abort = null;
      this.loading--;
    }
  }

  // fine is the heights the slope and hillshade are read from, as { n, at }, and pad how far
  // off the tile's edge at() knows the ground
  build(t, { H, min, max, beyond, fine, pad }) {
    Object.assign(t, { H, min, max });
    const cell = t.size / (N - 1);
    const up = this.tiles.get(`${t.z - 1}/${t.x >> 1}/${t.y >> 1}`);
    const above = up?.H && { H: up.H, ox: ((t.x & 1) * (N - 1)) / 2, oy: ((t.y & 1) * (N - 1)) / 2 };
    t.rises = Boolean(above);
    const step = t.size / (fine.n - 1);
    // heights are kept as so far above or below the tile's middle, which half floats hold best
    const base = (min + max) / 2;
    const data = groundData(fine.at, fine.n, step, { ...groundSteps(stepsFor(cell).k * cell, step), pad, base });
    t.ground = this.scene.groundTexture(data, fine.n);
    t.mesh = new THREE.Mesh(tileGeometry(H, t.rect, this.ground, beyond, above), this.scene.tileMaterial(cell, t.ground, fine.n, step, base));
    // the shader stretches heights, so the bounds three keeps would cull tiles that are in view
    t.mesh.frustumCulled = false;
    t.mesh.visible = false;
    this.group.add(t.mesh);
  }

  // Heights from USGS. A miss costs nothing, since the coarser ground stays where it is, so
  // whatever goes wrong here is tried again later without a word
  async loadSharp(t) {
    const ctl = (t.abort = new AbortController());
    try {
      const got = await this.usgs.heights(t.z, t.x, t.y, N, ctl.signal);
      if (!got) {
        t.none = true;
        return;
      }
      // one mesh a turn, so a block that feeds sixteen tiles does not hold up a frame
      await (this.line = this.line.then(() => new Promise((go) => setTimeout(go))));
      if (!this.disposed && this.tiles.get(t.key) === t) this.build(t, { ...got, pad: Infinity });
    } catch (err) {
      if (err.name !== "AbortError") t.failedAt = performance.now();
    } finally {
      t.abort = null;
    }
  }

  // going back to the terrain already on the page: tiles made from USGS heights are let go
  setSharp(on) {
    this.sharp = on;
    if (on) return;
    for (const t of [...this.tiles.values()]) if (t.z > MAX_Z && !t.baked) this.release(t);
  }

  // what a tile draws of its own for the layer in view: a basemap, or for a baked tile and
  // the tiles under it on the relief and lidar layers the baked lidar hillshade. Nothing for
  // layers made from the terrain alone
  own(t) {
    if (this.layer === "imagery" || this.layer === "topo") return this.layer;
    return t.under && (this.layer === "relief" || this.layer === "lidar") ? "shade" : null;
  }

  // whether a tile has an image of its own to load for the layer
  loads(t) {
    const kind = this.own(t);
    return kind && (kind !== "shade" || t.baked);
  }

  // a basemap with holes in it is treated as failed, so the tile keeps the sheet's until a retry
  async loadTexture(t, layer) {
    const kind = this.own(t);
    const ctl = (t.texAbort = new AbortController());
    let timer;
    this.texLoading++;
    try {
      // the air photo keeps its own time, and what follows a miss gets the full time again
      const photo = kind === "imagery" && t.z > MAX_Z && !t.baked;
      let tex = photo ? await this.closeUp(t, ctl.signal) : null;
      // the piece of a coarser photo it is showing beats the basemap this far in, so it keeps
      // that and asks again later
      if (photo && !tex && (t.borrowed || t.tex.has(layer))) {
        t.texFailedAt = performance.now();
        return;
      }
      timer = setTimeout(() => ctl.abort(TIMED_OUT), TIMEOUT_MS);
      if (tex) {
        // the photo is all this tile needs
      } else if (t.baked && kind !== "topo") {
        const img = await loadImage(this.baked.url(t, kind === "shade" ? "_s.jpg" : ".jpg"), ctl.signal);
        tex = this.scene.finishTexture(new THREE.Texture(img), kind === "shade" ? THREE.NoColorSpace : THREE.SRGBColorSpace);
      } else {
        const res = await stitch(layer, t.bbox, Math.min(t.z + 1, BASEMAP_MAX_Z), TEX_PX, TEX_PX, ctl.signal);
        if (res.missing) throw new Error(`${res.missing} of ${res.total} map tiles did not load`);
        tex = this.scene.finishTexture(new THREE.CanvasTexture(res.canvas), THREE.SRGBColorSpace);
      }
      if (this.disposed || this.tiles.get(t.key) !== t || layer !== this.layer) {
        tex.dispose();
        return;
      }
      // the new basemap fades in over what the tile shows now; if that is its own texture,
      // it is freed when the fade ends. A hidden tile's may be fading out on the tiles over it
      const from = t.mesh.visible && !this.still ? this.scene.tileTexture(t.mesh.material) : null;
      this.faded(t);
      const old = t.tex.get(layer);
      if (from) t.old = old;
      else if (old) this.late.push([old, this.now + MORPH_MS]);
      t.tex.set(layer, tex);
      t.blurry = photo && tex instanceof THREE.CanvasTexture;
      t.borrowed = false;
      this.scene.setTileTexture(t.mesh.material, tex, [0, 0, 1], from);
      if (from) t.fadeAt = this.now;
      if (t.texFailedAt) this.report(layer, null);
      t.texFailedAt = 0;
    } catch (err) {
      const late = ctl.signal.reason === TIMED_OUT;
      if (err.name === "AbortError" && !late) return;
      t.texFailedAt = performance.now();
      this.report(layer, late ? TIMED_OUT : err);
    } finally {
      clearTimeout(timer);
      t.texAbort = null;
      this.texLoading--;
    }
  }

  // true while a tile whose air photo failed should hold off asking again: half a minute,
  // then twice as long after each further miss
  photoWait(t) {
    return t.photoFailedAt && this.now - t.photoFailedAt < Math.min(RETRY_MS * 2 ** (t.photoMisses - 1), RETRY_MAX_MS);
  }

  // The air photo for a tile past the basemap's finest level, or null to fall back on the basemap
  async closeUp(t, signal) {
    if (this.photoWait(t)) return null;
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, TIMEOUT_MS);
    try {
      const img = await closeUp(t.bbox, TEX_PX, ctl.signal);
      t.photoMisses = 0;
      t.photoFailedAt = 0;
      return this.scene.finishTexture(new THREE.Texture(img), THREE.SRGBColorSpace);
    } catch (err) {
      if (signal.aborted) throw err;
      t.photoFailedAt = performance.now();
      t.photoMisses = (t.photoMisses || 0) + 1;
      return null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  }

  dropTextures(t) {
    this.faded(t);
    for (const tex of t.tex.values()) tex.dispose();
    t.tex.clear();
    for (const name in t.over) {
      t.over[name].tex?.dispose();
      if (t.mesh) this.scene.setTileOverlay(t.mesh.material, name, null);
    }
    // forgotten rather than marked empty, so they are drawn again if the tile comes back
    t.over = {};
    t.borrowed = false;
    if (t.mesh) this.scene.setTileTexture(t.mesh.material, null);
  }

  setLayer(layer) {
    if (layer === this.layer) return;
    this.layer = layer;
    for (const t of this.tiles.values()) {
      t.texAbort?.abort();
      t.texFailedAt = 0;
      this.faded(t);
      for (const tex of t.tex.values()) tex.dispose();
      t.tex.clear();
      if (t.mesh) this.scene.setTileTexture(t.mesh.material, null);
    }
  }

  // name is "lines", "ski" or "closure"; src is an object with draw(bbox, px), or null to take it off
  setOverlay(name, src) {
    this.overlays[name] = src;
  }

  // the finest tile drawn at a point, and where the point falls in tile units
  finest(x, z) {
    const mx = x / this.k + this.cx;
    const my = this.cy - z / this.k;
    for (let zoom = SHARP_Z; zoom >= this.minZ; zoom--) {
      const n = 2 ** zoom / WORLD;
      const fx = (mx + WORLD / 2) * n;
      const fy = (WORLD / 2 - my) * n;
      const t = this.tiles.get(`${zoom}/${Math.floor(fx)}/${Math.floor(fy)}`);
      if (t?.mesh?.visible) return { t, fx, fy, zoom };
    }
    return null;
  }

  // metres either side that the tile drawn at a point reads its slope over, null where the sheet mesh shows
  cellAt(x, z) {
    const f = this.finest(x, z);
    if (!f) return null;
    const cell = ((WORLD / 2 ** f.zoom) * this.k) / (N - 1);
    return cell * stepsFor(cell).k;
  }

  // ground height from the finest tile drawn here, null where the sheet mesh shows
  heightAt(x, z) {
    const f = this.finest(x, z);
    if (!f) return null;
    const { t, fx, fy } = f;
    const u = Math.min((fx - t.x) * (N - 1), N - 1.001);
    const v = Math.min((fy - t.y) * (N - 1), N - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = t.H[j * N + i] * (1 - (u - i)) + t.H[j * N + i + 1] * (u - i);
    const b = t.H[(j + 1) * N + i] * (1 - (u - i)) + t.H[(j + 1) * N + i + 1] * (u - i);
    return a * (1 - (v - j)) + b * (v - j);
  }

  release(t) {
    t.abort?.abort();
    t.texAbort?.abort();
    this.dropTextures(t);
    if (t.mesh) {
      this.group.remove(t.mesh);
      t.mesh.geometry.dispose();
      t.mesh.material.dispose();
      t.ground.dispose();
    }
    this.tiles.delete(t.key);
  }

  // anything not touched lately has no drawn tile under it, so it can go, oldest first.
  // Textures are the bulk of a tile, so they go sooner, once it has been off screen a while
  trim() {
    for (const t of this.tiles.values()) {
      if (!t.texAbort && this.now - t.drawnAt > TEX_STALE_MS && (t.tex.size || Object.values(t.over).some((o) => o.tex))) this.dropTextures(t);
    }
    const idle = [...this.tiles.values()].filter((t) => this.now - t.usedAt > STALE_MS);
    for (const t of idle) if (!t.mesh && !t.abort && t.z > this.minZ) this.tiles.delete(t.key);
    const loaded = idle.filter((t) => t.mesh).sort((a, b) => a.usedAt - b.usedAt);
    for (const t of loaded.slice(0, Math.max(this.group.children.length - KEEP, 0))) this.release(t);
  }

  dispose() {
    this.disposed = true;
    for (const [tex] of this.late) tex.dispose();
    for (const t of [...this.tiles.values()]) this.release(t);
    this.scene.scene.remove(this.group);
    this.scene.setMask(null);
    this.scene.setFine(null);
    this.mask.dispose();
  }
}
