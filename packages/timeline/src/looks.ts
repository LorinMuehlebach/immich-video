// Movie looks: ready-made colour settings, made from the same controls the user has (so they are
// plain data, render the same in preview and export, and need no LUT files). A look applies at
// its amount *under* the clip's own settings: effectiveColor() adds them up.
import { BANDS, MIXER_CHANNELS, WHEELS, neutralColor, type Band, type ColorAdjust, type LookId, type MixerChannel, type Wheel, type WheelId } from './color.ts';

type Numbers = Omit<ColorAdjust, 'curve' | 'mixer' | 'grading' | 'look' | 'lookAmount'>;

/** What a look sets; anything left out stays as it is. */
export interface LookRecipe extends Partial<Numbers> {
  curve?: Partial<ColorAdjust['curve']>;
  mixer?: Partial<Record<MixerChannel, Partial<Record<Band, number>>>>;
  grading?: Partial<Record<WheelId, Partial<Wheel>>>;
}

export interface Look {
  id: LookId;
  label: string;
  note: string;
  recipe: LookRecipe;
}

export const LOOKS: Record<LookId, Look> = {
  blockbuster: {
    id: 'blockbuster',
    label: 'Blockbuster',
    note: 'teal shadows, warm skin',
    recipe: {
      contrast: 20,
      vibrance: 10,
      curve: { shadows: -10, highlights: 5 },
      mixer: { hue: { aqua: 20, blue: -15, green: 25 }, saturation: { orange: 10, green: -30, blue: 15, aqua: 20 } },
      grading: { shadows: { hue: 190, sat: 45 }, highlights: { hue: 35, sat: 35 } },
      vignette: -12,
    },
  },
  'warm-film': {
    id: 'warm-film',
    label: 'Warm film',
    note: 'soft contrast, warm, grain',
    recipe: {
      temperature: 12,
      contrast: 10,
      saturation: -8,
      curve: { shadows: 12, highlights: -15 },
      grading: { shadows: { hue: 215, sat: 12 }, highlights: { hue: 42, sat: 22 } },
      mixer: { saturation: { blue: -20, green: -15 }, hue: { green: -15 } },
      fade: 12,
      grain: 22,
      vignette: -15,
    },
  },
  faded: {
    id: 'faded',
    label: 'Faded',
    note: 'matte blacks, muted colour',
    recipe: { contrast: -18, saturation: -25, fade: 35, highlights: -15, grading: { shadows: { hue: 220, sat: 10 }, highlights: { hue: 40, sat: 10 } } },
  },
  'bleach-bypass': {
    id: 'bleach-bypass',
    label: 'Bleach bypass',
    note: 'silvery, hard, desaturated',
    recipe: { contrast: 45, saturation: -50, whites: 15, blacks: -20, curve: { lights: 10, darks: -10 }, grain: 15, vignette: -20 },
  },
  'golden-hour': {
    id: 'golden-hour',
    label: 'Golden hour',
    note: 'warm sun, glowing highlights',
    recipe: {
      temperature: 28,
      tint: 6,
      vibrance: 18,
      highlights: -10,
      shadows: 12,
      grading: { highlights: { hue: 38, sat: 30 }, midtones: { hue: 30, sat: 10 } },
      mixer: { saturation: { orange: 12, yellow: 10 } },
      vignette: -10,
    },
  },
  cool: {
    id: 'cool',
    label: 'Cool',
    note: 'clean, blue-tinted',
    recipe: { temperature: -22, contrast: 8, saturation: -10, grading: { shadows: { hue: 215, sat: 20 }, highlights: { hue: 195, sat: 8 } }, mixer: { saturation: { orange: -10 } } },
  },
  'day-for-night': {
    id: 'day-for-night',
    label: 'Day for night',
    note: 'moonlight from daylight',
    recipe: {
      exposure: -1.3,
      temperature: -45,
      saturation: -45,
      contrast: 15,
      highlights: -40,
      grading: { global: { hue: 225, sat: 25 }, shadows: { hue: 230, sat: 30, lum: -10 } },
      vignette: -30,
    },
  },
  noir: {
    id: 'noir',
    label: 'Noir',
    note: 'black and white, hard light',
    recipe: { saturation: -100, contrast: 40, blacks: -20, whites: 10, curve: { darks: -12, lights: 8 }, grain: 30, vignette: -35 },
  },
  vintage: {
    id: 'vintage',
    label: 'Vintage',
    note: 'yellowed print, faded',
    recipe: {
      temperature: 18,
      tint: 8,
      saturation: -30,
      contrast: -10,
      fade: 28,
      grading: { shadows: { hue: 150, sat: 15 }, highlights: { hue: 48, sat: 30 } },
      mixer: { hue: { blue: -25, red: 10 } },
      grain: 35,
      vignette: -25,
    },
  },
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Adds two wheels: their colours as vectors (hue angle, saturation length), luminance summed. */
function addWheel(a: Wheel, b: Partial<Wheel>, k: number): Wheel {
  const bs = (b.sat ?? 0) * k;
  const toXY = (hue: number, sat: number) => [sat * Math.cos((hue * Math.PI) / 180), sat * Math.sin((hue * Math.PI) / 180)] as const;
  const [ax, ay] = toXY(a.hue, a.sat);
  const [bx, by] = toXY(b.hue ?? 0, bs);
  const x = ax + bx;
  const y = ay + by;
  const sat = Math.hypot(x, y);
  const hue = sat > 1e-9 ? (((Math.atan2(y, x) * 180) / Math.PI) % 360 + 360) % 360 : a.hue;
  return { hue: Math.round(hue) % 360, sat: clamp(sat, 0, 100), lum: clamp(a.lum + (b.lum ?? 0) * k, -100, 100) };
}

/**
 * The colour the renderer uses: the clip's settings with its look added at its amount (each
 * value clamped to its range). Without a look, the settings unchanged.
 */
export function effectiveColor(c: ColorAdjust): ColorAdjust {
  if (!c.look || c.lookAmount <= 0) return c;
  const r = LOOKS[c.look].recipe;
  const k = c.lookAmount / 100;
  const out = structuredClone(c) as ColorAdjust;
  const add = (v: number, d: number | undefined, min: number, max: number) => (d === undefined ? v : clamp(v + d * k, min, max));
  out.temperature = add(c.temperature, r.temperature, -100, 100);
  out.tint = add(c.tint, r.tint, -100, 100);
  out.exposure = add(c.exposure, r.exposure, -5, 5);
  for (const key of ['contrast', 'highlights', 'shadows', 'whites', 'blacks', 'vibrance', 'saturation', 'vignette'] as const) out[key] = add(c[key], r[key], -100, 100);
  for (const key of ['fade', 'grain'] as const) out[key] = add(c[key], r[key], 0, 100);
  for (const key of Object.keys(out.curve) as (keyof ColorAdjust['curve'])[]) out.curve[key] = add(c.curve[key], r.curve?.[key], -100, 100);
  for (const ch of MIXER_CHANNELS) for (const b of BANDS) out.mixer[ch][b] = add(c.mixer[ch][b], r.mixer?.[ch]?.[b], -100, 100);
  for (const w of WHEELS) if (r.grading?.[w]) out.grading[w] = addWheel(c.grading[w], r.grading[w], k);
  return out;
}

/** A look's colour on its own (neutral settings), e.g. for a preview swatch. */
export const lookColor = (id: LookId, amount = 100): ColorAdjust => effectiveColor({ ...neutralColor(), look: id, lookAmount: amount });
