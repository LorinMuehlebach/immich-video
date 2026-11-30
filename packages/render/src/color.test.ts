import { describe, expect, it } from 'vitest';
import { lookColor, LOOK_IDS, neutralColor, withBand, withCurve, withWheel, type ColorAdjust } from '@immich-video/timeline';
import { BAND_HUES, colorUniforms, gradeTint, gradingWeights, hsvHueToLinear, linearSrgbToOklab, oklabHue, toneAt, toneCurve, whiteBalanceMatrix } from './color.ts';

const with_ = (o: Partial<ColorAdjust>): ColorAdjust => ({ ...neutralColor(), ...o });
const apply = (m: number[], v: number[]) => [0, 1, 2].map((r) => m[r * 3]! * v[0]! + m[r * 3 + 1]! * v[1]! + m[r * 3 + 2]! * v[2]!);

describe('OKLab', () => {
  it('white has no colour and lightness 1', () => {
    const [L, a, b] = linearSrgbToOklab([1, 1, 1]);
    expect(L).toBeCloseTo(1, 4);
    expect(a).toBeCloseTo(0, 4);
    expect(b).toBeCloseTo(0, 4);
  });
  it('orders the bands by hue, starting at red', () => {
    expect(BAND_HUES).toHaveLength(8);
    for (let i = 1; i < 8; i++) expect(BAND_HUES[i]!).toBeGreaterThan(BAND_HUES[i - 1]!);
    expect(oklabHue(hsvHueToLinear(0))).toBeCloseTo(BAND_HUES[0]!, 6);
  });
});

describe('tone curve', () => {
  it('is the identity when neutral', () => {
    const u = colorUniforms(neutralColor());
    expect(u.toneIdentity).toBe(true);
    for (let i = 0; i < 256; i += 17) expect(u.tone[i]).toBeCloseTo(i / 255, 6);
  });
  it('keeps black, middle and white for contrast, and steepens the middle', () => {
    for (const contrast of [-100, -40, 40, 100]) {
      const c = with_({ contrast });
      expect(toneAt(c, 0)).toBeCloseTo(0, 6);
      expect(toneAt(c, 0.5)).toBeCloseTo(0.5, 6);
      expect(toneAt(c, 1)).toBeCloseTo(1, 6);
    }
    const slope = (c: ColorAdjust) => toneAt(c, 0.52) - toneAt(c, 0.48);
    expect(slope(with_({ contrast: 50 }))).toBeGreaterThan(0.04);
    expect(slope(with_({ contrast: -50 }))).toBeLessThan(0.04);
  });
  it('lifts shadows, darkens highlights, keeps the end points', () => {
    expect(toneAt(with_({ shadows: 60 }), 0.25)).toBeGreaterThan(0.25);
    expect(toneAt(with_({ shadows: 60 }), 0.9)).toBeCloseTo(0.9, 1);
    expect(toneAt(with_({ highlights: -60 }), 0.75)).toBeLessThan(0.75);
    expect(toneAt(with_({ highlights: -60, shadows: 60 }), 0)).toBe(0);
    expect(toneAt(with_({ highlights: -60, shadows: 60 }), 1)).toBeCloseTo(1, 6);
  });
  it('moves the white and black points with whites and blacks', () => {
    expect(toneAt(with_({ blacks: 100 }), 0)).toBeGreaterThan(0.05);
    expect(toneAt(with_({ whites: -100 }), 1)).toBeLessThan(0.95);
  });
  it('moves each parametric region where it belongs', () => {
    const darks = withCurve(neutralColor(), 'darks', 100);
    expect(toneAt(darks, 0.375)).toBeGreaterThan(0.375 + 0.1);
    expect(toneAt(darks, 0.875)).toBeCloseTo(0.875, 6);
  });
  it('lifts black with fade', () => {
    expect(toneAt(with_({ fade: 100 }), 0)).toBeCloseTo(0.2, 6);
  });
  it('stays monotone in 0..1 for every look and extreme settings', () => {
    const cases = [...LOOK_IDS.map((id) => lookColor(id)), with_({ contrast: 100, shadows: 100, highlights: -100, whites: 100, blacks: -100 }), with_({ contrast: -100, fade: 100 })];
    for (const c of cases) {
      const t = toneCurve(c);
      for (let i = 1; i < 256; i++) expect(t[i]!).toBeGreaterThanOrEqual(t[i - 1]!);
      expect(Math.min(...t)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...t)).toBeLessThanOrEqual(1);
    }
  });
});

describe('white balance', () => {
  it('is the identity at 0, and warmer means redder and less blue', () => {
    const id = whiteBalanceMatrix(0, 0);
    expect(apply(id, [0.5, 0.5, 0.5]).map((v) => +v.toFixed(5))).toEqual([0.5, 0.5, 0.5]);
    const [r, , b] = apply(whiteBalanceMatrix(50, 0), [0.5, 0.5, 0.5]);
    expect(r).toBeGreaterThan(b);
    const [, g] = apply(whiteBalanceMatrix(0, 50), [0.5, 0.5, 0.5]);
    expect(g).toBeLessThan(0.5); // magenta: less green
  });
});

describe('mixer and grading', () => {
  it('is off when neutral, on when a band or wheel is set', () => {
    expect(colorUniforms(neutralColor()).mixer).toBe(false);
    expect(colorUniforms(neutralColor()).grading).toBe(false);
    expect(colorUniforms(withBand(neutralColor(), 'luminance', 'blue', -20)).mixer).toBe(true);
    expect(colorUniforms(withWheel(neutralColor(), 'global', 'lum', 10)).grading).toBe(true);
  });
  it('shifts a band’s hue towards its neighbour, at most 60 % of the way', () => {
    const u = colorUniforms(withBand(neutralColor(), 'hue', 'red', 100));
    expect(u.mixHue[0]).toBeCloseTo((BAND_HUES[1]! - BAND_HUES[0]!) * 0.6, 6);
    const v = colorUniforms(withBand(neutralColor(), 'hue', 'orange', -100));
    expect(v.mixHue[1]).toBeCloseTo(-(BAND_HUES[1]! - BAND_HUES[0]!) * 0.6, 6);
  });
  it('tints in the wheel’s hue with chroma 0.1 at full saturation', () => {
    const [a, b] = gradeTint(30, 100);
    expect(Math.hypot(a, b)).toBeCloseTo(0.1, 6);
    expect(gradeTint(200, 0)).toEqual([0, 0]);
  });
  it('weights shadows in the dark and highlights in the light', () => {
    const shape = colorUniforms(neutralColor()).gradeShape;
    const dark = gradingWeights(0.1, shape);
    const light = gradingWeights(0.95, shape);
    expect(dark[0]).toBeGreaterThan(dark[2]);
    expect(light[2]).toBeGreaterThan(light[0]);
  });
});
