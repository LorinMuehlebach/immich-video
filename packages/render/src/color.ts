// Colour maths for the shader, after immich-raw (packages/pipeline/src/color/look.ts): the Color
// Mixer bands and the Color Grading wheels work on OKLab hues, so they act the same at any
// brightness. Pure functions: the renderer uploads what they return, the tests check them.
import { BANDS, WHEELS, type ColorAdjust } from '@immich-video/timeline';

type Vec3 = [number, number, number];
type Mat3 = [number, number, number, number, number, number, number, number, number];

const TAU = Math.PI * 2;

/** Linear sRGB -> OKLab LMS (before the cube root), and back (Björn Ottosson's matrices). */
export const SRGB_TO_LMS: Mat3 = [0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005];
export const LMS_TO_SRGB: Mat3 = [4.0767416621, -3.3077115913, 0.2309699292, -1.2684380046, 2.6097574011, -0.3413193965, -0.0041960863, -0.7034186147, 1.707614701];

const mulVec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const mul = (a: Mat3, b: Mat3): Mat3 => {
  const out = new Array<number>(9) as Mat3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  return out;
};

export const decodeSrgb = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

export function linearSrgbToOklab(rgb: Vec3): Vec3 {
  const [l, m, s] = mulVec(SRGB_TO_LMS, rgb).map(Math.cbrt) as Vec3;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** OKLab hue (0..2π) of a linear sRGB colour. */
export function oklabHue(rgb: Vec3): number {
  const [, a, b] = linearSrgbToOklab(rgb);
  const h = Math.atan2(b, a);
  return h < 0 ? h + TAU : h;
}

/** Fully saturated sRGB colour (linear) for an HSV hue in degrees. */
export function hsvHueToLinear(deg: number): Vec3 {
  const h = (((deg % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  return [decodeSrgb(r), decodeSrgb(g), decodeSrgb(b)];
}

/** Lightroom's band centres as HSV hues, as OKLab hues (ascending): red … magenta. */
export const BAND_HUES: readonly number[] = [0, 30, 60, 120, 180, 240, 270, 300].map((h) => oklabHue(hsvHueToLinear(h)));

/** A ±100 hue shift moves a band this far towards its neighbour. */
const HUE_REACH = 0.6;
/** OKLab chroma a grading wheel adds at saturation 100. */
const GRADE_CHROMA = 0.1;
/** OKLab lightness a wheel's luminance ±100 adds. */
const GRADE_LIGHT = 0.2;

export interface ColorUniforms {
  exposure: number;
  /** Linear sRGB white balance matrix (row-major), brightness kept per pixel in the shader. */
  whiteBalance: Mat3;
  balanced: boolean;
  /** Vibrance and saturation, -1..1. */
  presence: [number, number];
  mixer: boolean;
  bandHue: Float32Array;
  mixHue: Float32Array;
  mixSat: Float32Array;
  mixLum: Float32Array;
  grading: boolean;
  /** OKLab (a, b) per wheel: shadows, midtones, highlights, global. */
  gradeAB: Float32Array;
  gradeLum: [number, number, number, number];
  /** Where shadows meet highlights, and the weight exponent (from Blending). */
  gradeShape: [number, number];
  /** -1 (dark edges) .. 1 (light edges). */
  vignette: number;
  /** 0..1. */
  grain: number;
  /** The display tone curve, 256 samples of 0..1 (contrast, highlights … blacks, curve, fade). */
  tone: Float32Array;
  toneIdentity: boolean;
}

/** OKLab (a, b) of a wheel position: HSV hue in degrees, saturation 0..100. */
export function gradeTint(hue: number, sat: number): [number, number] {
  if (sat <= 0) return [0, 0];
  const [, a, b] = linearSrgbToOklab(hsvHueToLinear(hue));
  const len = Math.hypot(a, b) || 1;
  const k = (Math.min(100, sat) / 100) * GRADE_CHROMA;
  return [(a / len) * k, (b / len) * k];
}

/**
 * White balance as a matrix: gains in the eye's cone space (LMS), like immich-raw's local
 * temperature and tint. Warmer raises long (red) and lowers short (blue) wavelengths.
 */
export function whiteBalanceMatrix(temperature: number, tint: number): Mat3 {
  const t = temperature / 100;
  const g = tint / 100;
  const gains: Vec3 = [2 ** (0.3 * t + 0.12 * g), 2 ** (-0.12 * g), 2 ** (-0.5 * t + 0.12 * g)];
  const diag: Mat3 = [gains[0], 0, 0, 0, gains[1], 0, 0, 0, gains[2]];
  return mul(LMS_TO_SRGB, mul(diag, SRGB_TO_LMS));
}

/** Contrast S-curve (and its inverse for negative contrast), keeping 0, 0.5 and 1. */
function contrastCurve(x: number, c: number): number {
  if (c === 0) return x;
  if (c > 0) return x + 0.6 * c * (x * x * (3 - 2 * x) - x);
  const inv = 0.5 - Math.sin(Math.asin(1 - 2 * x) / 3);
  return x - 0.6 * c * (inv - x);
}

/** A soft bump of width `w` around `centre`, 0 at 0 and 1 so the end points stay. */
const bump = (x: number, centre: number, w: number) => {
  const d = Math.abs(x - centre) / w;
  const b = d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d);
  return b * Math.min(1, x * 10, (1 - x) * 10);
};

/**
 * The display tone curve at x (sRGB-encoded 0..1): whites/blacks near the ends, highlights and
 * shadows over the upper and lower range, contrast as an S-curve, the parametric curve's four
 * regions (Lightroom's splits 25 / 50 / 75 %), then fade lifting the blacks.
 */
export function toneAt(c: ColorAdjust, x: number): number {
  let y = x;
  // Whites and blacks also move the end points (Lightroom's set the white and black point).
  y += (c.whites / 100) * (0.72 * y ** 4 * (1 - y) + 0.06 * y ** 6);
  y += (c.blacks / 100) * (0.72 * (1 - y) ** 4 * y + 0.06 * (1 - y) ** 6);
  y += 0.35 * (c.shadows / 100) * 4 * y * (1 - y) ** 2 * (1 - y);
  y += 0.35 * (c.highlights / 100) * 4 * y * y * (1 - y);
  y = contrastCurve(Math.min(1, Math.max(0, y)), c.contrast / 100);
  y += 0.12 * ((c.curve.shadows / 100) * bump(y, 0.125, 0.25) + (c.curve.darks / 100) * bump(y, 0.375, 0.25) + (c.curve.lights / 100) * bump(y, 0.625, 0.25) + (c.curve.highlights / 100) * bump(y, 0.875, 0.25));
  y = Math.min(1, Math.max(0, y));
  const f = 0.2 * (c.fade / 100);
  return f + y * (1 - f);
}

/** toneAt over 256 points, made monotone (never darker for a brighter input). */
export function toneCurve(c: ColorAdjust): Float32Array {
  const out = new Float32Array(256);
  let last = 0;
  for (let i = 0; i < 256; i++) {
    const v = Math.max(last, toneAt(c, i / 255));
    out[i] = v;
    last = v;
  }
  return out;
}

export function colorUniforms(c: ColorAdjust): ColorUniforms {
  const gap = (i: number, j: number) => ((((BAND_HUES[j]! - BAND_HUES[i]!) % TAU) + TAU) % TAU) * HUE_REACH;
  const band = (values: Record<(typeof BANDS)[number], number>, f: (v: number, i: number) => number = (v) => v) => new Float32Array(BANDS.map((b, i) => f(values[b] / 100, i)));
  const m = c.mixer;
  const anyBand = (r: Record<string, number>) => Object.values(r).some((v) => v !== 0);
  const g = c.grading;
  const gradeAB = new Float32Array(8);
  WHEELS.forEach((w, i) => gradeAB.set(gradeTint(g[w].hue, g[w].sat), i * 2));
  const tone = toneCurve(c);
  return {
    exposure: c.exposure,
    whiteBalance: whiteBalanceMatrix(c.temperature, c.tint),
    balanced: c.temperature !== 0 || c.tint !== 0,
    presence: [c.vibrance / 100, c.saturation / 100],
    mixer: anyBand(m.hue) || anyBand(m.saturation) || anyBand(m.luminance),
    bandHue: new Float32Array(BAND_HUES),
    // Positive moves towards the next band (red -> orange), negative towards the previous one.
    mixHue: band(m.hue, (v, i) => (v >= 0 ? v * gap(i, (i + 1) % 8) : v * gap((i + 7) % 8, i))),
    mixSat: band(m.saturation),
    mixLum: band(m.luminance),
    grading: WHEELS.some((w) => g[w].sat > 0 || g[w].lum !== 0),
    gradeAB,
    gradeLum: WHEELS.map((w) => (g[w].lum / 100) * GRADE_LIGHT) as [number, number, number, number],
    // More blending = flatter weights = wider overlap. Positive balance favours highlights.
    gradeShape: [Math.min(0.85, Math.max(0.15, 0.55 - 0.3 * (g.balance / 100))), 4 - 2.4 * (g.blending / 100)],
    vignette: c.vignette / 100,
    grain: c.grain / 100,
    tone,
    toneIdentity: tone.every((v, i) => Math.abs(v - i / 255) < 1e-6),
  };
}

/** Shadow / midtone / highlight weights at OKLab lightness L (as the shader computes them). */
export function gradingWeights(L: number, shape: readonly number[]): [number, number, number] {
  const y = Math.min(1, Math.max(0, L));
  const p = shape[0]!;
  const t = y < p ? (0.5 * y) / p : 0.5 + (0.5 * (y - p)) / (1 - p);
  const ws = (1 - t) ** shape[1]!;
  const wh = t ** shape[1]!;
  return [ws, Math.max(1 - ws - wh, 0), wh];
}
