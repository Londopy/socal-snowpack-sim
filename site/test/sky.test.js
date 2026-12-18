import test from "node:test";
import assert from "node:assert/strict";
import { skyFor, TONES } from "../src/sky.js";

const PAPER = "#eef0ea";
const up = (degrees) => Math.sin((degrees * Math.PI) / 180);

test("a high sun gives the day's sky over a paper horizon", () => {
  assert.deepEqual(skyFor(up(40), TONES.paper, PAPER), { sky: "#c9d6e3", horizon: PAPER, haze: PAPER });
});

test("the horizon is warm with the sun on it", () => {
  assert.deepEqual(skyFor(0, TONES.paper, PAPER), { sky: "#9fb0cc", horizon: "#f0b483", haze: "#e8c3a0" });
});

test("it is night from 6 degrees under the horizon", () => {
  assert.deepEqual(skyFor(up(-6), TONES.paper, PAPER), { sky: "#1b2135", horizon: "#34406a", haze: "#34406a" });
  assert.deepEqual(skyFor(up(-40), TONES.paper, PAPER), skyFor(up(-6), TONES.paper, PAPER));
});

test("between them the colours are blended", () => {
  const { horizon } = skyFor(up(5), TONES.paper, PAPER);
  assert.equal(horizon, "#efd2b7");
});
