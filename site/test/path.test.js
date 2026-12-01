import assert from "node:assert/strict";
import test from "node:test";
import { along, metresBetween, slopeColour, summary, trace } from "../src/path.js";

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test("a degree of latitude is about 111.2 km", () => {
  near(metresBetween([34, -117], [35, -117]), 111195, 20);
});

test("a degree of longitude shrinks with the cosine of the latitude", () => {
  near(metresBetween([34, -117], [34, -118]), 111195 * Math.cos((34 * Math.PI) / 180), 30);
});

test("along keeps every corner and fills in between no further apart than the step", () => {
  const corners = [[34, -117], [34.01, -117], [34.01, -117.02]];
  const pts = along(corners, 100);
  assert.deepEqual(pts.filter((p) => p.corner).map((p) => [p.lat, p.lon]), corners);
  for (let i = 1; i < pts.length; i++) {
    const gap = pts[i].d - pts[i - 1].d;
    assert.ok(gap > 0 && gap <= 100.001, `gap ${gap}`);
  }
  near(pts.at(-1).d, metresBetween(corners[0], corners[1]) + metresBetween(corners[1], corners[2]), 0.01);
});

test("along has nothing to add between corners closer than the step", () => {
  assert.equal(along([[34, -117], [34.0001, -117]], 100).length, 2);
});

// a ramp rising 1 m for every metre north, known only north of 34 degrees
const ramp = (lat, lon) => (lat < 34 ? null : { x: 0, z: 0, h: (lat - 34) * 111195, slope: 45 });

test("trace reads the ground under each point of the line", () => {
  const { samples, off, length } = trace([[[34, -117], [34.01, -117]]], ramp);
  assert.equal(off, false);
  near(length, 1112, 1);
  near(samples.at(-1).h, 1112, 1);
  assert.equal(samples[0].start, true);
  assert.ok(samples.slice(1).every((s) => !s.start));
});

test("trace leaves out the part of a line that is off the ground it can read, and says so", () => {
  const { samples, off, length } = trace([[[33.99, -117], [34.01, -117]]], ramp);
  assert.equal(off, true);
  near(length, 2224, 2);
  assert.ok(samples.every((s) => s.lat >= 34));
  assert.equal(samples[0].start, true);
  near(samples[0].d, 1112, 15);
});

test("trace starts afresh at each separate line and keeps the distance running", () => {
  const { samples } = trace([[[34, -117], [34.01, -117]], [[34.02, -117], [34.03, -117]]], ramp);
  const starts = samples.filter((s) => s.start);
  assert.equal(starts.length, 2);
  near(starts[1].d, 1112, 1);
  near(samples.at(-1).d, 2224, 2);
});

test("summary adds up distance, climb and drop, and finds the extremes", () => {
  const s = summary([
    { d: 0, h: 100, slope: 10, start: true },
    { d: 50, h: 130, slope: 31 },
    { d: 100, h: 120, slope: 20 },
    { d: 150, h: 160, slope: 12 },
  ]);
  assert.deepEqual(s, { distance: 150, climb: 70, drop: 10, high: 160, low: 100, steepest: 31 });
});

test("summary does not count the jump between two separate lines", () => {
  const s = summary([
    { d: 0, h: 100, slope: 5, start: true },
    { d: 50, h: 110, slope: 5 },
    { d: 50, h: 900, slope: 5, start: true },
    { d: 80, h: 890, slope: 5 },
  ]);
  assert.equal(s.distance, 80);
  assert.equal(s.climb, 10);
  assert.equal(s.drop, 10);
});

test("slope colours follow the map's slope angle classes", () => {
  assert.equal(slopeColour(24.9), null);
  assert.equal(slopeColour(25), "#f6e58d");
  assert.equal(slopeColour(30), "#f0932b");
  assert.equal(slopeColour(35), "#d63031");
  assert.equal(slopeColour(44.9), "#d63031");
  assert.equal(slopeColour(45), "#6c1d6f");
});
