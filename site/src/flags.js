import { PROBLEMS } from "./winter.js";
import { ftState } from "./roses.js";

// a day counts for a place when at least this share of its steep terrain is flagged
export const MIN_SHARE = 0.1;

// problems and freeze-thaw use the tests model.py counts days with. Ice uses the map's test,
// a surface that stays frozen all day, so a flagged day is one the map draws as ice
export function flagList(meta) {
  const problems = Object.entries(PROBLEMS).map(([key, name]) => ({
    key,
    name,
    plural: `${name.toLowerCase()} days`,
    over: key,
    color: `var(--p-${key})`,
    test: (w, d, b, a) => w.value(key, d, b, a) >= meta.elevated,
  }));
  return [
    ...problems,
    { key: "ice", name: "Ice all day", plural: "days of all-day ice", over: "freeze", color: "var(--ink)", test: (w, d, b, a) => ftState(w, d, b, a) === "ice" },
    { key: "ft", name: "Freeze-thaw cycle", plural: "freeze-thaw cycles", over: "freeze", color: "var(--ink)", test: (w, d, b, a) => w.value("ft", d, b, a) >= 0.5 },
  ];
}

// a peak's steep terrain as weighted model cells
export function peakCells(stats) {
  const cells = [];
  stats.steep_cells_pct.forEach((row, b) => row.forEach((pct, a) => pct > 0 && cells.push({ a, b, w: pct / 100 })));
  const sum = cells.reduce((s, c) => s + c.w, 0);
  return cells.map((c) => ({ ...c, w: c.w / sum }));
}

export function evenCells(bands, aspects) {
  const cells = [];
  for (let b = 0; b < bands; b++) for (let a = 0; a < aspects; a++) cells.push({ a, b, w: 1 / (bands * aspects) });
  return cells;
}

export function flaggedShare(winter, flag, d, cells) {
  let share = 0;
  for (const c of cells) if (flag.test(winter, d, c.b, c.a)) share += c.w;
  return share;
}

// share of the terrain flagged on each day of the winter, zero where it is under MIN_SHARE
export function flaggedDays(winter, flag, cells) {
  const out = new Float32Array(winter.days);
  for (let d = 0; d < winter.days; d++) {
    const s = flaggedShare(winter, flag, d, cells);
    if (s >= MIN_SHARE) out[d] = s;
  }
  return out;
}

// the next day after `from` that passes, wrapping round to the start of the winter
export function nextWhere(winter, from, test) {
  for (let k = 1; k <= winter.days; k++) {
    const d = (from + k) % winter.days;
    if (test(d)) return d;
  }
  return null;
}

export function nextFlagged(winter, flag, cells, from) {
  return nextWhere(winter, from, (d) => flaggedShare(winter, flag, d, cells) >= MIN_SHARE);
}
