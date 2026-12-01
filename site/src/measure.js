import { distanceLabel, drawProfile, heightLabel, summary, trace } from "./path.js";

// The measuring tool: points picked on the map, the straight line through them draped over
// the ground, and what that line adds up to. `pointAt(x, y)` gives the [lat, lon] under a spot
// on screen or null, `centre()` the one the view turns about, and `ground` is what trace takes
export function buildMeasure({ $, map, layer, pointAt, centre, ground }) {
  const corners = [];
  let on = false;
  let press = null;

  const show = () => {
    const { samples, off } = trace([corners], ground);
    layer.set("measure", samples, true);
    layer.dot(null);
    const drawn = samples.length > 1;
    $("measure-hint").hidden = corners.length > 1;
    $("measure-hint").textContent = corners.length ? "Now the next point. Add as many as you like." : "Click or tap the map where the line starts.";
    $("measure-off").hidden = !off || !corners.length;
    $("measure-stats").hidden = !drawn;
    $("measure-chart").hidden = !drawn;
    $("measure-note").hidden = !drawn;
    $("measure-undo").disabled = !corners.length;
    $("measure-clear").disabled = !corners.length;
    // a button that has just gone dead under the keyboard hands on to the one that has not
    if (document.activeElement?.disabled) $("measure-done").focus();
    if (!drawn) return;
    const s = summary(samples);
    const row = (name, value) => `<dt>${name}</dt><dd>${value}</dd>`;
    $("measure-stats").innerHTML = row("Distance", distanceLabel(s.distance)) + row("Climb", heightLabel(s.climb)) + row("Drop", heightLabel(s.drop)) + row("Steepest ground", `${Math.round(s.steepest)}°`);
    drawProfile($("measure-chart"), samples, (at) => layer.dot(at));
  };

  const add = (point) => {
    if (!point) return;
    corners.push(point);
    show();
  };

  const set = (to) => {
    on = to;
    corners.length = 0;
    $("measure-toggle").setAttribute("aria-pressed", on);
    $("frame").classList.toggle("measuring", on);
    $("measure").hidden = !on;
    if (on) show();
    else {
      layer.set("measure", null);
      layer.dot(null);
    }
  };

  // a press that neither moves nor lingers is a point; anything else is the map being moved
  map.addEventListener("pointerdown", (e) => {
    press = on && e.button === 0 ? { x: e.clientX, y: e.clientY, at: performance.now(), id: e.pointerId } : null;
  });
  map.addEventListener("pointerup", (e) => {
    const p = press;
    press = null;
    if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5 || performance.now() - p.at > 600) return;
    add(pointAt(e.clientX, e.clientY));
  });
  map.addEventListener("keydown", (e) => {
    if (!on || e.key !== "Enter" || !map.classList.contains("keys")) return;
    e.preventDefault();
    add(centre());
  });
  $("measure-toggle").addEventListener("click", () => set(!on));
  $("measure-done").addEventListener("click", () => set(false));
  $("measure-clear").addEventListener("click", () => {
    corners.length = 0;
    show();
  });
  $("measure-undo").addEventListener("click", () => {
    corners.pop();
    show();
  });

  return {
    stop: () => on && set(false),
    // the ground under the line has changed: another sheet, or sharper terrain
    retrace: () => on && show(),
  };
}
