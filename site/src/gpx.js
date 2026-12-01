import { metresBetween } from "./path.js";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`));
  return m ? Number(m[1]) : NaN;
}

function points(xml, tag) {
  const out = [];
  for (const [open] of xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>`, "g"))) {
    const lat = attr(open, "lat");
    const lon = attr(open, "lon");
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.push([lat, lon]);
  }
  return out;
}

function blocks(xml, tag) {
  return [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, "g"))].map((m) => m[1]);
}

// The lines in a GPX file as lists of [lat, lon]: each segment of its tracks, or its routes
// if it has no track. Read by pattern, which is enough for a format this regular and lets a
// file be read where there is no XML parser
export function readGpx(text) {
  const xml = text.replace(/<!--[\s\S]*?-->/g, "");
  let whole = blocks(xml, "trk");
  let lines = whole.flatMap((trk) => blocks(trk, "trkseg").map((seg) => points(seg, "trkpt")));
  if (!lines.some((l) => l.length > 1)) {
    whole = blocks(xml, "rte");
    lines = whole.map((rte) => points(rte, "rtept"));
  }
  const name = whole.join("").match(/<(?:\w+:)?name\b[^>]*>([\s\S]*?)<\/(?:\w+:)?name>/)?.[1] ?? "";
  return {
    name: name.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e]).trim(),
    lines: lines.filter((l) => l.length > 1),
  };
}

// A recorder logs a point a second, far more than the map can show. Keep points at least
// `spacing` metres apart, and widen that until no more than `most` are left in all, or until
// every line is down to its two ends
export function thinTrack(lines, spacing, most) {
  for (;;) {
    const out = lines.map((line) => {
      const kept = [line[0]];
      for (const p of line.slice(1, -1)) if (metresBetween(kept.at(-1), p) >= spacing) kept.push(p);
      kept.push(line.at(-1));
      return kept;
    });
    if (out.reduce((n, l) => n + l.length, 0) <= most || out.every((l) => l.length === 2)) return out;
    spacing *= 1.6;
  }
}
