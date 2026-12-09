import assert from "node:assert/strict";
import test from "node:test";
import { Winter } from "../src/winter.js";

const meta = { days: 1, bands: [0, 1, 2, 3, 4], aspects: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"], index_scale: 100 };

// one day of storm values: band b, aspect a holds 10 * b + a, stored scaled the way the model's files are
function winter() {
  const storm = [];
  for (let b = 0; b < 5; b++) for (let a = 0; a < 8; a++) storm.push((10 * b + a) * 100);
  return new Winter({ key: "t", label: "t", weather: {}, grid: { storm } }, meta);
}

test("a slope at a band's middle and facing an aspect gets that cell's value", () => {
  // band 2 runs from 2,600 to 2,900 m, east is aspect 2
  assert.equal(winter().at("storm", 0, 90, 2750), 22);
});

test("between two aspects and two bands the value is blended from all four cells", () => {
  // halfway from east to south-east and from band 2's middle to band 3's
  assert.equal(winter().at("storm", 0, 112.5, 2900), 27.5);
});

test("blending follows the slope's place between cells, not only halfway", () => {
  // a quarter of the way from east to south-east, three quarters from band 1's middle to band 2's
  assert.equal(winter().at("storm", 0, 101.25, 2675), 19.75);
});

test("a slope facing just west of north blends north-west with north", () => {
  assert.equal(winter().at("storm", 0, 337.5, 2150), 3.5);
});

test("heights below the lowest band and above the highest take the end bands", () => {
  assert.equal(winter().at("storm", 0, 0, 1500), 0);
  assert.equal(winter().at("storm", 0, 0, 4200), 40);
});
