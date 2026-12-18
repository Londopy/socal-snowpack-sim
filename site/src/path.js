// Lines laid over the map: what one adds up to, its elevation profile, and the layer that
// draws it. A line is a list of [lat, lon] corners.
const EARTH_M = 6371008.8;
const FT = 3.28084;
const SVG = "http://www.w3.org/2000/svg";
const rad = (deg) => (deg * Math.PI) / 180;

// the map's own slope angle classes, steepest first
const SLOPES = [
  [45, "#6c1d6f"],
  [35, "#d63031"],
  [30, "#f0932b"],
  [25, "#f6e58d"],
];

export function slopeColour(deg) {
  return SLOPES.find(([from]) => deg >= from)?.[1] ?? null;
}

// metres along the great circle between two [lat, lon] points
export function metresBetween([lat1, lon1], [lat2, lon2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(a));
}

// Points along a line: every corner, and points between them no further apart than `step`
// metres. Each has its distance from the start in metres as d
export function along(corners, step) {
  const out = [];
  let d = 0;
  corners.forEach((c, i) => {
    if (i) {
      const from = corners[i - 1];
      const len = metresBetween(from, c);
      const n = Math.ceil(len / step);
      for (let k = 1; k < n; k++) {
        out.push({ lat: from[0] + ((c[0] - from[0]) * k) / n, lon: from[1] + ((c[1] - from[1]) * k) / n, d: d + (len * k) / n });
      }
      d += len;
    }
    out.push({ lat: c[0], lon: c[1], d, corner: true });
  });
  return out;
}

// Lay lines on the ground. `ground(lat, lon)` gives a point's place on the sheet, its height
// and its slope, or null off the sheet. Points off the sheet are left out and `off` says so;
// `start` marks the first point of each unbroken stretch. `length` is all of it, on or off
export function trace(lines, ground) {
  const total = lines.reduce((sum, corners) => sum + corners.slice(1).reduce((s, c, i) => s + metresBetween(corners[i], c), 0), 0);
  const step = Math.max(5, total / 400);
  const samples = [];
  let off = false;
  let length = 0;
  for (const corners of lines) {
    const from = length;
    let start = true;
    for (const s of along(corners, step)) {
      length = from + s.d;
      const g = ground(s.lat, s.lon);
      if (!g) {
        off = true;
        start = true;
        continue;
      }
      samples.push({ ...s, ...g, d: length, start });
      start = false;
    }
  }
  return { samples, off, length };
}

// distance, climb and drop in metres over the stretches traced, the highest and lowest
// ground, and the steepest ground under the line in degrees
export function summary(samples) {
  const s = { distance: 0, climb: 0, drop: 0, high: -Infinity, low: Infinity, steepest: 0 };
  samples.forEach((p, i) => {
    s.high = Math.max(s.high, p.h);
    s.low = Math.min(s.low, p.h);
    s.steepest = Math.max(s.steepest, p.slope);
    if (p.start) return;
    const rise = p.h - samples[i - 1].h;
    s.distance += p.d - samples[i - 1].d;
    if (rise > 0) s.climb += rise;
    else s.drop -= rise;
  });
  return s;
}

function distanceLabel(m) {
  const miles = m / 1609.344;
  return m < 1000 ? `${Math.round(m)} m (${Math.round(m * FT).toLocaleString()} ft)` : `${(m / 1000).toFixed(2)} km (${miles.toFixed(2)} mi)`;
}

export function heightLabel(m) {
  return `${Math.round(m * FT).toLocaleString()} ft (${Math.round(m).toLocaleString()} m)`;
}

// the rows of a line's summary, for the list in its card
export function statRows(s) {
  const row = (name, value) => `<dt>${name}</dt><dd>${value}</dd>`;
  return row("Distance", distanceLabel(s.distance)) + row("Climb", heightLabel(s.climb)) + row("Drop", heightLabel(s.drop)) + row("Steepest ground", `${Math.round(s.steepest)}°`);
}

const el = (name, attrs = {}) => {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

// every nth sample, so that a long line does not cost a long path. The starts of stretches are
// always kept, and so are corners where they are few enough to be marked on the map
function thin(samples, most, corners = false) {
  const n = Math.ceil(samples.length / most);
  return n < 2 ? samples : samples.filter((s, i) => i % n === 0 || s.start || (corners && s.corner) || i === samples.length - 1);
}

// The lines drawn over the map, in an svg that covers the frame. Each is redrawn from its
// samples whenever the view moves
export class PathLayer {
  constructor(svg) {
    this.svg = svg;
    this.paths = new Map();
    this.mark = el("circle", { class: "dot", r: 5, visibility: "hidden" });
    // badges sit over every line, so that one line cannot run across another's number
    this.badges = el("g");
    svg.append(this.badges, this.mark);
    this.view = "";
  }

  // show `samples` as the line called `name`, or take it away with null. `look` can give the
  // line a colour, a dash pattern, a badge to carry halfway along with a title to show when it is pointed at (`dark` for dark figures on a pale colour), and `hide` to leave out
  // the stretches that `behind` says are out of sight
  set(name, samples, corners = false, look = {}) {
    let p = this.paths.get(name);
    if (!samples?.length) {
      p?.g.remove();
      p?.badge?.remove();
      this.paths.delete(name);
      return;
    }
    if (!p) {
      p = { g: el("g", { class: name }), casing: el("path", { class: "case" }), line: el("path", { class: "line" }), dots: el("g") };
      p.g.append(p.casing, p.line, p.dots);
      if (look.colour) p.line.style.stroke = look.colour;
      if (look.dash) p.casing.style.strokeDasharray = p.line.style.strokeDasharray = look.dash;
      if (look.badge) {
        p.badge = el("g", { class: look.dark ? "badge dark" : "badge" });
        const disc = el("circle", { r: 9.5 });
        disc.style.fill = look.colour;
        const text = el("text", { dy: "0.36em" });
        text.textContent = look.badge;
        const title = el("title");
        title.textContent = look.title;
        p.badge.append(title, disc, text);
        this.badges.append(p.badge);
      }
      p.hide = look.hide;
      this.svg.insertBefore(p.g, this.badges);
      this.paths.set(name, p);
    }
    p.samples = thin(samples, 1500, corners);
    p.corners = corners;
    this.view = "";
  }

  // a spot along a line, picked out from its profile; null takes it away. Only the mark is
  // moved, since this runs for every move of the pointer along the profile
  dot(sample) {
    this.at = sample;
    const at = sample && this.scene?.project(sample.x, sample.h, sample.z);
    this.mark.setAttribute("visibility", at?.front ? "visible" : "hidden");
    if (at?.front) {
      this.mark.setAttribute("cx", at.x.toFixed(1));
      this.mark.setAttribute("cy", at.y.toFixed(1));
    }
  }

  update(scene) {
    this.scene = scene;
    const cam = scene.camera;
    // the aspect too: after a resize it changes a frame later than the canvas does
    const view = `${cam.position.toArray()} ${cam.quaternion.toArray()} ${cam.aspect} ${scene.uniforms.uExag.value} ${scene.canvas.clientWidth}x${scene.canvas.clientHeight}`;
    if (view === this.view) return;
    this.view = view;
    // where badges already sit, so that two lines that run together do not stack theirs
    const badges = [];
    const w = scene.canvas.clientWidth;
    const h = scene.canvas.clientHeight;
    for (const p of this.paths.values()) {
      let d = "";
      let pen = false;
      p.dots.textContent = "";
      const seen = [];
      let hidden = false;
      p.samples.forEach((s, i) => {
        const at = scene.project(s.x, s.h, s.z);
        // every fourth sample is tested against the ground and its neighbours follow it
        if (p.hide && at.front && (i % 4 === 0 || s.start)) hidden = this.behind?.(s);
        if (!at.front || (p.hide && hidden)) {
          pen = false;
          return;
        }
        d += `${pen && !s.start ? "L" : "M"}${at.x.toFixed(1)} ${at.y.toFixed(1)}`;
        pen = true;
        if (p.badge && at.x > 0 && at.x < w && at.y > 0 && at.y < h) seen.push(at);
        if (p.corners && s.corner) p.dots.append(el("circle", { cx: at.x.toFixed(1), cy: at.y.toFixed(1), r: 4.5 }));
      });
      p.casing.setAttribute("d", d);
      p.line.setAttribute("d", d);
      if (p.badge) {
        // the badge rides on the middle of what shows of the line, or as near it as leaves
        // the other badges clear
        const mid = (seen.length - 1) / 2;
        const order = seen.map((at, i) => ({ at, off: Math.abs(i - mid) })).sort((a, b) => a.off - b.off).map((s) => s.at);
        const clear = (at) => badges.every((b) => Math.hypot(b.x - at.x, b.y - at.y) > 24);
        // zoomed far out, a line shorter than its badge goes without one
        const xs = seen.map((at) => at.x);
        const ys = seen.map((at) => at.y);
        const long = seen.length && Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 30;
        const badge = long && (order.find(clear) || order[0]);
        p.badge.setAttribute("visibility", badge ? "visible" : "hidden");
        if (badge) {
          badges.push(badge);
          p.badge.setAttribute("transform", `translate(${badge.x.toFixed(1)} ${badge.y.toFixed(1)})`);
        }
      }
    }
    this.dot(this.at);
  }
}

const W = 280;
const H = 92;
const BASE = 80;
const TOP = 6;

// The elevation profile of a traced line, drawn into `box` with a readout under it. The strip
// under the profile is coloured where the ground is 25 degrees or steeper, like the Slope
// angle layer. Pointing at the profile calls `onPoint` with the sample there, or with null
export function drawProfile(box, samples, onPoint) {
  box.textContent = "";
  if (samples.length < 2) return;
  const { high, low } = summary(samples);
  const d0 = samples[0].d;
  const span = samples.at(-1).d - d0 || 1;
  const px = (s) => ((s.d - d0) / span) * W;
  const py = (s) => BASE - ((s.h - low) / (high - low || 1)) * (BASE - TOP);
  const pts = thin(samples, 500);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Elevation along the line, from ${heightLabel(low)} at its lowest to ${heightLabel(high)} at its highest` });
  let area = "";
  let top = "";
  pts.forEach((s, i) => {
    const xy = `${px(s).toFixed(1)} ${py(s).toFixed(1)}`;
    if (s.start) {
      area += `M${px(s).toFixed(1)} ${BASE}L${xy}`;
      top += `M${xy}`;
    } else {
      area += `L${xy}`;
      top += `L${xy}`;
    }
    if (i === pts.length - 1 || pts[i + 1].start) area += `L${px(s).toFixed(1)} ${BASE}Z`;
  });
  svg.append(el("path", { class: "ground", d: area }), el("path", { class: "top", d: top }), el("line", { class: "base", x1: 0, x2: W, y1: BASE, y2: BASE }));
  // one bar for each run of samples in the same slope class
  let run = null;
  const flush = (to) => {
    if (run?.fill) svg.append(el("rect", { x: run.x.toFixed(1), y: BASE + 3, width: Math.max(to - run.x, 1).toFixed(1), height: H - BASE - 3, fill: run.fill }));
  };
  pts.forEach((s, i) => {
    const fill = s.start ? null : slopeColour(Math.max(s.slope, pts[i - 1].slope));
    // a stretch's last bar stops where the stretch does, not across the gap to the next one
    if (s.start && i) flush(px(pts[i - 1]));
    if (s.start) run = null;
    if (run && run.fill === fill) return;
    const x = s.start ? px(s) : px(pts[i - 1]);
    flush(x);
    run = { fill, x };
  });
  flush(px(pts.at(-1)));
  const cursor = el("line", { class: "cursor", y1: TOP - 4, y2: H, visibility: "hidden" });
  svg.append(cursor);
  const readout = document.createElement("p");
  const rest = `${heightLabel(low)} to ${heightLabel(high)}`;
  readout.textContent = rest;
  box.append(svg, readout);
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const d = d0 + (Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * span);
    const s = samples.reduce((a, b) => (Math.abs(b.d - d) < Math.abs(a.d - d) ? b : a));
    cursor.setAttribute("x1", px(s).toFixed(1));
    cursor.setAttribute("x2", px(s).toFixed(1));
    cursor.setAttribute("visibility", "visible");
    readout.textContent = `${distanceLabel(s.d - d0)} along, ${heightLabel(s.h)}, ground ${Math.round(s.slope)}°`;
    onPoint(s);
  });
  svg.addEventListener("pointerleave", () => {
    cursor.setAttribute("visibility", "hidden");
    readout.textContent = rest;
    onPoint(null);
  });
}
