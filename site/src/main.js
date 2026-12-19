import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "./style.css";
import * as THREE from "three";
import { Scene } from "./scene.js";
import { loadHeights, loadImage, heightAt, behindGround } from "./terrain.js";
import { stitch } from "./imagery.js";
import { Tiles } from "./tiles.js";
import { Lines, MAP_LINES, SKI_LINES, CLOSURE_LINES } from "./lines.js";
import { Winter, PROBLEMS, dayDate, BAND0_M } from "./winter.js";
import { Roses } from "./roses.js";
import { Strip, weatherLine } from "./strip.js";
import { renderFindings } from "./findings.js";
import { aboutHTML } from "./about.js";
import { Tour } from "./tour.js";
import { buildSearch } from "./search.js";
import { PathLayer, metresBetween, trace } from "./path.js";
import { buildMeasure } from "./measure.js";
import { buildTrack } from "./track.js";
import { ContourLabels } from "./contours.js";
import { sunAt, sunSamples, sunTimes, tempAt, clockLabel, timeLabel } from "./sun.js";
import { SUN_SAMPLES } from "./shaders.js";
import { Slide } from "./slide.js";
import { Flow } from "./flow.js";
import { Sweep } from "./sweep.js";
import { MIN_SHARE, evenCells, flagList, flaggedShare, nextWhere, peakCells } from "./flags.js";

const BASE = import.meta.env.BASE_URL;
const R = 6378137;
const FT = 3.28084;
const REGION_EXAG = 2.2;
const PEAK_EXAG = 1.0;
const $ = (id) => document.getElementById(id);

const LAYERS = [
  { key: "relief", name: "Painted relief", sw: "linear-gradient(135deg, #d9d09c 0 55%, #5d6f8f 55%)" },
  { key: "imagery", name: "Satellite", hint: "USGS National Map imagery", sw: "linear-gradient(135deg, #5d6248 0 40%, #9a9478 40% 70%, #3f4733 70%)" },
  { key: "topo", name: "USGS topo", hint: "USGS National Map topo", sw: "repeating-linear-gradient(160deg, #f4f1e6 0 3px, #b07a4a 3px 4px)" },
  { key: "lidar", name: "Lidar hillshade", hint: "USGS 3DEP lidar, 1 m where flown, in peak views and round Mt. Baldy. Elsewhere on the three-ranges map the same grey shading is worked out from the terrain", sw: "linear-gradient(135deg, #f2f2ee 0 45%, #3a3d48 45%)" },
  { key: "slope", name: "Slope angle", sw: "linear-gradient(90deg, #f6e58d 0 25%, #f0932b 25% 50%, #d63031 50% 75%, #6c1d6f 75%)" },
  { key: "aspect", name: "Aspect", sw: "conic-gradient(#e3a46a, #a6c36f, #6fb7a8, #8f8fd0, #e3a46a)" },
  { key: "sun", name: "Hours of sun", hint: "Hours of direct sun on the date in view if the sky were clear, with the terrain's own shadows", sw: "linear-gradient(90deg, #23305e, #2c6f8e, #2fa187, #8fca5a, #f6e663)" },
];

const OVERPRINTS = [
  { key: "off", name: "None" },
  { key: "all", name: "Main problem", sw: "conic-gradient(var(--p-storm) 0 25%, var(--p-wind) 0 50%, var(--p-wet) 0 75%, var(--p-persistent) 0)" },
  ...Object.entries(PROBLEMS).map(([key, name]) => ({ key, name, sw: `var(--p-${key})` })),
  { key: "freeze", name: "Freeze-thaw", sw: "linear-gradient(90deg, var(--ft-cycle) 0 34%, var(--ft-corn) 0 67%, var(--ft-ice) 0)" },
];

// ?embed leaves only the map and its layer switches, for framing in another page
document.documentElement.classList.toggle("embed", new URLSearchParams(location.search).has("embed"));

const state = { peak: null, view: null, layer: "relief", over: "all", snow: true, contours: true, roads: false, trails: false, routes: false, ski: false, summits: false, places: false, incidents: false, backcountry: false, closure: false, cam: null, winter: "typical", day: null };
let meta;
let winters;
let model;
let scene;
let roses;
let sweep;
let strip;
let tour;
let paths;
let measure;
let track;
let current;
let contourLabels;
let loadToken = 0;
let abort = null;
const texCache = new Map();
const markers = new Map();

function merc(lat, lon) {
  return [R * THREE.MathUtils.degToRad(lon), R * Math.log(Math.tan(Math.PI / 4 + THREE.MathUtils.degToRad(lat) / 2))];
}

function unmerc(mx, my) {
  return [THREE.MathUtils.radToDeg(2 * Math.atan(Math.exp(my / R)) - Math.PI / 2), THREE.MathUtils.radToDeg(mx / R)];
}

function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has("p") && meta.peaks.some((p) => p.slug === h.get("p"))) state.peak = h.get("p");
  if (LAYERS.some((l) => l.key === h.get("l"))) state.layer = h.get("l");
  if (OVERPRINTS.some((o) => o.key === h.get("o"))) state.over = h.get("o");
  if (h.has("s")) state.snow = h.get("s") !== "0";
  state.contours = h.get("e") !== "0";
  state.roads = h.get("r") === "1";
  state.trails = h.get("t") === "1";
  state.routes = h.get("x") === "1";
  state.ski = h.get("k") === "1";
  state.summits = h.get("n") === "1";
  state.places = h.get("a") === "1";
  state.incidents = h.get("i") === "1";
  state.backcountry = h.get("b") === "1";
  // the routes exist to stay outside the closed area, so a link with them on shows it too
  // unless it says otherwise
  state.closure = h.has("z") ? h.get("z") === "1" : routesOn();
  const cam = (h.get("c") || "").split("_");
  if (cam.length === 5 && cam.every((v) => v !== "" && Number.isFinite(Number(v)))) state.cam = cam.map(Number);
  if (["bowl", "flow"].includes(h.get("v"))) state.view = h.get("v");
  if (Object.hasOwn(winters, h.get("w") ?? "")) state.winter = h.get("w");
  const d = parseInt(h.get("d"), 10);
  if (d >= 0 && d < meta.days) state.day = d;
}

let hashTimer = null;
function writeHash() {
  if (hashTimer) return;
  hashTimer = setTimeout(() => {
    hashTimer = null;
    const h = new URLSearchParams();
    if (state.peak) h.set("p", state.peak);
    h.set("l", state.layer);
    h.set("o", state.over);
    if (!state.snow) h.set("s", "0");
    if (!state.contours) h.set("e", "0");
    if (state.roads) h.set("r", "1");
    if (state.trails) h.set("t", "1");
    if (state.routes) h.set("x", "1");
    if (state.ski) h.set("k", "1");
    if (state.summits) h.set("n", "1");
    if (state.places) h.set("a", "1");
    if (state.incidents) h.set("i", "1");
    if (state.backcountry) h.set("b", "1");
    // nothing to say about the hatching once the order has ended
    if (closureOn()) h.set("z", "1");
    else if (routesOn() && Date.now() < CLOSURE_ENDS) h.set("z", "0");
    if (state.view) h.set("v", state.view);
    if (roamed && current?.kind === "region") h.set("c", camString());
    h.set("w", state.winter);
    h.set("d", state.day);
    history.replaceState(null, "", `#${h}`);
  }, 300);
}

function status(text, error = false) {
  const s = $("status");
  s.textContent = text;
  s.classList.toggle("error", error);
}

async function getJSON(name, signal) {
  const res = await fetch(`${BASE}data/${name}`, { signal });
  if (!res.ok) throw new Error(`data/${name} answered ${res.status}`);
  return res.json();
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function applyPaper() {
  scene.setPaper(cssVar("--paper"), cssVar("--side"), cssVar("--ink"));
}


function buildIndex() {
  const list = $("index-list");
  const areas = new Map();
  for (const p of meta.peaks) {
    if (!areas.has(p.area)) areas.set(p.area, []);
    areas.get(p.area).push(p);
  }
  for (const [area, peaks] of areas) {
    const h = document.createElement("h3");
    h.textContent = area;
    const ul = document.createElement("ul");
    for (const p of peaks) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.slug = p.slug;
      b.innerHTML = `<span>${p.name}</span><span>${p.stats.summit_ft.toLocaleString()}</span>`;
      b.addEventListener("click", () => {
        closePanels();
        goPeak(p.slug);
      });
      b.addEventListener("pointerenter", () => hoverPeak(p.slug, true));
      b.addEventListener("pointerleave", () => hoverPeak(p.slug, false));
      li.append(b);
      ul.append(li);
    }
    list.append(h, ul);
  }
  $("region-link").addEventListener("click", () => {
    closePanels();
    goRegion();
  });
}

function hoverPeak(slug, on) {
  markers.get(slug)?.el.classList.toggle("hover", on);
  document.querySelector(`.index button[data-slug="${slug}"]`)?.classList.toggle("hover", on);
}

function option(group, item, checked, onChange) {
  const label = document.createElement("label");
  label.className = "opt";
  label.innerHTML = `<input type="radio" name="${group}" value="${item.key}"><span class="sw"></span><span class="name">${item.name}</span>`;
  if (item.hint) label.title = item.hint;
  const input = label.querySelector("input");
  input.checked = checked;
  if (item.sw) label.querySelector(".sw").style.background = item.sw;
  input.addEventListener("change", () => onChange(item.key));
  return label;
}

function buildControls() {
  const layers = $("layers");
  for (const l of LAYERS) layers.append(option("layer", l, l.key === state.layer, setLayer));
  const ov = $("overprints");
  for (const o of OVERPRINTS) ov.append(option("over", o, o.key === state.over, setOverprint));
  $("snow").checked = state.snow;
  $("snow").addEventListener("change", (e) => {
    state.snow = e.target.checked;
    scene.setSnow(state.snow);
    writeHash();
  });
  $("sharp").checked = sharp;
  $("sharp").addEventListener("change", (e) => {
    sharp = e.target.checked;
    try {
      localStorage.setItem("sharp", sharp ? "1" : "0");
    } catch {
      // private browsing: the choice lasts for this visit
    }
    tiles?.setSharp(sharp);
  });
  $("contours").addEventListener("change", (e) => {
    state.contours = e.target.checked;
    scene.setContours(state.contours);
    writeHash();
  });
  for (const name in EXTRAS) {
    $(name).addEventListener("change", (e) => {
      state[name] = e.target.checked;
      showExtras(name);
    });
  }
  for (const key of ["roads", "trails", "routes", "ski"]) {
    $(key).addEventListener("change", (e) => {
      state[key] = e.target.checked;
      // the routes come with the area they avoid, which its own switch can then take away
      if (key === "routes" && routesOn()) state.closure = true;
      setLines();
    });
  }
  $("closure-switch").addEventListener("change", (e) => {
    state.closure = e.target.checked;
    setLines();
  });
  const wb = $("winters");
  for (const w of Object.values(winters)) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.key = w.key;
    b.textContent = w.label.replace(" winter", "");
    b.title = `${w.label}: ${w.raw.percentile}th percentile snowfall of 400 simulated winters`;
    b.addEventListener("click", () => setWinter(w.key));
    wb.append(b);
  }
  $("play").addEventListener("click", () => (playing ? stop() : play()));
  $("speed").addEventListener("change", (e) => (speed = Number(e.target.value)));

  for (const [tab, target] of [["tab-index", "index"], ["tab-legend", "legend"]]) {
    $(tab).addEventListener("click", () => setTab(target));
  }
  setTab("legend");
}

function setTab(name) {
  $("sheet").dataset.tab = name;
  $("tab-index").setAttribute("aria-selected", name === "index");
  $("tab-legend").setAttribute("aria-selected", name === "legend");
}

function syncControls() {
  for (const i of document.querySelectorAll('input[name="layer"]')) {
    i.checked = i.value === state.layer;
  }
  for (const i of document.querySelectorAll('input[name="over"]')) i.checked = i.value === state.over;
  $("snow").checked = state.snow;
  $("contours").checked = state.contours;
  $("roads").checked = state.roads;
  $("trails").checked = state.trails;
  $("routes").checked = state.routes;
  $("routes-toggle").hidden = Boolean(state.peak) && state.peak !== "baldy";
  $("route-note").hidden = !routesOn();
  $("ski").checked = state.ski;
  $("summits").checked = state.summits;
  $("places").checked = state.places;
  $("place-key").hidden = !state.places;
  $("incidents").checked = state.incidents;
  $("incident-key").hidden = !state.incidents;
  if (!state.incidents && incidentAt != null) showIncident(null);
  $("backcountry").checked = state.backcountry;
  $("run-key").hidden = !state.backcountry;
  if (!state.backcountry && runAt != null) showRun(null);
  $("closure-switch").checked = closureOn();
  $("closure-toggle").hidden = Date.now() >= CLOSURE_ENDS;
  $("closure-key").hidden = !closureOn();
  $("ski-key").hidden = !state.ski;
  $("sun-key").hidden = state.layer !== "sun";
  // that layer is a reading of the bare ground, so snow is not drawn over it
  $("snow").disabled = state.layer === "sun";
  for (const b of document.querySelectorAll("#winters button")) b.setAttribute("aria-checked", b.dataset.key === state.winter);
  for (const b of document.querySelectorAll(".index li button")) b.setAttribute("aria-current", b.dataset.slug === state.peak);
  $("region-link").setAttribute("aria-current", !state.peak);
}


async function lidarTexture(place, signal) {
  const key = `${place.id}:lidar`;
  if (!texCache.has(key)) {
    const img = await loadImage(place.lidarUrl, signal);
    texCache.set(key, scene.finishTexture(new THREE.Texture(img), THREE.NoColorSpace));
  }
  return texCache.get(key);
}

// textures are cached per place; the cache key and the bbox both come from the place
// on screen, so a slow download can never land on the wrong one
async function texture(kind) {
  const place = current;
  if (kind === "lidar") return lidarTexture(place, abort.signal);
  const key = `${place.id}:${kind}`;
  if (texCache.has(key)) return texCache.get(key);
  const bbox = place.bbox;
  const region = place.kind === "region";
  const w = region ? 2560 : 2048;
  const h = region ? Math.round((w * (bbox[3] - bbox[1])) / (bbox[2] - bbox[0])) : 2048;
  const zoom = place.id === "runout" ? 15 : { region: 11, peak: 15, detail: 16 }[place.kind];
  const res = await stitch(kind, bbox, zoom, w, h, abort.signal);
  if (res.missing) status(`${res.missing} of ${res.total} USGS map tiles didn't load, so parts of this layer are blank.`, true);
  const tex = scene.finishTexture(new THREE.CanvasTexture(res.canvas), THREE.SRGBColorSpace);
  texCache.set(key, tex);
  return tex;
}

// peak and close-up textures are 2048 px each; let them go when the place is left
function dropTextures(place) {
  if (!place || place.kind === "region") return;
  for (const [key, tex] of texCache) {
    if (!key.startsWith(`${place.id}:`)) continue;
    tex?.dispose();
    texCache.delete(key);
  }
}

// names of the closed ski areas, from ski.json once the switch has been on
let skiAreas = [];

// more marks for the map, each kind from one file fetched the first time its switch is on:
// every other named summit, trailheads, campsites and the like, and avalanches on record
const EXTRAS = {
  summits: { what: "the named peaks", rows: [] },
  places: { what: "the trailheads and campsites", rows: [] },
  incidents: { what: "the recorded avalanches", rows: [] },
  backcountry: { what: "the backcountry ski runs", rows: [] },
};
const NAMED = ["summits", "places"];
const PLACE_NAMES = { trailhead: "Trailhead", parking: "Parking", camp: "Campsite", picnic: "Picnic site", hut: "Hut", ranger: "Ranger station" };

async function showExtras(name) {
  writeHash();
  syncControls();
  const x = EXTRAS[name];
  if (state[name] && !x.kinds) {
    try {
      const file = await (x.data ||= getJSON(`${name}.json`));
      x.rows = file[name];
      // only the places file sorts its rows into kinds; the empty list marks the others as loaded
      x.kinds = file.kinds || [];
    } catch (err) {
      x.data = null;
      status(`Couldn't load ${x.what} (${err.message}).`, true);
      return;
    }
  }
  if (current) placeMarkers();
  if (current && name === "backcountry") drawRuns();
}

// what the search box found last; it keeps its name on the map until the box is emptied
let found = null;

// every name the search box can find: the model's peaks at once, the rest from the files
// behind the Named peaks and Trailheads switches
let searchNote = "";
async function searchRows(peaks) {
  let summits;
  let places;
  try {
    [summits, places] = await Promise.all(NAMED.map((name) => (EXTRAS[name].data ||= getJSON(`${name}.json`))));
  } catch (err) {
    for (const name of NAMED) if (!EXTRAS[name].kinds) EXTRAS[name].data = null;
    searchNote = `Couldn't load the place names to search (${err.message}). The ${meta.peaks.length} peaks can still be found.`;
    status(searchNote, true);
    throw err;
  }
  // an earlier try's complaint, if it is still up
  if (searchNote && $("status").textContent === searchNote) status("");
  return [
    ...peaks,
    ...summits.summits.map(([name, lat, lon, ft]) => ({ name, kind: "summit", detail: `Summit, ${ft.toLocaleString()} ft`, lat, lon })),
    ...places.places.filter(([, name]) => name).map(([kind, name, lat, lon]) => ({ name, kind: places.kinds[kind], detail: PLACE_NAMES[places.kinds[kind]], lat, lon })),
  ];
}

function buildPlaceSearch() {
  const peaks = meta.peaks.map((p) => ({ name: p.name, kind: "peak", detail: `Peak sheet, ${p.stats.summit_ft.toLocaleString()} ft`, slug: p.slug }));
  buildSearch({
    box: $("search-box"),
    list: $("search-list"),
    rows: peaks,
    load: () => searchRows(peaks),
    pick(row) {
      closePanels();
      found = row.slug ? null : row;
      if (row.slug) goPeak(row.slug);
      else {
        if (current) placeMarkers();
        lookAt([row.lat, row.lon, 6000, 0, 38]);
      }
    },
    clear() {
      found = null;
      if (current) placeMarkers();
    },
  });
}

// the backcountry run whose card is open, as its place in the list
let runAt = null;

// Open one backcountry run's card, or close it with null
function showRun(i) {
  runAt = i;
  $("run-card").hidden = i == null;
  for (const [key, m] of markers) {
    if (key === `run:${i}`) m.el.setAttribute("aria-current", "true");
    else if (key.startsWith("run:")) m.el.removeAttribute("aria-current");
  }
  if (i == null) return;
  const run = EXTRAS.backcountry.rows[i];
  const row = (name, value) => `<dt>${name}</dt><dd>${value}</dd>`;
  $("run-title").textContent = run.name;
  $("run-peak").textContent = run.peak;
  $("run-stats").innerHTML =
    row("Top", `${run.top_ft.toLocaleString()} ft`) +
    row("Bottom", `${run.bottom_ft.toLocaleString()} ft`) +
    row("Drop", `${run.drop_ft.toLocaleString()} ft`) +
    row("Length", `${(run.length_m / 1000).toFixed(2)} km`) +
    row("Steepest 100 m", `${run.steepest_deg}°`);
  $("run-what").textContent = run.what;
  $("run-placed").textContent = `${run.placed} The line is the fall line computed on this map's terrain, not a track. It says nothing about snow, conditions or safety.`;
  const links = run.sources.flatMap((s, k) => {
    const a = document.createElement("a");
    a.href = s.url;
    a.textContent = s.name;
    return k ? [", ", a] : [a];
  });
  $("run-sources").replaceChildren("From ", ...links, ".");
  $("run-card").scrollIntoView({ block: "nearest" });
}

// the backcountry runs' lines, laid on whatever ground is in view
function drawRuns() {
  const rows = state.backcountry ? EXTRAS.backcountry.rows : [];
  paths.set("backcountry", rows.length ? trace(rows.map((run) => run.line), groundFor).samples : null);
}

// the recorded avalanche whose account is open, as its place in the list
let incidentAt = null;
const LONG_DATE = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

// some accounts give only the year
function incidentDate(it) {
  return it.date.length > 4 ? LONG_DATE.format(new Date(`${it.date}T00:00:00Z`)) : it.date;
}

// Open the account of one recorded avalanche, or close it with null. `go` takes the
// three-ranges map to the spot; a click on a diamond does not need it
function showIncident(i, go = false) {
  const rows = EXTRAS.incidents.rows;
  incidentAt = i;
  $("incident-card").hidden = i == null;
  for (const [key, m] of markers) {
    if (key === `incident:${i}`) m.el.setAttribute("aria-current", "true");
    else if (key.startsWith("incident:")) m.el.removeAttribute("aria-current");
  }
  if (i == null) return;
  const it = rows[i];
  $("incident-title").textContent = it.title;
  $("incident-date").textContent = incidentDate(it);
  $("incident-what").textContent = it.what;
  $("incident-where").textContent = it.where;
  const links = it.sources.flatMap((s, k) => {
    const a = document.createElement("a");
    a.href = s.url;
    a.textContent = s.name;
    return k ? [", ", a] : [a];
  });
  $("incident-sources").replaceChildren("Reported by ", ...links, ".");
  $("incident-earlier").disabled = i === 0;
  $("incident-later").disabled = i === rows.length - 1;
  // a button that has just gone dead under the keyboard hands on to its opposite
  if (document.activeElement?.disabled) $(i ? "incident-earlier" : "incident-later").focus();
  // on a phone the card is under the map, out of sight of whatever opened it
  $("incident-card").scrollIntoView({ block: "nearest" });
  if (!go) return;
  // where the card lies over the map, look a little west so the diamond comes out beside it
  const aside = matchMedia("(min-width: 861px)").matches ? 0.008 : 0;
  lookAt([it.lat, it.lon - aside, 5000, 0, 38]);
}

function buildIncidents() {
  $("incident-earlier").addEventListener("click", () => showIncident(incidentAt - 1, true));
  $("incident-later").addEventListener("click", () => showIncident(incidentAt + 1, true));
  $("incident-close").addEventListener("click", () => showIncident(null));
  // the latest first, since that is the one a visitor is likeliest to have heard of
  $("incident-tour").addEventListener("click", () => {
    const n = EXTRAS.incidents.rows.length;
    if (n) showIncident(n - 1, true);
    // not loaded: ask again, which says so if it fails
    else showExtras("incidents");
  });
}

// The Palm Springs Aerial Tramway is drawn wherever it is on the sheet, whatever is switched
// on. Among the ski lifts it read as one. Only the three-ranges map reaches it
let tram = null;

async function loadTram() {
  try {
    tram = await getJSON("tram.json");
  } catch (err) {
    status(`Couldn't load the tramway's line (${err.message}).`, true);
    return;
  }
  if (!current) return;
  drawTram();
  placeMarkers();
}

function drawTram() {
  paths.set("tram", tram ? trace([tram.line], groundFor).samples : null);
}

// the canvases of lines the map can drape: roads and trails in one, ski runs in another and
// the closed area in a third
const OVERLAYS = {
  lines: { files: ["lines.json"], style: MAP_LINES, what: "the trails and roads" },
  ski: { files: ["ski.json"], style: SKI_LINES, what: "the ski runs" },
  closure: { files: ["routes.json"], style: CLOSURE_LINES, what: "the closure area" },
};
// one fetch for a file that two overlays read
const lineFiles = {};

function drape(name) {
  const place = current;
  const key = `${place.id}:${name}`;
  if (!texCache.has(key)) {
    const w = place.kind === "region" ? 4096 : 2048;
    const h = Math.round((w * (place.bbox[3] - place.bbox[1])) / (place.bbox[2] - place.bbox[0]));
    const canvas = OVERLAYS[name].lines.draw(place.bbox, w, h);
    texCache.set(key, canvas && scene.finishTexture(new THREE.CanvasTexture(canvas), THREE.NoColorSpace));
  }
  scene.setOverlay(name, texCache.get(key));
  tiles?.setOverlay(name, OVERLAYS[name].lines);
}

// The routes all start from Mt. Baldy's closure. Its own sheet holds their upper ends and the
// three-ranges map holds all of them; on another peak's sheet they would be stray ends
function routesOn() {
  return state.routes && (!state.peak || state.peak === "baldy");
}

// the numbered routes round the closure, once their switch has been on
let closureRoutes = null;

// each route in its own colour with its number on it, laid on whatever ground is in view
// a colour light enough that white figures on it are hard to read
function pale(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140;
}

function drawRoutes() {
  for (const r of closureRoutes || []) {
    const look = { colour: r.colour, badge: r.num, title: `${r.num}. ${r.name}`, dark: pale(r.colour), hide: true, dash: /schematic|gray area/.test(r.name) ? "1 7" : null };
    paths.set(`route r${r.num}`, routesOn() ? trace(r.lines, groundFor).samples : null, false, look);
  }
}

function listRoutes() {
  $("route-list").replaceChildren(...closureRoutes.map((r) => {
    const li = document.createElement("li");
    const swatch = document.createElement("i");
    swatch.style.background = r.colour;
    swatch.classList.toggle("dark", pale(r.colour));
    swatch.textContent = r.num;
    li.append(swatch, r.name);
    return li;
  }));
}

// The closed area is hatched while its switch in the legend is on. Never once the order has run out
function closureOn() {
  return Date.now() < CLOSURE_ENDS && state.closure;
}

// an overlay's files are only fetched the first time one of its switches is turned on
async function setLines() {
  scene.showLines(state.roads, state.trails);
  scene.showSki(state.ski);
  scene.showClosure(closureOn());
  writeHash();
  syncControls();
  const place = current;
  // the switches work before the first sheet has loaded, when there is nothing to drape
  if (!place) return;
  const wanted = { lines: state.roads || state.trails, ski: state.ski, closure: closureOn() };
  for (const [name, o] of Object.entries(OVERLAYS)) {
    if (!wanted[name]) continue;
    try {
      // awaited first, so two calls that overlap end up sharing one set of lines
      const sets = await (o.data ||= Promise.all(o.files.map((f) => (lineFiles[f] ||= getJSON(f)))));
      o.lines ||= new Lines(sets, o.style);
      if (name === "ski") skiAreas = sets[0].areas ?? [];
    } catch (err) {
      o.data = null;
      for (const f of o.files) delete lineFiles[f];
      status(`Couldn't load ${o.what} (${err.message}).`, true);
      continue;
    }
    if (place === current) drape(name);
  }
  if (routesOn() && !closureRoutes) {
    try {
      closureRoutes = (await (lineFiles["routes.json"] ||= getJSON("routes.json"))).routes;
      listRoutes();
    } catch (err) {
      delete lineFiles["routes.json"];
      status(`Couldn't load the routes (${err.message}).`, true);
    }
  }
  if (place !== current) return;
  drawRoutes();
  // the ski area names come and go with their switch
  placeMarkers();
}

const LAYER_SOURCE = { imagery: "USGS satellite imagery", topo: "the USGS topo map", lidar: "the 3DEP lidar hillshade" };

async function setLayer(key) {
  state.layer = key;
  scene.setLayer(key);
  tiles?.setLayer(key);
  writeHash();
  syncControls();
  // the three-ranges sheet has no lidar hillshade of its own; the shader shades it from the terrain
  if (!LAYER_SOURCE[key] || (key === "lidar" && !current?.lidarUrl)) {
    scene.setTexture(null);
    return;
  }
  const token = loadToken;
  status(`Loading ${LAYER_SOURCE[key]}...`);
  try {
    const place = current;
    const tex = await texture(key);
    if (token !== loadToken || state.layer !== key || place !== current) return;
    scene.setTexture(tex);
    if (!$("status").classList.contains("error")) status("");
  } catch (err) {
    if (err.name === "AbortError") return;
    scene.setTexture(null);
    status(`Couldn't load ${LAYER_SOURCE[key]} (${err.message}). Showing the map without it.`, true);
  }
}

function setOverprint(key) {
  state.over = key;
  scene.setOverprint(key);
  $("clock").classList.toggle("thaw", key === "freeze");
  writeHash();
  syncControls();
}


let playing = false;
let speed = 5;
let lastTick = 0;
let acc = 0;

function viewBands() {
  if (!state.peak) return 5;
  return meta.band_edges_m.filter((e, i) => i < 5 && e < summitM()).length;
}

function setWinter(key) {
  if (jumpNote && $("status").textContent === jumpNote) status("");
  state.winter = key;
  strip.setWinter(winters[key], viewBands());
  setDay(state.day);
  syncControls();
}

function setDay(d) {
  const w = winters[state.winter];
  state.day = Math.max(0, Math.min(w.days - 1, d));
  const [A, B] = w.textures(state.day);
  scene.setGrid(A, B);
  $("dayline").innerHTML = weatherLine(w, state.day);
  if (current?.id === "bowl") planSlide();
  if (clock.on) scene.setSun(sunAt(state.day, clock.hour));
  showSun();
  roses.update(w, state.day, state.peak ? summitM() : null);
  strip.setDay(state.day);
  writeHash();
}

function summitM() {
  return peakBy(state.peak).stats.summit_ft / FT;
}

function play() {
  if (state.day >= meta.days - 1) setDay(0);
  clock.running = false;
  clockIcon();
  playing = true;
  acc = 0;
  lastTick = performance.now();
  $("play-icon").setAttribute("d", "M3 2 H6.5 V14 H3 Z M9.5 2 H13 V14 H9.5 Z");
  $("play").setAttribute("aria-label", "Pause winter");
}

function stop() {
  playing = false;
  $("play-icon").setAttribute("d", "M4 2 L13 8 L4 14 Z");
  $("play").setAttribute("aria-label", "Play winter");
}

let lastFrame = performance.now();
function tick() {
  const t = performance.now();
  tickClock(Math.min((t - lastFrame) / 1000, 0.1));
  tickSlide(Math.min((t - lastFrame) / 1000, 0.25));
  lastFrame = t;
  if (!playing) return;
  const now = performance.now();
  // cap one frame's step so a stalled or hidden tab doesn't jump weeks ahead
  acc += Math.min((now - lastTick) / 1000, 0.25) * speed;
  lastTick = now;
  if (acc >= 1) {
    const step = Math.floor(acc);
    acc -= step;
    if (state.day + step >= meta.days - 1) {
      setDay(meta.days - 1);
      stop();
    } else setDay(state.day + step);
  }
}


const clock = { on: false, running: false, hour: 7 };
const CLOCK_HOURS_PER_SECOND = 2.4;

function setClock(on) {
  clock.on = on;
  $("clock-toggle").setAttribute("aria-pressed", on);
  $("clock-body").hidden = !on;
  if (!on) {
    clock.running = false;
    clockIcon();
  }
  scene.setSun(on ? sunAt(state.day, clock.hour) : null);
}

function setHour(h) {
  clock.hour = h;
  $("clock-hour").value = h;
  $("clock-label").textContent = clockLabel(h);
  if (clock.on) scene.setSun(sunAt(state.day, h));
  showSun();
}

// a point on the sun dial: the horizon is the rim, straight overhead the middle, north at the top
function dialPoint(dir) {
  const r = 44 * (1 - Math.asin(dir.y) / (Math.PI / 2));
  const az = Math.atan2(dir.x, -dir.z);
  return `${(r * Math.sin(az)).toFixed(1)} ${(-r * Math.cos(az)).toFixed(1)}`;
}

// the clock panel's reading of the day: when the sun is up, where it goes, and how cold it is
function showSun() {
  if (state.day == null) return;
  const { rise, set } = sunTimes(state.day);
  const track = [];
  for (let i = 0; i <= 24; i++) track.push(dialPoint(sunAt(state.day, rise + ((set - rise) * i) / 24).dir));
  $("sun-track").setAttribute("d", `M${track.join(" L")}`);
  const now = sunAt(state.day, clock.hour).dir;
  $("sun-dot").toggleAttribute("hidden", now.y <= 0);
  $("sun-dot").setAttribute("transform", `translate(${dialPoint(now)})`);
  const temp = Math.round(tempAt(winters[state.winter].w, state.day, clock.hour, meta.z_ref_m, meta));
  $("sun-times").textContent = `Sun up ${timeLabel(rise)} to ${timeLabel(set)}, solar time. ${temp} °C at 8,500 ft now, simulated.`;
}

// the hours-of-sun layer is worked out for one sheet and one date, so it is redone when either
// changes: at once for a new sheet, a few times a second at most while the winter plays
let sunFor = "";
let sunAtMs = 0;
function sunLayer() {
  const key = `${current?.id}:${state.day}`;
  if (state.layer !== "sun" || !current || key === sunFor) return;
  if (sunFor.startsWith(`${current.id}:`) && performance.now() - sunAtMs < 300) return;
  sunFor = key;
  sunAtMs = performance.now();
  const { dirs, hours } = sunSamples(state.day, SUN_SAMPLES);
  scene.sunHours(dirs, hours);
}

function clockIcon() {
  $("clock-icon").setAttribute("d", clock.running ? "M3 2 H6.5 V14 H3 Z M9.5 2 H13 V14 H9.5 Z" : "M4 2 L13 8 L4 14 Z");
  $("clock-play").setAttribute("aria-label", clock.running ? "Stop the clock" : "Run the clock");
}

// the clock runs dawn to dusk, then rolls on to the next simulated day
function tickClock(dt) {
  if (!clock.running) return;
  let h = clock.hour + dt * CLOCK_HOURS_PER_SECOND;
  if (h > 21) {
    h = 5;
    if (state.day >= meta.days - 1) {
      clock.running = false;
      clockIcon();
    } else setDay(state.day + 1);
  }
  setHour(h);
}

function buildClock() {
  $("clock-toggle").addEventListener("click", () => setClock(!clock.on));
  $("clock-hour").addEventListener("input", (e) => setHour(Number(e.target.value)));
  $("clock-play").addEventListener("click", () => {
    clock.running = !clock.running;
    if (clock.running) stop();
    clockIcon();
  });
  $("clock").classList.toggle("thaw", state.over === "freeze");
  setHour(clock.hour);
}


function peakBy(slug) {
  return meta.peaks.find((p) => p.slug === slug);
}

// where the camera is over the region sheet, for the link: the point it turns about as
// latitude and longitude, then its distance in metres, compass heading and tilt from overhead
function camString() {
  const cam = scene.camera.position;
  const target = scene.controls.target;
  const dist = cam.distanceTo(target);
  const [lat, lon] = current.latLon(target.x, target.z);
  const tilt = THREE.MathUtils.radToDeg(Math.acos((cam.y - target.y) / dist));
  return [lat.toFixed(4), lon.toFixed(4), Math.round(dist), Math.round(scene.heading()), Math.round(tilt)].join("_");
}

function camFrom([lat, lon, dist, heading, tilt]) {
  const c = scene.controls;
  const d = THREE.MathUtils.clamp(dist, c.minDistance, c.maxDistance);
  const t = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(tilt, 0, THREE.MathUtils.radToDeg(c.maxPolarAngle)));
  const h = THREE.MathUtils.degToRad(heading);
  const at = current.pos(lat, lon);
  const target = new THREE.Vector3(at.x, at.y * regionExag(d), at.z);
  const back = new THREE.Vector3(-Math.sin(t) * Math.sin(h), Math.cos(t), Math.sin(t) * Math.cos(h));
  return { pos: target.clone().addScaledVector(back, d), target };
}

function regionPlace(dem) {
  const r = meta.region;
  const k = r.size_m[0] / (r.bbox[2] - r.bbox[0]);
  const cx = (r.bbox[0] + r.bbox[2]) / 2;
  const cy = (r.bbox[1] + r.bbox[3]) / 2;
  return {
    latLon: (x, z) => unmerc(x / k + cx, cy - z / k),
    kind: "region",
    id: "region",
    bbox: r.bbox,
    dem,
    exag: REGION_EXAG,
    width: r.size_m[0],
    depth: r.size_m[1],
    pos(lat, lon) {
      const [mx, my] = merc(lat, lon);
      const u = (mx - r.bbox[0]) / (r.bbox[2] - r.bbox[0]);
      const v = (r.bbox[3] - my) / (r.bbox[3] - r.bbox[1]);
      return new THREE.Vector3((mx - cx) * k, heightAt(dem, u, v), -(my - cy) * k);
    },
  };
}

function peakPlace(p, dem) {
  const b = p.bbox;
  const k = p.size_m / (b[2] - b[0]);
  const cx = (b[0] + b[2]) / 2;
  const cy = (b[1] + b[3]) / 2;
  return {
    latLon: (x, z) => unmerc(x / k + cx, cy - z / k),
    kind: "peak",
    id: p.slug,
    lidarUrl: `${BASE}data/lidar/${p.slug}.jpg`,
    bbox: b,
    dem,
    exag: PEAK_EXAG,
    width: p.size_m,
    depth: p.size_m,
    pos(lat, lon) {
      const [mx, my] = merc(lat, lon);
      const u = (mx - b[0]) / (b[2] - b[0]);
      const v = (b[3] - my) / (b[3] - b[1]);
      if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) return null;
      return new THREE.Vector3((mx - cx) * k, heightAt(dem, u, v), -(my - cy) * k);
    },
  };
}

// pull back far enough that the whole width fits, whatever shape the frame is
function fitDistance(width, depth) {
  const cam = scene.camera;
  const v = THREE.MathUtils.degToRad(cam.fov / 2);
  const h = Math.atan(Math.tan(v) * cam.aspect);
  return Math.max(width / 2 / Math.tan(h), depth / 2 / Math.tan(v));
}

// frame the 34 peaks, not the padded data box; a tall phone frame looks east so the
// long east-west line of ranges runs up the screen
function overviewCamera(place) {
  const pts = meta.peaks.map((p) => place.pos(p.lat, p.lon));
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  const w = Math.max(...xs) - Math.min(...xs);
  const d = Math.max(...zs) - Math.min(...zs);
  const target = new THREE.Vector3((Math.max(...xs) + Math.min(...xs)) / 2, 900 * place.exag, (Math.max(...zs) + Math.min(...zs)) / 2);
  const tall = scene.camera.aspect < 1;
  const dir = tall ? new THREE.Vector3(-0.55, 1.5, 0.08) : new THREE.Vector3(0, 1.6, 0.5);
  const dist = tall ? fitDistance(d * 1.35, w * 1.12) : fitDistance(w * 1.16, d * 1.65);
  return { pos: target.clone().add(dir.normalize().multiplyScalar(dist)), target };
}

function peakCamera(place, p) {
  const top = place.pos(p.lat, p.lon);
  const target = new THREE.Vector3(top.x, (top.y - 380) * place.exag, top.z);
  const tall = scene.camera.aspect < 1;
  const pos = target.clone().add(tall ? new THREE.Vector3(-1100, 8800, 5600) : new THREE.Vector3(-1700, 3800, 7400));
  return { pos, target };
}

function placeMarkers() {
  const box = $("markers");
  box.innerHTML = "";
  markers.clear();
  const major = new Set();
  if (current.kind === "region") {
    const best = new Map();
    for (const p of meta.peaks) if (!best.has(p.area) || best.get(p.area).stats.summit_ft < p.stats.summit_ft) best.set(p.area, p);
    for (const p of best.values()) major.add(p.slug);
  }
  for (const p of meta.peaks) {
    const at = current.pos(p.lat, p.lon);
    if (!at) continue;
    const b = document.createElement("button");
    b.type = "button";
    const isMajor = current.kind === "peak" || major.has(p.slug);
    b.className = `marker${isMajor ? "" : " minor"}`;
    b.dataset.rank = (p.slug === state.peak ? 3e4 : 0) + (isMajor ? 2e4 : 0) + p.stats.summit_ft;
    const short = p.name.replace(" (San Antonio)", "");
    b.innerHTML = `<span>${short}</span>`;
    b.setAttribute("aria-label", `${p.name}, ${p.stats.summit_ft.toLocaleString()} ft`);
    if (p.slug === state.peak) b.setAttribute("aria-current", "true");
    b.addEventListener("click", () => goPeak(p.slug));
    b.addEventListener("pointerenter", () => hoverPeak(p.slug, true));
    b.addEventListener("pointerleave", () => hoverPeak(p.slug, false));
    box.append(b);
    markers.set(p.slug, { el: b, at });
  }
  const foundAt = found && current.pos(found.lat, found.lon);
  if (foundAt) {
    const el = document.createElement("div");
    const place = found.kind !== "summit";
    el.className = `marker found${place ? ` place place-${found.kind}` : ""}`;
    // ahead of every other name, so what was searched for is never the one left off
    el.dataset.rank = 6e4;
    const label = document.createElement("span");
    label.textContent = found.name;
    el.append(label);
    box.append(el);
    markers.set("found", { el, at: foundAt, place });
  }
  if (state.places) {
    const { rows, kinds } = EXTRAS.places;
    rows.forEach(([kind, name, lat, lon], i) => {
      const at = current.pos(lat, lon);
      if (!at) return;
      const el = document.createElement("div");
      el.className = `marker extra place place-${kinds[kind]}`;
      // after every summit, trailheads ahead of the rest
      // and among one kind, those with a name of their own ahead of those without
      el.dataset.rank = -3e4 - kind - (name ? 0 : 0.5);
      const label = document.createElement("span");
      label.textContent = name || PLACE_NAMES[kinds[kind]];
      el.append(label);
      box.append(el);
      markers.set(`place:${i}`, { el, at, extra: true, place: true });
    });
  }
  if (state.incidents) {
    EXTRAS.incidents.rows.forEach((it, i) => {
      const at = current.pos(it.lat, it.lon);
      if (!at) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "marker incident";
      // ahead of the minor peaks, and of two at one spot the later ahead of the earlier
      b.dataset.rank = 2.2e4 + i;
      b.innerHTML = `<span>${it.date.slice(0, 4)}</span>`;
      b.setAttribute("aria-label", `Recorded avalanche, ${incidentDate(it)}: ${it.title}`);
      if (i === incidentAt) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => showIncident(i));
      box.append(b);
      markers.set(`incident:${i}`, { el: b, at });
    });
  }
  // on the three-ranges map a run's name would sit on its peak's and take its clicks
  if (state.backcountry && current.kind !== "region") {
    EXTRAS.backcountry.rows.forEach((run, i) => {
      // halfway down the part of the line on this sheet, clear of the summit marker at its top
      const on = run.line.map((p) => current.pos(...p)).filter(Boolean);
      const at = on[Math.floor(on.length / 2)];
      if (!at) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "marker run";
      // ahead of the minor peaks, behind the recorded avalanches
      b.dataset.rank = 2.1e4 + i;
      const label = document.createElement("span");
      label.textContent = run.name;
      b.append(label);
      b.setAttribute("aria-label", `Backcountry ski run: ${run.name}, ${run.peak}`);
      if (i === runAt) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => showRun(i));
      box.append(b);
      markers.set(`run:${i}`, { el: b, at });
    });
  }
  if (state.summits) {
    EXTRAS.summits.rows.forEach(([name, lat, lon, ft], i) => {
      const at = current.pos(lat, lon);
      if (!at) return;
      const el = document.createElement("div");
      el.className = "marker extra";
      // after every peak the model covers, highest first among themselves
      el.dataset.rank = ft - 2e4;
      const label = document.createElement("span");
      label.textContent = `${name} `;
      const height = document.createElement("small");
      height.textContent = ft.toLocaleString();
      label.append(height);
      el.append(label);
      box.append(el);
      markers.set(`summit:${i}`, { el, at, extra: true });
    });
  }
  const tramAt = tram && current.pos(...tram.line[Math.floor(tram.line.length / 2)]);
  // its key in the legend goes with it, so the legend never describes what is not on the map
  $("tram-key").hidden = !tramAt;
  if (tramAt) {
    const el = document.createElement("div");
    el.className = "marker tram";
    // with the minor peaks: named wherever there is room for it
    el.dataset.rank = 1.2e4;
    const label = document.createElement("span");
    label.textContent = tram.name;
    el.append(label);
    box.append(el);
    markers.set("tram", { el, at: tramAt });
  }
  if (state.ski) skiAreas.forEach((area, i) => {
    const at = current.pos(area.lat, area.lon);
    if (!at) return;
    const el = document.createElement("div");
    el.className = "marker ski";
    // ahead of the minor peaks and every extra summit, so the name shows wherever there is room
    el.dataset.rank = 2.5e4;
    el.innerHTML = `<span>${area.label}</span>`;
    box.append(el);
    markers.set(`ski:${i}`, { el, at });
  });
  // new markers start at the sheet's own height, which sharper tiles may since have raised
  if (tiles) liftMarkers();
  markersMoved = true;
}

// greedy label placement: higher-ranked peaks place first; each label tries above its
// triangle, then to the right, then to the left, and stays hidden (until hovered or
// focused) only if all three would hit another label or a summit triangle
// With every switch on there are hundreds of markers and this is the costliest thing in a
// frame, so a map that is standing still only redoes it twice a second, for the readouts
// that labels have to keep clear of
let markersMoved = true;
let markerView = "";
let markersAt = 0;
function updateMarkers() {
  const cam = scene.camera;
  const view = `${cam.position.toArray()} ${cam.quaternion.toArray()} ${scene.uniforms.uExag.value} ${scene.canvas.clientWidth}x${scene.canvas.clientHeight} ${cam.aspect}`;
  const now = performance.now();
  if (!markersMoved && view === markerView && now - markersAt < 500) return;
  markersMoved = false;
  markerView = view;
  markersAt = now;
  const shown = [];
  for (const m of markers.values()) {
    const s = scene.project(m.at.x, m.at.y, m.at.z);
    // the sheet's own grid, not the finer tiles, as this runs for every marker in every frame the
    // map moves; a focused marker stays, so moving the map never takes the focus off it
    s.visible &&= m.el === document.activeElement || !behindGround(current.dem, current.width, current.depth, scene.uniforms.uExag.value, scene.camera.position, m.at);
    m.el.style.display = s.visible ? "" : "none";
    m.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
    m.s = s;
    if (s.visible) shown.push(m);
  }
  // the ground a marker's own mark takes: a summit triangle, or a place's larger symbol
  const triangle = (m) => (m.place ? { x0: m.s.x - 9, x1: m.s.x + 9, y0: m.s.y - 17, y1: m.s.y } : { x0: m.s.x - 6, x1: m.s.x + 6, y0: m.s.y - 10, y1: m.s.y });
  // an extra summit only takes up ground once it has found room for its name
  const boxes = shown.filter((m) => !m.extra).map(triangle);
  const triangles = boxes.length;
  // the map furniture in the frame counts as taken ground too
  const frame = $("frame").getBoundingClientRect();
  for (const id of ["scale", "exag", "sheet-note", "mapctl", "clock", "coords", "map-keys", "pathbox"]) {
    const r = $(id).getBoundingClientRect();
    if (r.width) boxes.push({ x0: r.left - frame.left, x1: r.right - frame.left, y0: r.top - frame.top, y1: r.bottom - frame.top });
  }
  // the embed view has no day line, and names may then run to the foot of the frame
  const dayline = $("dayline").parentElement;
  const dayTop = dayline.offsetParent ? dayline.offsetTop : frame.height;
  const inside = (r) => r.x0 >= 2 && r.x1 <= frame.width - 2 && r.y0 >= 2 && r.y1 <= dayTop - 2;
  const overlaps = (r, from) => boxes.some((b, i) => i >= from && r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0);
  const hit = (r) => !inside(r) || overlaps(r, 0);
  // an area's main peak may sit over a neighbour's triangle rather than lose its name
  const hitLabels = (r) => !inside(r) || overlaps(r, triangles);
  shown.sort((a, b) => b.el.dataset.rank - a.el.dataset.rank);
  for (const m of shown) {
    m.label ||= m.el.querySelector("span");
    m.w ||= m.label.offsetWidth;
    m.h ||= m.label.offsetHeight;
    const { x, y } = m.s;
    // a place's symbol is wider and taller than a triangle, so its name sits further out
    const out = m.place ? 3 : 0;
    const top = m.place ? 7 : 0;
    const side = m.w / 2 + 9 + out;
    // above the triangle: centred, or slid so the triangle sits under one end (for labels near an edge)
    const above = (up, dx) => ({
      dx,
      dy: -up,
      lead: up,
      r: { x0: x + dx - m.w / 2 - 2, x1: x + dx + m.w / 2 + 2, y0: y - 12 - top - m.h - up, y1: y - 11 - top - up },
      line: up ? { x0: x - 1, x1: x + 1, y0: y - 11 - up, y1: y - 11 } : null,
    });
    const slide = m.w / 2 - 6;
    const spots = [
      above(0, 0),
      { dx: side, dy: m.h - 1, r: { x0: x + 7 + out, x1: x + 9 + out + m.w, y0: y - top - m.h - 1, y1: y - top + 1 } },
      { dx: -side, dy: m.h - 1, r: { x0: x - 9 - out - m.w, x1: x - 7 - out, y0: y - top - m.h - 1, y1: y - top + 1 } },
    ];
    // there can be hundreds of extra summits, so those stop at the three nearest places
    if (!m.extra) spots.push(above(0, -slide), above(0, slide), ...[16, 32, 48].flatMap((up) => [above(up, 0), above(up, -slide), above(up, slide)]));
    const major = m.el.dataset.rank >= 2e4;
    // a leader may run down through its own cluster's triangles, but never through a name
    const spot =
      spots.find((c) => !hit(c.r) && !(c.line && hitLabels(c.line))) ||
      (major ? spots.find((c) => !hitLabels(c.r) && !(c.line && hitLabels(c.line))) : null);
    m.el.classList.toggle("nolabel", !spot);
    m.label.style.transform = spot ? `translate(${spot.dx}px, ${spot.dy}px)` : "";
    m.el.style.setProperty("--lead", `${spot?.lead || 0}px`);
    m.el.style.setProperty("--lead-x", `${-(spot?.dx || 0)}px`);
    if (spot) boxes.push(spot.r);
    if (spot && m.extra) boxes.push(triangle(m));
    if (spot?.line) boxes.push(spot.line);
  }
}

const NICE = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000];
// Forest Order 05-01-26-16 closes the Mt. Baldy area from 21 December 2026 through 20 January 2027.
// The switch for hatching the closed area is offered until the order runs out
const CLOSURE_STARTS = new Date(2026, 11, 21);
const CLOSURE_ENDS = new Date(2027, 0, 21);
// The area can be closed again at short notice, so once the order is over the notice says it is
// open and to keep watch. It stays until it is dismissed, or the winter is over
const WATCH_ENDS = new Date(2027, 4, 1);

function closureNotice(now) {
  if (now < CLOSURE_STARTS) {
    return ["Mt. Baldy closes on Dec 21.",
      "Forest Order 05-01-26-16 closes the area, on trail and off, from Dec 21, 2026 through Jan 20, 2027. The dates can change."];
  }
  if (now < CLOSURE_ENDS) {
    return ["Mt. Baldy is closed through Jan 20, 2027.",
      "Forest Order 05-01-26-16 closes the area, on trail and off. The Forest Service can end it early or extend it."];
  }
  return ["Mt. Baldy is open again.",
    "The closure order ran out on Jan 20, 2027, but the Forest Service can close the area again when the weather turns."];
}

function buildClosure() {
  // named for the order, so a notice dismissed under an earlier one comes back
  const key = "baldy-order-16-hidden";
  const [head, text] = closureNotice(Date.now());
  $("closure-head").textContent = head;
  $("closure-text").textContent = text;
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(key) === "1";
  } catch {
    // storage can be blocked; the notice then shows on every visit
  }
  $("closure").hidden = dismissed || Date.now() >= WATCH_ENDS;
  if (Date.now() >= CLOSURE_ENDS) state.closure = false;
  $("closure-hide").addEventListener("click", () => {
    $("closure").hidden = true;
    try {
      localStorage.setItem(key, "1");
    } catch {
      // as above
    }
  });
}

const TILT_3D = THREE.MathUtils.degToRad(58);

function lookingDown() {
  return scene.controls.getPolarAngle() < THREE.MathUtils.degToRad(12);
}

// the buttons and keys move the camera the way a drag would, so on the ranges map they count as roaming
function swing(to, duration) {
  roamed = current?.kind === "region";
  scene.swing(to, duration);
}

function buildViewButtons() {
  const c = scene.controls;
  const zoom = (k) => swing({ distance: THREE.MathUtils.clamp(c.getDistance() * k, c.minDistance, c.maxDistance) });
  $("view-north").addEventListener("click", () => swing({ azimuth: 0 }));
  $("view-tilt").addEventListener("click", () => swing({ polar: lookingDown() ? TILT_3D : 0.001 }));
  $("view-in").addEventListener("click", () => zoom(0.6));
  $("view-out").addEventListener("click", () => zoom(1 / 0.6));
}

const KEY_MS = 200;
const ARROWS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

// where the last key press is taking the camera, and the move that is taking it there
let keyGoal = null;
let keyMove = null;

// One key press on the map: an arrow moves it a tenth of the way across the view, Shift with
// an arrow turns or tilts it, + and - zoom. A press adds to the one still under way, so quick
// taps all count, and a held key goes in quarter steps. False for a key that is not the map's
function mapKey(e) {
  const c = scene.controls;
  const arrow = ARROWS[e.key];
  const zoom = { "+": 0.7, "=": 0.7, "-": 1 / 0.7, _: 1 / 0.7 }[e.key];
  if (!arrow && !zoom) return false;
  const k = e.repeat ? 0.25 : 1;
  const under = scene.tween && scene.tween === keyMove;
  // read off the camera itself: the controls' own angles are a frame behind a move just made
  const now = new THREE.Spherical().setFromVector3(scene.camera.position.clone().sub(c.target));
  const goal = under ? keyGoal : { at: c.target.clone(), azimuth: now.theta, polar: now.phi, distance: now.radius };
  if (zoom) goal.distance = THREE.MathUtils.clamp(goal.distance * zoom ** k, c.minDistance, c.maxDistance);
  else if (e.shiftKey) {
    goal.azimuth -= arrow[0] * k * THREE.MathUtils.degToRad(15);
    goal.polar = THREE.MathUtils.clamp(goal.polar + arrow[1] * k * THREE.MathUtils.degToRad(10), 0.001, c.maxPolarAngle);
  } else {
    const step = goal.distance * 0.1 * k;
    goal.at.x = THREE.MathUtils.clamp(goal.at.x + (arrow[0] * Math.cos(goal.azimuth) - arrow[1] * Math.sin(goal.azimuth)) * step, -current.width / 2, current.width / 2);
    goal.at.z = THREE.MathUtils.clamp(goal.at.z - (arrow[0] * Math.sin(goal.azimuth) + arrow[1] * Math.cos(goal.azimuth)) * step, -current.depth / 2, current.depth / 2);
    // on the ranges map the point in view rides the ground. A held key never lets the roaming
    // code put it back there between moves, so the move has to take it there
    if (current.kind === "region") goal.at.y = groundAt(goal.at.x, goal.at.z) * regionExag(goal.distance);
  }
  swing({ azimuth: goal.azimuth, polar: goal.polar, distance: goal.distance, move: goal.at.clone().sub(c.target) }, KEY_MS);
  keyGoal = goal;
  keyMove = scene.tween;
  return true;
}

// The keys are the map's only while it was reached with the keyboard. After a click on it the
// arrows go on stepping the day, as they do everywhere else
function buildMapKeys() {
  const map = scene.canvas;
  const hold = (on) => {
    map.classList.toggle("keys", on);
    $("map-keys").hidden = !on;
  };
  map.addEventListener("focus", () => hold(map.matches(":focus-visible")));
  map.addEventListener("blur", () => hold(false));
  map.addEventListener("pointerdown", () => hold(false));
  map.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !current || !map.classList.contains("keys") || !mapKey(e)) return;
    e.preventDefault();
    e.stopPropagation();
  });
  // the peak list alone is three dozen tab stops ahead of the map
  $("skip-map").addEventListener("click", () => map.focus());
}

// the tilt button names the view it switches to
let downShown = null;
function updateTilt() {
  const down = lookingDown();
  if (down === downShown) return;
  downShown = down;
  const b = $("view-tilt");
  b.textContent = down ? "3D" : "2D";
  b.title = down ? "3D: tilt the view" : "2D: look straight down";
  b.setAttribute("aria-label", b.title);
}

function updateScale() {
  const mpp = scene.metresPerPixel();
  const want = mpp * 110;
  const len = NICE.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  $("scale").querySelector(".bar").style.width = `${len / mpp}px`;
  $("scale-label").textContent = len >= 1000 ? `${len / 1000} km` : `${len} m`;
  $("north").style.transform = `rotate(${-scene.heading()}deg)`;
  $("sun-turn").setAttribute("transform", `rotate(${-scene.heading()})`);
}

let tiles = null;
let baked;
let sharp = sharpChoice();
let tileErrorAt = -Infinity;
let tileNote = "";
// true once the camera has been moved off the overview by hand or by a link
let roamed = false;

// kept on this device and out of the link, since it is about data use, not the view
function sharpChoice() {
  try {
    return localStorage.getItem("sharp") !== "0";
  } catch {
    return true;
  }
}

// err is null when a load that failed earlier has gone through
function tileReport(kind, err) {
  if (!err) {
    if ($("status").textContent === tileNote) status("");
    return;
  }
  if (performance.now() - tileErrorAt < 20000) return;
  tileErrorAt = performance.now();
  const what = kind === "terrain" ? "sharper terrain" : LAYER_SOURCE[kind] || "the lidar shading";
  tileNote = `Couldn't load ${what} for part of this view (${err.message}). It stays coarser there for now.`;
  status(tileNote, true);
}

// the ranges are stretched upward from far off so they read as relief, and ease to true scale close in
function regionExag(dist) {
  const t = THREE.MathUtils.smoothstep(Math.log(dist), Math.log(14000), Math.log(70000));
  return 1 + (REGION_EXAG - 1) * t;
}

function groundAt(x, z) {
  return tiles?.heightAt(x, z) ?? heightAt(current.dem, x / current.width + 0.5, z / current.depth + 0.5);
}

let exagShown = null;
function showExag(exag) {
  const x = Math.round(exag * 10) / 10;
  if (x === exagShown) return;
  exagShown = x;
  $("exag").textContent = x === 1 ? "True scale, no vertical exaggeration" : `Vertical exaggeration ${x}x`;
}

// moving freely over the region sheet: the point the camera turns about rides the ground,
// the camera stays above it and neither leaves the sheet
function roam() {
  const cam = scene.camera;
  const target = scene.controls.target;
  const exag = regionExag(cam.position.distanceTo(target));
  scene.uniforms.uExag.value = exag;
  showExag(exag);
  if (!scene.tween) {
    const x = THREE.MathUtils.clamp(target.x, -current.width / 2, current.width / 2);
    const z = THREE.MathUtils.clamp(target.z, -current.depth / 2, current.depth / 2);
    const lift = (groundAt(x, z) * exag - target.y) * 0.2;
    cam.position.x += x - target.x;
    cam.position.z += z - target.z;
    target.set(x, target.y + lift, z);
    cam.position.y = Math.max(cam.position.y + lift, groundAt(cam.position.x, cam.position.z) * exag + 150);
  }
  tiles.update();
}

// Where the ground is under a point on screen. three's own ray test would use the meshes as
// stored, before the shader stretches their heights, so this walks along the ray instead,
// in finer steps near the camera, and then closes in on the crossing
function groundUnder(clientX, clientY) {
  const rect = scene.canvas.getBoundingClientRect();
  const at = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
  const caster = new THREE.Raycaster();
  caster.setFromCamera(at, scene.camera);
  const { origin: o, direction: d } = caster.ray;
  const exag = scene.uniforms.uExag.value;
  const reach = scene.camera.position.distanceTo(scene.controls.target) * 6;
  const above = (t) => o.y + d.y * t - groundAt(o.x + d.x * t, o.z + d.z * t) * exag;
  let before = 0;
  for (let i = 1; i <= 160; i++) {
    const t = reach * (i / 160) ** 2;
    if (above(t) < 0) {
      let lo = before;
      let hi = t;
      for (let k = 0; k < 16; k++) {
        const mid = (lo + hi) / 2;
        if (above(mid) < 0) hi = mid;
        else lo = mid;
      }
      const x = o.x + d.x * hi;
      const z = o.z + d.z * hi;
      // off the edge the heights just repeat the sheet's rim, which is not ground
      if (Math.abs(x) > current.width / 2 || Math.abs(z) > current.depth / 2) return null;
      return { x, z, h: groundAt(x, z) };
    }
    before = t;
  }
  return null;
}

// the name of the trail under the mouse, while trails are drawn and nothing is being dragged
let trailTipUp = false;
function trailTip(e, hit) {
  const lines = OVERLAYS.lines.lines;
  let name = null;
  if (hit && lines && state.trails && !e.buttons && e.target === scene.canvas) {
    const [lat, lon] = current.latLon(hit.x, hit.z);
    const away = scene.camera.position.distanceTo(new THREE.Vector3(hit.x, hit.h * scene.uniforms.uExag.value, hit.z));
    // seven pixels of ground at that distance, in the metres of the mercator map the lines are kept in
    const pixel = (2 * away * Math.tan(THREE.MathUtils.degToRad(scene.camera.fov / 2))) / scene.canvas.clientHeight;
    name = lines.nameNear(...merc(lat, lon), (7 * pixel) / Math.cos(THREE.MathUtils.degToRad(lat)));
  }
  const tip = $("tip");
  if (name) {
    tip.textContent = name;
    tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 290)}px`;
    tip.style.top = `${e.clientY + 14}px`;
  }
  if (name || trailTipUp) tip.hidden = !name;
  trailTipUp = Boolean(name);
}

// latitude, longitude and height under the mouse, written the way other map tools take them
function showCoords(e) {
  const hit = e.pointerType === "mouse" && current ? groundUnder(e.clientX, e.clientY) : null;
  trailTip(e, hit);
  $("coords").hidden = !hit;
  if (!hit) return;
  const [lat, lon] = current.latLon(hit.x, hit.z);
  const w = winters[state.winter].w;
  const temp = (hour) => Math.round(tempAt(w, state.day, hour, hit.h, meta));
  // with the clock off, the day's low and high: the model's curve bottoms at 3:00 and peaks at 15:00
  const air = clock.on ? `${temp(clock.hour)} °C at ${clockLabel(clock.hour)}` : `${temp(3)} to ${temp(15)} °C`;
  const under = overprintUnder(hit);
  $("coords").textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)} · ${Math.round(hit.h * FT).toLocaleString()} ft${under ? ` · ${under}` : ""} · ${air} simulated`;
}

// What the overprint shows under the mouse, read the way the terrain shader reads it: the
// day's value for the slope's aspect and height, problems only on 30-50 degree ground
function overprintUnder(hit) {
  if (state.over === "off" || hit.h < BAND0_M) return null;
  // the step whichever mesh is drawn here reads its slope over, so the slope is the one the shader shades
  const e = tiles?.cellAt(hit.x, hit.z) ?? current.width / (current.dem.width - 1);
  const dx = (groundAt(hit.x + e, hit.z) - groundAt(hit.x - e, hit.z)) / (2 * e);
  const dz = (groundAt(hit.x, hit.z + e) - groundAt(hit.x, hit.z - e)) / (2 * e);
  const slope = THREE.MathUtils.radToDeg(Math.atan(Math.hypot(dx, dz)));
  const aspect = (THREE.MathUtils.radToDeg(Math.atan2(-dx, dz)) + 360) % 360;
  const w = winters[state.winter];
  const at = (field) => w.at(field, state.day, aspect, hit.h);
  const where = `${Math.round(slope)}° ${meta.aspects[Math.round(aspect / 45) % 8]}`;
  if (state.over === "freeze") {
    if (at("swe") < 28 || slope >= 57) return null;
    const thawed = at("corn") >= 0.5 ? "corn" : at("ft") >= 0.5 ? "thawed and refroze" : null;
    if (!thawed) return at("ice") >= 0.8 ? `${where}, ice all day` : null;
    if (!clock.on) return `${where}, ${thawed}`;
    // as the shader has it, less the shadows other ground casts: soft while the sun is on it
    const sun = sunAt(state.day, clock.hour);
    const n = new THREE.Vector3(-dx, 1, -dz).normalize();
    const soft = sun.daylight >= 0.5 && n.dot(sun.dir) >= 0.375;
    return `${where}, ${thawed}, ${soft ? "soft in the sun" : "frozen now"}`;
  }
  if (slope < 30 || slope >= 50) return null;
  const keys = state.over === "all" ? Object.keys(PROBLEMS) : [state.over];
  const [key, v] = keys.map((k) => [k, at(k)]).reduce((best, c) => (c[1] > best[1] ? c : best));
  if (v < 0.22) return null;
  // rounded down, so a value just under the elevated line never prints as on it
  return `${where}, ${PROBLEMS[key].toLowerCase()} ${(Math.floor(v * 100) / 100).toFixed(2)}${v >= meta.elevated ? " (elevated)" : ""}`;
}

// summit markers sit on whatever ground is drawn, which rises a little as sharper tiles load
function liftMarkers() {
  for (const m of markers.values()) m.at.y = groundAt(m.at.x, m.at.z);
  markersMoved = true;
}

// A point's place on the sheet in view, its height and how steep the ground is there, for
// lines drawn on the map. Null off the sheet
function groundFor(lat, lon) {
  if (!current) return null;
  const [mx, my] = merc(lat, lon);
  const b = current.bbox;
  if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3]) return null;
  const at = current.pos(lat, lon);
  if (!at) return null;
  const e = 10;
  const rise = Math.hypot(groundAt(at.x + e, at.z) - groundAt(at.x - e, at.z), groundAt(at.x, at.z + e) - groundAt(at.x, at.z - e)) / (2 * e);
  return { x: at.x, z: at.z, h: groundAt(at.x, at.z), slope: THREE.MathUtils.radToDeg(Math.atan(rise)) };
}

// lines on the map are read off the ground again when it sharpens, but tiles arrive in
// bursts, so not for every one
let retraceTimer = null;
function retraceSoon() {
  retraceTimer ||= setTimeout(() => {
    retraceTimer = null;
    drawTram();
    measure.retrace();
    track.retrace();
    drawRuns();
    drawRoutes();
  }, 400);
}

// Bring lines into view, each a list of [lat, lon], on the three-ranges map. With `stay`, a
// peak sheet or close-up that holds all of them is left as it is
function fitLines(lines, stay) {
  const pts = lines.flat();
  if (stay && current && current.kind !== "region" && pts.every(([lat, lon]) => groundFor(lat, lon))) return;
  const lats = pts.map((p) => p[0]);
  const lons = pts.map((p) => p[1]);
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const lon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const across = metresBetween([lat, Math.min(...lons)], [lat, Math.max(...lons)]);
  const up = metresBetween([Math.min(...lats), lon], [Math.max(...lats), lon]);
  // with room to spare and a little to the west, since the cards cover the map's left side
  const aside = matchMedia("(min-width: 861px)").matches ? (Math.max(...lons) - Math.min(...lons)) * 0.4 : 0;
  lookAt([lat, lon - aside, THREE.MathUtils.clamp(fitDistance(across * 2, up * 1.5), 1500, 150000), 0, 20]);
}

async function showPlace(place, cam) {
  endSlide();
  tiles?.dispose();
  tiles = null;
  scene.roam = null;
  scene.setTerrain(place.dem, place.width, place.depth, place.exag);
  if (current?.id !== place.id) dropTextures(current);
  current = place;
  const region = place.kind === "region";
  scene.setControls(region ? "map" : "orbit");
  scene.fogMin = region ? 16000 : 0;
  if (region) scene.controls.minDistance = 400;
  // the close-ups are already finer than any tile
  if (place.kind !== "detail") {
    tiles = new Tiles(scene, place, tileReport, baked, sharp);
    tiles.changed = () => {
      liftMarkers();
      contourLabels.stale();
      retraceSoon();
    };
    scene.roam = region ? roam : () => tiles.update();
  }
  placeMarkers();
  drawTram();
  measure.retrace();
  track.retrace();
  drawRuns();
  drawRoutes();
  for (const name in EXTRAS) if (state[name] && !EXTRAS[name].kinds) showExtras(name);
  showExag(place.exag);
  scene.setOverlay("lines", null);
  scene.setOverlay("ski", null);
  scene.setOverlay("closure", null);
  setLines();
  scene.setLidar(null);
  scene.setTexture(null);
  // through fly, so a camera move still running from the last place cannot carry on here
  if (cam) scene.fly(cam.pos, cam.target, 0);
}

let regionDem;
async function goRegion(fly = true, view = null) {
  const token = ++loadToken;
  abort?.abort();
  abort = new AbortController();
  stop();
  status("");
  try {
    regionDem ||= await loadHeights(`${BASE}data/terrain/region.png`, abort.signal);
  } catch (err) {
    if (err.name !== "AbortError") status(`Couldn't load the terrain for the three ranges (${err.message}).`, true);
    return;
  }
  if (token !== loadToken) return;
  const from = state.peak ? peakBy(state.peak) : null;
  const fromView = scene.view();
  roamed = Boolean(view);
  state.peak = null;
  leaveBowl();
  const place = regionPlace(regionDem);
  let start = null;
  if (from && fly && current?.kind === "peak") {
    // keep the camera where it was relative to the summit, then pull back
    const top = place.pos(from.lat, from.lon);
    const old = current.pos(from.lat, from.lon);
    const off = fromView.position.clone().sub(fromView.target);
    const target = new THREE.Vector3(top.x, (old.y - 380) * regionExag(off.length()), top.z);
    start = { pos: target.clone().add(off), target };
  }
  await showPlace(place, start || overviewCamera(place));
  setTitle();
  setLayer(state.layer);
  strip.setWinter(winters[state.winter], viewBands());
  setDay(state.day);
  syncControls();
  const cam = view ? camFrom(view) : overviewCamera(place);
  scene.fly(cam.pos, cam.target, start ? 1600 : 0);
}

// peaks this far apart are a journey, and get the snow between them; nearer ones just change
const FAR_KM = 10;
// after this many in one visit the point has been made. The count is kept nowhere, so they
// are back when the page is next loaded
const SWEEPS = 10;
let sweeps = 0;

// whether going to a peak from the sheet in view is a long way: one peak's sheet or close-up
// to another's. From the three-ranges map the camera flies in, which is its own transition
function farFrom(p) {
  const from = state.peak && current && current.kind !== "region" ? peakBy(state.peak) : null;
  if (!from || from === p || reducedMotion()) return false;
  const east = (p.lon - from.lon) * Math.cos(THREE.MathUtils.degToRad(p.lat));
  return Math.hypot(p.lat - from.lat, east) * 111.2 > FAR_KM;
}

async function goPeak(slug) {
  const p = peakBy(slug);
  if (!p) return;
  const snow = sweeps < SWEEPS && farFrom(p) ? sweep.cover() : null;
  if (snow) sweeps++;
  try {
    await loadPeak(p, snow?.covered);
  } finally {
    snow?.clear();
  }
}

async function loadPeak(p, covered) {
  const slug = p.slug;
  const token = ++loadToken;
  abort?.abort();
  abort = new AbortController();
  status(`Loading ${p.name}...`);
  const signal = abort.signal;
  const demP = loadHeights(`${BASE}data/terrain/${slug}.png`, signal);
  let approach = null;
  if (current?.kind === "region") {
    const at = current.pos(p.lat, p.lon);
    const off = new THREE.Vector3(-1800, 9000, 12000);
    const target = new THREE.Vector3(at.x, at.y * regionExag(off.length()), at.z);
    approach = scene.fly(target.clone().add(off), target, 1300);
  }
  let dem;
  try {
    [dem] = await Promise.all([demP, approach, covered]);
  } catch (err) {
    if (err.name !== "AbortError") status(`Couldn't load the terrain for ${p.name} (${err.message}).`, true);
    return;
  }
  if (token !== loadToken) return;
  const fromRegion = current?.kind === "region";
  const fromView = scene.view();
  state.peak = slug;
  leaveBowl();
  const place = peakPlace(p, dem);
  let start = null;
  if (fromRegion) {
    const off = fromView.position.clone().sub(fromView.target);
    const top = place.pos(p.lat, p.lon);
    const target = new THREE.Vector3(top.x, top.y * place.exag, top.z);
    start = { pos: target.clone().add(off), target };
  }
  const cam = peakCamera(place, p);
  await showPlace(place, start || cam);
  status("");
  setTitle();
  try {
    const lidar = await lidarTexture(place, signal);
    if (token !== loadToken) return;
    scene.setLidar(lidar);
  } catch (err) {
    if (err.name === "AbortError") return;
    status(`Couldn't load the lidar hillshade for ${p.name} (${err.message}). The relief is drawn without its fine detail.`, true);
  }
  setLayer(state.layer);
  strip.setWinter(winters[state.winter], viewBands());
  setDay(state.day);
  renderFacts(p);
  syncControls();
  await scene.fly(cam.pos, cam.target, start ? 900 : 0);
}

// go and look at a spot on the three-ranges map, from whichever sheet is up.
// The view is written the way the link keeps it: latitude, longitude, distance, heading, tilt
function lookAt(view) {
  if (current?.kind !== "region") return goRegion(true, view);
  // a peak still loading would otherwise arrive and take the map away again. Its load is
  // dropped, and with it any map layer that was on its way, which is asked for afresh
  ++loadToken;
  abort?.abort();
  abort = new AbortController();
  status("");
  setLayer(state.layer);
  const cam = camFrom(view);
  roamed = true;
  return scene.fly(cam.pos, cam.target);
}

function setTitle() {
  const p = state.peak && peakBy(state.peak);
  if (state.view === "flow") {
    $("sheet-title").textContent = "Baldy Bowl run-out";
    $("sheet-sub").textContent = "AvaFrame's dense-flow avalanche model on USGS lidar terrain, from the headwall release zone down the drainage below the bowl.";
    $("sheet-note").textContent = "Computed flow · Mt. Baldy";
    document.title = "Baldy Bowl run-out · SoCal Snowpack Sim";
    return;
  }
  if (state.view === "bowl") {
    const r = bowlMeta.release;
    $("sheet-title").textContent = "Baldy Bowl";
    $("sheet-sub").textContent = `Mt. Baldy's south-east bowl, 3 m USGS terrain. The headwall release zone covers ${(r.area_m2 / 10000).toFixed(1)} ha at ${r.slope_deg}° on average, facing ${compassName(r.aspect_deg)}, ${Math.round(r.bottom_m * FT).toLocaleString()} to ${Math.round(r.top_m * FT).toLocaleString()} ft.`;
    $("sheet-note").textContent = "Close-up · Mt. Baldy";
    document.title = "Baldy Bowl · SoCal Snowpack Sim";
    return;
  }
  if (!p) {
    $("sheet-title").textContent = "SoCal Snowpack Sim";
    $("sheet-sub").textContent = `${meta.peaks.length} ski-touring peaks in the San Gabriel, San Bernardino and San Jacinto Mountains. Real terrain, simulated winters. Pick a peak to fly in, or zoom in anywhere.`;
    $("sheet-note").textContent = `${meta.peaks.length} peaks · 3 ranges`;
    $("facts").hidden = true;
    document.title = "SoCal Snowpack Sim: 34 peaks, simulated winters, 3D terrain";
    return;
  }
  const i = meta.peaks.indexOf(p) + 1;
  $("sheet-note").textContent = `Sheet ${i} of ${meta.peaks.length} · ${p.area}`;
  $("sheet-title").textContent = p.name;
  $("sheet-sub").textContent = `${p.stats.summit_ft.toLocaleString()} ft · ${p.stats.pct_30_45}% of the steep zone around the summit is 30-45° · steep terrain most often faces ${p.stats.dominant_aspect}`;
  document.title = `${p.name} · SoCal Snowpack Sim`;
}

function steepRose(shares) {
  const max = Math.max(...shares);
  const paths = shares
    .map((s, a) => {
      const r = 6 + (s / max) * 34;
      const t0 = ((a * 45 - 20 - 90) * Math.PI) / 180;
      const t1 = ((a * 45 + 20 - 90) * Math.PI) / 180;
      return `<path d="M0 0 L${(r * Math.cos(t0)).toFixed(1)} ${(r * Math.sin(t0)).toFixed(1)} A${r} ${r} 0 0 1 ${(r * Math.cos(t1)).toFixed(1)} ${(r * Math.sin(t1)).toFixed(1)} Z" fill="var(--ink)" fill-opacity="${(0.25 + 0.6 * (s / max)).toFixed(2)}"><title>${["N", "NE", "E", "SE", "S", "SW", "W", "NW"][a]}: ${s}%</title></path>`;
    })
    .join("");
  return `<svg viewBox="-44 -44 88 88" role="img" aria-label="Aspect of the 30-45 degree terrain">${paths}<text x="0" y="-38" font-size="9" text-anchor="middle" fill="var(--ink-2)">N</text></svg>`;
}

function renderFacts(p) {
  const s = p.stats;
  const jump = (key, label) => `<button type="button" data-jump="${key}">${label}</button>`;
  $("facts").hidden = false;
  $("facts").innerHTML = `
    <h2>${p.name.replace(" (San Antonio)", "")} in 400 winters</h2>
    <div class="steep">${steepRose(s.aspect_share_of_30_45_pct)}<span>Which way the 30-45° slopes near the summit face. ${s.lee_share_pct}% face N, NE or E, the usual lee of storm winds.</span></div>
    <dl>
      <dt>${jump("storm", "Storm slab days")}</dt><dd>${s.model_days_storm}</dd>
      <dt>${jump("wind", "Wind slab days")}</dt><dd>${s.model_days_wind}</dd>
      <dt>${jump("wet", "Wet, share of snow days")}</dt><dd>${s.wet_share_of_snow_days_pct}%</dd>
      <dt>${jump("persistent", "Persistent slab days")}</dt><dd>${s.model_days_persistent}</dd>
      <dt>${jump("ft", "Freeze-thaw cycles")}</dt><dd>${s.model_days_ft}</dd>
      <dt>Snow days with a cycle</dt><dd>${s.freeze_thaw_share_of_snow_days_pct}%</dd>
      <dt>${jump("ice", "Snow days with refrozen ice")}</dt><dd>${s.ice_share_of_snow_days_pct}%</dd>
      <dt>Snow-cover days</dt><dd>${s.model_days_snow}</dd>
    </dl>
    <p class="note">Click an underlined row to go to its next day in the winter on the map. Averages per simulated winter over this peak's steep terrain (30° and up, within 1.5 km of the summit and no more than 750 m below it), weighted by its real aspects and elevations.</p>
    ${p.slug === "baldy" ? `<div class="bowl-link"><h2>Baldy Bowl</h2><p>Zoom into the bowl below the summit and watch what a slide off its headwall could look like on today's simulated snow.</p><button type="button" id="open-bowl">Show a possible slide</button></div>` : ""}`;
  $("open-bowl")?.addEventListener("click", () => goBowl());
}

let bowlMeta;
let bowlDem;
let slide = null;
const SLIDE_SPEED = 2.2;
const SLAB_NAMES = { storm: "storm slab", wind: "wind slab", persistent: "persistent slab" };

function compassName(deg) {
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(deg / 45) % 8];
}

function detailPlace(id, b, width, depth, dem, lidarUrl) {
  const kx = width / (b[2] - b[0]);
  const ky = depth / (b[3] - b[1]);
  const cx = (b[0] + b[2]) / 2;
  const cy = (b[1] + b[3]) / 2;
  return {
    latLon: (x, z) => unmerc(x / kx + cx, cy - z / ky),
    kind: "detail",
    id,
    lidarUrl,
    bbox: b,
    dem,
    exag: 1,
    width,
    depth,
    pos(lat, lon) {
      const [mx, my] = merc(lat, lon);
      const u = (mx - b[0]) / (b[2] - b[0]);
      const v = (b[3] - my) / (b[3] - b[1]);
      if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) return null;
      return new THREE.Vector3((mx - cx) * kx, heightAt(dem, u, v), -(my - cy) * ky);
    },
  };
}

function bowlPlace(dem) {
  return detailPlace("bowl", bowlMeta.bbox, bowlMeta.size_m, bowlMeta.size_m, dem, `${BASE}data/bowl/lidar.jpg`);
}

// look back at the release zone from out over the bowl floor, the way it faces
function bowlCamera(place) {
  const n = bowlMeta.grid;
  let x = 0;
  let z = 0;
  for (const [i, j] of bowlMeta.blocks) {
    x += (j / (n - 1) - 0.5) * place.width;
    z += (i / (n - 1) - 0.5) * place.depth;
  }
  x /= bowlMeta.blocks.length;
  z /= bowlMeta.blocks.length;
  const y = heightAt(place.dem, x / place.width + 0.5, z / place.depth + 0.5);
  const a = THREE.MathUtils.degToRad(bowlMeta.release.aspect_deg);
  const target = new THREE.Vector3(x + Math.sin(a) * 420, y - 300, z - Math.cos(a) * 420);
  const tall = scene.camera.aspect < 1;
  const out = tall ? 2000 : 1700;
  const pos = new THREE.Vector3(x + Math.sin(a) * out, y + (tall ? 1300 : 950), z - Math.cos(a) * out);
  return { pos, target };
}

async function goBowl() {
  const token = ++loadToken;
  abort?.abort();
  abort = new AbortController();
  const signal = abort.signal;
  stop();
  status("Loading Baldy Bowl...");
  let approach = null;
  try {
    bowlMeta ||= await getJSON("bowl/bowl.json", signal);
    if (token !== loadToken) return;
    if (current?.id === "baldy") {
      const at = current.pos(...bowlMeta.center);
      const target = new THREE.Vector3(at.x, at.y, at.z);
      const a = THREE.MathUtils.degToRad(bowlMeta.release.aspect_deg);
      approach = scene.fly(target.clone().add(new THREE.Vector3(Math.sin(a) * 1600, 1100, -Math.cos(a) * 1600)), target, 1400);
    }
    [bowlDem] = await Promise.all([bowlDem || loadHeights(`${BASE}data/bowl/terrain.png`, signal), approach]);
  } catch (err) {
    if (err.name === "AbortError") return;
    // opened straight from a link, there is no view behind the bowl to fall back on
    if (!current) await goPeak("baldy");
    status(`Couldn't load Baldy Bowl (${err.message}).`, true);
    return;
  }
  if (token !== loadToken) return;
  const fromView = current?.id === "baldy" ? scene.view() : null;
  if (current?.kind !== "detail") overBeforeBowl = state.over;
  state.peak = "baldy";
  state.view = "bowl";
  // the problem wash would cover the whole steep bowl and hide the slide
  setOverprint("off");
  const place = bowlPlace(bowlDem);
  const cam = bowlCamera(place);
  let start = null;
  if (fromView) {
    const centre = place.pos(...bowlMeta.center);
    const off = fromView.position.clone().sub(fromView.target);
    start = { pos: centre.clone().add(off), target: centre };
  }
  await showPlace(place, start || cam);
  status("");
  setTitle();
  try {
    const lidar = await lidarTexture(place, signal);
    if (token !== loadToken) return;
    scene.setLidar(lidar);
  } catch (err) {
    if (err.name === "AbortError") return;
    status(`Couldn't load the lidar hillshade for Baldy Bowl (${err.message}).`, true);
  }
  setLayer(state.layer);
  strip.setWinter(winters[state.winter], viewBands());
  setDay(state.day);
  syncControls();
  $("slidebox").hidden = false;
  $("slide-back").textContent = "Back to Mt. Baldy";
  $("slide-note").textContent = "Illustration, not a simulation of a real avalanche. The model can't say whether, where or how this slope would fail; the blocks just slide down the real fall line.";
  planSlide();
  await scene.fly(cam.pos, cam.target, start ? 1100 : 0);
  if (token === loadToken && slideFor) playSlide();
}

// the model's read of the headwall: each problem averaged over the zone's own aspects and
// bands, taking the strongest slab if one is elevated and wet snow otherwise
function zonePick(w, d) {
  const value = (p) => bowlMeta.cells.reduce((sum, c) => sum + c.share * w.value(p, d, c.band, c.aspect), 0);
  const slab = Object.keys(SLAB_NAMES).map((p) => ({ p, v: value(p) })).sort((x, y) => y.v - x.v)[0];
  const wet = { p: "wet", v: value("wet") };
  return slab.v >= meta.elevated ? slab : wet.v >= meta.elevated ? wet : null;
}

let slideFor = null;
function planSlide() {
  const w = winters[state.winter];
  const d = state.day;
  const key = `${state.winter}:${d}`;
  if (slide && slide.key !== key) dropSlide();
  const at = (p, c) => w.value(p, d, c.band, c.aspect);
  const pick = zonePick(w, d);
  const when = `${dayDate(d).label} of the simulated ${w.label.toLowerCase()}`;
  let plan = null;
  if (pick) {
    const hot = bowlMeta.cells.filter((c) => at(pick.p, c) >= meta.elevated);
    const share = Math.round(100 * hot.reduce((sum, c) => sum + c.share, 0));
    const read = `${when}: the model flags ${pick.p === "wet" ? "wet snow" : SLAB_NAMES[pick.p]} at ${pick.v.toFixed(2)} (${pick.v >= meta.high ? "high" : "elevated"}) averaged over this headwall's slopes, and at or above elevated on ${share}% of them. Only those slopes are drawn releasing.`;
    plan = { key, cells: new Set(hot.map((c) => `${c.aspect},${c.band}`)), color: cssVar(`--p-${pick.p}`) };
    if (pick.p === "wet") {
      Object.assign(plan, { kind: "wet", depth: 0.35, title: "Wet snow could slide here", why: `${read} Wet slides start at a point and gather snow as they go.` });
    } else {
      let depth = pick.p === "wind" ? 0.4 + 0.5 * Math.min(pick.v, 1) : 0.9;
      if (pick.p === "storm") {
        let water = 0;
        for (let k = d; k >= 0 && k > d - 6; k--) {
          if (w.w.storm[k]) water += w.w.precip_mm[k];
          else if (water) break;
        }
        depth = THREE.MathUtils.clamp(water / 100, 0.1, 1.2);
      }
      const from = pick.p === "storm" ? ", scaled from this storm's simulated snowfall" : "";
      Object.assign(plan, { kind: "slab", depth, title: `A ${SLAB_NAMES[pick.p]} could release here`, why: `${read} The slab is drawn about ${Math.round(depth * 100)} cm thick${from}.` });
    }
  }
  slideFor = plan;
  $("slide-title").textContent = plan ? plan.title : "No slide to show today";
  $("slide-why").textContent = plan
    ? plan.why
    : `${when}: the model flags no slab or wet problem on the Bowl's slopes. Pick a storm day on the timeline, or jump to this winter's biggest storm.`;
  $("slide-ctl").hidden = !plan;
  $("slide-storm").hidden = Boolean(plan);
  $("slide-flow").hidden = plan?.kind !== "slab";
  $("flow-pick").hidden = true;
}

function playSlide() {
  if (!slideFor || state.view !== "bowl") return;
  slide?.dispose();
  slide = new Slide(scene, current, bowlMeta, slideFor);
  slide.key = slideFor.key;
  $("slide-result").textContent = "";
  $("slide-play").textContent = "Replay";
  if (reducedMotion()) {
    slide.settle();
    slideDone();
  } else slide.running = true;
}

function slideDone() {
  slide.running = false;
  const { far, drop } = slide.stats();
  $("slide-result").textContent = `In this drawing, with friction set by hand, the leading debris ran about ${far.toLocaleString()} m and dropped ${drop} m.`;
  frameSlide();
}

// pull back so the crown and the debris are both in view
function frameSlide() {
  const { center, size } = slide.extent();
  const v = scene.view();
  const dir = v.position.clone().sub(v.target).normalize();
  const dist = Math.max(fitDistance(size * 1.25, size * 1.25), v.position.distanceTo(v.target));
  scene.fly(center.clone().add(dir.multiplyScalar(dist)), center, reducedMotion() ? 0 : 1400);
}

function reducedMotion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function dropSlide() {
  slide?.dispose();
  slide = null;
  $("slide-result").textContent = "";
  $("slide-play").textContent = "Play";
}

let flowMeta;
let flowDem;
let flow = null;
let flowRun = null;
const flowFrames = new Map();
const FLOW_SPEED = 8;

function nearestRun(depth) {
  return flowMeta.runs.reduce((a, b) => (Math.abs(b.thickness_m - depth) < Math.abs(a.thickness_m - depth) ? b : a));
}

// look up the drainage from above the toe, so the bowl is at the top and the whole path shows;
// on a wide frame the path sits left of the panel
function flowCamera(place) {
  const run = flowMeta.runs[flowMeta.runs.length - 1];
  const cell = flowMeta.cell_m;
  const [r0, c0] = run.origin_cells;
  const w = run.cols * cell;
  const d = run.rows * cell;
  const tall = scene.camera.aspect < 1;
  const x = c0 * cell - place.width / 2 + w * (tall ? 0.5 : 0.95);
  const z = r0 * cell - place.depth / 2 + d * (tall ? 0.55 : 0.5);
  const target = new THREE.Vector3(x, heightAt(place.dem, x / place.width + 0.5, z / place.depth + 0.5), z);
  const dist = fitDistance(w * (tall ? 1.2 : 2.3), d * (tall ? 1.4 : 1.25));
  return { pos: target.clone().add(new THREE.Vector3(0, dist * 0.8, dist * 0.6)), target };
}

async function goFlow(thickness) {
  const token = ++loadToken;
  abort?.abort();
  abort = new AbortController();
  const signal = abort.signal;
  stop();
  status("Loading the computed flow...");
  let run;
  try {
    bowlMeta ||= await getJSON("bowl/bowl.json", signal);
    flowMeta ||= await getJSON("bowl/flow.json", signal);
    run = thickness ? flowMeta.runs.find((r) => r.thickness_m === thickness) : nearestRun(slideFor?.depth ?? 0.8);
    const [dem, frames] = await Promise.all([
      flowDem || loadHeights(`${BASE}data/bowl/domain.png`, signal),
      flowFrames.get(run.file) || Flow.load(BASE, run, signal),
    ]);
    flowDem = dem;
    flowFrames.set(run.file, frames);
  } catch (err) {
    if (err.name === "AbortError") return;
    if (!current) await goPeak("baldy");
    status(`Couldn't load the computed flow (${err.message}).`, true);
    return;
  }
  if (token !== loadToken) return;
  const same = current?.id === "runout";
  if (current?.kind !== "detail") overBeforeBowl = state.over;
  state.peak = "baldy";
  state.view = "flow";
  setOverprint("off");
  flowRun = run;
  const place = same ? current : detailPlace("runout", flowMeta.bbox, flowMeta.size_m[0], flowMeta.size_m[1], flowDem, `${BASE}data/bowl/domain_lidar.jpg`);
  if (!same) await showPlace(place, flowCamera(place));
  status("");
  setTitle();
  if (!same) {
    try {
      const lidar = await lidarTexture(place, signal);
      if (token !== loadToken) return;
      scene.setLidar(lidar);
    } catch (err) {
      if (err.name === "AbortError") return;
      status(`Couldn't load the lidar hillshade for the run-out (${err.message}).`, true);
    }
    setLayer(state.layer);
    strip.setWinter(winters[state.winter], viewBands());
    setDay(state.day);
    syncControls();
  }
  flowBox(run, Boolean(thickness));
  playFlow();
}

function flowBox(run, picked) {
  const cm = Math.round(run.thickness_m * 100);
  $("slidebox").hidden = false;
  $("slide-ctl").hidden = false;
  $("slide-title").textContent = `Computed flow from a ${cm} cm release`;
  $("slide-why").textContent = `${flowMeta.model}, an open-source avalanche flow model, released the whole headwall zone at once, ${cm} cm thick (about ${run.volume_m3.toLocaleString()} m³), and computed where the snow goes on a 5 m mesh. The flow is computed; the release is hypothetical. Nothing here says this slope will fail, or when.`;
  const size = { samosATSmall: "small", samosATMedium: "medium", samosAT: "large" }[run.friction];
  $("slide-note").textContent = `Not a forecast. No trees, boulders or snow picked up on the way are modelled. Friction is AvaFrame's default for a ${size} avalanche, set from Alpine avalanches; it picks that class by volume, so the three releases don't all share one. Dark is moving snow; the pale tint is ground it has crossed.`;
  $("slide-storm").hidden = true;
  $("slide-flow").hidden = true;
  $("slide-back").textContent = "Drawn slide";
  const pick = $("flow-pick");
  pick.hidden = false;
  pick.innerHTML = flowMeta.runs
    .map((r) => `<button type="button" role="radio" aria-checked="${r === run}" data-th="${r.thickness_m}">${Math.round(r.thickness_m * 100)} cm</button>`)
    .join("");
  for (const b of pick.querySelectorAll("button")) b.addEventListener("click", () => goFlow(Number(b.dataset.th)));
  // the picker was rebuilt under a keyboard user's focus
  if (document.activeElement === document.body && picked) pick.querySelector('[aria-checked="true"]').focus();
}

function playFlow() {
  if (state.view !== "flow") return;
  flow?.dispose();
  flow = new Flow(scene, current, flowMeta, flowRun, flowFrames.get(flowRun.file), cssVar("--p-storm"));
  $("slide-result").textContent = "";
  $("slide-play").textContent = "Replay";
  if (reducedMotion()) {
    flow.setTime(flow.end);
    flowDone();
  } else flow.running = true;
}

function flowDone() {
  flow.running = false;
  const r = flowRun;
  $("slide-result").textContent = `In this model run the flow reached about ${r.runout_m.toLocaleString()} m in a straight line from the middle of the release zone and stopped near ${(Math.round((r.toe_m * FT) / 100) * 100).toLocaleString()} ft, ${r.drop_m.toLocaleString()} m below the crown, after ${r.stopped_s} s of model time (played here ${FLOW_SPEED} times faster). At its deepest it was ${r.max_m} m.`;
}

let overBeforeBowl = "all";
function leaveBowl() {
  if (!state.view) return;
  state.view = null;
  setOverprint(overBeforeBowl);
}

function tickSlide(dt) {
  if (flow?.running && !flow.setTime(flow.t + dt * FLOW_SPEED)) flowDone();
  if (!slide?.running) return;
  if (!slide.step(Math.min(dt, 0.05) * SLIDE_SPEED)) slideDone();
  slide.draw();
}

function endSlide() {
  dropSlide();
  flow?.dispose();
  flow = null;
  slideFor = null;
  $("slidebox").hidden = true;
  $("slide-ctl").hidden = true;
}


function openPanel(id, button) {
  for (const p of ["findings", "about"]) {
    $(p).hidden = p !== id;
    $(`open-${p}`).setAttribute("aria-pressed", p === id);
  }
  const panel = $(id);
  if (id === "findings") {
    renderFindings($("findings-body"), {
      model,
      meta,
      winters,
      tip: $("tip"),
      peak: state.peak ? peakBy(state.peak) : null,
      at: { winter: state.winter, day: state.day },
      onPeak: (slug) => {
        closePanels();
        goPeak(slug);
      },
      onDay: goDay,
    });
  }
  if (id === "about" && !panel.dataset.ready) {
    $("about-body").innerHTML = aboutHTML(meta.peaks.length);
    panel.dataset.ready = "1";
  }
  panel.returnFocus = button;
  panel.querySelector("h2").setAttribute("tabindex", "-1");
  panel.querySelector("h2").focus();
}

// from a day block in a peak's findings: that winter and day, with the problem drawn
async function goDay({ winter, day, flag }) {
  closePanels();
  stopPlay();
  status("");
  if (state.view) {
    await goPeak(state.peak);
    // the peak didn't load, so its error stays up and the bowl stays as it was
    if (state.view) return;
  }
  state.day = day;
  setWinter(winter);
  setOverprint(flag.over);
}

function stopPlay() {
  stop();
  clock.running = false;
  clockIcon();
}

// the next day a problem is flagged on the terrain in view, in the winter on the map
let jumpNote = "";
function jumpTo(key) {
  const flag = flagList(meta).find((f) => f.key === key);
  const w = winters[state.winter];
  const detail = current?.kind === "detail";
  let cells = evenCells(meta.bands.length, meta.aspects.length);
  let where = "the three ranges";
  if (detail) {
    cells = bowlMeta.cells.map((c) => ({ a: c.aspect, b: c.band, w: c.share }));
    where = "the Bowl's headwall";
  } else if (state.peak) {
    cells = peakCells(peakBy(state.peak).stats);
    where = peakBy(state.peak).name.replace(" (San Antonio)", "");
  }
  let hit = (o, d) => flaggedShare(o, flag, d, cells) >= MIN_SHARE;
  // in the Bowl, land only on days the slide panel shows this problem
  if (detail && key in PROBLEMS) hit = (o, d) => zonePick(o, d)?.p === key;
  const d = nextWhere(w, state.day, (k) => hit(w, k));
  if (d == null) {
    const others = Object.values(winters).filter((o) => o !== w && nextWhere(o, -1, (k) => hit(o, k)) != null).map((o) => o.label.toLowerCase());
    const elsewhere = others.length ? `The ${others.join(" and the ")} ${others.length === 1 ? "has" : "have"} some.` : "Neither do the other two winters.";
    jumpNote = `No ${flag.plural} on ${where} in the ${w.label.toLowerCase()}. ${elsewhere}`;
    status(jumpNote);
    return;
  }
  stopPlay();
  status("");
  if (!detail) setOverprint(flag.over);
  setDay(d);
}

function closePanels() {
  for (const p of ["findings", "about"]) {
    if ($(p).hidden) continue;
    $(p).hidden = true;
    $(`open-${p}`).setAttribute("aria-pressed", "false");
    $(p).returnFocus?.focus();
  }
}

function keys(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target.closest("input, select, textarea")) return;
  if (e.key === "Escape") {
    closePanels();
    if (tour.active) tour.end();
    measure.stop();
    showIncident(null);
    showRun(null);
    return;
  }
  if (!$("findings").hidden || !$("about").hidden) return;
  const n = Number(e.key);
  if (e.key === "/") {
    e.preventDefault();
    $("search-box").focus();
  } else if (n >= 1 && n <= LAYERS.length) {
    setLayer(LAYERS[n - 1].key);
  } else if (e.key === " " && !e.target.closest("button")) {
    e.preventDefault();
    playing ? stop() : play();
  } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    if (e.target.closest(".opt, button") && !e.target.closest("#timeline")) return;
    e.preventDefault();
    stop();
    setDay(state.day + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 7 : 1));
  }
}


function biggestStormDay(w) {
  let best = 0;
  for (let d = 0; d < w.days; d++) if (w.w.precip_mm[d] > w.w.precip_mm[best]) best = d;
  return best;
}

async function boot() {
  try {
    let detail;
    [meta, model, detail] = await Promise.all([getJSON("site.json"), getJSON("model.json"), getJSON("detail/index.json")]);
    baked = {
      parents: new Set(detail.tiles.map(([x, y]) => `${detail.zoom}/${x}/${y}`)),
      url: (t, ending) => `${BASE}data/detail/${t.z}/${t.x}/${t.y}${ending}`,
    };
    const raw = await getJSON("winters.json");
    winters = Object.fromEntries(raw.map((r) => [r.key, new Winter(r, meta)]));
  } catch (err) {
    status(`Couldn't load the map data (${err.message}). Try reloading the page.`, true);
    return;
  }
  try {
    scene = new Scene($("map"));
  } catch (err) {
    $("nogl").hidden = false;
    $("nogl-reason").textContent = err.message;
    $("map").hidden = true;
    return;
  }
  applyPaper();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyPaper);
  readHash();
  if (state.day == null) state.day = biggestStormDay(winters[state.winter]);
  roses = new Roses($("roses"), $("tip"), meta, (a, b) => scene.setHighlight(a, b));
  strip = new Strip($("timeline"), $("tip"), (d) => {
    stop();
    setDay(d);
  });
  strip.setWinter(winters[state.winter]);
  setDay(state.day);
  buildIndex();
  buildControls();
  buildPlaceSearch();
  buildIncidents();
  $("run-close").addEventListener("click", () => showRun(null));
  scene.setOverprint(state.over);
  scene.setSnow(state.snow);
  scene.setContours(state.contours);
  scene.setLayer(state.layer);
  buildClock();
  sweep = new Sweep($("sweep"));
  scene.controls.addEventListener("start", () => (roamed = current?.kind === "region"));
  // peak names, the scale bar and the rest sit over the map and would swallow the wheel
  $("frame").addEventListener(
    "wheel",
    (e) => {
      if (e.target === scene.canvas) return;
      e.preventDefault();
      scene.canvas.dispatchEvent(new WheelEvent("wheel", e));
    },
    { passive: false },
  );
  $("frame").addEventListener("pointermove", showCoords);
  $("frame").addEventListener("pointerleave", (e) => {
    $("coords").hidden = true;
    trailTip(e, null);
  });
  // once the camera has come to rest, so the link is not rewritten on every frame of a drag
  let rest = null;
  scene.controls.addEventListener("change", () => {
    if (!roamed) return;
    clearTimeout(rest);
    rest = setTimeout(writeHash, 400);
  });
  buildViewButtons();
  buildMapKeys();
  paths = new PathLayer($("paths"));
  paths.behind = (s) => behindGround(current.dem, current.width, current.depth, scene.uniforms.uExag.value, scene.camera.position, { x: s.x, y: s.h, z: s.z });
  contourLabels = new ContourLabels($("contour-labels"), scene, {
    at: groundAt,
    under: groundUnder,
    hidden: (x, h, z) => behindGround(current.dem, current.width, current.depth, scene.uniforms.uExag.value, scene.camera.position, { x, y: h, z }),
    cell: (x, z) => tiles?.cellAt(x, z) ?? scene.uniforms.uCell.value,
  });
  measure = buildMeasure({
    $,
    map: scene.canvas,
    layer: paths,
    pointAt(x, y) {
      const hit = current && groundUnder(x, y);
      return hit ? current.latLon(hit.x, hit.z) : null;
    },
    // the ground under the cross, which on tilted terrain is not the point the view turns about
    centre() {
      const r = scene.canvas.getBoundingClientRect();
      return this.pointAt(r.left + r.width / 2, r.top + r.height / 2);
    },
    ground: groundFor,
  });
  track = buildTrack({
    $,
    layer: paths,
    ground: groundFor,
    onMap(lat, lon) {
      const [mx, my] = merc(lat, lon);
      const b = meta.region.bbox;
      return mx >= b[0] && mx <= b[2] && my >= b[1] && my <= b[3];
    },
    fit: fitLines,
    status,
  });
  buildClosure();
  loadTram();
  scene.onFrame(() => {
    tick();
    updateMarkers();
    // the topo map has its own lines and its own numbers on them
    $("contour-labels").classList.toggle("on-photo", state.layer === "imagery");
    contourLabels.update(Boolean(current) && state.contours && state.layer !== "topo", current);
    paths.update(scene);
    updateScale();
    updateTilt();
    sunLayer();
  });
  $("timeline").addEventListener("keydown", (e) => {
    if (e.key === "Home") setDay(0);
    if (e.key === "End") setDay(meta.days - 1);
  });
  document.addEventListener("keydown", keys);
  const legend = $("legend");
  const fade = () => legend.classList.toggle("more", legend.scrollHeight - legend.scrollTop - legend.clientHeight > 4);
  legend.addEventListener("scroll", fade);
  new ResizeObserver(fade).observe($("legend-body"));
  $("open-findings").addEventListener("click", (e) => ($("findings").hidden ? openPanel("findings", e.currentTarget) : closePanels()));
  $("open-about").addEventListener("click", (e) => ($("about").hidden ? openPanel("about", e.currentTarget) : closePanels()));
  for (const b of document.querySelectorAll("[data-close]")) b.addEventListener("click", closePanels);
  tour = new Tour({
    winters,
    meta,
    model,
    go: async (step) => {
      stop();
      closePanels();
      state.winter = step.winter;
      state.day = step.day;
      state.snow = true;
      scene.setSnow(true);
      if (step.bowl) {
        if (state.view !== "bowl") await goBowl();
        else planSlide();
      } else if (step.peak) {
        if (state.peak !== step.peak || state.view) await goPeak(step.peak);
      } else if (state.peak || !current || roamed) await goRegion();
      if (step.over !== "freeze") setClock(false);
      setOverprint(step.over);
      setLayer(step.layer || "relief");
      strip.setWinter(winters[step.winter], viewBands());
      setDay(step.day);
      syncControls();
    },
  });
  $("open-tour").addEventListener("click", () => tour.start());
  for (const box of [$("facts"), $("roses")]) {
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-jump]");
      if (b) jumpTo(b.dataset.jump);
    });
  }
  $("slide-play").addEventListener("click", () => (state.view === "flow" ? playFlow() : playSlide()));
  $("slide-flow").addEventListener("click", () => goFlow());
  $("slide-back").addEventListener("click", () => (state.view === "flow" ? goBowl() : goPeak("baldy")));
  $("slide-storm").addEventListener("click", () => {
    setDay(biggestStormDay(winters[state.winter]));
    playSlide();
  });
  if (state.view === "flow") await goFlow();
  else if (state.view === "bowl") await goBowl();
  else if (state.peak) await goPeak(state.peak);
  else await goRegion(false, state.cam);
  syncControls();
}

boot();

