// The snow that runs down over the map while it changes from one peak to a distant one, so
// the change reads as a move and not a cut. It is drawn on a canvas over the frame: a billowing
// front comes down from the top until nothing of the map shows, the map changes underneath,
// and the snow runs on off the bottom.
const COVER_MS = 420;
const CLEAR_MS = 560;
// how far the billows hang below the front's own line, and how long the tail takes to thin out
const BILLOW = 90;
const FADE = 170;
const SNOW = "247 249 248";
const SHADE = "118 134 168";

const rand = (lo, hi) => lo + Math.random() * (hi - lo);

export class Sweep {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.run = null;
    this.clearAt = null;
    this.draw = this.draw.bind(this);
  }

  // Start covering the map. `covered` settles once none of it shows, and `clear` lets the snow
  // run off. A newer cover takes the snow over, and the older one's clear then does nothing,
  // so a peak that was dropped for another cannot uncover the map early
  cover() {
    const now = performance.now();
    if (!this.run || this.clearAt != null) {
      this.start = now;
      this.clearAt = null;
      // shown first: a hidden canvas has no size to read
      this.canvas.hidden = false;
      this.size();
      this.scatter();
      requestAnimationFrame(this.draw);
    }
    const run = {
      // by the clock, not the frames, so that a tab in the background still gets its peak
      covered: new Promise((done) => setTimeout(done, Math.max(0, this.start + COVER_MS - now))),
      clear: () => {
        if (this.run === run && this.clearAt == null) this.clearAt = Math.max(performance.now(), this.start + COVER_MS);
      },
    };
    this.run = run;
    return run;
  }

  size() {
    const k = Math.min(window.devicePixelRatio, 1.5);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * k);
    this.canvas.height = Math.round(this.h * k);
    this.ctx.setTransform(k, 0, 0, k, 0, 0);
  }

  // a fresh front each time: where its billows fall, the darker snow rolling inside it, and
  // the lumps thrown out ahead
  scatter() {
    this.phase = [rand(0, 6), rand(0, 6), rand(0, 6)];
    this.rolls = Array.from({ length: 9 }, () => ({ x: rand(0, 1), y: rand(0, 1), r: rand(90, 220), speed: rand(0.5, 1.1) }));
    this.lumps = Array.from({ length: 70 }, () => ({ x: rand(0, 1), lead: rand(8, 130), r: rand(1.2, 4.2), beat: rand(0, 6) }));
  }

  // the leading edge at x, when the front's own line is at y
  edge(x, y, ms) {
    const [a, b, c] = this.phase;
    return y + 46 * Math.abs(Math.sin(x * 0.011 + a)) + 22 * Math.abs(Math.sin(x * 0.031 + b + ms * 0.004)) + 9 * Math.sin(x * 0.09 + c + ms * 0.01);
  }

  draw(now) {
    const ms = now - this.start;
    const down = Math.min(ms / COVER_MS, 1) ** 2;
    const gone = this.clearAt == null ? 0 : Math.min(Math.max((now - this.clearAt) / CLEAR_MS, 0), 1);
    if (gone === 1) {
      this.canvas.hidden = true;
      this.run = null;
      this.clearAt = null;
      return;
    }
    const { ctx, w, h } = this;
    const reach = h + 2 * BILLOW;
    const front = -BILLOW * 2 + down * (reach + BILLOW);
    // the tail starts above the frame with its thin part out of sight, and leaves by the foot
    const tail = -BILLOW - FADE + (1 - (1 - gone) ** 2) * (reach + FADE);
    ctx.clearRect(0, 0, w, h);

    const body = new Path2D();
    body.moveTo(0, tail);
    body.lineTo(w, tail);
    for (let x = w; x >= -8; x -= 8) body.lineTo(x, this.edge(x, front, ms));
    body.closePath();
    const thin = ctx.createLinearGradient(0, tail, 0, tail + FADE);
    thin.addColorStop(0, `rgb(${SNOW} / 0)`);
    thin.addColorStop(1, `rgb(${SNOW})`);
    ctx.save();
    // the shadow the front throws on the ground ahead of it
    ctx.shadowColor = `rgb(${SHADE} / 0.45)`;
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = thin;
    ctx.fill(body);
    ctx.restore();

    // darker snow rolling down inside the cloud, so a covered map is still a moving one
    ctx.save();
    ctx.clip(body);
    for (const roll of this.rolls) {
      const y = ((roll.y * (h + 400) + ms * roll.speed) % (h + 400)) - 200;
      if (y < tail + FADE * 0.6) continue;
      const shade = ctx.createRadialGradient(roll.x * w, y, 0, roll.x * w, y, roll.r);
      shade.addColorStop(0, `rgb(${SHADE} / 0.2)`);
      shade.addColorStop(1, `rgb(${SHADE} / 0)`);
      ctx.fillStyle = shade;
      ctx.fillRect(roll.x * w - roll.r, y - roll.r, roll.r * 2, roll.r * 2);
    }
    ctx.restore();

    ctx.fillStyle = `rgb(${SNOW})`;
    for (const lump of this.lumps) {
      const x = lump.x * w;
      const y = this.edge(x, front, ms) + lump.lead * (0.55 + 0.45 * Math.sin(ms * 0.012 + lump.beat));
      if (y > h + 6) continue;
      ctx.globalAlpha = 1 - lump.lead / 160;
      ctx.beginPath();
      ctx.arc(x, y, lump.r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(this.draw);
  }
}
