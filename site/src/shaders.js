export const LAYERS = ["relief", "imagery", "topo", "lidar", "slope", "aspect", "sun"];
// sun positions the hours-of-sun pass adds up, and the hours its output of 1 stands for
export const SUN_SAMPLES = 24;
// the longest day of the season, 30 April, has 13 hours of sun
const SUN_FULL_H = 14;
export const OVERPRINTS = ["off", "all", "storm", "wind", "wet", "persistent", "freeze"];

export const vertex = /* glsl */ `
uniform float uExag;
uniform float uMorph;
attribute vec2 shape;
// the height of the coarser tile this one takes over from; the normal is that surface's too
attribute float fromY;
varying vec3 vNormal;
varying vec2 vShape;
varying vec2 vUv;
varying float vElev;
varying float vDist;
varying vec2 vXZ;

void main() {
  vUv = uv;
  vShape = shape;
  vElev = mix(fromY, position.y, uMorph);
  vec3 p = vec3(position.x, vElev * uExag, position.z);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vXZ = world.xz;
  vNormal = normalize(vec3(normal.x, normal.y / uExag, normal.z));
  vec4 mv = viewMatrix * world;
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

// winter grid: 8 aspects x 5 bands per texture, nearest-sampled and interpolated here
// so the bands blend by elevation and the aspects wrap around north
export const fragment = /* glsl */ `
precision highp float;
uniform int uLayer;
uniform int uOverprint;
uniform bool uSnow;
uniform bool uHasTex;
uniform bool uHasLidar;
uniform sampler2D uTex;
uniform sampler2D uLidar;
uniform sampler2D uGridA;   // swe, storm, wind, wet
uniform sampler2D uGridB;   // persistent, ice, freeze-thaw, corn
uniform vec3 uSun;
uniform vec3 uPaper;
uniform float uFogFar;
uniform float uPixelRatio;
uniform vec2 uHighlight;    // aspect index, band index; -1 for none
uniform float uElevated;
uniform float uExag;
uniform vec3 uProblemColor[4];
uniform vec3 uFreezeColor[3]; // corn, thawed and refrozen, ice all day
uniform bool uClock;
uniform float uDaylight;
uniform bool uTile;         // a detail tile drawn over the sheet
uniform bool uOwnTex;
uniform bool uOwnLines;
uniform sampler2D uTileTex;
uniform vec4 uTexPart; // the part of uTileTex this tile shows: offset, then size
uniform sampler2D uFromTex; // what the tile showed before uTileTex, and the part of it
uniform vec4 uFromPart;
uniform float uTexFade;     // 0 while it still shows that, 1 once uTileTex has taken over
uniform sampler2D uTileLines;
uniform sampler2D uLines;   // how near the closest road (r) and trail (g) is, see lines.js
uniform vec2 uShow;         // roads, trails
uniform bool uOwnSki;
uniform sampler2D uTileSki;
uniform sampler2D uSki;     // how near the closest easy (r), intermediate (g) and advanced (b) run is
uniform bool uShowSki;
uniform vec3 uSkiEasy;
uniform vec3 uSkiMid;
uniform vec3 uSkiHard;
uniform vec3 uSkiLift;
uniform bool uOwnClosure;
uniform sampler2D uTileClosure;
uniform sampler2D uClosure; // a closed area: r is 1 inside it, g how near its outline is
uniform bool uShowClosure;
uniform vec3 uClosed;
uniform vec3 uRoad;
uniform vec3 uTrail;
uniform vec3 uCase;
uniform bool uMasked;
uniform sampler2D uMask;    // where detail tiles cover the sheet
uniform vec2 uMaskScale;
uniform vec2 uMaskOffset;
uniform vec4 uSheet;        // west, north, east and south edges of the sheet
uniform sampler2D uSunHours; // hours of direct sun over the day, as a share of fourteen
uniform sampler2D uHeights; // the sheet's own heights in metres, for cast shadows
uniform float uTop;         // the highest of them
uniform bool uContours;
uniform float uCell;        // metres between this mesh's height samples
// A tile has its slope (r, g, as rise per metre east and south), its fine detail (b) and
// its height (a) in a texture, read from uMask: the sheet keeps its mask there and a tile
// its ground, and the shader only ever reads one of the two
uniform bool uOwnGround;
uniform vec3 uGround;       // nodes across that texture, the height its heights are above, metres a node
uniform float uMorph;       // 0 as a tile takes over from the coarser one above, 1 once settled
uniform sampler2D uFine;    // heights of the tiles round the middle of the view, for shadows
uniform vec4 uFineBox;      // its west and north edges, its width in metres and in nodes; no width for none

varying vec3 vNormal;
varying vec2 vShape;        // relief and enclosure, see shape.js
varying vec2 vUv;
varying float vElev;
varying float vDist;
varying vec2 vXZ;

const float BAND0 = 2000.0;
const float BANDW = 300.0;

vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }

vec3 ramp(float e) {
  vec3 c0 = srgb(vec3(0.53, 0.60, 0.47));
  vec3 c1 = srgb(vec3(0.64, 0.69, 0.52));
  vec3 c2 = srgb(vec3(0.78, 0.77, 0.56));
  vec3 c3 = srgb(vec3(0.88, 0.84, 0.64));
  vec3 c4 = srgb(vec3(0.94, 0.91, 0.80));
  vec3 c5 = srgb(vec3(0.97, 0.95, 0.89));
  if (e < 1200.0) return mix(c0, c1, smoothstep(600.0, 1200.0, e));
  if (e < 1900.0) return mix(c1, c2, (e - 1200.0) / 700.0);
  if (e < 2500.0) return mix(c2, c3, (e - 1900.0) / 600.0);
  if (e < 3100.0) return mix(c3, c4, (e - 2500.0) / 600.0);
  return mix(c4, c5, clamp((e - 3100.0) / 400.0, 0.0, 1.0));
}

vec4 cell(sampler2D t, float a, float b) {
  return texture2D(t, vec2((mod(a, 8.0) + 0.5) / 8.0, (b + 0.5) / 5.0));
}

vec4 grid(sampler2D t, float aspect, float elev) {
  float a = aspect / 45.0;
  float b = clamp((elev - BAND0) / BANDW - 0.5, 0.0, 4.0);
  float a0 = floor(a);
  float b0 = floor(b);
  float fa = a - a0;
  float fb = b - b0;
  float b1 = min(b0 + 1.0, 4.0);
  vec4 lo = mix(cell(t, a0, b0), cell(t, a0 + 1.0, b0), fa);
  vec4 hi = mix(cell(t, a0, b1), cell(t, a0 + 1.0, b1), fa);
  return mix(lo, hi, fb);
}

// steep ground is drawn darker, so cliffs and chute walls stand out: none of it under 25
// degrees, all of steep from 55
float steepTone(float slope, float steep) {
  return 1.0 - steep * smoothstep(25.0, 55.0, slope);
}

// How much of a contour line covers the pixel: a line every 40 ft one pixel wide and every
// 200 ft two. Each fades out before its lines crowd, the 40 ft ones from 13 pixels apart to 5
// and the 200 ft ones from 20 to 10, so zooming out or tilting thins them instead of filling in
float contour(float h) {
  float feet = h * 3.28084;
  // feet per pixel along the slope; fwidth would make lines across the diagonal wider
  float across = length(vec2(dFdx(feet), dFdy(feet))) * uPixelRatio;
  // flat ground has no line, and at a line's own height would divide 0 by 0. Nothing is drawn
  // under 20 ft, which keeps the sea clear
  if (across == 0.0 || feet < 20.0) return 0.0;
  float thin = clamp(1.0 - abs(fract(feet / 40.0 + 0.5) - 0.5) * 40.0 / across, 0.0, 1.0);
  float thick = clamp(1.5 - abs(fract(feet / 200.0 + 0.5) - 0.5) * 200.0 / across, 0.0, 1.0);
  // heights 150 to 300 m apart are too coarse to carry a 40 ft step on gentle ground
  float near = 1.0 - smoothstep(150.0, 300.0, uCell);
  return near * max(thin * smoothstep(5.0, 13.0, 40.0 / across), thick * smoothstep(10.0, 20.0, 200.0 / across));
}

float lightness(vec3 c) {
  return (max(max(c.r, c.g), c.b) + min(min(c.r, c.g), c.b)) / 2.0;
}

// A wash over snow in the sun goes toward white, by at most a tenth of its lightness, and one
// out of the sun toward the blue of the sky, by a twentieth of its chroma at the same
// lightness. Worked on the colour as shown, so the washes still match the legend; the blue has
// to stay that small to keep a purple wash's hue within a few degrees
vec3 snowLight(vec3 c, float shade, float day) {
  vec3 g = pow(c, vec3(1.0 / 2.2));
  float l = lightness(g);
  g = mix(g, vec3(1.0), 0.1 * smoothstep(0.75, 1.0, shade) * min(l / max(1.0 - l, 1e-4), 1.0));
  l = lightness(g);
  float chroma = max(max(g.r, g.g), g.b) - min(min(g.r, g.g), g.b);
  vec3 cool = max(g + 0.05 * day * (1.0 - smoothstep(0.0, 0.2, shade)) * chroma * vec3(-0.45, -0.1, 0.55), 0.0);
  return pow(cool * l / max(lightness(cool), 1e-4), vec3(2.2));
}

float lines(vec2 p, vec2 dir, float spacing, float width) {
  float d = abs(fract(dot(p, dir) / spacing) - 0.5) * spacing;
  return 1.0 - smoothstep(width * 0.5 - 0.6, width * 0.5 + 0.6, d);
}

// How much of a pixel a line covers, given a channel that is 1 on the line and falls off as
// the square root of the distance over REACH texels. reach is half the line's width in
// screen pixels, so the line keeps its width however the canvas is stretched
const float REACH = 6.0;
float stroke(float v, float reach, float texelsPerPixel) {
  float d = REACH * (1.0 - v) * (1.0 - v) / texelsPerPixel;
  // shrunk a long way, every line is as wide as its fall-off, so let the map show through
  return clamp(reach + 0.5 - d, 0.0, 1.0) * step(0.02, v) * clamp(2.5 / texelsPerPixel, 0.5, 1.0);
}

// Texels of a canvas per screen pixel. Seen at a slant a canvas is squeezed one way, and the
// less squeezed way is the one that keeps lines thin
float texelsPerPixel(vec2 uv, ivec2 size) {
  vec2 t = uv * vec2(size);
  return max(min(length(dFdx(t)), length(dFdy(t))), 0.001);
}

// A tile's height here from its ground texture, as a smooth surface through the samples
// and not the flat facets between them, so contour lines curve where the mesh would kink.
// A cubic B-spline, taken as four blended reads
float smoothHeight(vec2 uv) {
  vec2 p = uv * (uGround.x - 1.0);
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (3.0 * f * f * f - 6.0 * f * f + 4.0) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 a = (i - 0.5 + w1 / (w0 + w1)) / uGround.x;
  vec2 b = (i + 1.5 + w3 / (w2 + w3)) / uGround.x;
  vec2 left = vec2(texture2D(uMask, vec2(a.x, a.y)).a, texture2D(uMask, vec2(a.x, b.y)).a);
  vec2 right = vec2(texture2D(uMask, vec2(b.x, a.y)).a, texture2D(uMask, vec2(b.x, b.y)).a);
  vec2 across = mix(right, left, w0.x + w1.x);
  return mix(across.y, across.x, w0.y + w1.y);
}

// A tile's basemap, coming in over the one it showed before
vec4 basemap(vec2 uv) {
  vec4 now = texture2D(uTileTex, uv * uTexPart.zw + uTexPart.xy);
  if (uTexFade >= 1.0) return now;
  return mix(texture2D(uFromTex, uv * uFromPart.zw + uFromPart.xy), now, uTexFade);
}

// The slope in degrees over a metre or two of a tile's own heights. The slope the layers
// class is read over several metres, which smooths away a cliff band a few metres high
float closeSlope(vec2 uv) {
  float reach = uGround.z < 1.5 ? 2.0 : 1.0;
  vec2 p = uv * (uGround.x - 1.0);
  vec2 lo = max(p - reach, 0.0);
  vec2 hi = min(p + reach, uGround.x - 1.0);
  vec2 c = (p + 0.5) / uGround.x;
  float east = texture2D(uMask, vec2((hi.x + 0.5) / uGround.x, c.y)).a - texture2D(uMask, vec2((lo.x + 0.5) / uGround.x, c.y)).a;
  float south = texture2D(uMask, vec2(c.x, (hi.y + 0.5) / uGround.x)).a - texture2D(uMask, vec2(c.x, (lo.y + 0.5) / uGround.x)).a;
  return degrees(atan(length(vec2(east / (hi.x - lo.x), south / (hi.y - lo.y))) / uGround.z));
}

// How much direct sun reaches a point: march toward the sun over the sheet's height grid.
// The sheet is coarse, so the ray starts on it too. Round the middle of the view the first
// stretch of the ray is checked against the tiles' own heights instead, which is where a
// chute wall or a ridge a few metres high casts its shadow; that fades out toward the edge
// of the ground those heights cover
float sunlight(vec2 uv, float h) {
  if (uSun.y < 0.02) return 0.0;
  vec2 size = uSheet.zw - uSheet.xy;
  float ground = max(h, texture2D(uHeights, uv).r) * uExag;
  float reach = min((uTop * uExag - ground) / uSun.y, 0.25 * max(size.x, size.y));
  // a tile can stand a little above anything on the sheet, and nothing can shade it there
  if (reach <= 0.0) return 1.0;
  vec2 f = uFineBox.z > 0.0 ? (vXZ - uFineBox.xy) / uFineBox.z : vec2(-1.0);
  float inside = smoothstep(0.02, 0.12, min(min(f.x, f.y), min(1.0 - f.x, 1.0 - f.y)));
  float close = 0.16 * uFineBox.z;
  float lit = 1.0;
  float past = 1.0;
  // how far along the ray the tiles' heights were read; the sheet answers for the rest
  float seen = 0.0;
  if (inside > 0.0) {
    float node = uFineBox.z / (uFineBox.w - 1.0);
    for (int i = 1; i <= 20; i++) {
      float t = close * pow(float(i) / 20.0, 1.6);
      vec2 p = f + uSun.xz * t / uFineBox.z;
      if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) break;
      float g = texture2D(uFine, (p * (uFineBox.w - 1.0) + 0.5) / uFineBox.w).r;
      // no tile is drawn there
      if (g < -1000.0) continue;
      seen = t;
      // a third of a node of slack, or the facets of the mesh would shade themselves
      past = min(past, ((h - g) * uExag + uSun.y * t + 0.3 * node) / (t * 0.05));
    }
  }
  for (int i = 1; i <= 24; i++) {
    float t = reach * pow(float(i) / 24.0, 1.6);
    float over = ground + uSun.y * t - texture2D(uHeights, uv + uSun.xz * t / size).r * uExag;
    // dividing by the distance widens the soft edge the further the shadow is thrown
    lit = min(lit, over / (t * 0.05));
    if (t > seen) past = min(past, over / (t * 0.05));
  }
  return clamp(mix(lit, past, inside), 0.0, 1.0);
}

void main() {
  // a tile keeps to the sheet, and borrows the sheet's basemap and lines until its own arrive
  vec2 suv = uTile ? (vXZ - uSheet.xy) / (uSheet.zw - uSheet.xy) : vUv;
  // a tile showing part of a coarser tile's image has finer ground than the image does
  bool lent = uOwnTex && uTexPart.z < 1.0;
  // derivatives have to be taken before a discard
  float perPixel = texelsPerPixel(uOwnLines ? vUv : suv, uOwnLines ? textureSize(uTileLines, 0) : textureSize(uLines, 0));
  float skiPerPixel = texelsPerPixel(uOwnSki ? vUv : suv, uOwnSki ? textureSize(uTileSki, 0) : textureSize(uSki, 0));
  float closurePerPixel = texelsPerPixel(uOwnClosure ? vUv : suv, uOwnClosure ? textureSize(uTileClosure, 0) : textureSize(uClosure, 0));
  vec4 own = vec4(0.0);
  float high = vElev;
  if (uOwnGround) {
    own = texture2D(uMask, (vUv * (uGround.x - 1.0) + 0.5) / uGround.x);
    high = mix(vElev, uGround.y + smoothHeight(vUv), uMorph);
  }
  float line = contour(high);
  if (uTile) {
    if (vXZ.x < uSheet.x || vXZ.y < uSheet.y || vXZ.x > uSheet.z || vXZ.y > uSheet.w) discard;
  } else if (uMasked && texture2D(uMask, vUv * uMaskScale + uMaskOffset).r > 0.5) {
    discard;
  }
  vec3 n = normalize(vNormal);
  // the mesh's normal is the coarser tile's; the tile's own slope takes over as it settles
  if (uOwnGround) n = normalize(mix(n, normalize(vec3(-own.r, 1.0 / uExag, -own.g)), uMorph));
  // ground of a few metres a sample has detail worth showing; 0.69 is ground with none
  float fineShade = uOwnGround && uCell < 6.0 ? mix(0.69, own.b, uMorph) : -1.0;
  // n is the exaggerated normal, right for shading; slope classes need the true-scale one
  vec3 nt = normalize(vec3(n.x, n.y * uExag, n.z));
  float slope = degrees(acos(clamp(nt.y, -1.0, 1.0)));
  float aspect = mod(degrees(atan(n.x, -n.z)) + 360.0, 360.0);
  // snow lies on ground up to 52 degrees and on none past 62, by the steepest the ground is
  // close by, so a cliff band in a slope that holds snow is bare
  float steepest = uOwnGround && uCell < 6.0 ? max(slope, mix(slope, closeSlope(vUv), uMorph)) : slope;
  float holds = 1.0 - smoothstep(52.0, 62.0, steepest);
  float sun = uClock ? sunlight(suv, vElev) : 1.0;
  float shade = clamp(dot(n, uSun), 0.0, 1.0) * sun;
  float lit = pow(shade, 0.85);
  vec3 shadow = srgb(vec3(0.31, 0.37, 0.53));
  // with the sun down steep ground is only a little darker, so the night relief stays readable
  float tone = steepTone(slope, uClock ? mix(0.08, 0.22, uDaylight) : 0.22);
  float closed = vShape.y;
  // the slope, aspect and sun colours go over the relief as it was, so they match their legends
  if (uLayer >= 4) {
    tone = 1.0;
    closed = 0.0;
  }
  vec3 col;

  if (uLayer == 3) {
    // the lidar hillshade where a sheet or tile has one, else the same look from the terrain itself
    float g = 0.1 + 0.9 * pow(shade, 0.9);
    if (uOwnTex || uHasTex) {
      float raw = uOwnTex ? basemap(vUv).r : texture2D(uTex, suv).r;
      g = pow(clamp((raw - 0.28) / 0.66, 0.0, 1.0), 1.15);
    }
    // a tile drawn under a coarser image adds the fine detail of its own ground
    if (fineShade >= 0.0 && (!uOwnTex || lent)) g = clamp(g * mix(1.0, fineShade * 1.45, lent ? 0.3 : 0.45), 0.0, 1.0);
    col = mix(srgb(vec3(0.17, 0.19, 0.26)), srgb(vec3(0.95, 0.95, 0.92)), g);
  } else if (uLayer == 0 || !(uHasTex || uOwnTex)) {
    vec3 base = ramp(vElev);
    vec3 warm = mix(base, srgb(vec3(0.96, 0.88, 0.62)), smoothstep(0.62, 1.0, shade) * 0.4);
    float detail = 1.0;
    if (uOwnTex) detail = mix(1.0, basemap(vUv).r * 1.45, 0.45) * (lent && fineShade >= 0.0 ? mix(1.0, fineShade * 1.45, 0.3) : 1.0);
    else if (fineShade >= 0.0) detail = mix(1.0, fineShade * 1.45, 0.45);
    else if (uHasLidar) detail = mix(1.0, texture2D(uLidar, suv).r * 1.45, 0.45);
    // closed-in ground loses light, not colour, so it goes no darker than the shadow colour
    col = mix(shadow, warm, (0.2 + 0.8 * lit) * max(1.0 - 1.6 * closed, 0.0)) * detail * tone;
  } else {
    vec3 t = uOwnTex ? basemap(vUv).rgb : texture2D(uTex, suv).rgb;
    if (uLayer == 1) {
      // The photo has its own light in it, so a second one would only darken whole faces. It
      // is shaded by the ground's shape instead: lighter and darker where the fine shape
      // leaves the broad one, darker where steep or closed in. The clock's sun still falls on it
      float form = 2.0 * clamp(0.5 + vShape.x, 0.0, 1.0) * tone * (1.0 - 0.6 * vShape.y);
      col = t * form * (uClock ? 0.72 + 0.42 * lit : 1.0);
    } else {
      col = t * mix(0.85, 1.0, 0.2 + 0.8 * lit);
    }
  }

  if (uLayer == 4) {
    vec3 g = vec3(dot(col, vec3(0.3, 0.55, 0.15)));
    col = mix(col, g * 1.1, 0.6);
    vec3 c = vec3(-1.0);
    if (slope >= 45.0) c = srgb(vec3(0.42, 0.11, 0.44));
    else if (slope >= 35.0) c = srgb(vec3(0.84, 0.19, 0.19));
    else if (slope >= 30.0) c = srgb(vec3(0.94, 0.58, 0.17));
    else if (slope >= 25.0) c = srgb(vec3(0.96, 0.90, 0.55));
    if (c.x >= 0.0) col = mix(col, c * (0.6 + 0.5 * lit), 0.78);
  } else if (uLayer == 5) {
    float h = radians(aspect);
    vec3 c = 0.55 + 0.33 * vec3(cos(h), cos(h - 2.094), cos(h + 2.094));
    col = srgb(c) * (0.55 + 0.55 * lit);
    col = mix(col, vec3(dot(col, vec3(0.33))), smoothstep(12.0, 4.0, slope));
  } else if (uLayer == 6) {
    float x = texture2D(uSunHours, suv).r * 4.0;
    vec3 c = srgb(vec3(0.14, 0.19, 0.37));
    c = mix(c, srgb(vec3(0.17, 0.44, 0.56)), clamp(x, 0.0, 1.0));
    c = mix(c, srgb(vec3(0.18, 0.63, 0.53)), clamp(x - 1.0, 0.0, 1.0));
    c = mix(c, srgb(vec3(0.56, 0.79, 0.35)), clamp(x - 2.0, 0.0, 1.0));
    c = mix(c, srgb(vec3(0.97, 0.90, 0.39)), clamp(x - 3.0, 0.0, 1.0));
    col = c * (0.62 + 0.45 * lit);
  }

  vec4 A = grid(uGridA, aspect, vElev);
  vec4 B = grid(uGridB, aspect, vElev);
  float onModel = smoothstep(BAND0 - 180.0, BAND0, vElev);

  // the day clock lights the terrain from the real sun, so night has to go dark
  if (uClock) col *= mix(srgb(vec3(0.45, 0.5, 0.66)), vec3(1.0), uDaylight);

  // the hours-of-sun layer is a reading of the ground, which snow would only hide
  if (uSnow && uLayer != 6) {
    float swe = A.x * onModel;
    float cover = smoothstep(12.0, 45.0, swe) * holds;
    vec3 snow = mix(srgb(vec3(0.43, 0.50, 0.70)), srgb(vec3(0.99, 0.99, 0.97)), pow(shade, 1.3));
    if (B.y > 0.5 && uLayer == 0) snow = mix(snow, srgb(vec3(0.70, 0.80, 0.90)) * (0.6 + 0.5 * lit), 0.35);
    col = mix(col, snow, cover * (uLayer == 0 ? 1.0 : 0.85));
  }

  if (uOverprint == 6) {
    float cover = smoothstep(12.0, 45.0, A.x * onModel) * holds;
    float cycled = smoothstep(0.35, 0.65, B.z);
    float corn = smoothstep(0.35, 0.65, B.w);
    float iceAllDay = smoothstep(0.7, 0.9, B.y) * (1.0 - cycled);
    // washes shaded with the ground under them, so the slope still reads through
    float light = 0.55 + 0.55 * lit;
    float day = uClock ? uDaylight : 1.0;
    if (uClock) {
      // illustration only: the model knows a slope thawed and refroze that day, not when, so
      // slopes it flags soften while the real sun is on them and are frozen the rest of the day
      float thawed = max(cycled, corn);
      float soft = thawed * smoothstep(0.25, 0.5, dot(n, uSun) * sun) * smoothstep(0.3, 0.7, uDaylight);
      float frozen = max(thawed * (1.0 - soft), iceAllDay);
      col = mix(col, srgb(vec3(0.93, 0.86, 0.72)) * (0.55 + 0.5 * lit), soft * cover * 0.6);
      col = mix(col, snowLight(uFreezeColor[2] * light, shade, day), frozen * cover * 0.5);
    } else {
      col = mix(col, snowLight(uFreezeColor[0] * light, shade, day), corn * cover * 0.7);
      col = mix(col, snowLight(uFreezeColor[1] * light, shade, day), cycled * (1.0 - corn) * cover * 0.5);
      col = mix(col, snowLight(uFreezeColor[2] * light, shade, day), iceAllDay * cover * 0.55);
    }
  }

  if (uOverprint > 0 && uOverprint < 6) {
    float terrain = smoothstep(28.0, 30.0, slope) * (1.0 - smoothstep(50.0, 55.0, slope)) * onModel;
    float vals[4];
    vals[0] = A.y; vals[1] = A.z; vals[2] = A.w; vals[3] = B.x;
    int k = uOverprint - 2;
    if (uOverprint == 1) {
      k = 0;
      for (int i = 1; i < 4; i++) if (vals[i] > vals[k]) k = i;
    }
    float v = 0.0;
    for (int i = 0; i < 4; i++) if (i == k) v = vals[i];
    float show = smoothstep(0.18, 0.26, v) * terrain;
    if (show > 0.0) {
      vec3 pc = vec3(0.0);
      for (int i = 0; i < 4; i++) if (i == k) pc = uProblemColor[i];
      // a wash in the problem's colour, shaded with the ground, twice as strong once elevated
      col = mix(col, snowLight(pc * (0.55 + 0.55 * lit), shade, uClock ? uDaylight : 1.0), show * (v >= uElevated ? 0.6 : 0.3));
    }
  }

  if (uHighlight.x >= 0.0) {
    float da = abs(mod(aspect - uHighlight.x * 45.0 + 540.0, 360.0) - 180.0);
    float lo = BAND0 + uHighlight.y * BANDW;
    bool inside = da < 22.5 && vElev >= lo && vElev < lo + BANDW && slope >= 25.0;
    col = inside ? mix(col, srgb(vec3(0.76, 0.27, 0.18)), 0.55) : mix(col, vec3(dot(col, vec3(0.33))), 0.35);
  }

  // the topo map has contours of its own
  if (uContours && uLayer != 2) {
    float dusk = uClock ? mix(0.5, 1.0, uDaylight) : 1.0;
    if (uLayer == 1) {
      // near-white over the photo, where brown is lost, and mixed as the screen shows it:
      // in linear light a white line at this strength comes out nearly solid
      vec3 shown = pow(col, vec3(1.0 / 2.2));
      col = pow(mix(shown, vec3(0.96, 0.95, 0.9) * dusk, line * 0.4), vec3(2.2));
    } else {
      col = mix(col, srgb(vec3(0.36, 0.22, 0.12)) * dusk, line * (uLayer == 3 ? 0.45 : 0.55));
    }
  }

  vec3 ln = uOwnLines ? texture2D(uTileLines, vUv).rgb : texture2D(uLines, suv).rgb;
  col = mix(col, uCase, stroke(ln.r, 2.2, perPixel) * uShow.x * 0.85);
  col = mix(col, uRoad, stroke(ln.r, 0.9, perPixel) * uShow.x);
  col = mix(col, uCase, stroke(ln.g, 2.4, perPixel) * uShow.y * 0.6);
  col = mix(col, uTrail, stroke(ln.g, 1.5, perPixel) * uShow.y);

  if (uShowSki) {
    vec3 sk = uOwnSki ? texture2D(uTileSki, vUv).rgb : texture2D(uSki, suv).rgb;
    // a lift is in every channel at once, so what the three share is the lift
    float lift = min(sk.r, min(sk.g, sk.b));
    col = mix(col, uCase, stroke(max(sk.r, max(sk.g, sk.b)), 2.6, skiPerPixel) * 0.85);
    col = mix(col, uSkiEasy, stroke(sk.r - lift, 1.3, skiPerPixel));
    col = mix(col, uSkiMid, stroke(sk.g - lift, 1.3, skiPerPixel));
    col = mix(col, uSkiHard, stroke(sk.b - lift, 1.3, skiPerPixel));
    col = mix(col, uSkiLift, stroke(lift, 0.9, skiPerPixel));
  }

  if (uShowClosure) {
    vec2 cl = uOwnClosure ? texture2D(uTileClosure, vUv).rg : texture2D(uClosure, suv).rg;
    float hatch = lines(gl_FragCoord.xy / uPixelRatio, normalize(vec2(1.0, 1.0)), 9.0, 1.6);
    col = mix(col, uClosed, smoothstep(0.4, 0.6, cl.r) * (0.12 + 0.6 * hatch));
    col = mix(col, uClosed, stroke(cl.g, 1.2, closurePerPixel));
  }

  float fog = smoothstep(uFogFar * 0.45, uFogFar, vDist);
  col = mix(col, uPaper, fog * 0.55);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

// One pass over the sheet's height grid: for each cell, add up the sun positions of a day
// that reach it, by the same march the terrain shader uses for shadows, at true scale
export const sunHoursVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const sunHoursFragment = /* glsl */ `
precision highp float;
uniform sampler2D uHeights;
uniform float uTop;
uniform vec2 uSize;        // the sheet in metres
uniform vec2 uCell;        // one height cell as a share of the sheet
uniform vec3 uSuns[${SUN_SAMPLES}];
uniform float uHoursEach;
varying vec2 vUv;

float direct(float h, vec3 sun) {
  float reach = min((uTop - h) / sun.y, 0.25 * max(uSize.x, uSize.y));
  if (reach <= 0.0) return 1.0;
  float lit = 1.0;
  for (int i = 1; i <= 16; i++) {
    float t = reach * pow(float(i) / 16.0, 1.6);
    float over = h + sun.y * t - texture2D(uHeights, vUv + sun.xz * t / uSize).r;
    // the soft edge narrows with a low sun, or open ground would lose its first and last hour
    lit = min(lit, over / (t * min(0.05, sun.y)));
  }
  return clamp(lit, 0.0, 1.0);
}

void main() {
  float h = texture2D(uHeights, vUv).r;
  float east = texture2D(uHeights, vUv + vec2(uCell.x, 0.0)).r - texture2D(uHeights, vUv - vec2(uCell.x, 0.0)).r;
  float south = texture2D(uHeights, vUv + vec2(0.0, uCell.y)).r - texture2D(uHeights, vUv - vec2(0.0, uCell.y)).r;
  vec3 n = normalize(vec3(-east / (2.0 * uCell.x * uSize.x), 1.0, -south / (2.0 * uCell.y * uSize.y)));
  float hours = 0.0;
  for (int i = 0; i < ${SUN_SAMPLES}; i++) {
    // a slope facing away from the sun gets none, however clear the sky above it
    hours += uHoursEach * direct(h, uSuns[i]) * smoothstep(0.0, 0.02, dot(n, uSuns[i]));
  }
  gl_FragColor = vec4(vec3(hours / ${SUN_FULL_H}.0), 1.0);
}
`;

// the sky behind the terrain: the horizon's colour at the horizon, rising to the sky's, and
// the haze's below it, where the ground runs out
export const skyVertex = /* glsl */ `
varying float vY;
void main() {
  vY = position.y;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

export const skyFragment = /* glsl */ `
uniform vec3 uSky;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform float uHorizonY;    // where the horizon is, from -1 at the bottom of the view to 1
varying float vY;
void main() {
  float up = vY - uHorizonY;
  vec3 col = up > 0.0 ? mix(uHorizon, uSky, smoothstep(0.0, 0.7, up)) : mix(uHorizon, uHaze, smoothstep(0.0, 0.12, -up));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export const skirtVertex = /* glsl */ `
uniform float uExag;
varying float vElev;
void main() {
  vElev = position.y;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position.x, position.y * uExag, position.z, 1.0);
}
`;

export const skirtFragment = /* glsl */ `
uniform vec3 uSide;
uniform vec3 uLine;
varying float vElev;
void main() {
  float d = abs(fract(vElev / 500.0 + 0.5) - 0.5) * 500.0;
  float line = 1.0 - smoothstep(4.0, 9.0, d);
  gl_FragColor = vec4(mix(uSide, uLine, line * 0.55), 1.0);
  #include <colorspace_fragment>
}
`;
