import assert from "node:assert/strict";
import test from "node:test";
import { keepRuns, readGpx, thinTrack } from "../src/gpx.js";

const gpx = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`;

test("reads a track's points in order, one line for each segment", () => {
  const { lines } = readGpx(gpx(`
    <trk><name>Morning lap</name>
      <trkseg>
        <trkpt lat="34.2890" lon="-117.6460"><ele>3068</ele><time>2026-01-03T16:00:00Z</time></trkpt>
        <trkpt lat="34.2880" lon="-117.6450"><ele>3010</ele></trkpt>
      </trkseg>
      <trkseg>
        <trkpt lat="34.2700" lon="-117.6300"/>
        <trkpt lat="34.2690" lon="-117.6290"/>
        <trkpt lat="34.2680" lon="-117.6280"/>
      </trkseg>
    </trk>`));
  assert.deepEqual(lines, [
    [[34.289, -117.646], [34.288, -117.645]],
    [[34.27, -117.63], [34.269, -117.629], [34.268, -117.628]],
  ]);
});

test("takes the track's name, with its entities read", () => {
  const { name } = readGpx(gpx(`<metadata><name>Export</name></metadata><trk><name>Baldy &amp; Harwood &lt;lap 2&gt;</name><trkseg><trkpt lat="34.1" lon="-117.1"/><trkpt lat="34.2" lon="-117.2"/></trkseg></trk>`));
  assert.equal(name, "Baldy & Harwood <lap 2>");
});

test("reads attributes in either order, in either kind of quote, and with a namespace prefix", () => {
  const { lines } = readGpx(gpx(`<gpx:trk><gpx:trkseg>
    <gpx:trkpt lon='-117.5' lat='34.5'></gpx:trkpt>
    <gpx:trkpt  lon = "-117.6"  lat = "34.6" />
  </gpx:trkseg></gpx:trk>`));
  assert.deepEqual(lines, [[[34.5, -117.5], [34.6, -117.6]]]);
});

test("falls back on a route when the file has no track", () => {
  const { lines, name } = readGpx(gpx(`<rte><name>Plan</name><rtept lat="34.1" lon="-117.1"/><rtept lat="34.2" lon="-117.2"/></rte>`));
  assert.deepEqual(lines, [[[34.1, -117.1], [34.2, -117.2]]]);
  assert.equal(name, "Plan");
});

test("a waypoint on its own is not a line", () => {
  assert.deepEqual(readGpx(gpx(`<wpt lat="34.1" lon="-117.1"><name>Car</name></wpt>`)).lines, []);
});

test("leaves out points that are not on the globe and segments left with fewer than two", () => {
  const { lines } = readGpx(gpx(`<trk>
    <trkseg><trkpt lat="34.1" lon="-117.1"/><trkpt lat="abc" lon="-117.2"/><trkpt lat="94.1" lon="-117.2"/><trkpt lat="34.3" lon="-117.3"/></trkseg>
    <trkseg><trkpt lat="34.4" lon="-117.4"/></trkseg>
  </trk>`));
  assert.deepEqual(lines, [[[34.1, -117.1], [34.3, -117.3]]]);
});

test("leaves out a point with an empty attribute, and the 0, 0 a receiver logs before its first fix", () => {
  const { lines } = readGpx(gpx(`<trk><trkseg>
    <trkpt lat="0" lon="0"/><trkpt lat="" lon="-117.1"/><trkpt lat="0.0" lon="0.0"/>
    <trkpt lat="34.1" lon="-117.1"/><trkpt lat="34.2" lon="-117.2"/>
  </trkseg></trk>`));
  assert.deepEqual(lines, [[[34.1, -117.1], [34.2, -117.2]]]);
});

test("a numbered entity in the name is read too", () => {
  assert.equal(readGpx(gpx(`<trk><name>Devil&#39;s Backbone</name><trkseg><trkpt lat="34.1" lon="-117.1"/><trkpt lat="34.2" lon="-117.2"/></trkseg></trk>`)).name, "Devil's Backbone");
});

test("keepRuns splits a line where it leaves, and drops what is left of fewer than two points", () => {
  const north = ([lat]) => lat >= 34;
  const line = [[34.1, 0], [34.2, 0], [33.9, 0], [34.3, 0], [33.8, 0], [34.4, 0], [34.5, 0], [34.6, 0]];
  assert.deepEqual(keepRuns([line, [[33, 0], [33.1, 0]]], north), [
    [[34.1, 0], [34.2, 0]],
    [[34.4, 0], [34.5, 0], [34.6, 0]],
  ]);
});

test("a point inside a comment is not read", () => {
  const { lines } = readGpx(gpx(`<trk><trkseg><trkpt lat="34.1" lon="-117.1"/><!-- <trkpt lat="1" lon="1"/> --><trkpt lat="34.2" lon="-117.2"/></trkseg></trk>`));
  assert.deepEqual(lines, [[[34.1, -117.1], [34.2, -117.2]]]);
});

test("a file that is not GPX has no lines", () => {
  assert.deepEqual(readGpx("PK\u0003\u0004 not xml at all").lines, []);
  assert.deepEqual(readGpx("").lines, []);
});

test("thinning drops points closer than the spacing to the last one kept, and keeps both ends", () => {
  // points about 1.1 m apart going north
  const line = Array.from({ length: 101 }, (_, i) => [34 + i * 0.00001, -117]);
  const [thin] = thinTrack([line], 5, 10000);
  assert.deepEqual(thin[0], line[0]);
  assert.deepEqual(thin.at(-1), line.at(-1));
  assert.ok(thin.length >= 20 && thin.length <= 24, `${thin.length} points kept`);
});

test("thinning widens the spacing until the track fits the limit", () => {
  const line = Array.from({ length: 5001 }, (_, i) => [34 + i * 0.0001, -117]);
  const [thin] = thinTrack([line], 5, 500);
  assert.ok(thin.length <= 500, `${thin.length} points kept`);
  assert.ok(thin.length > 200, `${thin.length} points kept`);
  assert.deepEqual(thin.at(-1), line.at(-1));
});

test("thinning stops at each line's two ends when even those are over the limit", () => {
  const lines = Array.from({ length: 30 }, (_, i) => [[34 + i * 0.01, -117], [34 + i * 0.01, -117.001], [34 + i * 0.01, -117.002]]);
  const thin = thinTrack(lines, 5, 40);
  assert.equal(thin.length, 30);
  assert.ok(thin.every((l) => l.length === 2));
});
