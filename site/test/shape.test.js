import test from "node:test";
import assert from "node:assert/strict";
import { shape, stepsFor } from "../src/shape.js";

function grid(w, h, cell, height) {
  const H = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) H[j * w + i] = height(i * cell, j * cell);
  return { H, w, h, dx: cell, dz: cell };
}

const shapeOf = (g) => shape(g, stepsFor(g.dx), new Float32Array(g.w * g.h * 2));
const at = (g, out, i, j) => ({ relief: out[(j * g.w + i) * 2], enclosure: out[(j * g.w + i) * 2 + 1] });

test("flat ground is open and has no relief", () => {
  const g = grid(40, 40, 8, () => 1500);
  const s = at(g, shapeOf(g), 20, 20);
  assert.equal(s.relief, 0);
  assert.equal(s.enclosure, 0);
});

test("an even slope is as open as flat ground, however steep", () => {
  const g = grid(40, 40, 8, (x, z) => 1500 + 0.9 * x - 0.4 * z);
  const s = at(g, shapeOf(g), 20, 20);
  assert.ok(Math.abs(s.relief) < 1e-4, `relief ${s.relief}`);
  assert.ok(s.enclosure < 1e-4, `enclosure ${s.enclosure}`);
});

test("a gully floor is closed in and the rib beside it is not", () => {
  // gullies run north-south down a slope that falls to the south, 160 m from floor to floor
  const g = grid(80, 80, 8, (x, z) => 2000 + 0.5 * z + 30 * Math.cos((2 * Math.PI * x) / 160));
  const out = shapeOf(g);
  const floor = at(g, out, 30, 40);
  const rib = at(g, out, 40, 40);
  assert.ok(floor.enclosure > 0.15, `floor ${floor.enclosure}`);
  assert.ok(rib.enclosure < 0.01, `rib ${rib.enclosure}`);
});

test("relief lightens the side of a low rib that faces west and darkens the other", () => {
  // a rib 6 m high with its crest along column 20, sharper than the broad normal can follow
  const g = grid(40, 40, 8, (x) => 2000 + 6 * Math.exp(-(((x - 160) / 24) ** 2)));
  const out = shapeOf(g);
  assert.ok(at(g, out, 18, 20).relief > 0.02, `west ${at(g, out, 18, 20).relief}`);
  assert.ok(at(g, out, 22, 20).relief < -0.02, `east ${at(g, out, 22, 20).relief}`);
});

test("heights beyond the edge come from the caller", () => {
  const wall = grid(20, 20, 8, () => 1000);
  wall.beyond = () => 1200;
  const open = grid(20, 20, 8, () => 1000);
  assert.ok(at(wall, shapeOf(wall), 19, 10).enclosure > 0.2);
  assert.equal(at(open, shapeOf(open), 19, 10).enclosure, 0);
});

test("fine cells read their fine normal two cells either side", () => {
  assert.deepEqual(stepsFor(4), { k: 1, fine: 2, broad: 8 });
  assert.deepEqual(stepsFor(8), { k: 1, fine: 1, broad: 4 });
});

test("a few rows at a time gives the same as one pass", () => {
  const g = grid(30, 30, 8, (x, z) => 1500 + 40 * Math.sin(x / 31) * Math.cos(z / 23));
  const whole = shapeOf(g);
  const parts = new Float32Array(whole.length);
  for (let j = 0; j < g.h; j += 4) shape(g, stepsFor(g.dx), parts, j, Math.min(j + 4, g.h));
  assert.deepEqual(parts, whole);
});

test("a runnel a metre or two across closes in 1 m ground, and even 1 m ground stays open", () => {
  // 0.6 m deep and under 2 m across, running down a 30 degree slope: 4 m steps pass over it
  const runnel = grid(80, 80, 1, (x, z) => 2000 + 0.58 * z - 0.6 * Math.exp(-(((x - 40) / 0.6) ** 2)));
  const even = grid(80, 80, 1, (x, z) => 2000 + 0.58 * z + 0.05 * Math.sin(x * 2.1) * Math.sin(z * 1.7));
  assert.ok(at(runnel, shapeOf(runnel), 40, 40).enclosure > 0.2, `runnel ${at(runnel, shapeOf(runnel), 40, 40).enclosure}`);
  assert.ok(at(even, shapeOf(even), 40, 40).enclosure < 0.02, `even ${at(even, shapeOf(even), 40, 40).enclosure}`);
});
