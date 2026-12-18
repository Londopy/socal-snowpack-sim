import test from "node:test";
import assert from "node:assert/strict";
import { groundData, groundSteps, patch } from "../src/ground.js";
import { stretched } from "../src/sharp.js";

const everywhere = (f, step) => (i, j) => f(i * step, j * step);

test("an even slope has its rise per metre, flat ground's light less a little, and its height", () => {
  const f = (x, z) => 1500 + 0.5 * x - 0.25 * z;
  const out = groundData(everywhere(f, 2), 9, 2, { span: 2, fine: 1, pad: Infinity, base: 1400 });
  const o = (4 * 9 + 6) * 4;
  assert.ok(Math.abs(out[o] - 0.5) < 1e-5);
  assert.ok(Math.abs(out[o + 1] + 0.25) < 1e-5);
  assert.ok(Math.abs(out[o + 3] - (f(12, 8) - 1400)) < 1e-3);
  const flat = groundData(() => 900, 5, 2, { span: 1, fine: 1, pad: Infinity, base: 0 });
  assert.ok(Math.abs(flat[2] - 0.70711) < 1e-5);
});

test("a face toward the north-west sun is lighter than one away from it", () => {
  const toward = groundData(everywhere((x, z) => 0.6 * x + 0.6 * z, 1), 5, 1, { span: 1, fine: 1, pad: Infinity, base: 0 });
  const away = groundData(everywhere((x, z) => -0.6 * x - 0.6 * z, 1), 5, 1, { span: 1, fine: 1, pad: Infinity, base: 0 });
  assert.ok(toward[2] > 0.9 && away[2] < 0.3, `${toward[2]} ${away[2]}`);
});

test("with nothing known past the edge the slope there is read over what there is", () => {
  const f = (x) => 100 + 0.4 * x;
  const clamped = (i, j) => f(Math.min(Math.max(i, 0), 8) * 3);
  const out = groundData(clamped, 9, 3, { span: 2, fine: 1, pad: 0, base: 0 });
  for (const i of [0, 1, 7, 8]) assert.ok(Math.abs(out[(4 * 9 + i) * 4] - 0.4) < 1e-5, `node ${i}: ${out[(4 * 9 + i) * 4]}`);
});

test("slope is read the same metres either side whatever the grid", () => {
  assert.deepEqual(groundSteps(7.9, 3.95), { span: 2, fine: 1 });
  assert.deepEqual(groundSteps(3.95, 3.95), { span: 1, fine: 1 });
  assert.deepEqual(groundSteps(3.95, 0.99), { span: 4, fine: 2 });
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
