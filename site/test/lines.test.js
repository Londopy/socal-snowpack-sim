import assert from "node:assert/strict";
import test from "node:test";
import { Lines, MAP_LINES } from "../src/lines.js";

// two trails 100 m apart running east from the origin, a road between them, and a trail with
// no name; steps are 2 m and y counts south
const set = {
  step: 2,
  origin: [1000, 5000],
  classes: ["road", "trail", "runway"],
  lines: [
    [1, 0, 0, 250, 0],
    [0, 0, 25, 250, 0],
    [2, 0, 30, 250, 0],
    [1, 0, 50, 250, 0],
    [1, 0, 200, 250, 0],
  ],
  names: ["Ridge Trail", "Creek Trail"],
  named: [0, 0, 3, 1],
};
const lines = new Lines([set], MAP_LINES);

test("names the trail a point is on", () => {
  assert.equal(lines.nameNear(1200, 5000, 10), "Ridge Trail");
  assert.equal(lines.nameNear(1200, 4900, 10), "Creek Trail");
});

test("names the nearer of two trails within reach", () => {
  assert.equal(lines.nameNear(1200, 4960, 80), "Ridge Trail");
  assert.equal(lines.nameNear(1200, 4940, 80), "Creek Trail");
});

test("has no name for a point out of reach of any named trail", () => {
  assert.equal(lines.nameNear(1200, 4950, 10), null);
  assert.equal(lines.nameNear(1200, 4600, 10), null);
});

test("measures to the trail's ends, not the endless line through them", () => {
  // 8 m past the end and 8 m to one side is 11 m from the trail, though 8 m from its line
  assert.equal(lines.nameNear(1000 + 508, 5008, 10), null);
  assert.equal(lines.nameNear(1000 + 505, 5000, 10), "Ridge Trail");
});

test("a trail with no name does not borrow a named one's", () => {
  // the nameless trail is 400 m south of the origin; 6 m off it, Creek Trail is 294 m away
  assert.equal(lines.nameNear(1200, 5000 - 394, 300), null);
  assert.equal(lines.nameNear(1200, 5000 - 394, 5), null);
});

test("a road between two trails does not hide their names", () => {
  // the road runs midway between them, nearer to a point beside it than either trail is
  assert.equal(lines.nameNear(1200, 4952, 60), "Ridge Trail");
  assert.equal(lines.nameNear(1200, 4948, 60), "Creek Trail");
});

test("a name follows its line past a class the map does not draw", () => {
  // the runway is skipped, so Creek Trail is the fourth line in the file but the third kept
  assert.equal(lines.lines.length, 4);
  assert.equal(lines.nameNear(1100, 4900, 5), "Creek Trail");
});
