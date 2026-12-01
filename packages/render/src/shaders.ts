// One full-screen pass: geometry (placement, straighten, crop, flip, quarter turns) and then
// colour, after immich-raw's order:
//   linear light: exposure, white balance
//   OKLab: vibrance, saturation, Color Mixer (per hue band)
//   display (sRGB): a custom look (.cube LUT), the tone curve (contrast … blacks, parametric curve, fade), Color Grading
//   then vignette and grain.
// The CPU side (color.ts) turns the clip's settings into these uniforms. HDR sources are
// tone-mapped by the browser before they reach the texture.

export const VERTEX = /* glsl */ `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  // a_pos is -1..1; v_uv is 0..1 with y down (top-left origin, like the crop).
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform vec4 u_place;      // x, y, w, h of the picture on the canvas (0..1)
uniform vec4 u_crop;       // x, y, w, h of the crop in the rotated picture (0..1)
uniform int u_rotate;      // 0, 90, 180, 270
uniform float u_straighten;// radians
uniform float u_zoom;      // straighten zoom (no black corners)
uniform vec2 u_contentPx;  // cropped picture size in pixels (for an undistorted straighten)
uniform bool u_flip;
uniform float u_alpha;     // < 1: drawn over the picture already there (a dissolve)
uniform float u_dip;       // 0..1 of the way to u_dipColor (a dip to black or white)
uniform vec3 u_dipColor;

uniform float u_exposure;  // EV
uniform bool u_balanced;
uniform mat3 u_wb;         // linear sRGB white balance
uniform vec2 u_presence;   // vibrance, saturation (-1..1)
uniform bool u_mixer;
uniform float u_bandHue[8];
uniform float u_mixHue[8];
uniform float u_mixSat[8];
uniform float u_mixLum[8];
uniform bool u_lut;
uniform float u_lutAmount;   // 0..1
uniform highp sampler3D u_lutTex; // custom look: display sRGB -> sRGB, red along x
uniform bool u_tone;
uniform sampler2D u_toneTex; // 256 × 1: the display tone curve
uniform bool u_grading;
uniform vec2 u_gradeAB[4];   // shadows, midtones, highlights, global
uniform vec4 u_gradeLum;
uniform vec2 u_gradeShape;
uniform float u_vignette;    // -1..1
uniform float u_grain;       // 0..1
uniform float u_grainCell;   // grain size in pixels
uniform float u_seed;        // changes with the frame
uniform float u_aspect;      // canvas width / height

const float TAU = 6.28318530718;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec2 unrotate(vec2 r) {
  if (u_rotate == 90) return vec2(r.y, 1.0 - r.x);
  if (u_rotate == 180) return vec2(1.0 - r.x, 1.0 - r.y);
  if (u_rotate == 270) return vec2(1.0 - r.y, r.x);
  return r;
}

vec3 decodeSrgb(vec3 v) { return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }
vec3 encodeSrgb(vec3 v) { return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }

vec3 toOklab(vec3 c) {
  vec3 lms = mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * c;
  lms = sign(lms) * pow(abs(lms), vec3(1.0 / 3.0));
  return mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * lms;
}
vec3 fromOklab(vec3 lab) {
  vec3 lms = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * lab;
  lms = lms * lms * lms;
  return mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * lms;
}

// A per-band setting at OKLab hue h: neighbouring bands blend smoothly (as in immich-raw).
float bandValue(float v[8], float h) {
  float h0 = u_bandHue[0];
  float x = h0 + mod(h - h0, TAU);
  for (int i = 0; i < 8; i++) {
    float a = u_bandHue[i];
    float b = i == 7 ? h0 + TAU : u_bandHue[i + 1];
    if (x <= b) return mix(v[i], v[(i + 1) % 8], smoothstep(a, b, x));
  }
  return v[0];
}

float tone(float x) { return texture(u_toneTex, vec2(clamp(x, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, 0.5)).r; }

// Lightroom's Color Grading on display colours: shadow, midtone and highlight wheels weighted by
// lightness, plus the global wheel. Pure black stays neutral.
vec3 colorGrade(vec3 enc) {
  vec3 lab = toOklab(decodeSrgb(enc));
  float y = clamp(lab.x, 0.0, 1.0);
  float p = u_gradeShape.x;
  float t = y < p ? 0.5 * y / p : 0.5 + 0.5 * (y - p) / (1.0 - p);
  float ws = pow(1.0 - t, u_gradeShape.y);
  float wh = pow(t, u_gradeShape.y);
  float wm = max(1.0 - ws - wh, 0.0);
  float fade = smoothstep(0.0, 0.1, y);
  lab.yz += (ws * u_gradeAB[0] + wm * u_gradeAB[1] + wh * u_gradeAB[2] + u_gradeAB[3]) * fade;
  lab.x += dot(vec4(ws, wm, wh, 1.0), u_gradeLum) * fade;
  return encodeSrgb(clamp(fromOklab(lab), 0.0, 1.0));
}

// pcg3d hash: uniform noise per pixel cell and frame.
float noise(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x) / 4294967295.0;
}

void finish(vec3 c) {
  outColor = vec4(mix(c, u_dipColor, u_dip), u_alpha);
}

void main() {
  vec2 p = (v_uv - u_place.xy) / u_place.zw;
  if (any(lessThan(p, vec2(0.0))) || any(greaterThan(p, vec2(1.0)))) { finish(vec3(0.0)); return; }

  if (u_straighten != 0.0) {
    vec2 q = (p - 0.5) * u_contentPx;
    float s = sin(-u_straighten), c = cos(-u_straighten);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y) / u_zoom;
    p = q / u_contentPx + 0.5;
  }

  vec2 r = u_crop.xy + p * u_crop.zw;
  if (u_flip) r.x = 1.0 - r.x;
  vec2 uv = unrotate(r);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { finish(vec3(0.0)); return; }

  vec3 lin = decodeSrgb(texture(u_tex, uv).rgb);

  // Linear light: exposure, then white balance with the brightness kept.
  lin *= exp2(u_exposure);
  if (u_balanced) {
    vec3 w = u_wb * lin;
    lin = w * (dot(lin, LUMA) / max(dot(w, LUMA), 1e-6));
  }

  // OKLab: vibrance, saturation and the Color Mixer.
  if (u_presence != vec2(0.0) || u_mixer) {
    vec3 lab = toOklab(max(lin, 0.0));
    float C = length(lab.yz);
    float rel = C / max(lab.x, 1e-4);
    float hue = C > 1e-7 ? atan(lab.z, lab.y) : 0.0; // atan(0, 0) is undefined on some GPUs
    float satGain = 1.0 + u_presence.y;
    float vibGain = 1.0 + u_presence.x * (1.0 - smoothstep(0.02, 0.22, C)) * (u_presence.x > 0.0 ? 1.0 : 0.7);
    lab.yz *= max(satGain * vibGain, 0.0);
    if (u_mixer) {
      // Near-neutral colours are left alone.
      float cw = smoothstep(0.01, 0.08, rel);
      float h2 = hue + bandValue(u_mixHue, hue) * cw;
      float c2 = length(lab.yz) * max(1.0 + bandValue(u_mixSat, hue) * cw, 0.0);
      lab.yz = c2 * vec2(cos(h2), sin(h2));
      // Lightness and chroma scale together, so the colour keeps its saturation.
      lab *= exp2(0.5 * bandValue(u_mixLum, hue) * smoothstep(0.02, 0.2, rel));
    }
    lin = fromOklab(lab);
  }

  // Display: the custom look, tone curve, then Color Grading.
  vec3 enc = encodeSrgb(clamp(lin, 0.0, 1.0));
  if (u_lut) {
    float m = float(textureSize(u_lutTex, 0).x);
    vec3 look = textureLod(u_lutTex, enc * ((m - 1.0) / m) + 0.5 / m, 0.0).rgb;
    enc = clamp(mix(enc, look, u_lutAmount), 0.0, 1.0);
  }
  if (u_tone) enc = vec3(tone(enc.r), tone(enc.g), tone(enc.b));
  if (u_grading) enc = colorGrade(enc);

  // Vignette over the output frame: darker (negative) or lighter (positive) towards the corners.
  if (u_vignette != 0.0) {
    vec2 d = (v_uv - 0.5) * vec2(u_aspect, 1.0);
    float k = smoothstep(0.45, 1.0, length(d) / length(vec2(u_aspect, 1.0) * 0.5));
    enc = u_vignette < 0.0 ? enc * (1.0 + 0.85 * u_vignette * k) : mix(enc, vec3(1.0), 0.75 * u_vignette * k);
  }

  // Film grain: strongest in the midtones, new every frame.
  if (u_grain > 0.0) {
    uvec3 cell = uvec3(uvec2(gl_FragCoord.xy / u_grainCell), uint(u_seed));
    float n = noise(cell) + noise(cell + uvec3(7919u, 104729u, 31u)) - 1.0;
    float l = dot(enc, LUMA);
    enc += n * u_grain * 0.14 * (0.3 + 2.0 * l * (1.0 - l));
  }

  finish(clamp(enc, 0.0, 1.0));
}
`;

// Overlays (text, photos): a textured quad per overlay, drawn over the frame. The pictures are
// premultiplied; u_alpha fades the whole overlay.
export const OVERLAY_VERTEX = /* glsl */ `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const OVERLAY_FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_tex;
uniform float u_alpha;
void main() {
  outColor = texture(u_tex, v_uv) * u_alpha;
}
`;
