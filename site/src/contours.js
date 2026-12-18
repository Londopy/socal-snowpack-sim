// Elevations written on the 200 ft contour lines, placed once the map has stood still a moment.

const FT = 3.28084;
const EVERY_FT = 200;
const STILL_MS = 250;
const APART_PX = 170;
const EDGE_PX = 46;
// the shader fades the 200 ft lines out as they close to 10 px apart
const MIN_GAP_PX = 24;

// The point on the contour at `level` metres nearest (x, z), going up or down the fall line,
// with the slope there; null on ground too flat for a line to hold its place, or if the line
// is not found within `reach` metres. at(x, z) is the ground's height and e how far either
// side the slope is read
export function onContour(at, x, z, level, e, reach) {
  const x0 = x;
  const z0 = z;
  for (let i = 0; i < 8; i++) {
    const gx = (at(x + e, z) - at(x - e, z)) / (2 * e);
    const gz = (at(x, z + e) - at(x, z - e)) / (2 * e);
    const g2 = gx * gx + gz * gz;
    if (g2 < 0.01) return null;
    const off = level - at(x, z);
    if (Math.abs(off) < 0.25) return Math.hypot(x - x0, z - z0) <= reach ? { x, z, gx, gz } : null;
    x += (gx * off) / g2;
    z += (gz * off) / g2;
  }
  return null;
}

export class ContourLabels {
  // ground is { at(x, z), under(clientX, clientY), hidden(x, h, z), cell(x, z) }: the height at
  // a point, the ground under a point on screen, whether a point is behind a ridge, and the
  // metres between the height samples drawn there
  constructor(box, scene, ground) {
    this.box = box;
    this.scene = scene;
    this.ground = ground;
    this.labels = [];
    this.frame = "";
    this.at = scene.camera.position.clone();
    this.turn = scene.camera.quaternion.clone();
    this.movedAt = 0;
    this.placed = false;
  }

  clear() {
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    this.placed = false;
  }

  // the ground under the labels has changed, so they are placed again
  stale() {
    this.placed = false;
  }

  // once a frame; sheet is whatever names the terrain in view, so labels never outlive it
  update(on, sheet) {
    if (!on || sheet !== this.sheet) this.clear();
    this.sheet = sheet;
    if (!on) return;
    const now = performance.now();
    if (this.moved()) {
      this.movedAt = now;
      this.placed = false;
    } else if (!this.placed && now - this.movedAt > STILL_MS) {
      this.place();
      this.placed = true;
    } else {
      return;
    }
    for (const l of this.labels) this.draw(l);
  }

  // Whether the view has changed since last asked. The camera on the three-ranges map never
  // quite stops, as it rides the ground under it, so a drift too small to see does not count
  moved() {
    const cam = this.scene.camera;
    const el = this.scene.canvas;
    const frame = `${this.scene.uniforms.uExag.value.toFixed(3)} ${el.clientWidth}x${el.clientHeight}`;
    const far = cam.position.distanceTo(this.scene.controls.target);
    const same = frame === this.frame && cam.position.distanceTo(this.at) < far * 2e-4 && Math.abs(cam.quaternion.dot(this.turn)) > 1 - 1e-8;
    if (same) return false;
    this.frame = frame;
    this.at.copy(cam.position);
    this.turn.copy(cam.quaternion);
    return true;
  }

  // where a label would sit on screen, or null if it has no room there
  seat(p, level, taken) {
    const el = this.scene.canvas;
    const h = level / FT;
    const s = this.scene.project(p.x, h, p.z);
    if (!s.visible || s.x < EDGE_PX || s.y < EDGE_PX || s.x > el.clientWidth - EDGE_PX || s.y > el.clientHeight - EDGE_PX) return null;
    // the next line up is about this far off across the ground
    const g = Math.hypot(p.gx, p.gz);
    const run = EVERY_FT / FT / g;
    const up = this.scene.project(p.x + (p.gx / g) * run, h + EVERY_FT / FT, p.z + (p.gz / g) * run);
    if (Math.hypot(up.x - s.x, up.y - s.y) < MIN_GAP_PX) return null;
    // a line does not need its number twice in one stretch
    if (taken.some((t) => Math.hypot(t.x - s.x, t.y - s.y) < (t.level === level ? 2 : 1) * APART_PX)) return null;
    return { x: s.x, y: s.y, level };
  }

  // labels that still sit on their line keep their place, and the gaps are filled from a grid
  // of points across the view
  place() {
    const el = this.scene.canvas;
    const rect = el.getBoundingClientRect();
    const e = Math.max(this.scene.metresPerPixel() * 3, 2);
    // close in, the nearest 200 ft line can be most of the view away
    const reach = this.scene.metresPerPixel() * 400;
    const taken = [];
    const kept = [];
    for (const l of this.labels) {
      const p = onContour(this.ground.at, l.x, l.z, l.level / FT, e, reach / 12);
      const s = p && this.seat(p, l.level, taken);
      if (!s) {
        l.el.remove();
        continue;
      }
      Object.assign(l, p);
      taken.push(s);
      kept.push(l);
    }
    this.labels = kept;
    let odd = false;
    for (let y = EDGE_PX + APART_PX / 2; y < rect.height - EDGE_PX; y += APART_PX * 0.8) {
      odd = !odd;
      for (let x = EDGE_PX + (odd ? APART_PX / 2 : APART_PX); x < rect.width - EDGE_PX; x += APART_PX) {
        const hit = this.ground.under(rect.left + x, rect.top + y);
        // heights this far apart carry no lines
        if (!hit || this.ground.cell(hit.x, hit.z) > 150) continue;
        const level = Math.round((hit.h * FT) / EVERY_FT) * EVERY_FT;
        if (level <= 0) continue;
        const p = onContour(this.ground.at, hit.x, hit.z, level / FT, e, reach);
        const s = p && this.seat(p, level, taken);
        if (!s) continue;
        const tag = document.createElement("span");
        tag.className = "contour-label";
        tag.textContent = level.toLocaleString();
        this.box.append(tag);
        taken.push(s);
        this.labels.push({ ...p, level, el: tag });
      }
    }
  }

  // along its line, and the right way up
  draw(l) {
    const h = l.level / FT;
    const s = this.scene.project(l.x, h, l.z);
    if (!s.visible || this.ground.hidden(l.x, h, l.z)) return void (l.el.style.display = "none");
    const g = Math.hypot(l.gx, l.gz);
    const far = this.scene.metresPerPixel() * 30;
    const a = this.scene.project(l.x - (l.gz / g) * far, h, l.z + (l.gx / g) * far);
    let turn = (Math.atan2(a.y - s.y, a.x - s.x) * 180) / Math.PI;
    if (turn > 90) turn -= 180;
    if (turn < -90) turn += 180;
    l.el.style.display = "";
    l.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%) rotate(${turn.toFixed(1)}deg)`;
  }
}
