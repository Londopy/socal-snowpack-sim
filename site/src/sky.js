// The sky, the horizon and the haze by day, with the sun on the horizon, and at night, for each
// colour scheme. By day the horizon and haze are the paper the map is drawn on
export const TONES = {
  paper: { sky: "#c9d6e3", low: ["#9fb0cc", "#f0b483", "#e8c3a0"], night: ["#1b2135", "#34406a", "#34406a"] },
  dark: { sky: "#2c3140", low: ["#262c40", "#6a4a38", "#4a3a34"], night: ["#0f121d", "#15192a", "#15192a"] },
};

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const byte = (c) => Math.round(c).toString(16).padStart(2, "0");

// from the colours a to b as t goes from 0 to 1
function blend(a, b, t) {
  if (t >= 1) return b;
  if (t <= 0) return a;
  return a.map((from, i) => {
    const [x, y] = [rgb(from), rgb(b[i])];
    return `#${x.map((c, j) => byte(c + (y[j] - c) * t)).join("")}`;
  });
}

// The sky, horizon and haze colours for the sun's elevation, given as its sine: the day's from
// 10 degrees up, warm at the horizon as the sun reaches it, and the night's from 6 degrees
// under it. `paper` is the page's own colour
export function skyFor(sunUp, tones, paper) {
  const degrees = (Math.asin(Math.min(Math.max(sunUp, -1), 1)) * 180) / Math.PI;
  const day = [tones.sky, paper, paper];
  const [sky, horizon, haze] = degrees >= 0 ? blend(tones.low, day, degrees / 10) : blend(tones.night, tones.low, (degrees + 6) / 6);
  return { sky, horizon, haze };
}
