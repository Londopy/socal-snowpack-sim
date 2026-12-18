import test from "node:test";
import assert from "node:assert/strict";
import { Sharp, blockBox } from "../src/sharp.js";
import { writeTiff } from "./tiff-file.js";

const N = 129;
const X = 11352;
const Y = 26117;
const live = () => new AbortController().signal;

function answer(height) {
  const { size } = blockBox(X, Y, 4);
  return writeTiff({ size, heights: new Float32Array(size * size).fill(height) });
}

// stands in for the browser's cache storage and network for one test
function world(t, { open, reply }) {
  const kept = new Map();
  const fetched = [];
  const cache = {
    match: async (url) => (kept.has(url) ? new Response(kept.get(url)) : undefined),
    put: async (url, res) => void kept.set(url, await res.arrayBuffer()),
    keys: async () => [...kept.keys()],
    delete: async (url) => kept.delete(url),
  };
  globalThis.caches = { open: open || (async () => cache) };
  t.mock.method(globalThis, "fetch", async (url) => {
    fetched.push(url);
    return new Response(reply());
  });
  t.after(() => delete globalThis.caches);
  return { kept, fetched };
}

test("a block fetched once comes from the device the next time", async (t) => {
  const { kept, fetched } = world(t, { reply: () => answer(2100) });
  assert.ok(await new Sharp().heights(16, X, Y, N, live()));
  await new Promise((go) => setTimeout(go));
  assert.equal(kept.size, 1);
  const again = await new Sharp().heights(16, X, Y, N, live());
  assert.equal(again.H[0], 2100);
  assert.equal(fetched.length, 1);
});

test("an answer that is not ground is not kept", async (t) => {
  const { kept } = world(t, { reply: () => answer(-9999) });
  assert.equal(await new Sharp().heights(16, X, Y, N, live()), null);
  await new Promise((go) => setTimeout(go));
  assert.equal(kept.size, 0);
});

test("only the latest forty blocks are kept", async (t) => {
  const { kept } = world(t, { reply: () => answer(900) });
  const sharp = new Sharp();
  for (let k = 0; k < 43; k++) await sharp.heights(16, X + k, Y, N, live());
  await new Promise((go) => setTimeout(go, 20));
  assert.equal(kept.size, 40);
  assert.ok(![...kept.keys()].some((url) => url.includes(encodeURIComponent(blockBox(X, Y, 4).bbox.join(",")))));
});

test("storage that will not open only means the block is fetched", async (t) => {
  const { fetched } = world(t, {
    open: async () => {
      throw new Error("no storage here");
    },
    reply: () => answer(1500),
  });
  const got = await new Sharp().heights(16, X, Y, N, live());
  assert.equal(got.H[5], 1500);
  assert.equal(fetched.length, 1);
});
