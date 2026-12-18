const SHORT = 3;
const LONG = 4;
const PAD = -9999;

function blocks(size, heights, tile, strips) {
  if (strips > 0) {
    // rows per strip is rounded up, so strips: 4 on 5 rows gives 3 strips
    const rows = Math.ceil(size / strips);
    const out = [];
    for (let top = 0; top < size; top += rows) {
      out.push(heights.slice(top * size, Math.min(top + rows, size) * size));
    }
    return out;
  }
  const across = Math.ceil(size / tile);
  const out = [];
  for (let ty = 0; ty < across; ty++) {
    for (let tx = 0; tx < across; tx++) {
      const block = new Float32Array(tile * tile).fill(PAD);
      for (let r = 0; r < tile; r++) {
        for (let c = 0; c < tile; c++) {
          const row = ty * tile + r;
          const col = tx * tile + c;
          if (row < size && col < size) block[r * tile + c] = heights[row * size + col];
        }
      }
      out.push(block);
    }
  }
  return out;
}

// A minimal float32 TIFF, tiled unless strips > 0; tags overrides any tag value (a number or an array).
export function writeTiff({ size, heights, tile = 128, littleEndian = true, strips = 0, tags = {} }) {
  const data = blocks(size, heights, tile, strips);
  const entries = { 256: [SHORT, size], 257: [SHORT, size], 258: [SHORT, 32], 259: [SHORT, 1], 277: [SHORT, 1] };
  entries[339] = [SHORT, 3];
  if (strips > 0) entries[278] = [LONG, Math.ceil(size / strips)];
  else Object.assign(entries, { 322: [SHORT, tile], 323: [SHORT, tile] });
  const offsetTag = strips > 0 ? 273 : 324;
  const countTag = strips > 0 ? 279 : 325;
  entries[offsetTag] = [LONG, data.map(() => 0)];
  entries[countTag] = [LONG, data.map((d) => d.length * 4)];
  for (const [tag, value] of Object.entries(tags)) entries[tag] = [entries[tag]?.[0] ?? LONG, value];

  const ids = Object.keys(entries).map(Number).sort((a, b) => a - b);
  const values = ids.map((id) => [entries[id][1]].flat());
  const extra = values.map((v, i) => (v.length * (entries[ids[i]][0] === SHORT ? 2 : 4) > 4 ? v.length * 4 : 0));
  const ifdEnd = 8 + 2 + ids.length * 12 + 4;
  const dataStart = ifdEnd + extra.reduce((a, b) => a + b, 0);
  const total = dataStart + data.reduce((a, d) => a + d.length * 4, 0);

  if (!(offsetTag in tags)) {
    let at = dataStart;
    values[ids.indexOf(offsetTag)] = data.map((d) => {
      const here = at;
      at += d.length * 4;
      return here;
    });
  }

  const buf = new ArrayBuffer(total);
  const view = new DataView(buf);
  view.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  view.setUint16(2, 42, littleEndian);
  view.setUint32(4, 8, littleEndian);
  view.setUint16(8, ids.length, littleEndian);
  let spill = ifdEnd;
  ids.forEach((id, i) => {
    const entry = 10 + i * 12;
    const type = extra[i] ? LONG : entries[id][0];
    view.setUint16(entry, id, littleEndian);
    view.setUint16(entry + 2, type, littleEndian);
    view.setUint32(entry + 4, values[i].length, littleEndian);
    let at = entry + 8;
    if (extra[i]) {
      view.setUint32(at, spill, littleEndian);
      at = spill;
      spill += extra[i];
    }
    for (const v of values[i]) {
      if (type === SHORT) view.setUint16(at, v, littleEndian);
      else view.setUint32(at, v, littleEndian);
      at += type === SHORT ? 2 : 4;
    }
  });
  let at = dataStart;
  for (const block of data) {
    for (const h of block) {
      view.setFloat32(at, h, littleEndian);
      at += 4;
    }
  }
  return buf;
}
