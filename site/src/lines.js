// Lines for the terrain shader to drape over the ground. A canvas does not hold the lines as
// drawn: each colour channel holds how near the closest line of its kind is, 1 on the line
// falling to 0 a few pixels away. The shader turns that into a line of the same width on
// screen however far the canvas is stretched or shrunk, and can switch each kind on or off
// without a redraw.
const BUCKET_M = 8000;

// pixels over which a channel falls from 1 on a line to 0; the shader has the same number
export const REACH_PX = 6;
// each line is stroked this many times, widest first, and the strokes add up to the fall-off.
// Their widths are squared steps, so the narrow ones crowd the line and it stays sharp when
// the canvas is stretched
const STEPS = 6;

// The channel each class goes in, and its dash pattern in canvas pixels.
// Roads are in red, trails in green, routes in blue
export const MAP_LINES = {
  highway: { channel: "#f00" },
  road: { channel: "#f00" },
  track: { channel: "#f00", dash: [5, 3] },
  trail: { channel: "#0f0", dash: [4, 2.5] },
  // short marks well apart, so a route never reads as a trail
  route: { channel: "#00f", dash: [2.5, 5] },
};

// A closed area: its outline in green like any line, and its inside filled solid in red
// for the shader to hatch
export const CLOSURE_LINES = {
  closure: { channel: "#0f0", fill: "#f00" },
};

// Ski runs by difficulty, one channel each. White is every channel at once, which the shader
// reads as a lift, or dashed as a lift or run that is no longer there
export const SKI_LINES = {
  easy: { channel: "#f00" },
  intermediate: { channel: "#0f0" },
  advanced: { channel: "#00f" },
  lift: { channel: "#fff" },
  old: { channel: "#fff", dash: [5, 4] },
};

export class Lines {
  // each set is a packed file: its origin, step, class names and lines
  constructor(sets, style) {
    this.style = style;
    this.origin = sets[0].origin;
    this.buckets = new Map();
    this.lines = [];
    // the classes that have names at all
    this.named = new Set();
    for (const set of sets) {
      // metres from the first set's origin to this one's, east and south
      const east = set.origin[0] - this.origin[0];
      const south = this.origin[1] - set.origin[1];
      // a file can hold classes this set of lines does not draw
      const kept = set.lines.map((raw) => (style[set.classes[raw[0]]] ? this.add(set.classes[raw[0]], raw, set.step, east, south) : null));
      // names point at lines by their place in the file
      for (let i = 0; i < (set.named?.length ?? 0); i += 2) {
        const line = kept[set.named[i]];
        if (!line) continue;
        line.name = set.names[set.named[i + 1]];
        this.named.add(line.cls);
      }
    }
  }

  add(cls, raw, step, east, south) {
    const pts = new Float32Array(raw.length - 1);
    let x = east;
    let y = south;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 1; i < raw.length; i += 2) {
      x += raw[i] * step;
      y += raw[i + 1] * step;
      pts[i - 1] = x;
      pts[i] = y;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const id = this.lines.length;
    for (let by = Math.floor(y0 / BUCKET_M); by <= Math.floor(y1 / BUCKET_M); by++) {
      for (let bx = Math.floor(x0 / BUCKET_M); bx <= Math.floor(x1 / BUCKET_M); bx++) {
        const key = `${bx},${by}`;
        if (!this.buckets.has(key)) this.buckets.set(key, []);
        this.buckets.get(key).push(id);
      }
    }
    const line = { cls, pts, box: [x0, y0, x1, y1] };
    this.lines.push(line);
    return line;
  }

  // The name of the nearest line within `reach` metres of a web-mercator point, among the
  // classes that carry names. Null if there is none, or if that line is one without a name:
  // a nameless trail must not borrow its neighbour's
  nameNear(mx, my, reach) {
    const x = mx - this.origin[0];
    const y = this.origin[1] - my;
    let name = null;
    let best = reach * reach;
    for (let by = Math.floor((y - reach) / BUCKET_M); by <= Math.floor((y + reach) / BUCKET_M); by++) {
      for (let bx = Math.floor((x - reach) / BUCKET_M); bx <= Math.floor((x + reach) / BUCKET_M); bx++) {
        for (const id of this.buckets.get(`${bx},${by}`) || []) {
          const line = this.lines[id];
          const b = line.box;
          if (!this.named.has(line.cls) || x < b[0] - reach || x > b[2] + reach || y < b[1] - reach || y > b[3] + reach) continue;
          const p = line.pts;
          for (let i = 2; i < p.length; i += 2) {
            const dx = p[i] - p[i - 2];
            const dy = p[i + 1] - p[i - 1];
            const t = Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (y - p[i - 1]) * dy) / (dx * dx + dy * dy)));
            const d = (x - p[i - 2] - t * dx) ** 2 + (y - p[i - 1] - t * dy) ** 2;
            if (d <= best) {
              best = d;
              name = line.name ?? null;
            }
          }
        }
      }
    }
    return name;
  }

  // the lines crossing a web-mercator bbox, or null if there are none
  draw(bbox, width, height = width) {
    // metres east and south of the origin, as the lines are stored
    const west = bbox[0] - this.origin[0];
    const north = this.origin[1] - bbox[3];
    const east = bbox[2] - this.origin[0];
    const south = this.origin[1] - bbox[1];
    const kx = width / (east - west);
    const ky = height / (south - north);
    const pad = REACH_PX / kx;
    const found = new Set();
    for (let by = Math.floor((north - pad) / BUCKET_M); by <= Math.floor((south + pad) / BUCKET_M); by++) {
      for (let bx = Math.floor((west - pad) / BUCKET_M); bx <= Math.floor((east + pad) / BUCKET_M); bx++) {
        for (const id of this.buckets.get(`${bx},${by}`) || []) {
          const b = this.lines[id].box;
          if (b[0] <= east + pad && b[2] >= west - pad && b[1] <= south + pad && b[3] >= north - pad) found.add(id);
        }
      }
    }
    if (!found.size) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1 / STEPS;
    ctx.lineJoin = "round";
    for (const [cls, style] of Object.entries(this.style)) {
      const path = new Path2D();
      for (const id of found) {
        const line = this.lines[id];
        if (line.cls !== cls) continue;
        const p = line.pts;
        path.moveTo((p[0] - west) * kx, (p[1] - north) * ky);
        for (let i = 2; i < p.length; i += 2) path.lineTo((p[i] - west) * kx, (p[i + 1] - north) * ky);
      }
      if (style.fill) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = style.fill;
        ctx.fill(path);
        ctx.globalAlpha = 1 / STEPS;
      }
      ctx.strokeStyle = style.channel;
      ctx.setLineDash(style.dash || []);
      // a dash must end square: a round end would spread into the gap and close it
      ctx.lineCap = style.dash ? "butt" : "round";
      for (let k = STEPS; k > 0; k--) {
        ctx.lineWidth = 2 * REACH_PX * (k / STEPS) ** 2;
        ctx.stroke(path);
      }
    }
    return canvas;
  }
}
