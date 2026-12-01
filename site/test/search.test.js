import assert from "node:assert/strict";
import test from "node:test";
import { findPlaces } from "../src/search.js";

const rows = [
  { name: "Mt. Baldy (San Antonio)", kind: "peak" },
  { name: "San Gorgonio Mtn", kind: "peak" },
  { name: "San Jacinto Peak", kind: "peak" },
  { name: "Sugarloaf Peak", kind: "summit" },
  { name: "Sugarloaf Mtn", kind: "peak" },
  { name: "Ice House Canyon Trailhead", kind: "trailhead" },
  { name: "Icehouse Saddle", kind: "camp" },
  { name: "House of the Rising Ice", kind: "hut" },
  { name: "Cañon del Oro Camp", kind: "camp" },
  { name: "Manker Flats", kind: "camp" },
];
const names = (query, limit) => findPlaces(rows, query, limit).map((r) => r.name);

test("finds a name from the start of any of its words", () => {
  assert.deepEqual(names("bald"), ["Mt. Baldy (San Antonio)"]);
  assert.deepEqual(names("antonio"), ["Mt. Baldy (San Antonio)"]);
  assert.deepEqual(names("flats"), ["Manker Flats"]);
});

test("does not match the middle of a word", () => {
  assert.deepEqual(names("aldy"), []);
});

test("every word typed has to be in the name", () => {
  assert.deepEqual(names("ice house canyon"), ["Ice House Canyon Trailhead"]);
  assert.deepEqual(names("ice house saddle"), []);
});

test("mount, mt and mt. are the same word", () => {
  for (const q of ["mount baldy", "mt baldy", "Mt. Baldy", "MOUNT BALDY"]) assert.deepEqual(names(q), ["Mt. Baldy (San Antonio)"], q);
});

test("mountain and mtn are the same word, from their first letters on", () => {
  for (const q of ["sugarloaf mountain", "sugarloaf mtn", "sugarloaf mounta", "mou sugar"]) assert.deepEqual(names(q), ["Sugarloaf Mtn"], q);
  assert.deepEqual(names("mo baldy"), ["Mt. Baldy (San Antonio)"]);
});

test("accents and punctuation make no difference", () => {
  assert.deepEqual(names("canon del oro"), ["Cañon del Oro Camp"]);
  assert.deepEqual(names("cañon"), ["Cañon del Oro Camp"]);
  assert.deepEqual(names("baldy san antonio"), ["Mt. Baldy (San Antonio)"]);
});

test("a name that starts with what was typed comes before one that only contains it", () => {
  assert.deepEqual(names("ice"), ["Ice House Canyon Trailhead", "Icehouse Saddle", "House of the Rising Ice"]);
});

test("beginning with what was typed counts for more than the kind of place", () => {
  assert.deepEqual(names("house"), ["House of the Rising Ice", "Ice House Canyon Trailhead"]);
  assert.deepEqual(names("mt baldy"), ["Mt. Baldy (San Antonio)"]);
});

test("of two of a kind, the shorter name comes first", () => {
  const two = [
    { name: "Vincent Gap Trailhead North", kind: "trailhead" },
    { name: "Vincent Gap", kind: "trailhead" },
  ];
  assert.deepEqual(findPlaces(two, "vincent").map((r) => r.name), ["Vincent Gap", "Vincent Gap Trailhead North"]);
});

test("the model's own peaks come before other summits, and summits before places", () => {
  assert.deepEqual(names("sugarloaf"), ["Sugarloaf Mtn", "Sugarloaf Peak"]);
  assert.deepEqual(names("san"), ["San Gorgonio Mtn", "San Jacinto Peak", "Mt. Baldy (San Antonio)"]);
});

test("stops at the limit, and finds nothing for nothing", () => {
  assert.equal(names("s", 2).length, 2);
  assert.deepEqual(names(""), []);
  assert.deepEqual(names("  . "), []);
});
