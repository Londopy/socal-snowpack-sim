// Trails and roads from data/lines.json, drawn into canvases that the terrain shader drapes
// over the ground. Roads go in the red channel, trails in green and the pale casing under
// roads in blue, so the shader can colour them and switch each on or off without a redraw.
const BUCKET_M = 8000;

// width and casing in canvas pixels, and the dash pattern
const STYLE = {
  highway: { width: 2.6, casing: 4.8 },
  road: { width: 1.5, casing: 3.3 },
  track: { width: 1.2, casing: 2.8, dash: [5, 3] },
  trail: { width: 1.5, dash: [4, 2.5] },
};

export class Lines {
  constructor(data) {
    this.origin = data.origin;
    this.classes = data.classes;
    this.buckets = new Map();
    this.lines = data.lines.map((raw, id) => {
      const pts = new Float32Array(raw.length - 1);
      let x = 0;
      let y = 0;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 1; i < raw.length; i += 2) {
        x += raw[i] * data.step;
        y += raw[i + 1] * data.step;
        pts[i - 1] = x;
        pts[i] = y;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      for (let by = Math.floor(y0 / BUCKET_M); by <= Math.floor(y1 / BUCKET_M); by++) {
        for (let bx = Math.floor(x0 / BUCKET_M); bx <= Math.floor(x1 / BUCKET_M); bx++) {
          const key = `${bx},${by}`;
          if (!this.buckets.has(key)) this.buckets.set(key, []);
          this.buckets.get(key).push(id);
        }
      }
      return { cls: this.classes[raw[0]], pts, box: [x0, y0, x1, y1] };
    });
  }

  // the lines crossing a web-mercator bbox, or null if there are none. Widths are in canvas
  // pixels times `scale`, for sheets that are shown much smaller than their canvas
  draw(bbox, width, height = width, scale = 1) {
    // metres east and south of the origin, as the lines are stored
    const west = bbox[0] - this.origin[0];
    const north = this.origin[1] - bbox[3];
    const east = bbox[2] - this.origin[0];
    const south = this.origin[1] - bbox[1];
    const kx = width / (east - west);
    const ky = height / (south - north);
    const pad = (6 * scale) / kx;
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
    ctx.lineJoin = "round";
    for (const cls of this.classes) {
      const style = STYLE[cls];
      ctx.beginPath();
      for (const id of found) {
        const line = this.lines[id];
        if (line.cls !== cls) continue;
        const p = line.pts;
        ctx.moveTo((p[0] - west) * kx, (p[1] - north) * ky);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo((p[i] - west) * kx, (p[i + 1] - north) * ky);
      }
      ctx.lineCap = "round";
      if (style.casing) {
        ctx.setLineDash([]);
        ctx.strokeStyle = "#00f";
        ctx.lineWidth = style.casing * scale;
        ctx.stroke();
      }
      ctx.setLineDash((style.dash || []).map((d) => d * scale));
      if (style.dash) ctx.lineCap = "butt";
      ctx.strokeStyle = cls === "trail" ? "#0f0" : "#f00";
      ctx.lineWidth = style.width * scale;
      ctx.stroke();
    }
    return canvas;
  }
}
