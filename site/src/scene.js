import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { terrainGeometry } from "./terrain.js";
import { shape, stepsFor } from "./shape.js";
import { toHalf } from "./ground.js";
import { skyFor, TONES } from "./sky.js";
import { vertex, fragment, skirtVertex, skirtFragment, skyVertex, skyFragment, sunHoursVertex, sunHoursFragment, LAYERS, OVERPRINTS } from "./shaders.js";

const SUN_AZ = THREE.MathUtils.degToRad(315);
const SUN_ALT = THREE.MathUtils.degToRad(40);
// the same colours as --p-storm, --p-wind, --p-wet, --p-persistent and --ft-corn, --ft-cycle,
// --ft-ice in style.css
export const PROBLEM_COLORS = ["#6a3fb5", "#13a89e", "#7f6a12", "#b0287f"];
const FREEZE_COLORS = ["#c9a032", "#22a9cf", "#205fa0"];

function gridTexture() {
  const t = new THREE.DataTexture(new Float32Array(8 * 5 * 4), 8, 5, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
blank.needsUpdate = true;
const noLines = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
noLines.needsUpdate = true;
// the sheet's sampler, a tile's own, and the flag that says the tile has one
const OVERLAY = {
  lines: ["uLines", "uTileLines", "uOwnLines"],
  ski: ["uSki", "uTileSki", "uOwnSki"],
  closure: ["uClosure", "uTileClosure", "uOwnClosure"],
};

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 10, 600000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(82);
    this.controls.screenSpacePanning = false;
    this.listeners = [];
    this.gridA = gridTexture();
    this.gridB = gridTexture();
    const sun = new THREE.Vector3(
      Math.sin(SUN_AZ) * Math.cos(SUN_ALT),
      Math.sin(SUN_ALT),
      -Math.cos(SUN_AZ) * Math.cos(SUN_ALT),
    );
    this.uniforms = {
      uExag: { value: 1 },
      uLayer: { value: 0 },
      uOverprint: { value: 1 },
      uSnow: { value: true },
      uHasTex: { value: false },
      uHasLidar: { value: false },
      uTex: { value: blank },
      uLidar: { value: blank },
      uGridA: { value: this.gridA },
      uGridB: { value: this.gridB },
      uSun: { value: sun },
      uPaper: { value: new THREE.Color("#eef0ea") },
      uFogFar: { value: 100000 },
      uPixelRatio: { value: this.renderer.getPixelRatio() },
      uHighlight: { value: new THREE.Vector2(-1, -1) },
      uElevated: { value: 0.45 },
      uProblemColor: { value: PROBLEM_COLORS.map((c) => new THREE.Color(c)) },
      uFreezeColor: { value: FREEZE_COLORS.map((c) => new THREE.Color(c)) },
      uClock: { value: false },
      uDaylight: { value: 1 },
      uTile: { value: false },
      uOwnTex: { value: false },
      uOwnLines: { value: false },
      uTileTex: { value: blank },
      uTexPart: { value: new THREE.Vector4(0, 0, 1, 1) },
      uFromTex: { value: blank },
      uFromPart: { value: new THREE.Vector4(0, 0, 1, 1) },
      uTexFade: { value: 1 },
      uTileLines: { value: noLines },
      uLines: { value: noLines },
      uShow: { value: new THREE.Vector2(0, 0) },
      uRoad: { value: new THREE.Color("#2b2a33") },
      uTrail: { value: new THREE.Color("#b23c25") },
      uCase: { value: new THREE.Color("#f4f1e6") },
      uOwnSki: { value: false },
      uTileSki: { value: noLines },
      uSki: { value: noLines },
      uShowSki: { value: false },
      uSkiEasy: { value: new THREE.Color("#2b8a3e") },
      uSkiMid: { value: new THREE.Color("#1864ab") },
      uSkiHard: { value: new THREE.Color("#141414") },
      uSkiLift: { value: new THREE.Color("#e8590c") },
      uOwnClosure: { value: false },
      uTileClosure: { value: noLines },
      uClosure: { value: noLines },
      uShowClosure: { value: false },
      uClosed: { value: new THREE.Color("#d7261e") },
      uMasked: { value: false },
      uMask: { value: blank },
      uMaskScale: { value: new THREE.Vector2(1, 1) },
      uMaskOffset: { value: new THREE.Vector2(0, 0) },
      uSheet: { value: new THREE.Vector4() },
      uSunHours: { value: noLines },
      uHeights: { value: blank },
      uTop: { value: 0 },
      uContours: { value: true },
      uCell: { value: 1 },
      uOwnGround: { value: false },
      uGround: { value: new THREE.Vector3(1, 0, 1) },
      uMorph: { value: 1 },
      uFine: { value: blank },
      uFineBox: { value: new THREE.Vector4(0, 0, 0, 1) },
    };
    this.fogMin = 0;
    this.mapSun = sun;
    this.skirtUniforms = {
      uExag: this.uniforms.uExag,
      uSide: { value: new THREE.Color("#d9dcd3") },
      uLine: { value: new THREE.Color("#2b2a33") },
    };
    this.material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms });
    this.skirtMaterial = new THREE.ShaderMaterial({
      vertexShader: skirtVertex,
      fragmentShader: skirtFragment,
      uniforms: this.skirtUniforms,
      side: THREE.DoubleSide,
    });
    this.skyUniforms = {
      uSky: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uHaze: { value: new THREE.Color() },
      uHorizonY: { value: 0 },
    };
    // drawn first and behind everything; with the clock off the page's paper shows instead
    this.sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ vertexShader: skyVertex, fragmentShader: skyFragment, uniforms: this.skyUniforms, depthTest: false, depthWrite: false }),
    );
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.sky.visible = false;
    this.scene.add(this.sky);
    this.ahead = new THREE.Vector3();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setPaper(paper, side, ink) {
    this.paper = paper;
    this.side = side;
    this.ink = ink;
    this.setSky();
    this.renderer.setClearColor(paper);
  }

  resize() {
    const el = this.canvas.parentElement;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  onFrame(fn) {
    this.listeners.push(fn);
  }

  frame() {
    if (this.tween) this.tween();
    this.controls.update();
    this.roam?.();
    // haze the far side of whatever is in view, like aerial perspective on a painted relief
    this.uniforms.uFogFar.value = Math.max(this.camera.position.distanceTo(this.controls.target) * 2.2, this.fogMin);
    if (this.sky.visible) this.skyUniforms.uHorizonY.value = this.horizon();
    this.renderer.render(this.scene, this.camera);
    for (const fn of this.listeners) fn();
  }

  // where the horizon falls in the view, from -1 at its bottom to 1; above it when the camera
  // looks straight down
  horizon() {
    this.camera.getWorldDirection(this.ahead);
    this.ahead.y = 0;
    if (this.ahead.lengthSq() < 1e-6) return 2;
    return this.ahead.normalize().multiplyScalar(1e7).add(this.camera.position).project(this.camera).y;
  }

  // The haze and the sky follow the clock's sun: blue by day, warm as the sun gets low, deep
  // blue at night. With the clock off the map sits on its paper
  setSky() {
    const sun = this.uniforms.uClock.value ? this.uniforms.uSun.value.y : null;
    this.sky.visible = sun !== null;
    this.skirtUniforms.uSide.value.set(this.side);
    this.skirtUniforms.uLine.value.set(this.ink);
    if (sun === null) return void this.uniforms.uPaper.value.set(this.paper);
    const tones = matchMedia("(prefers-color-scheme: dark)").matches ? TONES.dark : TONES.paper;
    const { sky, horizon, haze } = skyFor(sun, tones, this.paper);
    this.skyUniforms.uSky.value.set(sky);
    this.skyUniforms.uHorizon.value.set(horizon);
    this.skyUniforms.uHaze.value.set(haze);
    this.uniforms.uPaper.value.set(haze);
    // the sheet's cut edge goes dark with the ground, or it would glow at night
    const dark = 1 - this.uniforms.uDaylight.value;
    this.skirtUniforms.uSide.value.lerp(this.uniforms.uPaper.value, dark);
    this.skirtUniforms.uLine.value.lerp(this.uniforms.uPaper.value, dark);
  }

  setTerrain(dem, widthM, depthM, exag) {
    for (const m of [this.mesh, this.skirt]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.uniforms.uExag.value = exag;
    this.uniforms.uSheet.value.set(-widthM / 2, -depthM / 2, widthM / 2, depthM / 2);
    // full floats where the browser can blend between them. Half floats, which every browser
    // can blend, only hold these heights to 2 m, enough to band a low sun's shadows
    this.heights?.dispose();
    this.heights = this.renderer.extensions.has("OES_texture_float_linear")
      ? new THREE.DataTexture(dem.heights, dem.width, dem.height, THREE.RedFormat, THREE.FloatType)
      : new THREE.DataTexture(Uint16Array.from(dem.heights, THREE.DataUtils.toHalfFloat), dem.width, dem.height, THREE.RedFormat, THREE.HalfFloatType);
    this.heights.magFilter = this.heights.minFilter = THREE.LinearFilter;
    this.heights.unpackAlignment = 1;
    this.heights.needsUpdate = true;
    this.uniforms.uHeights.value = this.heights;
    this.uniforms.uTop.value = dem.max;
    this.uniforms.uCell.value = widthM / (dem.width - 1);
    this.sheet = { width: widthM, depth: depthM, cols: dem.width, rows: dem.height };
    this.mesh = new THREE.Mesh(terrainGeometry(dem, widthM, depthM), this.material);
    this.skirt = new THREE.Mesh(skirtGeometry(dem, widthM, depthM), this.skirtMaterial);
    this.scene.add(this.mesh, this.skirt);
    this.shapeSheet(dem, widthM, depthM);
    this.extent = Math.max(widthM, depthM);
    this.controls.maxDistance = this.extent * 3.5;
    this.controls.minDistance = this.extent * 0.04;
  }

  // The sheet's shape takes about a second for a million heights, so it is worked out a few
  // rows at a time and shown when whole. A sheet come back to has its own already
  shapeSheet(dem, widthM, depthM) {
    const attr = this.mesh.geometry.attributes.shape;
    const show = () => {
      attr.array.set(dem.shape);
      attr.needsUpdate = true;
    };
    if (dem.shape) return show();
    const grid = { H: dem.heights, w: dem.width, h: dem.height, dx: widthM / (dem.width - 1), dz: depthM / (dem.height - 1) };
    const steps = stepsFor(grid.dx);
    const out = new Float32Array(attr.array.length);
    let row = 0;
    const job = (this.shaping = (this.shaping || 0) + 1);
    const work = () => {
      if (job !== this.shaping) return;
      const until = performance.now() + 8;
      for (; row < grid.h && performance.now() < until; row += 4) shape(grid, steps, out, row, Math.min(row + 4, grid.h));
      if (row < grid.h) return setTimeout(work);
      dem.shape = out;
      if (this.mesh.geometry.attributes.shape === attr) show();
    };
    work();
  }

  setTexture(tex) {
    this.uniforms.uTex.value = tex || blank;
    this.uniforms.uHasTex.value = Boolean(tex);
  }

  setLidar(tex) {
    this.uniforms.uLidar.value = tex || blank;
    this.uniforms.uHasLidar.value = Boolean(tex);
  }

  // one canvas of lines ("lines", "ski" or "closure") draped over the whole sheet, or null
  setOverlay(name, tex) {
    this.uniforms[OVERLAY[name][0]].value = tex || noLines;
  }

  showSki(on) {
    this.uniforms.uShowSki.value = on;
  }

  showClosure(on) {
    this.uniforms.uShowClosure.value = on;
  }

  showLines(roads, trails) {
    this.uniforms.uShow.value.set(roads ? 1 : 0, trails ? 1 : 0);
  }

  // hide the sheet wherever the mask says detail tiles are drawn; null puts it all back
  // the sheet only: a tile's material has its ground in this slot
  setMask(tex, scale, offset) {
    this.uniforms.uMasked.value = Boolean(tex);
    this.uniforms.uMask.value = tex || blank;
    if (!tex) return;
    this.uniforms.uMaskScale.value.fromArray(scale);
    this.uniforms.uMaskOffset.value.fromArray(offset);
  }

  // a tile's slope, fine detail and height above `base`, n nodes across: see groundData
  groundTexture(data, n) {
    const tex = new THREE.DataTexture(toHalf(data), n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  // The tiles' heights round the middle of the view, n nodes across and `width` metres from
  // (west, north), for the shadows they cast; null for none. Without the extension that lets
  // full floats blend, each shadow edge steps by a node, since half floats are too coarse here
  setFine(data, n, west, north, width) {
    this.fine?.dispose();
    this.fine = null;
    this.uniforms.uFine.value = blank;
    this.uniforms.uFineBox.value.set(0, 0, 0, 1);
    if (!data) return;
    this.fine = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.FloatType);
    this.fine.magFilter = this.fine.minFilter = this.renderer.extensions.has("OES_texture_float_linear") ? THREE.LinearFilter : THREE.NearestFilter;
    this.fine.needsUpdate = true;
    this.uniforms.uFine.value = this.fine;
    this.uniforms.uFineBox.value.set(west, north, width, n);
  }

  // a detail tile shares every uniform with the sheet except its own basemap, lines and
  // ground, and the metres between its height samples. Its ground goes where the sheet has
  // its mask: the shader reads one or the other, and there are only so many samplers
  tileMaterial(cell, ground, n, step, base) {
    const uniforms = {
      ...this.uniforms,
      uTile: { value: true },
      uCell: { value: cell },
      uMask: { value: ground },
      uOwnGround: { value: true },
      uGround: { value: new THREE.Vector3(n, base, step) },
      uMorph: { value: 1 },
      uOwnTex: { value: false },
      uOwnLines: { value: false },
      uTileTex: { value: blank },
      uTexPart: { value: new THREE.Vector4(0, 0, 1, 1) },
      uFromTex: { value: blank },
      uFromPart: { value: new THREE.Vector4(0, 0, 1, 1) },
      uTexFade: { value: 1 },
      uTileLines: { value: noLines },
      uOwnSki: { value: false },
      uTileSki: { value: noLines },
      uOwnClosure: { value: false },
      uTileClosure: { value: noLines },
    };
    return new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms, side: THREE.DoubleSide });
  }

  // part is [x, y, size] of the texture to show, for a tile showing a piece of a coarser tile's.
  // from is { tex, part } for what it showed until now, which the new one then fades in over
  // as fadeTile is told
  setTileTexture(material, tex, [x, y, size] = [0, 0, 1], from) {
    const u = material.uniforms;
    u.uTileTex.value = tex || blank;
    u.uTexPart.value.set(x, y, size, size);
    u.uOwnTex.value = Boolean(tex);
    u.uFromTex.value = from?.tex || blank;
    if (from) u.uFromPart.value.set(from.part[0], from.part[1], from.part[2], from.part[2]);
    u.uTexFade.value = from ? 0 : 1;
  }

  // what a tile is showing, as setTileTexture's from; null for the sheet's own basemap
  tileTexture(material) {
    const u = material.uniforms;
    return u.uOwnTex.value ? { tex: u.uTileTex.value, part: u.uTexPart.value.toArray() } : null;
  }

  fadeTile(material, share) {
    material.uniforms.uTexFade.value = share;
    if (share >= 1) material.uniforms.uFromTex.value = blank;
  }

  setTileOverlay(material, name, tex) {
    material.uniforms[OVERLAY[name][1]].value = tex || noLines;
    material.uniforms[OVERLAY[name][2]].value = Boolean(tex);
  }

  finishTexture(tex, colorSpace) {
    tex.colorSpace = colorSpace;
    tex.flipY = false;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    return tex;
  }

  // "map": drag moves the sheet and zoom heads for the pointer. "orbit": drag turns the terrain
  setControls(mode) {
    const map = mode === "map";
    const c = this.controls;
    c.zoomToCursor = map;
    c.mouseButtons.LEFT = map ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    c.mouseButtons.RIGHT = map ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    c.touches.ONE = map ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    c.touches.TWO = map ? THREE.TOUCH.DOLLY_ROTATE : THREE.TOUCH.DOLLY_PAN;
  }

  setLayer(name) {
    this.uniforms.uLayer.value = LAYERS.indexOf(name);
  }

  setOverprint(name) {
    this.uniforms.uOverprint.value = OVERPRINTS.indexOf(name);
  }

  setContours(on) {
    this.uniforms.uContours.value = on;
  }

  setSnow(on) {
    this.uniforms.uSnow.value = on;
  }

  // null puts back the north-west cartographic light
  setSun(sun) {
    this.uniforms.uClock.value = Boolean(sun);
    this.uniforms.uSun.value = sun ? sun.dir : this.mapSun;
    this.uniforms.uDaylight.value = sun ? sun.daylight : 1;
    this.setSky();
  }

  setHighlight(aspect, band) {
    this.uniforms.uHighlight.value.set(aspect, band);
  }

  setGrid(a, b) {
    this.gridA.image.data.set(a);
    this.gridB.image.data.set(b);
    this.gridA.needsUpdate = true;
    this.gridB.needsUpdate = true;
  }

  view() {
    return { position: this.camera.position.clone(), target: this.controls.target.clone() };
  }

  // a new flight settles the one it replaces, so nothing awaiting the old one hangs
  fly(position, target, duration = 1400) {
    this.settle?.();
    this.settle = null;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || duration === 0) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.tween = null;
      return Promise.resolve();
    }
    const p0 = this.camera.position.clone();
    const t0 = this.controls.target.clone();
    // lift the path so a long flight arcs over the ranges instead of through them
    const lift = p0.distanceTo(position) * 0.25;
    const start = performance.now();
    return new Promise((resolve) => {
      this.settle = resolve;
      this.tween = () => {
        const k = Math.min((performance.now() - start) / duration, 1);
        const e = 1 - Math.pow(1 - k, 3);
        this.camera.position.lerpVectors(p0, position, e);
        this.camera.position.y += Math.sin(Math.PI * e) * lift;
        this.controls.target.lerpVectors(t0, target, e);
        if (k === 1) {
          this.tween = null;
          this.settle = null;
          resolve();
        }
      };
    });
  }

  // Fill the hours-of-sun layer for one day. dirs are the sun's directions through it, each
  // standing for `hours` of day; the answer is kept at up to 640 cells a side
  sunHours(dirs, hours) {
    const { width, depth, cols, rows } = this.sheet;
    const k = Math.min(1, 640 / Math.max(cols, rows));
    const w = Math.round(cols * k);
    const h = Math.round(rows * k);
    this.sunPass ||= {
      scene: new THREE.Scene(),
      camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      material: new THREE.ShaderMaterial({
        vertexShader: sunHoursVertex,
        fragmentShader: sunHoursFragment,
        uniforms: {
          uHeights: this.uniforms.uHeights,
          uTop: this.uniforms.uTop,
          uSize: { value: new THREE.Vector2() },
          uCell: { value: new THREE.Vector2() },
          uSuns: { value: [] },
          uHoursEach: { value: 0 },
        },
      }),
    };
    if (!this.sunPass.scene.children.length) this.sunPass.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sunPass.material));
    if (this.sunTarget?.width !== w || this.sunTarget.height !== h) {
      this.sunTarget?.dispose();
      this.sunTarget = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    }
    const u = this.sunPass.material.uniforms;
    u.uSize.value.set(width, depth);
    u.uCell.value.set(1 / cols, 1 / rows);
    u.uSuns.value = dirs;
    u.uHoursEach.value = hours;
    this.renderer.setRenderTarget(this.sunTarget);
    this.renderer.render(this.sunPass.scene, this.sunPass.camera);
    this.renderer.setRenderTarget(null);
    this.uniforms.uSunHours.value = this.sunTarget.texture;
  }

  // turn, tilt or zoom about the point in view, or carry that point across the ground by
  // `move`. Angles are in radians: azimuth 0 looks north, polar 0 looks straight down.
  // Whatever is left out stays as it is
  swing({ azimuth, polar, distance, move }, duration = 450) {
    this.settle?.();
    this.settle = null;
    const target = this.controls.target;
    const anchor = target.clone();
    const from = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(target));
    const turn = azimuth === undefined ? 0 : THREE.MathUtils.euclideanModulo(azimuth - from.theta + Math.PI, 2 * Math.PI) - Math.PI;
    const tilt = (polar ?? from.phi) - from.phi;
    const zoom = (distance ?? from.radius) / from.radius;
    const place = (e) => {
      if (move) target.copy(anchor).addScaledVector(move, e);
      const s = new THREE.Spherical(from.radius * zoom ** e, from.phi + tilt * e, from.theta + turn * e);
      this.camera.position.setFromSpherical(s).add(target);
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      place(1);
      this.tween = null;
      return;
    }
    const start = performance.now();
    this.tween = () => {
      const k = Math.min((performance.now() - start) / duration, 1);
      place(1 - Math.pow(1 - k, 3));
      if (k === 1) this.tween = null;
    };
  }

  project(x, y, z) {
    const v = new THREE.Vector3(x, y * this.uniforms.uExag.value, z).project(this.camera);
    const el = this.canvas;
    return {
      x: (v.x * 0.5 + 0.5) * el.clientWidth,
      y: (-v.y * 0.5 + 0.5) * el.clientHeight,
      visible: v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05,
      // ahead of the camera, though it may be off to one side of the frame
      front: v.z < 1,
    };
  }

  // metres per css pixel at the orbit target, for the scale bar
  metresPerPixel() {
    const d = this.camera.position.distanceTo(this.controls.target);
    const h = 2 * d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return h / this.canvas.clientHeight;
  }

  // compass bearing the camera looks toward, 0 = north
  heading() {
    const dx = this.controls.target.x - this.camera.position.x;
    const dz = this.controls.target.z - this.camera.position.z;
    return (THREE.MathUtils.radToDeg(Math.atan2(dx, -dz)) + 360) % 360;
  }
}

function skirtGeometry(dem, widthM, depthM) {
  const { width: w, height: h, heights } = dem;
  const floor = dem.min - Math.max(150, (dem.max - dem.min) * 0.12);
  const pos = [];
  const edge = (i0, j0, di, dj, n) => {
    for (let k = 0; k < n - 1; k++) {
      const a = [i0 + di * k, j0 + dj * k];
      const b = [i0 + di * (k + 1), j0 + dj * (k + 1)];
      const pa = [(a[0] / (w - 1) - 0.5) * widthM, heights[a[1] * w + a[0]], (a[1] / (h - 1) - 0.5) * depthM];
      const pb = [(b[0] / (w - 1) - 0.5) * widthM, heights[b[1] * w + b[0]], (b[1] / (h - 1) - 0.5) * depthM];
      pos.push(...pa, pa[0], floor, pa[2], ...pb, ...pb, pa[0], floor, pa[2], pb[0], floor, pb[2]);
    }
  };
  edge(0, 0, 1, 0, w);
  edge(0, h - 1, 1, 0, w);
  edge(0, 0, 0, 1, h);
  edge(w - 1, 0, 0, 1, h);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
