import * as THREE from "three";

const LAT = THREE.MathUtils.degToRad(34.28);

function declination(day) {
  const doy = Math.round((Date.UTC(2025, 10, 15 + day) - Date.UTC(2025, 0, 1)) / 86400000) + 1;
  return THREE.MathUtils.degToRad(23.44) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
}

// same declination and hour-angle formulas as solar_tables() in src/model.py, at local solar time
export function sunAt(day, hour) {
  const dec = declination(day);
  const ha = THREE.MathUtils.degToRad(15 * (hour - 12));
  const sinEl = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(ha);
  const el = Math.asin(sinEl);
  const az = Math.atan2(-Math.cos(dec) * Math.sin(ha), Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.cos(ha) * Math.sin(LAT));
  return {
    dir: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)),
    daylight: THREE.MathUtils.smoothstep(sinEl, -0.05, 0.12),
  };
}

// sunrise and sunset over a flat horizon, in local solar hours
export function sunTimes(day) {
  const half = (Math.acos(-Math.tan(LAT) * Math.tan(declination(day))) * 12) / Math.PI;
  return { rise: 12 - half, set: 12 + half };
}

// the sun's direction at `count` moments spread evenly from sunrise to sunset, each standing
// for `hours` of the day
export function sunSamples(day, count) {
  const { rise, set } = sunTimes(day);
  const hours = (set - rise) / count;
  return { hours, dirs: Array.from({ length: count }, (_, i) => sunAt(day, rise + (i + 0.5) * hours).dir) };
}

// The model's own air temperature for an hour and a height, as hourly_from_daily() in
// src/socal_snowpack/forcing.py spreads a day: a cosine that peaks at 15:00, cooling with height
export function tempAt(weather, day, hour, elevM, meta) {
  const mid = (weather.tmax_c[day] + weather.tmin_c[day]) / 2;
  const half = (weather.tmax_c[day] - weather.tmin_c[day]) / 2;
  return mid + half * Math.cos((2 * Math.PI * (hour - 15)) / 24) + (meta.z_ref_m - elevM) * meta.lapse_c_per_m;
}

export function clockLabel(hour) {
  const h = Math.floor(hour);
  const m = Math.floor((hour - h) * 60 / 15) * 15;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

// to the minute, for sunrise and sunset
export function timeLabel(hour) {
  const total = Math.round(hour * 60);
  const h = Math.floor(total / 60);
  return `${((h + 11) % 12) + 1}:${String(total % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
