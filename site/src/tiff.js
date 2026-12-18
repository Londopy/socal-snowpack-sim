const WANTED = new Set([256, 257, 258, 259, 273, 277, 278, 279, 322, 323, 324, 325, 339]);
const WIDTHS = { 3: 2, 4: 4 };

function readTags(view, le) {
  const ifd = view.getUint32(4, le);
  if (ifd + 2 > view.byteLength) throw new Error("TIFF directory is past the end of the file");
  const count = view.getUint16(ifd, le);
  if (ifd + 2 + count * 12 > view.byteLength) throw new Error("TIFF directory runs past the end of the file");
  const tags = new Map();
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    const tag = view.getUint16(entry, le);
    if (!WANTED.has(tag)) continue;
    if (tags.has(tag)) throw new Error(`TIFF repeats tag ${tag}`);
    const type = view.getUint16(entry + 2, le);
    const width = WIDTHS[type];
    if (!width) throw new Error(`TIFF tag ${tag} has type ${type}, not SHORT or LONG`);
    const n = view.getUint32(entry + 4, le);
    const at = n * width > 4 ? view.getUint32(entry + 8, le) : entry + 8;
    if (at + n * width > view.byteLength) throw new Error(`TIFF tag ${tag} runs past the end of the file`);
    const values = [];
    for (let j = 0; j < n; j++) {
      values.push(width === 2 ? view.getUint16(at + j * 2, le) : view.getUint32(at + j * 4, le));
    }
    tags.set(tag, values);
  }
  return tags;
}

function need(tags, tag, name) {
  const values = tags.get(tag);
  if (!values?.length) throw new Error(`TIFF has no ${name}`);
  return values;
}

function check(tags, tag, name, want, fallback) {
  const values = tags.get(tag) ?? [fallback];
  if (!values.length || values.some((v) => v !== want)) {
    throw new Error(`TIFF ${name} is ${values.join(",") || "empty"}, not ${want}`);
  }
}

// Blocks are tiles or strips: width x rows of floats, placed at (left, top) and cropped to the image.
function layout(tags, size) {
  if (tags.has(322)) {
    const w = need(tags, 322, "tile width")[0];
    const h = need(tags, 323, "tile length")[0];
    const across = Math.ceil(size / w);
    const total = across * Math.ceil(size / h);
    return { total, offsets: need(tags, 324, "tile offsets"), counts: need(tags, 325, "tile byte counts"),
      block: (i) => ({ left: (i % across) * w, top: Math.floor(i / across) * h, w, rows: h }), kind: "tile" };
  }
  const rows = tags.get(278)?.[0] ?? size;
  return { total: Math.ceil(size / rows), offsets: need(tags, 273, "strip offsets"),
    counts: need(tags, 279, "strip byte counts"),
    block: (i) => ({ left: 0, top: i * rows, w: size, rows: Math.min(rows, size - i * rows) }), kind: "strip" };
}

// The square float32 heights of an uncompressed TIFF as { size, heights }, row by row, or null when any tile or strip
// is empty: USGS sends those outside or at the edge of its coverage. Throws for anything else it cannot read.
export function decodeHeights(buffer) {
  const view = new DataView(buffer);
  const order = buffer.byteLength >= 8 ? view.getUint16(0) : 0;
  if (order !== 0x4949 && order !== 0x4d4d) throw new Error("not a TIFF file");
  const le = order === 0x4949;
  if (view.getUint16(2, le) !== 42) throw new Error("not a classic TIFF file");
  const tags = readTags(view, le);

  const size = need(tags, 256, "image width")[0];
  const length = need(tags, 257, "image length")[0];
  if (size !== length) throw new Error(`TIFF image is ${size} x ${length}, not square`);
  check(tags, 259, "compression", 1, 1);
  check(tags, 277, "samples per pixel", 1, 1);
  check(tags, 258, "bits per sample", 32, 1);
  check(tags, 339, "sample format", 3, 1);

  const { total, offsets, counts, block, kind } = layout(tags, size);
  if (offsets.length !== total || counts.length !== total) {
    throw new Error(`TIFF has ${offsets.length} ${kind} offsets and ${counts.length} byte counts, not ${total}`);
  }
  if (counts.some((c) => c === 0)) return null;
  if (size * size * 4 > buffer.byteLength) {
    throw new Error(`TIFF is ${buffer.byteLength} bytes, too short for ${size} x ${size} heights`);
  }

  const heights = new Float32Array(size * size);
  for (let i = 0; i < total; i++) {
    const { left, top, w, rows } = block(i);
    const bytes = w * rows * 4;
    if (counts[i] < bytes) throw new Error(`TIFF ${kind} ${i} has ${counts[i]} bytes, not ${bytes}`);
    if (offsets[i] + bytes > buffer.byteLength) throw new Error(`TIFF ${kind} ${i} runs past the end of the file`);
    const cols = Math.min(w, size - left);
    for (let r = 0; r < rows && top + r < size; r++) {
      const src = offsets[i] + r * w * 4;
      const dst = (top + r) * size + left;
      for (let c = 0; c < cols; c++) heights[dst + c] = view.getFloat32(src + c * 4, le);
    }
  }
  return { size, heights };
}
