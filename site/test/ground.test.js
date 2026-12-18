import test from "node:test";
import assert from "node:assert/strict";
import { LEVEL, groundData, groundSteps, patch, toHalf } from "../src/ground.js";
import { stretched } from "../src/sharp.js";

const everywhere = (f, step) => (i, j) => f(i * step, j * step);

test("an even slope has its rise per metre, no detail, and its height", () => {
  const f = (x, z) => 1500 + 0.5 * x - 0.25 * z;
  const out = groundData(everywhere(f, 2), 9, 2, { span: 2, fine: 1, broad: 8, pad: Infinity, base: 1400 });
  const o = (4 * 9 + 6) * 4;
  assert.ok(Math.abs(out[o] - 0.5) < 1e-5);
  assert.ok(Math.abs(out[o + 1] + 0.25) < 1e-5);
  assert.ok(Math.abs(out[o + 3] - (f(12, 8) - 1400)) < 1e-3);
  assert.ok(Math.abs(out[o + 2] - LEVEL) < 1e-5);
});

test("a face is no darker for pointing away from the sun, but a small rib on it shows", () => {
  const face = (x, z) => 2000 - 0.6 * x - 0.6 * z;
  const rib = (x, z) => face(x, z) + 3 * Math.exp(-((x - 30) ** 2) / 18);
  const opts = { span: 2, fine: 1, broad: 8, pad: Infinity, base: 0 };
  const plain = groundData(everywhere(face, 1), 61, 1, opts);
  const ribbed = groundData(everywhere(rib, 1), 61, 1, opts);
  const at = (out, i) => out[(30 * 61 + i) * 4 + 2];
  assert.ok(Math.abs(at(plain, 30) - LEVEL) < 1e-5);
  assert.ok(at(ribbed, 27) > LEVEL + 0.05, `west side ${at(ribbed, 27)}`);
  assert.ok(at(ribbed, 33) < LEVEL - 0.05, `east side ${at(ribbed, 33)}`);
});

test("with nothing known past the edge the slope there is read over what there is", () => {
  const f = (x) => 100 + 0.4 * x;
  const clamped = (i, j) => f(Math.min(Math.max(i, 0), 8) * 3);
  const out = groundData(clamped, 9, 3, { span: 2, fine: 1, broad: 8, pad: 0, base: 0 });
  for (const i of [0, 1, 7, 8]) assert.ok(Math.abs(out[(4 * 9 + i) * 4] - 0.4) < 1e-5, `node ${i}: ${out[(4 * 9 + i) * 4]}`);
});

test("slope is read the same metres either side whatever the grid", () => {
  assert.deepEqual(groundSteps(7.9, 3.95), { span: 2, fine: 1, broad: 8 });
  assert.deepEqual(groundSteps(3.95, 3.95), { span: 1, fine: 1, broad: 4 });
  assert.deepEqual(groundSteps(3.95, 0.99), { span: 4, fine: 2, broad: 16 });
});

test("a patch takes each tile's heights where it lies and leaves the rest empty", () => {
  const tile = (x0, z0, size, f) => {
    const n = 5;
    const H = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = f(x0 + (i * size) / 4, z0 + (j * size) / 4);
    return { H, n, rect: [x0, z0, x0 + size, z0 + size] };
  };
  const f = (x, z) => 2000 + 0.5 * x + 0.25 * z;
  const out = patch([tile(0, 0, 8, f), tile(8, 0, 4, f)], -2, -2, 16, 1, -1e5);
  assert.equal(out[0], -1e5);
  assert.ok(Math.abs(out[5 * 16 + 7] - f(5, 3)) < 1e-3);
  assert.ok(Math.abs(out[3 * 16 + 13] - f(11, 1)) < 1e-3);
  assert.equal(out[8 * 16 + 13], -1e5);
});

test("heights stretched from a coarse grid are told from real ground", () => {
  const size = 145;
  const coarse = (x, y) => 1500 + 40 * Math.sin(x / 9) + 30 * Math.cos(y / 7) + 0.8 * x;
  const stretchedGrid = new Float32Array(size * size);
  const real = new Float32Array(size * size);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.1;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      // every 7.5 samples, about a 30 m grid seen at 4 m
      const u = i / 7.5;
      const v = j / 7.5;
      const a = Math.floor(u);
      const b = Math.floor(v);
      const top = coarse(a, b) * (1 - (u - a)) + coarse(a + 1, b) * (u - a);
      const bottom = coarse(a, b + 1) * (1 - (u - a)) + coarse(a + 1, b + 1) * (u - a);
      stretchedGrid[j * size + i] = top * (1 - (v - b)) + bottom * (v - b);
      real[j * size + i] = coarse(u, v) + noise();
    }
  }
  assert.equal(stretched(stretchedGrid, size), true);
  assert.equal(stretched(real, size), false);
  assert.equal(stretched(new Float32Array(size * size).fill(1200), size), false);
});

test("half floats round to the nearest value they can hold", async () => {
  const { DataUtils } = await import("three");
  const values = [0, 1, -2, 0.5, 0.69, 1024.4, 1024.6, -1317.7, 3.2e-5, 0.3333, 2047.9, 70000];
  const packed = toHalf(Float32Array.from(values));
  assert.deepEqual([...packed.slice(0, 4)], [0, 0x3c00, 0xc000, 0x3800]);
  assert.equal(DataUtils.fromHalfFloat(packed[5]), 1024);
  assert.equal(DataUtils.fromHalfFloat(packed[6]), 1025);
  assert.equal(DataUtils.fromHalfFloat(packed[7]), -1318);
  assert.equal(DataUtils.fromHalfFloat(packed[10]), 2048);
  assert.equal(packed[11], 0x7c00);
  for (const k of [4, 8, 9]) {
    const back = DataUtils.fromHalfFloat(packed[k]);
    assert.ok(Math.abs(back - values[k]) <= Math.abs(values[k]) / 2048, `${values[k]} came back ${back}`);
  }
});
