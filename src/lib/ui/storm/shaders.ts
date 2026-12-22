// The storm's shaders (GLSL ES 3.00), the same source on the web (WebGL 2) and on Android (OpenGL ES 3).
// One light, the discharge, and everything on the page is lit by it: its light is carried across the
// screen by radiance cascades (each cascade casts longer rays, in more directions, from fewer places,
// and is merged into the one below), letters stand in its way and throw real shadows, and the ground,
// the mist and the letters' cut edges catch it. Nothing here is a picture or a painted glow.

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
`;

/** Covers the target with one triangle. */
export const COVER = `${HEAD}
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** One piece of channel as a quad with room for its soft edge. `heat` is how hard it burns right now. */
export const CHANNEL_VERTEX = `${HEAD}
layout(location = 0) in vec4 ends;   // x0 y0 x1 y1, in css pixels
layout(location = 1) in vec3 charge; // what runs through it (0 to 1), when the front passes its start and its end
uniform vec2 size;
uniform float front;  // how far the leader has come, 0 to 1
uniform float flash;  // the return stroke, 0 to 1
uniform float rest;   // what stays lit when it is over
uniform float gives;  // 1 when this is the light it gives, 0 when it is how it looks: the trunk lights the ground, the hairlines only show
uniform float least;  // the narrowest line this target can hold, in css pixels
out vec2 across;      // along (px from start), across (px)
out float span;
out float wide;
out float heat;
void main() {
  vec2 a = ends.xy, b = ends.zw;
  float l = max(length(b - a), 1e-4);
  vec2 d = (b - a) / l, n = vec2(-d.y, d.x);
  float w = 0.32 + 3.4 * pow(charge.x, 0.72);
  float drawn = max(w * (1.0 + 0.5 * flash), least);
  float pad = drawn + 1.5;
  vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  float x = mix(-pad, l + pad, q.x), y = mix(-pad, pad, q.y);
  vec2 p = a + d * x + n * y;
  float passed = step(charge.y, front);
  // The leader's head burns; behind it the channel is dim until the return stroke runs back up.
  float head = exp(-max(front - charge.z, 0.0) * 46.0) * (1.0 - smoothstep(0.98, 1.0, front));
  float body = rest * (0.12 + 0.88 * pow(charge.x, 0.35));
  heat = passed * (body + head * 0.9 + flash * (0.25 + 2.6 * pow(charge.x, 0.5))) * (w / drawn) * mix(1.0, 0.25 + 3.4 * charge.x, gives);
  across = vec2(x, y);
  span = l;
  wide = drawn;
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
}`;

export const CHANNEL_FRAGMENT = `${HEAD}
in vec2 across;
in float span;
in float wide;
in float heat;
uniform float soft; // the edge's width in css pixels: one pixel of the target
out vec4 colour;
void main() {
  float d = length(vec2(max(max(-across.x, across.x - span), 0.0), across.y));
  float k = 1.0 - smoothstep(wide * 0.5 - soft * 0.5, wide * 0.5 + soft * 0.5, d);
  colour = vec4(heat * k, 0.0, 0.0, 0.0);
}`;

/** What stands in the light's way (the letters), into the scene's second channel. */
export const STAND_FRAGMENT = `${HEAD}
in vec2 uv;
uniform sampler2D letters;
out vec4 colour;
void main() { colour = vec4(0.0, textureLod(letters, vec2(uv.x, 1.0 - uv.y), 2.0).a, 0.0, 0.0); }`;

/**
 * One cascade. Cascade n has 4^(n+1) directions from probes 2^n apart, casting from where cascade n-1
 * stopped to four times as far; directions are laid out as tiles, so every cascade fills the same target.
 */
export const CASCADE_FRAGMENT = `${HEAD}
uniform sampler2D scene;  // light given off, what stands in the way; with mips
uniform sampler2D above;  // the next cascade, already merged
uniform vec2 grid;        // the light grid's size
uniform int n;
uniform int last;
out vec4 colour;
const float TAU = 6.28318530718;
const float NEAR = 2.4;
void main() {
  float space = exp2(float(n));
  float side = exp2(float(n + 1));                 // tiles a side
  vec2 probes = floor(grid / space);
  vec2 at = gl_FragCoord.xy;
  vec2 tile = floor(at / probes);
  if (tile.x >= side || tile.y >= side) { colour = vec4(0.0); return; }
  vec2 probe = mod(at, probes);                    // centred on .5
  vec2 from = probe * space;
  float ways = side * side;
  float way = tile.x + tile.y * side;
  float turn = (way + 0.5) / ways * TAU;
  vec2 dir = vec2(cos(turn), sin(turn));
  float near = NEAR * (exp2(2.0 * float(n)) - 1.0) / 3.0;
  float far = NEAR * (exp2(2.0 * float(n + 1)) - 1.0) / 3.0;
  // Steps lengthen with the distance, so what one cascade sees at its far end the next sees the same way.
  float light = 0.0, clear = 1.0, t = near;
  for (int i = 0; i < 48 && t < far - 1e-3; i++) {
    float stride = min(max(t * 0.085, 0.8), far - t);
    vec2 p = (from + dir * (t + 0.5 * stride)) / grid;
    if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) break;
    vec2 s = textureLod(scene, p, log2(max(max((t + stride) * TAU / ways, stride), 1.0))).rg;
    light += clear * s.r * stride;
    clear *= exp(-s.g * stride * 0.5);
    if (clear < 0.004) break;
    t += stride;
  }
  if (n < last && clear > 0.004) {
    float up = side * 2.0;
    vec2 more = floor(grid / (space * 2.0));
    vec2 q = clamp(from / (space * 2.0), vec2(0.5), more - 0.5);
    float sum = 0.0;
    for (int k = 0; k < 4; k++) {
      float w = way * 4.0 + float(k);
      vec2 t = vec2(mod(w, up), floor(w / up));
      sum += textureLod(above, (t * more + q) / vec2(textureSize(above, 0)), 0.0).r;
    }
    light += clear * sum * 0.25;
  }
  colour = vec4(light, 0.0, 0.0, 0.0);
}`;

/** Cascade 0's four directions become light (r) and where it comes from (g, b). */
export const GATHER_FRAGMENT = `${HEAD}
in vec2 uv;
uniform sampler2D cascade;
uniform vec2 grid;
out vec4 colour;
void main() {
  vec2 q = clamp(uv * grid, vec2(0.5), grid - 0.5), whole = vec2(textureSize(cascade, 0));
  float a = textureLod(cascade, q / whole, 0.0).r;                          // up and right
  float b = textureLod(cascade, (q + vec2(grid.x, 0.0)) / whole, 0.0).r;    // up and left
  float c = textureLod(cascade, (q + vec2(0.0, grid.y)) / whole, 0.0).r;    // down and left
  float d = textureLod(cascade, (q + grid) / whole, 0.0).r;                 // down and right
  colour = vec4((a + b + c + d) * 0.25, (a + d - b - c) * 0.25, (a + b - c - d) * 0.25, 1.0);
}`;

/** The ground, made once for a size: which way each spot faces (r, g), how much mist hangs over it (b), and a grain (a). */
export const GROUND_FRAGMENT = `${HEAD}
in vec2 uv;
uniform vec2 size;
out vec4 colour;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p, int o) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < o; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= 0.5; }
  return s;
}
// Forged and split: ridges where two noises meet, fine grain on top.
float relief(vec2 p) {
  vec2 q = p * 0.0052;
  q += 0.9 * vec2(fbm(q + 3.1, 3), fbm(q + 9.7, 3));
  float ridge = 1.0 - abs(2.0 * fbm(q * 1.7, 5) - 1.0);
  return ridge * ridge * 5.0 + fbm(p * 0.045, 4) * 5.0 + fbm(p * 0.21, 3) * 1.1;
}

void main() {
  vec2 px = vec2(uv.x, 1.0 - uv.y) * size;
  float h = relief(px), e = 1.1;
  vec2 slope = vec2(relief(px + vec2(e, 0)) - h, h - relief(px + vec2(0, e))) / e;
  vec3 nrm = normalize(vec3(-slope * 0.9, 1.0));
  float mist = fbm(px * 0.0031 + 1.4 * fbm(px * 0.0024, 3), 5);
  colour = vec4(nrm.xy * 0.5 + 0.5, smoothstep(0.28, 0.78, mist), fbm(px * vec2(0.55, 0.035), 4));
}`;

/** The page as the light finds it: ground, mist, letters, then the channel itself. */
export const SCENE_FRAGMENT = `${HEAD}
in vec2 uv;
uniform sampler2D light;    // from GATHER
uniform sampler2D channel;  // the channel at full size
uniform sampler2D letters;  // the letters at full size; with mips
uniform sampler2D earth;    // from GROUND
uniform vec2 size;          // css pixels
uniform vec3 ground;        // the page's own colours, linear
uniform vec3 ink;
uniform float day;          // 0 storm-dark, 1 daylight
uniform float live;         // how much of the light is a discharge happening now: it is blue, what stays is white
out vec4 colour;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec2 px = vec2(uv.x, 1.0 - uv.y) * size;       // css pixels, down from the top
  vec3 l = textureLod(light, uv, 0.0).rgb;
  float f = l.r;
  vec2 from = l.gb / max(f, 1e-4);               // toward the light, y up
  vec3 cold = mix(vec3(1.0), vec3(0.62, 0.8, 1.0), live);

  // Ground.
  vec4 made = textureLod(earth, uv, 0.0);
  vec3 nrm = vec3(made.rg * 2.0 - 1.0, 0.0);
  nrm.z = sqrt(max(1.0 - dot(nrm.xy, nrm.xy), 0.0));
  float mist = made.b;
  // Low and raking where the light all comes one way, overhead where it comes from everywhere.
  vec3 way = normalize(vec3(from * 2.0, 0.55));
  float lit = max(dot(nrm, way), 0.0);
  float shine = pow(max(dot(nrm, normalize(way + vec3(0, 0, 1))), 0.0), 60.0);
  vec3 dark = ground + cold * f * (0.012 + 0.11 * lit * lit + 0.05 * shine + 0.03 * mist * mist);
  // By day the sky lights everything; the discharge lifts it and what stands in its way holds it back.
  float held = f / (f + 0.35);
  vec3 bright = ground * (0.80 + 0.10 * (lit - 0.5) + 0.20 * held + 0.03 * (mist - 0.5));
  vec3 c = mix(dark, bright, day);

  // Letters: flat, and exactly as bright as the light that reaches them. A letter stops the light, so
  // what falls on it is read just outside it, from all sides, and the brightest side wins.
  vec2 at = vec2(uv.x, 1.0 - uv.y);
  float k = textureLod(letters, at, 0.0).a;
  if (k > 0.0) {
    float sum = 0.0, all = 0.0;
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 2.39996, r = 5.0 + 2.6 * float(i);
      vec2 o = vec2(cos(a), sin(a)) * r;
      float open = 1.0 - textureLod(letters, at + o / size, 1.0).a;
      sum += open * textureLod(light, uv + vec2(o.x, -o.y) / size, 0.0).r;
      all += open;
    }
    float near = sum / max(all, 0.5);
    vec3 face = ink * (0.60 + 0.55 * near / (near + 0.30) + 0.04 * (made.a - 0.5));
    face = mix(face, face * cold * 1.35, live * 0.6);
    c = mix(c, mix(face, ink, day), k);
  }

  // The channel: white-hot where most runs through it.
  float q = textureLod(channel, uv, 0.0).r;
  vec3 hot = mix(cold, vec3(1.0), clamp(q * 0.6, 0.0, 1.0)) * q;
  vec3 burnt = mix(c, ink, clamp(q * 1.15, 0.0, 1.0));
  c = mix(c + hot * 1.25, mix(burnt, vec3(1.0), clamp(live * q * 0.7, 0.0, 1.0)), day);

  // Highlights roll off instead of clipping; the lower edge settles into the page.
  c = mix(c, 1.0 - exp(-c * 1.12), step(day, 0.5) * smoothstep(0.35, 1.0, max(c.r, max(c.g, c.b))));
  c = mix(ground, c, smoothstep(0.0, 90.0, size.y - px.y));
  // Half a step of noise, so slow gradients don't band.
  colour = vec4(srgb(c) + (hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 7.7) - 1.0) / 255.0, 1.0);
}`;
