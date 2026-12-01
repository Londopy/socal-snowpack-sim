import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const data = (name) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), "utf8"));
const { incidents } = data("incidents.json");
const [west, south, east, north] = data("site.json").region.bbox;
const R = 6378137;

test("there are recorded avalanches to show", () => {
  assert.ok(incidents.length > 0);
});

test("every one has a date, a title, an account and a note on where it was placed", () => {
  for (const it of incidents) {
    assert.match(it.date, /^\d{4}(-\d{2}-\d{2})?$/, it.title);
    if (it.date.length > 4) assert.equal(new Date(`${it.date}T00:00:00Z`).toISOString().slice(0, 10), it.date, it.title);
    for (const key of ["title", "what", "where"]) assert.ok(it[key]?.trim().length > 10, `${it.date} ${key}`);
  }
});

test("every one names at least one source by an https address", () => {
  for (const it of incidents) {
    assert.ok(it.sources.length > 0, it.title);
    for (const s of it.sources) {
      assert.ok(s.name.trim(), it.title);
      assert.equal(new URL(s.url).protocol, "https:", it.title);
    }
  }
});

test("every one is on the three-ranges map", () => {
  for (const it of incidents) {
    const x = (R * it.lon * Math.PI) / 180;
    const y = R * Math.log(Math.tan(Math.PI / 4 + (it.lat * Math.PI) / 360));
    assert.ok(x > west && x < east && y > south && y < north, it.title);
  }
});

test("they are in date order, which the card steps through", () => {
  const dates = incidents.map((it) => it.date);
  assert.deepEqual(dates, [...dates].sort());
});
