import test from "node:test";
import assert from "node:assert/strict";
import { Sharp, blockBox, blockFor, cut } from "../src/sharp.js";
import { stepsFor } from "../src/shape.js";

const WORLD = 2 * Math.PI * 6378137;
const N = 129;
const X = 11352;
const Y = 26117;

// a block whose heights are a plane over mercator metres, so any sample can be checked by place
function plane(x, y, stride, f = (mx, my) => 2000 + 0.3 * (mx + 13095000) - 0.2 * (my - 4066000)) {
  const { size, ring, bbox } = blockBox(x, y, stride);
  const d = (bbox[2] - bbox[0]) / size;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) heights[j * size + i] = f(bbox[0] + (i + 0.5) * d, bbox[3] - (j + 0.5) * d);
  }
  return { heights, size, ring, stride, f };
}

function corner(z, x, y) {
  const span = WORLD / 2 ** z;
  return [x * span - WORLD / 2, WORLD / 2 - y * span, span];
}

test("a zoom 16 tile has a small block of its own and finer tiles share a 1 m one", () => {
  assert.deepEqual(blockFor(16, X, Y), { x: X, y: Y, stride: 4 });
  assert.deepEqual(blockFor(17, 2 * X + 1, 2 * Y), { x: X, y: Y, stride: 1 });
  assert.deepEqual(blockFor(18, 4 * X + 3, 4 * Y + 2), { x: X, y: Y, stride: 1 });
  assert.equal(blockBox(X, Y, 4).size, 145);
  assert.equal(blockBox(X, Y, 1).size, 577);
});

test("pixel centres of a block land on the tile's corners", () => {
  for (const stride of [1, 4]) {
    const { size, ring, bbox } = blockBox(X, Y, stride);
    const [west, north, span] = corner(16, X, Y);
    const d = (bbox[2] - bbox[0]) / size;
    assert.ok(Math.abs(bbox[0] + (ring + 0.5) * d - west) < 1e-6);
    assert.ok(Math.abs(bbox[3] - (ring + 0.5) * d - north) < 1e-6);
    assert.ok(Math.abs(bbox[0] + (size - ring - 0.5) * d - (west + span)) < 1e-6);
  }
});

for (const [z, x, y] of [
  [16, X, Y],
  [17, 2 * X + 1, 2 * Y],
  [18, 4 * X + 2, 4 * Y + 3],
]) {
  test(`a zoom ${z} tile is cut from the right part of its block`, () => {
    const at = blockFor(z, x, y);
    const block = plane(at.x, at.y, at.stride);
    const { H, min, max, beyond } = cut(block, z, x, y, N);
    const [west, north, span] = corner(z, x, y);
    const d = span / (N - 1);
    for (const [i, j] of [[0, 0], [128, 0], [0, 128], [64, 37], [128, 128]]) {
      const want = block.f(west + i * d, north - j * d);
      assert.ok(Math.abs(H[j * N + i] - want) < 0.01, `${i},${j}: ${H[j * N + i]} vs ${want}`);
    }
    assert.ok(Math.abs(beyond(-8, 136) - block.f(west - 8 * d, north - 136 * d)) < 0.01);
    assert.equal(min, Math.min(...H));
    assert.equal(max, Math.max(...H));
  });
}

test("slope and enclosure are read over about the same ground at 1 m as at 4 m", () => {
  assert.deepEqual(stepsFor(4), { k: 1, fine: 2, broad: 8 });
  assert.deepEqual(stepsFor(2), { k: 2, fine: 2, broad: 8 });
  assert.deepEqual(stepsFor(1), { k: 4, fine: 2, broad: 16 });
  assert.deepEqual(stepsFor(8), { k: 1, fine: 1, broad: 4 });
  assert.deepEqual(stepsFor(200), { k: 1, fine: 1, broad: 4 });
});

const live = () => new AbortController().signal;

test("the sixteen zoom 18 tiles of a block cost one request", async () => {
  let calls = 0;
  const sharp = new Sharp(async () => {
    calls++;
    return plane(X, Y, 1).heights;
  });
  const jobs = [];
  for (let k = 0; k < 16; k++) jobs.push(sharp.heights(18, 4 * X + (k & 3), 4 * Y + (k >> 2), N, live()));
  const got = await Promise.all(jobs);
  assert.equal(calls, 1);
  assert.ok(got.every((g) => g.H.length === N * N));
  await sharp.heights(17, 2 * X, 2 * Y, N, live());
  assert.equal(calls, 1);
});

test("ground USGS has no heights for comes back null and is not asked for again", async () => {
  let calls = 0;
  const sharp = new Sharp(async () => {
    calls++;
    return null;
  });
  assert.equal(await sharp.heights(16, X, Y, N, live()), null);
  assert.equal(await sharp.heights(16, X, Y, N, live()), null);
  assert.equal(calls, 1);
});

test("a failed block is not asked for again straight away", async () => {
  let calls = 0;
  const sharp = new Sharp(async () => {
    calls++;
    throw new Error("down");
  });
  await assert.rejects(sharp.heights(17, 2 * X, 2 * Y, N, live()), /down/);
  await assert.rejects(sharp.heights(17, 2 * X + 1, 2 * Y, N, live()), /down/);
  assert.equal(calls, 1);
});

test("a request is dropped once no tile waits for it", async () => {
  let dropped = false;
  const sharp = new Sharp(
    (bbox, size, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          dropped = true;
          reject(signal.reason);
        });
      }),
  );
  const a = new AbortController();
  const b = new AbortController();
  const first = sharp.heights(18, 4 * X, 4 * Y, N, a.signal);
  const second = sharp.heights(18, 4 * X + 1, 4 * Y, N, b.signal);
  await new Promise((go) => setTimeout(go));
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(dropped, false);
  b.abort();
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(dropped, true);
  // and it is asked for afresh by the next tile, not remembered as a failure
  sharp.load = async () => plane(X, Y, 1).heights;
  assert.ok(await sharp.heights(18, 4 * X, 4 * Y, N, live()));
});

test("no more than three blocks are asked for at once", async () => {
  let open = 0;
  let most = 0;
  const sharp = new Sharp(async () => {
    most = Math.max(most, ++open);
    await new Promise((go) => setTimeout(go, 5));
    open--;
    return plane(X, Y, 4).heights;
  });
  await Promise.all(Array.from({ length: 8 }, (_, k) => sharp.heights(16, X + k, Y, N, live())));
  assert.equal(most, 3);
});

test("a zoom 17 height is the mean of the 1 m samples round it", () => {
  const block = plane(X, Y, 1, (mx, my) => (mx + 13095500) ** 2 / 100 + (my - 4066750) ** 2 / 100);
  const { H } = cut(block, 17, 2 * X, 2 * Y, N);
  const [west, north, span] = corner(17, 2 * X, 2 * Y);
  const d = span / (N - 1) / 2;
  const centre = block.f(west + 40 * 2 * d, north - 50 * 2 * d);
  // the mean of x^2 + y^2 over a 3 x 3 window is the centre plus 4 d^2 / 3
  const want = centre + ((4 / 3) * d * d) / 100;
  assert.ok(Math.abs(H[50 * N + 40] - want) < 2e-3, `${H[50 * N + 40]} vs ${want}, centre ${centre}`);
  assert.ok(want - centre > 4e-3);
});

test("a block still in line when its last tile gives up is never asked for", async () => {
  const asked = [];
  const go = [];
  const sharp = new Sharp((bbox) => {
    asked.push(bbox[0]);
    return new Promise((done) => go.push(() => done(plane(X, Y, 4).heights)));
  });
  const first = [0, 1, 2].map((k) => sharp.heights(16, X + k, Y, N, live()));
  const ctl = new AbortController();
  const fourth = sharp.heights(16, X + 3, Y, N, ctl.signal);
  await new Promise((r) => setTimeout(r));
  ctl.abort();
  await assert.rejects(fourth, { name: "AbortError" });
  go.forEach((f) => f());
  await Promise.all(first);
  await new Promise((r) => setTimeout(r));
  assert.equal(asked.length, 3);
});

test("where the 4 m heights show no lidar, the 1 m block is never asked for", async () => {
  const sizes = [];
  const flatSteps = (mx) => 1000 + 0.9 * Math.floor((mx + 13095900) / 30) * 30;
  const sharp = new Sharp(async (bbox, size) => {
    sizes.push(size);
    const { size: n } = blockBox(X, Y, 4);
    const d = (bbox[2] - bbox[0]) / n;
    const heights = new Float32Array(n * n);
    // a coarse grid stretched: straight runs between samples 30 m apart
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const mx = bbox[0] + (i + 0.5) * d;
        const a = flatSteps(mx);
        const b = flatSteps(mx + 30);
        const f = ((((mx + 13095900) % 30) + 30) % 30) / 30;
        heights[j * n + i] = a * (1 - f) + b * f;
      }
    }
    return heights;
  });
  assert.ok(await sharp.heights(16, X, Y, N, live()));
  assert.equal(await sharp.heights(17, 2 * X, 2 * Y, N, live()), null);
  assert.equal(await sharp.heights(18, 4 * X + 1, 4 * Y, N, live()), null);
  assert.deepEqual(sizes, [145]);
});

test("a zoom 17 tile brings the block's own 1 m samples for its slope", () => {
  const block = plane(X, Y, 1);
  const { fine } = cut(block, 17, 2 * X + 1, 2 * Y + 1, N);
  const [west, north, span] = corner(17, 2 * X + 1, 2 * Y + 1);
  assert.equal(fine.n, 257);
  const d = span / 256;
  assert.ok(Math.abs(fine.at(100, 31) - block.f(west + 100 * d, north - 31 * d)) < 0.01);
  assert.ok(Math.abs(fine.at(-4, 260) - block.f(west - 4 * d, north - 260 * d)) < 0.01);
  assert.equal(cut(block, 18, 4 * X, 4 * Y, N).fine.n, N);
});
