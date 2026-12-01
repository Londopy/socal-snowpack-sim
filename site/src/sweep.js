// What runs over the map while it changes from one peak to a distant one, so the change reads
// as a move and not a cut. Each time it is a different one of the things that go wrong in
// these mountains, drawn on a canvas over the frame and named in its corner: it comes on until
// nothing of the map shows, the map changes underneath, and it passes off again.
const COVER_MS = 420;
const CLEAR_MS = 560;
// how far a front's billows hang below its own line, and how long its tail takes to thin out
const BILLOW = 90;
const FADE = 170;
const SNOW = "247 249 248";
const WET = "226 230 228";
const DUST = "203 194 180";
const SHADE = "118 134 168";
const INK = "43 42 51";
const TURN = 6.2832;

const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const many = (n, make) => Array.from({ length: n }, make);

// The body of a slide: everything between its tail, which thins out upward, and its leading
// edge, with the shadow the edge throws on the ground ahead. Returns the shape for more to be
// drawn inside it
function body(ctx, w, tail, edge, colour, sharp = false) {
  const shape = new Path2D();
  shape.moveTo(-8, tail);
  shape.lineTo(w + 8, tail);
  for (let x = w + 8; x >= -8; x -= 8) shape.lineTo(x, edge(x));
  shape.closePath();
  const thin = ctx.createLinearGradient(0, tail, 0, tail + (sharp ? 1 : FADE));
  thin.addColorStop(0, `rgb(${colour} / 0)`);
  thin.addColorStop(1, `rgb(${colour})`);
  ctx.save();
  ctx.shadowColor = `rgb(${SHADE} / 0.45)`;
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = thin;
  ctx.fill(shape);
  ctx.restore();
  return shape;
}

// darker patches rolling down inside a body, so a covered map is still a moving one
function rolls(ctx, f, shape, tint) {
  ctx.save();
  ctx.clip(shape);
  for (const r of f.rolls) {
    const y = ((r.y * (f.h + 400) + f.ms * r.speed) % (f.h + 400)) - 200;
    if (y < f.tail + FADE * 0.6) continue;
    const shade = ctx.createRadialGradient(r.x * f.w, y, 0, r.x * f.w, y, r.r);
    shade.addColorStop(0, `rgb(${tint} / 0.2)`);
    shade.addColorStop(1, `rgb(${tint} / 0)`);
    ctx.fillStyle = shade;
    ctx.fillRect(r.x * f.w - r.r, y - r.r, r.r * 2, r.r * 2);
  }
  ctx.restore();
}

// bits thrown out ahead of an edge: round for snow, or cornered when `sides` is given
function thrown(ctx, f, edge, colour, size = 1, sides = 0) {
  ctx.fillStyle = `rgb(${colour})`;
  for (const lump of f.lumps) {
    const x = lump.x * f.w;
    const y = edge(x) + lump.lead * (0.55 + 0.45 * Math.sin(f.ms * 0.012 + lump.beat));
    if (y > f.h + 30) continue;
    const r = lump.r * size;
    ctx.globalAlpha = 1 - lump.lead / 160;
    ctx.beginPath();
    if (sides) {
      for (let k = 0; k < sides; k++) {
        const a = lump.beat + f.ms * 0.006 + (k * TURN) / sides;
        const far = r * (0.7 + 0.3 * Math.sin(lump.beat * 7 + k * 2.4));
        ctx.lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far);
      }
    } else ctx.arc(x, y, r, 0, TURN);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// a billowing edge whose own line is at y
function billows(f, y, deep = 1) {
  const [a, b, c] = f.phase;
  return (x) => y + deep * (46 * Math.abs(Math.sin(x * 0.011 + a)) + 22 * Math.abs(Math.sin(x * 0.031 + b + f.ms * 0.004))) + 9 * Math.sin(x * 0.09 + c + f.ms * 0.01);
}

const KINDS = {
  // new snow letting go as a soft slab and running as a powder cloud
  storm: {
    name: "Storm slab",
    paint(ctx, f) {
      const edge = billows(f, f.front);
      rolls(ctx, f, body(ctx, f.w, f.tail, edge, SNOW), SHADE);
      thrown(ctx, f, edge, SNOW);
    },
  },
  // snow the wind has packed onto a lee slope: it comes across, in streaks
  wind: {
    name: "Wind slab",
    paint(ctx, f) {
      // the same body turned on its side, so that down is downwind
      ctx.save();
      ctx.translate(f.flip ? f.w : 0, 0);
      ctx.scale(f.flip ? -1 : 1, 1);
      ctx.transform(0, 1, 1, 0, 0, 0);
      const side = { ...f, w: f.h, h: f.w };
      side.front = -BILLOW * 2 + f.down * (side.h + 3 * BILLOW);
      side.tail = -BILLOW - FADE + f.away * (side.h + 2 * BILLOW + FADE);
      const edge = (x) => billows(side, side.front, 0.45)(x) + 18 * Math.sin(x * 0.2 + f.ms * 0.02);
      const shape = body(ctx, side.w, side.tail, edge, SNOW);
      ctx.save();
      ctx.clip(shape);
      ctx.strokeStyle = `rgb(${SHADE} / 0.22)`;
      for (const s of f.streaks) {
        const y = ((s.at * (side.h + 600) + f.ms * s.speed * 2.4) % (side.h + 600)) - 300;
        ctx.lineWidth = s.wide;
        ctx.beginPath();
        ctx.moveTo(s.x * side.w, y);
        ctx.lineTo(s.x * side.w, y + s.long);
        ctx.stroke();
      }
      ctx.restore();
      thrown(ctx, side, edge, SNOW, 0.6);
      ctx.restore();
    },
  },
  // wet snow, heavy and slow to start, running out in a few long tongues with lumps at their toes
  wet: {
    name: "Wet loose",
    paint(ctx, f) {
      // far enough by the end that the gaps between the tongues have closed
      const reach = f.down ** 1.5 * (f.h + 2 * BILLOW) * 2;
      const tongue = (fan, x) => reach * fan.pace * (1 - 0.45 * ((x - fan.x * f.w) / (f.w * 0.22)) ** 2);
      const edge = (x) => Math.max(...f.fans.map((fan) => tongue(fan, x))) - BILLOW + 10 * Math.sin(x * 0.07 + f.ms * 0.006);
      rolls(ctx, f, body(ctx, f.w, f.tail, edge, WET), SHADE);
      thrown(ctx, f, edge, WET, 2.4);
    },
  },
  // a buried weak layer failing: one crack across the slope, and the slab goes in blocks
  persistent: {
    name: "Persistent slab",
    paint(ctx, f) {
      const wide = f.w / f.blocks.length;
      const edge = (x) => {
        const b = f.blocks[Math.min(Math.max(Math.floor(x / wide), 0), f.blocks.length - 1)];
        return -BILLOW + Math.max(f.down * (1 + b.lag) - b.lag, 0) * (f.h + 2 * BILLOW) * (1 + b.lag) + b.tilt * ((x % wide) - wide / 2);
      };
      // the crown is a wall, not a wisp, so the tail is cut sharp and stepped
      const crown = f.tail + FADE;
      const shape = body(ctx, f.w, crown, edge, SNOW, true);
      ctx.save();
      ctx.clip(shape);
      ctx.strokeStyle = `rgb(${SHADE} / 0.55)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      f.blocks.forEach((b, i) => {
        ctx.moveTo(i * wide, crown);
        ctx.lineTo(i * wide + b.tilt * 60, f.h + 60);
        for (const cut of b.cuts) {
          const y = edge(i * wide + wide / 2) - cut * (f.h + BILLOW);
          ctx.moveTo(i * wide, y);
          ctx.lineTo((i + 1) * wide, y + b.tilt * wide);
        }
      });
      ctx.stroke();
      const wall = ctx.createLinearGradient(0, crown, 0, crown + 26);
      wall.addColorStop(0, `rgb(${SHADE} / 0.5)`);
      wall.addColorStop(1, `rgb(${SHADE} / 0)`);
      ctx.fillStyle = wall;
      ctx.fillRect(0, crown, f.w, 26);
      ctx.restore();
    },
  },
  // the lip of a ridge breaking off: one great lump first, then what it knocks loose
  cornice: {
    name: "Cornice fall",
    paint(ctx, f) {
      const mid = f.w * f.drop;
      const edge = (x) => billows(f, f.front, 0.5)(x) + 150 * Math.max(0, 1 - ((x - mid) / (f.w * 0.3)) ** 2);
      rolls(ctx, f, body(ctx, f.w, f.tail, edge, SNOW), SHADE);
      thrown(ctx, f, edge, SNOW, 3.2, 5);
    },
  },
  // rock coming down, in its own dust
  rock: {
    name: "Rockfall",
    paint(ctx, f) {
      const edge = billows(f, f.front, 0.7);
      rolls(ctx, f, body(ctx, f.w, f.tail, edge, DUST), INK);
      thrown(ctx, f, edge, INK, 3.6, 6);
    },
  },
  // low sun straight in the eyes off the snow
  sun: {
    name: "Sun glare",
    paint(ctx, f) {
      const x = f.w * f.sun[0];
      const y = f.h * f.sun[1];
      const far = Math.hypot(Math.max(x, f.w - x), Math.max(y, f.h - y));
      ctx.globalAlpha = 1 - f.away;
      // white out to a radius that grows past the furthest corner, soft beyond it
      const core = f.down ** 0.7 * far * 1.5;
      const glare = ctx.createRadialGradient(x, y, core * 0.75, x, y, core + far * 0.55);
      glare.addColorStop(0, "rgb(255 252 240)");
      glare.addColorStop(1, "rgb(255 244 214 / 0)");
      ctx.fillStyle = glare;
      ctx.fillRect(0, 0, f.w, f.h);
      ctx.strokeStyle = "rgb(255 250 232 / 0.6)";
      for (const ray of f.rays) {
        const a = ray.turn + f.ms * 0.0002;
        ctx.lineWidth = ray.wide;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * core * 0.6, y + Math.sin(a) * core * 0.6);
        ctx.lineTo(x + Math.cos(a) * (core + far * ray.long), y + Math.sin(a) * (core + far * ray.long));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  },
};

export class Sweep {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.run = null;
    this.clearAt = null;
    this.kind = null;
    this.draw = this.draw.bind(this);
  }

  // Start covering the map. `covered` settles once none of it shows, and `clear` lets the
  // cover pass off. A newer cover takes it over, and the older one's clear then does nothing,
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

  // A fresh one each time: which of the kinds, never the one before, and where its parts fall
  scatter() {
    const kinds = Object.keys(KINDS).filter((k) => k !== this.kind);
    this.kind = kinds[Math.floor(Math.random() * kinds.length)];
    this.parts = {
      phase: [rand(0, 6), rand(0, 6), rand(0, 6)],
      rolls: many(9, () => ({ x: rand(0, 1), y: rand(0, 1), r: rand(90, 220), speed: rand(0.5, 1.1) })),
      lumps: many(70, () => ({ x: rand(0, 1), lead: rand(8, 130), r: rand(1.2, 4.2), beat: rand(0, 6) })),
      streaks: many(46, () => ({ x: rand(0, 1), at: rand(0, 1), long: rand(120, 420), wide: rand(1, 3.5), speed: rand(0.6, 1.2) })),
      fans: many(4, (_, i) => ({ x: (i + rand(0.2, 0.8)) / 4, pace: rand(0.82, 1) })),
      blocks: many(6, () => ({ lag: rand(0, 0.28), tilt: rand(-0.12, 0.12), cuts: [rand(0.2, 0.45), rand(0.55, 0.85)] })),
      rays: many(14, () => ({ turn: rand(0, TURN), long: rand(0.2, 0.7), wide: rand(2, 9) })),
      flip: Math.random() < 0.5,
      drop: rand(0.3, 0.7),
      sun: [rand(0.25, 0.75), rand(0.12, 0.3)],
    };
    // one fan and one block always keep pace, so the cover is whole when the clock says so
    this.parts.fans[0].pace = 1;
    this.parts.blocks[0].lag = 0;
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
    const away = 1 - (1 - gone) ** 2;
    const f = {
      ...this.parts,
      w,
      h,
      ms,
      down,
      away,
      front: -BILLOW * 2 + down * (h + 3 * BILLOW),
      // a tail starts above the frame with its thin part out of sight, and leaves by the foot
      tail: -BILLOW - FADE + away * (h + 2 * BILLOW + FADE),
    };
    ctx.clearRect(0, 0, w, h);
    KINDS[this.kind].paint(ctx, f);
    this.label(f);
    requestAnimationFrame(this.draw);
  }

  // the kind's name, once there is cover to read it against and until that cover has gone
  label(f) {
    const { ctx } = this;
    ctx.globalAlpha = Math.min(Math.max((f.down - 0.75) * 4, 0), 1) * Math.max(1 - f.away * 2.2, 0);
    ctx.font = '600 22px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.letterSpacing = "3px";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = `rgb(${INK})`;
    ctx.fillText(KINDS[this.kind].name.toUpperCase(), 22, f.h - 58);
    ctx.globalAlpha = 1;
  }
}
