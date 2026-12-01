import { readGpx, thinTrack } from "./gpx.js";
import { drawProfile, statRows, summary, trace } from "./path.js";

const MAX_BYTES = 15e6;

// A GPX track of the visitor's own, drawn on the map with its profile. The file is read here
// in the page and goes nowhere else. `onMap(lat, lon)` says whether a point is anywhere on the
// three-ranges map, `fit(lines)` brings lines into view, and `ground` is what trace takes
export function buildTrack({ $, layer, ground, onMap, fit, status }) {
  let lines = null;

  const show = () => {
    if (!lines) return;
    const { samples, off } = trace(lines, ground);
    const drawn = samples.length > 1;
    layer.set("track", drawn ? samples : null);
    $("track-stats").hidden = !drawn;
    $("track-chart").hidden = !drawn;
    $("track-off").hidden = !off;
    $("track-off").textContent = drawn ? "Part of this track is off the sheet and is left out." : "This track is off the sheet in view.";
    if (!drawn) return;
    $("track-stats").innerHTML = statRows(summary(samples));
    drawProfile($("track-chart"), samples, (at) => layer.dot(at));
  };

  const remove = () => {
    lines = null;
    layer.set("track", null);
    layer.dot(null);
    $("track-card").hidden = true;
    $("track-open").textContent = "Add a GPX track";
  };

  const open = async (file) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      status(`${file.name} is over 15 MB, more than a GPX track needs, so it was not read.`, true);
      return;
    }
    let read;
    try {
      read = readGpx(await file.text());
    } catch (err) {
      status(`Couldn't read ${file.name} (${err.message}).`, true);
      return;
    }
    if (!read.lines.length) {
      status(`${file.name} has no GPX track or route in it.`, true);
      return;
    }
    if (!read.lines.some((line) => line.some(([lat, lon]) => onMap(lat, lon)))) {
      status(`The track in ${file.name} is nowhere on this map, which covers the San Gabriel, San Bernardino and San Jacinto Mountains.`, true);
      return;
    }
    status("");
    lines = thinTrack(read.lines, 4, 6000);
    $("track-name").textContent = read.name || file.name;
    $("track-card").hidden = false;
    $("track-open").textContent = "Change the GPX track";
    fit(lines);
    show();
  };

  $("track-open").addEventListener("click", () => $("track-file").click());
  $("track-file").addEventListener("change", (e) => {
    open(e.target.files[0]);
    // so that picking the same file again still counts as a change
    e.target.value = "";
  });
  $("track-fit").addEventListener("click", () => fit(lines));
  $("track-remove").addEventListener("click", remove);

  // a file dragged anywhere over the page is meant for the map
  const dragged = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
  window.addEventListener("dragover", (e) => {
    if (!dragged(e)) return;
    e.preventDefault();
    $("dropzone").hidden = false;
  });
  window.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) $("dropzone").hidden = true;
  });
  window.addEventListener("drop", (e) => {
    if (!dragged(e)) return;
    e.preventDefault();
    $("dropzone").hidden = true;
    open(e.dataTransfer.files[0]);
  });

  // the ground under the track has changed: another sheet, or sharper terrain
  return { retrace: show };
}
