import assert from "node:assert/strict";
import test from "node:test";
import { behindGround } from "../src/terrain.js";

// a flat 2 km sheet with one east-west ridge 500 m north of its middle; row 0 is the north edge
function sheet(ridge) {
  const n = 21;
  const heights = new Float32Array(n * n);
  for (let row = 4; row <= 6; row++) heights.fill(ridge, row * n, (row + 1) * n);
  return { dem: { width: n, height: n, heights }, width: 2000, depth: 2000 };
}
const look = (s, cam, at, exag = 1) => behindGround(s.dem, s.width, s.depth, exag, cam, at);

test("a ridge between a low camera and a point hides it", () => {
  assert.equal(look(sheet(500), { x: 0, y: 100, z: 900 }, { x: 0, y: 0, z: -900 }), true);
});

test("a point on the camera's side of the ridge stays in view", () => {
  assert.equal(look(sheet(500), { x: 0, y: 100, z: 900 }, { x: 0, y: 0, z: -200 }), false);
});

test("a camera high above the ridge sees over it", () => {
  assert.equal(look(sheet(500), { x: 0, y: 5000, z: 900 }, { x: 0, y: 0, z: -900 }), false);
});

test("a ridge counts at the height it is drawn, exaggerated", () => {
  const cam = { x: 0, y: 600, z: 900 };
  const at = { x: 0, y: 0, z: -900 };
  assert.equal(look(sheet(100), cam, at, 1), false);
  assert.equal(look(sheet(100), cam, at, 2), true);
});

test("a camera under the ground hides nothing", () => {
  assert.equal(look(sheet(500), { x: 0, y: 100, z: -500 }, { x: 0, y: 0, z: -900 }), false);
});
