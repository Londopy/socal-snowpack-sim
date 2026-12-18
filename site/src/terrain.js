import * as THREE from "three";

export async function loadImage(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  // elevation is packed into the colour channels, so the decoder must leave them alone
  return createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
}

export function pixels(img) {
  const c = new OffscreenCanvas(img.width, img.height);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height).data;
}

// terrarium encoding, same as the AWS tiles the Python side reads
export async function loadHeights(url, signal) {
  const img = await loadImage(url, signal);
  const px = pixels(img);
  const h = new Float32Array(img.width * img.height);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < h.length; i++) {
    const v = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    h[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { heights: h, width: img.width, height: img.height, min, max };
}

// a plane in metres, x east, z south, y up; uv (0,0) is the north-west corner
export function terrainGeometry(dem, widthM, depthM) {
  const { width: w, height: h, heights } = dem;
  const geo = new THREE.PlaneGeometry(widthM, depthM, w - 1, h - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heights[i]);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  // filled in by the scene once it has worked the shape out
  geo.setAttribute("shape", new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  return geo;
}

export function heightAt(dem, u, v) {
  const x = Math.min(Math.max(u * (dem.width - 1), 0), dem.width - 1.001);
  const y = Math.min(Math.max(v * (dem.height - 1), 0), dem.height - 1.001);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const H = dem.heights;
  const i = y0 * dem.width + x0;
  const a = H[i] * (1 - fx) + H[i + 1] * fx;
  const b = H[i + dem.width] * (1 - fx) + H[i + dem.width + 1] * fx;
  return a * (1 - fy) + b * fy;
}

// Whether a sheet's ground stands between the camera and a point, so a marker there would show
// through a ridge. The camera is in the space the mesh is drawn in, heights times exag; the
// point's height is in metres. The grid only covers the sheet, so the walk skips what lies off
// it, and it stops two cells short of the point so a cell's average cannot hide a marker in a
// narrow valley. A camera under the ground, as it can be in the middle of a flight, hides nothing
export function behindGround(dem, width, depth, exag, cam, at) {
  const on = (x, z) => Math.abs(x) <= width / 2 && Math.abs(z) <= depth / 2;
  const ground = (x, z) => heightAt(dem, x / width + 0.5, z / depth + 0.5) * exag;
  if (on(cam.x, cam.z) && ground(cam.x, cam.z) > cam.y) return false;
  const dx = at.x - cam.x;
  const dz = at.z - cam.z;
  const dist = Math.hypot(dx, dz);
  const near = Math.max(80, (2 * width) / (dem.width - 1));
  const n = THREE.MathUtils.clamp(Math.round(dist / 40), 8, 96);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if ((1 - t) * dist < near) break;
    const x = cam.x + dx * t;
    const z = cam.z + dz * t;
    if (!on(x, z)) continue;
    if (ground(x, z) > cam.y + (at.y * exag - cam.y) * t + 10 * exag) return true;
  }
  return false;
}
