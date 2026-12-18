import test from "node:test";
import assert from "node:assert/strict";
import { onContour } from "../src/contours.js";

test("a point is carried up or down the fall line onto the contour", () => {
  // rises half a metre for each metre east
  const at = (x) => 2000 + 0.5 * x;
  const p = onContour(at, 10, 40, 2030, 2, 200);
  assert.ok(Math.abs(p.x - 60) < 0.5, `x ${p.x}`);
  assert.equal(p.z, 40);
  assert.ok(Math.abs(p.gx - 0.5) < 1e-6 && p.gz === 0);
});

test("it follows ground that bends on the way", () => {
  const at = (x, z) => 2000 + 0.002 * x * x + 0.3 * z;
  const p = onContour(at, 100, 0, 2060, 2, 400);
  assert.ok(Math.abs(at(p.x, p.z) - 2060) < 0.25, `${at(p.x, p.z)}`);
});

test("flat ground has no place for a label, nor has a line too far off", () => {
  assert.equal(onContour((x) => 2000 + 0.05 * x, 0, 0, 2010, 2, 1000), null);
  assert.equal(onContour((x) => 2000 + 0.5 * x, 0, 0, 2100, 2, 50), null);
});
