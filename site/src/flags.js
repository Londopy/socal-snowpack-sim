import { PROBLEMS } from "./winter.js";

// a day counts for a place when at least this share of its steep terrain is flagged
export const MIN_SHARE = 0.1;

// the day tests model.py counts with: a problem at or above its elevated line, ice still
// hard past the morning, a finished freeze-thaw cycle
export function flagList(meta) {
  const problems = Object.entries(PROBLEMS).map(([key, name]) => ({ key, name, over: key, min: meta.elevated, color: `var(--p-${key})` }));
  return [
    ...problems,
    { key: "ice", name: "Refrozen ice", over: "freeze", min: 0.5, color: "var(--ink)" },
    { key: "ft", name: "Freeze-thaw cycle", over: "freeze", min: 0.5, color: "var(--ink)" },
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
  for (const c of cells) if (winter.value(flag.key, d, c.b, c.a) >= flag.min) share += c.w;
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

// the next flagged day after `from`, wrapping round to the start of the winter
export function nextFlagged(winter, flag, cells, from) {
  for (let k = 1; k <= winter.days; k++) {
    const d = (from + k) % winter.days;
    if (flaggedShare(winter, flag, d, cells) >= MIN_SHARE) return d;
  }
  return null;
}
