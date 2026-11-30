// A clip's colour: Lightroom's controls as in immich-raw (Basic, Tone Curve, Color Mixer, Color
// Grading, Effects) plus a movie look. Values use Lightroom's ranges; the renderer turns them into
// shader settings (@immich-video/render color.ts). Changes are immutable: every helper returns a
// new ColorAdjust.

import { parseLutRef, type LutRef } from './lut.ts';

export const BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;
export type Band = (typeof BANDS)[number];
export type BandValues = Record<Band, number>;

export const BAND_LABELS: Record<Band, string> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  aqua: 'Aqua',
  blue: 'Blue',
  purple: 'Purple',
  magenta: 'Magenta',
};

export type MixerChannel = 'hue' | 'saturation' | 'luminance';
export const MIXER_CHANNELS: readonly MixerChannel[] = ['hue', 'saturation', 'luminance'];

export const WHEELS = ['shadows', 'midtones', 'highlights', 'global'] as const;
export type WheelId = (typeof WHEELS)[number];
export const WHEEL_LABELS: Record<WheelId, string> = { shadows: 'Shadows', midtones: 'Midtones', highlights: 'Highlights', global: 'Global' };

/** A colour grading wheel: hue 0..359 (degrees, HSV), saturation 0..100, luminance -100..100. */
export interface Wheel {
  hue: number;
  sat: number;
  lum: number;
}

export const LOOK_IDS = ['blockbuster', 'warm-film', 'faded', 'bleach-bypass', 'golden-hour', 'cool', 'day-for-night', 'noir', 'vintage'] as const;
export type LookId = (typeof LOOK_IDS)[number];

export interface ColorAdjust {
  // Basic
  /** White balance, relative: -100 (cooler, blue) .. 100 (warmer, yellow). */
  temperature: number;
  /** -100 (green) .. 100 (magenta). */
  tint: number;
  /** EV, -5..5. */
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  vibrance: number;
  saturation: number;
  /** Parametric tone curve: the four regions, -100..100. */
  curve: { highlights: number; lights: number; darks: number; shadows: number };
  /** Color Mixer: per hue band, -100..100. */
  mixer: Record<MixerChannel, BandValues>;
  grading: Record<WheelId, Wheel> & { blending: number; balance: number };
  // Effects
  /** Lifts the blacks (a matte, film-like finish), 0..100. */
  fade: number;
  /** Post-crop vignette: -100 (dark edges) .. 100 (light edges). */
  vignette: number;
  /** Film grain, 0..100; it moves from frame to frame. */
  grain: number;
  /** A movie look applied under the settings above, at lookAmount (0..100). */
  look: LookId | null;
  /** Or a custom look: an imported .cube LUT, also at lookAmount (the editor picks one or the other). */
  lut: LutRef | null;
  lookAmount: number;
}

/** A slider: Lightroom's range, step and default. */
export interface ColorParam {
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  decimals?: number;
  unit?: string;
}

const p = (label: string, min = -100, max = 100, step = 1, def = 0, decimals = 0, unit = ''): ColorParam => ({ label, min, max, step, default: def, decimals, unit });

export const BASIC_PARAMS = {
  temperature: p('Temperature'),
  tint: p('Tint'),
  exposure: p('Exposure', -5, 5, 0.01, 0, 2, ' EV'),
  contrast: p('Contrast'),
  highlights: p('Highlights'),
  shadows: p('Shadows'),
  whites: p('Whites'),
  blacks: p('Blacks'),
  vibrance: p('Vibrance'),
  saturation: p('Saturation'),
} as const satisfies Partial<Record<keyof ColorAdjust, ColorParam>>;
export type BasicKey = keyof typeof BASIC_PARAMS;

export const CURVE_PARAMS = {
  highlights: p('Highlights'),
  lights: p('Lights'),
  darks: p('Darks'),
  shadows: p('Shadows'),
} as const satisfies Record<keyof ColorAdjust['curve'], ColorParam>;

export const MIXER_PARAM = p('');
export const WHEEL_PARAMS = { hue: p('Hue', 0, 359), sat: p('Saturation', 0, 100), lum: p('Luminance') } as const;
export const GRADING_PARAMS = { blending: p('Blending', 0, 100, 1, 50), balance: p('Balance') } as const;
export const EFFECT_PARAMS = {
  fade: p('Fade', 0, 100),
  vignette: p('Vignette'),
  grain: p('Grain', 0, 100),
} as const satisfies Partial<Record<keyof ColorAdjust, ColorParam>>;
export const LOOK_AMOUNT = p('Amount', 0, 100, 1, 100);

const bands = (v = 0): BandValues => Object.fromEntries(BANDS.map((b) => [b, v])) as BandValues;
const wheel = (): Wheel => ({ hue: 0, sat: 0, lum: 0 });

/** No change at all. A new object every time (callers may build on it). */
export function neutralColor(): ColorAdjust {
  return {
    temperature: 0,
    tint: 0,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    vibrance: 0,
    saturation: 0,
    curve: { highlights: 0, lights: 0, darks: 0, shadows: 0 },
    mixer: { hue: bands(), saturation: bands(), luminance: bands() },
    grading: { shadows: wheel(), midtones: wheel(), highlights: wheel(), global: wheel(), blending: 50, balance: 0 },
    fade: 0,
    vignette: 0,
    grain: 0,
    look: null,
    lut: null,
    lookAmount: 100,
  };
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

export const NEUTRAL_COLOR: Readonly<ColorAdjust> = deepFreeze(neutralColor());

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, spec: ColorParam) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, spec.min, spec.max) : spec.default);

/** A stored colour, checked and clamped (older projects have only the Basic numbers). */
export function parseColor(v: unknown): ColorAdjust {
  const o = isObj(v) ? v : {};
  const c = neutralColor();
  for (const key of Object.keys(BASIC_PARAMS) as BasicKey[]) c[key] = num(o[key], BASIC_PARAMS[key]);
  const curve = isObj(o.curve) ? o.curve : {};
  for (const key of Object.keys(CURVE_PARAMS) as (keyof ColorAdjust['curve'])[]) c.curve[key] = num(curve[key], CURVE_PARAMS[key]);
  const mixer = isObj(o.mixer) ? o.mixer : {};
  for (const ch of MIXER_CHANNELS) {
    const m = isObj(mixer[ch]) ? mixer[ch] : {};
    for (const b of BANDS) c.mixer[ch][b] = num(m[b], MIXER_PARAM);
  }
  const g = isObj(o.grading) ? o.grading : {};
  for (const w of WHEELS) {
    const wv = isObj(g[w]) ? g[w] : {};
    c.grading[w] = { hue: Math.round(num(wv.hue, WHEEL_PARAMS.hue)), sat: num(wv.sat, WHEEL_PARAMS.sat), lum: num(wv.lum, WHEEL_PARAMS.lum) };
  }
  c.grading.blending = num(g.blending, GRADING_PARAMS.blending);
  c.grading.balance = num(g.balance, GRADING_PARAMS.balance);
  for (const key of Object.keys(EFFECT_PARAMS) as (keyof typeof EFFECT_PARAMS)[]) c[key] = num(o[key], EFFECT_PARAMS[key]);
  c.look = LOOK_IDS.includes(o.look as LookId) ? (o.look as LookId) : null;
  c.lut = c.look ? null : parseLutRef(o.lut);
  c.lookAmount = num(o.lookAmount, LOOK_AMOUNT);
  return c;
}

/** The colour with one Color Mixer value changed. */
export const withBand = (c: ColorAdjust, channel: MixerChannel, band: Band, value: number): ColorAdjust => ({
  ...c,
  mixer: { ...c.mixer, [channel]: { ...c.mixer[channel], [band]: clamp(value, -100, 100) } },
});

/** The colour with one value of a grading wheel changed. */
export const withWheel = (c: ColorAdjust, id: WheelId, key: keyof Wheel, value: number): ColorAdjust => ({
  ...c,
  grading: { ...c.grading, [id]: { ...c.grading[id], [key]: clamp(value, WHEEL_PARAMS[key].min, WHEEL_PARAMS[key].max) } },
});

/** The colour with one tone curve region changed. */
export const withCurve = (c: ColorAdjust, key: keyof ColorAdjust['curve'], value: number): ColorAdjust => ({
  ...c,
  curve: { ...c.curve, [key]: clamp(value, -100, 100) },
});
