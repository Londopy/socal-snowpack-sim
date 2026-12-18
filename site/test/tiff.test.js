import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { decodeHeights } from "../src/tiff.js";
import { writeTiff } from "./tiff-file.js";

async function fixture(name) {
  const file = await readFile(new URL(`fixtures/usgs/${name}`, import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}

const ramp = Float32Array.from({ length: 25 }, (_, i) => 1000 + i * 1.5);

test("the Baldy Bowl answer decodes to 64 x 64 heights", async () => {
  const { size, heights } = decodeHeights(await fixture("heights-64.tif"));
  assert.equal(size, 64);
  assert.equal(heights.length, 4096);
  [2777.28, 2775.96, 2774.45].forEach((h, i) => assert.ok(Math.abs(heights[i] - h) < 0.01, `${heights[i]} vs ${h}`));
  assert.ok(heights.every((h) => Number.isFinite(h) && h > 2000 && h < 3200));
});

test("an answer from outside coverage decodes to null", async () => {
  assert.equal(decodeHeights(await fixture("heights-empty.tif")), null);
});

for (const [name, opts] of [
  ["little-endian tiles", { tile: 4 }],
  ["big-endian tiles", { tile: 4, littleEndian: false }],
  ["little-endian strips", { strips: 2 }],
]) {
  test(`${name} round-trip with the padding cropped`, () => {
    const { size, heights } = decodeHeights(writeTiff({ size: 5, heights: ramp, ...opts }));
    assert.equal(size, 5);
    assert.deepEqual([...heights], [...ramp]);
  });
}

for (const [name, tags, message] of [
  ["compressed data", { 259: 5 }, /compression/],
  ["16-bit samples", { 258: 16 }, /bits per sample/],
  ["integer samples", { 339: 1 }, /sample format/],
  ["three samples per pixel", { 277: 3 }, /samples per pixel/],
  ["a non-square image", { 257: 4 }, /square/],
  ["a tile past the end", { 324: 100000 }, /past the end/],
]) {
  test(`it throws for ${name}`, () => {
    assert.throws(() => decodeHeights(writeTiff({ size: 5, heights: ramp, tile: 8, tags })), message);
  });
}

test("it throws for an HTML page", () => {
  const page = new TextEncoder().encode("<html><body>Service unavailable</body></html>").buffer;
  assert.throws(() => decodeHeights(page), /not a TIFF/);
});

// byte offset of a tag's directory entry in a little-endian file from writeTiff
function entry(buf, tag) {
  const view = new DataView(buf);
  for (let i = 0; i < view.getUint16(8, true); i++) if (view.getUint16(10 + i * 12, true) === tag) return 10 + i * 12;
  throw new Error(`no tag ${tag}`);
}

const hide = (buf, tag) => {
  new DataView(buf).setUint16(entry(buf, tag), 60000, true);
  return buf;
};

test("it throws for fewer offsets or byte counts than tiles", () => {
  for (const [tag, message] of [[324, /3 tile offsets/], [325, /3 byte counts/]]) {
    const buf = writeTiff({ size: 5, heights: ramp, tile: 4, tags: { [tag]: [100, 200, 300] } });
    assert.throws(() => decodeHeights(buf), message);
  }
});

test("it throws for a byte count shorter than its tile", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 4, tags: { 325: [4, 4, 4, 4] } });
  assert.throws(() => decodeHeights(buf), /tile 0 has 4 bytes, not 64/);
});

test("every tile empty decodes to null, whatever the offsets say", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 4, tags: { 325: [0, 0, 0, 0] } });
  assert.equal(decodeHeights(buf), null);
});

test("a missing format tag takes the TIFF default and throws", () => {
  for (const [tag, message] of [[339, /sample format/], [258, /bits per sample/]]) {
    assert.throws(() => decodeHeights(hide(writeTiff({ size: 5, heights: ramp, tile: 8 }), tag)), message);
  }
});

test("a missing compression or samples tag takes the TIFF default and decodes", () => {
  for (const tag of [259, 277]) {
    const { heights } = decodeHeights(hide(writeTiff({ size: 5, heights: ramp, tile: 8 }), tag));
    assert.deepEqual([...heights], [...ramp]);
  }
});

test("it throws for a missing tile offsets tag", () => {
  assert.throws(() => decodeHeights(hide(writeTiff({ size: 5, heights: ramp, tile: 8 }), 324)), /no tile offsets/);
});

test("it throws for a wanted tag stored as BYTE", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 8 });
  new DataView(buf).setUint16(entry(buf, 339) + 2, 1, true);
  assert.throws(() => decodeHeights(buf), /tag 339 has type 1/);
});

test("it throws for a magic number other than 42", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 8 });
  new DataView(buf).setUint16(2, 43, true);
  assert.throws(() => decodeHeights(buf), /classic/);
});

test("every cut-short copy of the real answer throws", async () => {
  const whole = await fixture("heights-64.tif");
  for (let n = 0; n < whole.byteLength; n += 97) assert.throws(() => decodeHeights(whole.slice(0, n)), Error);
  assert.throws(() => decodeHeights(whole.slice(0, whole.byteLength - 1)), /past the end/);
  assert.throws(() => decodeHeights(whole.slice(0, 100)), /past the end/);
});

test("a 300 px image in 128 px tiles round-trips with the edge tiles cropped", () => {
  const heights = Float32Array.from({ length: 300 * 300 }, (_, i) => i);
  const out = decodeHeights(writeTiff({ size: 300, heights }));
  assert.equal(out.size, 300);
  assert.ok(out.heights.every((h, i) => h === i));
});

test("strips that do not divide the image round-trip", () => {
  assert.deepEqual([...decodeHeights(writeTiff({ size: 5, heights: ramp, strips: 3 })).heights], [...ramp]);
});

test("a strip file with no rows per strip is one strip", () => {
  const buf = hide(writeTiff({ size: 5, heights: ramp, strips: 1 }), 278);
  assert.deepEqual([...decodeHeights(buf).heights], [...ramp]);
});

test("big-endian strips round-trip", () => {
  const out = decodeHeights(writeTiff({ size: 5, heights: ramp, strips: 2, littleEndian: false }));
  assert.deepEqual([...out.heights], [...ramp]);
});

test("a 512 px block of sixteen tiles round-trips, and is null with every byte count 0", () => {
  const heights = Float32Array.from({ length: 512 * 512 }, (_, i) => i % 4093);
  assert.ok(decodeHeights(writeTiff({ size: 512, heights })).heights.every((h, i) => h === i % 4093));
  assert.equal(decodeHeights(writeTiff({ size: 512, heights, tags: { 325: Array(16).fill(0) } })), null);
});

test("it throws for a format tag with no values", () => {
  for (const [tag, name] of [[258, "bits per sample"], [259, "compression"], [277, "samples per pixel"],
    [339, "sample format"]]) {
    assert.throws(() => decodeHeights(writeTiff({ size: 5, heights: ramp, tile: 8, tags: { [tag]: [] } })),
      new RegExp(name));
  }
});

test("it throws before reading a header that claims more heights than the file holds", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 8 });
  const view = new DataView(buf);
  for (const tag of [256, 257, 322, 323]) view.setUint16(entry(buf, tag) + 8, 8000, true);
  view.setUint32(entry(buf, 325) + 8, 8000 * 8000 * 4, true);
  assert.throws(() => decodeHeights(buf), new RegExp(`${buf.byteLength} bytes.*8000 x 8000`));
});

test("it throws for a tag that appears twice", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 8 });
  new DataView(buf).setUint16(entry(buf, 257), 256, true);
  assert.throws(() => decodeHeights(buf), /TIFF repeats tag 256/);
});

test("one empty tile or strip among full ones decodes to null", () => {
  const start = writeTiff({ size: 5, heights: ramp, tile: 4 }).byteLength - 4 * 64;
  const tiles = { 324: [start, 0, start + 128, start + 192], 325: [64, 0, 64, 64] };
  assert.equal(decodeHeights(writeTiff({ size: 5, heights: ramp, tile: 4, tags: tiles })), null);
  assert.equal(decodeHeights(writeTiff({ size: 5, heights: ramp, strips: 3, tags: { 279: [40, 0, 20] } })), null);
});

test("a header that claims more heights than the file holds is refused without allocating them", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 8 });
  const view = new DataView(buf);
  for (const tag of [256, 257, 322, 323]) view.setUint16(entry(buf, tag) + 8, 8000, true);
  view.setUint32(entry(buf, 325) + 8, 8000 * 8000 * 4, true);
  const real = globalThis.Float32Array;
  const asked = [];
  globalThis.Float32Array = new Proxy(real, {
    construct(target, args, newTarget) {
      asked.push(args[0]);
      if (args[0] > 2 ** 20) throw new Error("allocation refused");
      return Reflect.construct(target, args, newTarget);
    },
  });
  try {
    assert.throws(() => decodeHeights(buf), /too short/);
  } finally {
    globalThis.Float32Array = real;
  }
  assert.deepEqual(asked, []);
});

test("fewer byte counts than tiles throws even when every count is 0", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 4, tags: { 325: [0, 0, 0] } });
  assert.throws(() => decodeHeights(buf), /3 byte counts/);
});

test("fewer offsets than tiles throws even when every byte count is 0", () => {
  const buf = writeTiff({ size: 5, heights: ramp, tile: 4, tags: { 324: [0, 0, 0], 325: [0, 0, 0, 0] } });
  assert.throws(() => decodeHeights(buf), /3 tile offsets/);
});

test("an empty tile at the start or the end of the table also decodes to null", () => {
  const start = writeTiff({ size: 5, heights: ramp, tile: 4 }).byteLength - 4 * 64;
  for (const gap of [0, 3]) {
    const offsets = [0, 1, 2, 3].map((i) => (i === gap ? 0 : start + 64 * i));
    const counts = [0, 1, 2, 3].map((i) => (i === gap ? 0 : 64));
    const buf = writeTiff({ size: 5, heights: ramp, tile: 4, tags: { 324: offsets, 325: counts } });
    assert.equal(decodeHeights(buf), null);
  }
});
