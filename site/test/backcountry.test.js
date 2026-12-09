import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const data = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), "utf8"));
const runs = data("backcountry.json").backcountry;
const [west, south, east, north] = data("site.json").region.bbox;
const R = 6378137;
const onMap = ([lat, lon]) => {
  const x = (R * lon * Math.PI) / 180;
  const y = R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return x > west && x < east && y > south && y < north;
};

test("there are backcountry runs to show", () => {
  assert.ok(runs.length > 0);
});

test("every run is a line on the map that goes somewhere", () => {
  for (const run of runs) {
    assert.ok(run.line.length >= 2, run.name);
    assert.ok(run.line.every(onMap), run.name);
    assert.ok(run.length_m >= 300, `${run.name} is only ${run.length_m} m long`);
  }
});

test("every run goes downhill, by the drop its figures give", () => {
  for (const run of runs) {
    assert.ok(run.top_ft > run.bottom_ft, run.name);
    assert.equal(run.drop_ft, run.top_ft - run.bottom_ft, run.name);
    assert.ok(run.steepest_deg >= 20 && run.steepest_deg <= 60, `${run.name} steepest ${run.steepest_deg}`);
  }
});

test("every run says what it is, how it was placed and where its name comes from", () => {
  for (const run of runs) {
    for (const key of ["name", "peak", "what", "placed"]) assert.ok(run[key]?.trim().length > 3, `${run.name} ${key}`);
    assert.ok(run.sources.length > 0, run.name);
    for (const s of run.sources) assert.equal(new URL(s.url).protocol, "https:", run.name);
  }
});
