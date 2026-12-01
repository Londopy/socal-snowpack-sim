import * as THREE from "three";
import { heightAt, loadImage } from "./terrain.js";

const VERT = `
attribute float ft;
attribute float seen;
varying float vFt;
varying float vSeen;
void main() {
  vFt = ft;
  vSeen = seen;
  vec3 p = position;
  p.y += ft + 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAG = `
uniform vec3 uColor;
varying float vFt;
varying float vSeen;
void main() {
  // moving snow is solid and darkens with depth; ground it has crossed keeps a faint tint
  float flowing = smoothstep(0.03, 0.25, vFt);
  float crossed = 0.3 * smoothstep(0.03, 0.1, vSeen);
  float a = max(0.92 * flowing, crossed);
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(uColor, uColor * 0.3, flowing * clamp(vFt / 4.0, 0.0, 1.0)), a);
}`;

// flow thickness from one AvaFrame run, drawn as a sheet lifted off the ground by its own depth
export class Flow {
  static async load(base, run, signal) {
    const img = await loadImage(`${base}data/bowl/${run.file}`, signal);
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, img.width, img.height).data;
    const { rows, cols, per_row: perRow, frames } = run;
    const data = [];
    for (let k = 0; k < frames; k++) {
      const f = new Uint8Array(rows * cols);
      const oy = Math.floor(k / perRow) * rows;
      const ox = (k % perRow) * cols;
      for (let r = 0; r < rows; r++) {
        for (let cc = 0; cc < cols; cc++) f[r * cols + cc] = px[((oy + r) * img.width + ox + cc) * 4];
      }
      data.push(f);
    }
    return data;
  }

  constructor(scene, place, meta, run, frames, color) {
    this.scene = scene;
    this.run = run;
    this.frames = frames;
    this.step = meta.cm_per_step / 100;
    const { rows, cols } = run;
    const [r0, c0] = run.origin_cells;
    const cell = meta.cell_m;
    const pos = new Float32Array(rows * cols * 3);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = (c0 + c + 0.5) * cell - place.width / 2;
        const z = (r0 + r + 0.5) * cell - place.depth / 2;
        pos.set([x, heightAt(place.dem, x / place.width + 0.5, z / place.depth + 0.5) * place.exag, z], (r * cols + c) * 3);
      }
    }
    const index = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i = r * cols + c;
        index.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.ft = new THREE.BufferAttribute(new Float32Array(rows * cols), 1);
    this.ft.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("ft", this.ft);
    this.seen = new THREE.BufferAttribute(new Float32Array(rows * cols), 1);
    this.seen.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("seen", this.seen);
    geo.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uColor: { value: new THREE.Color(color) } },
      transparent: true,
      depthWrite: false,
      // the terrain mesh is coarser than the flow grid, so pull the sheet toward the camera
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    scene.scene.add(this.mesh);
    this.t = 0;
    this.k = -1;
    this.end = run.times_s[run.times_s.length - 1];
    this.setTime(0);
  }

  setTime(t) {
    this.t = Math.min(t, this.end);
    const times = this.run.times_s;
    let k = 0;
    while (k < times.length - 2 && times[k + 1] <= this.t) k++;
    const f = THREE.MathUtils.clamp((this.t - times[k]) / (times[k + 1] - times[k] || 1), 0, 1);
    const a = this.frames[k];
    const b = this.frames[Math.min(k + 1, this.frames.length - 1)];
    const out = this.ft.array;
    for (let i = 0; i < out.length; i++) out[i] = (a[i] + (b[i] - a[i]) * f) * this.step;
    this.ft.needsUpdate = true;
    const seen = this.seen.array;
    for (; this.k < k; this.k++) {
      const past = this.frames[this.k + 1];
      for (let i = 0; i < seen.length; i++) if (past[i] * this.step > seen[i]) seen[i] = past[i] * this.step;
    }
    for (let i = 0; i < seen.length; i++) if (out[i] > seen[i]) seen[i] = out[i];
    this.seen.needsUpdate = true;
    return this.t < this.end;
  }

  dispose() {
    this.scene.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
