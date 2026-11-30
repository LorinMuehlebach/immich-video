import { describe, expect, it } from 'vitest';
import { LOOK_IDS, NEUTRAL_COLOR, neutralColor, parseColor, withBand, withCurve, withWheel } from './color.ts';
import { LOOKS, effectiveColor, lookColor } from './looks.ts';

describe('parseColor', () => {
  it('reads an older project (Basic numbers only) and fills in the rest', () => {
    const c = parseColor({ exposure: 1.5, contrast: 20, highlights: -10, shadows: 5, saturation: 30, temperature: -40, tint: 3 });
    expect(c).toEqual({ ...neutralColor(), exposure: 1.5, contrast: 20, highlights: -10, shadows: 5, saturation: 30, temperature: -40, tint: 3 });
  });
  it('round-trips a full colour', () => {
    let c = neutralColor();
    c = withBand(c, 'saturation', 'blue', -40);
    c = withWheel(c, 'shadows', 'hue', 200);
    c = withWheel(c, 'shadows', 'sat', 30);
    c = withCurve(c, 'darks', -15);
    c = { ...c, whites: 10, fade: 20, grain: 15, vignette: -30, look: 'warm-film', lookAmount: 70 };
    expect(parseColor(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });
  it('clamps and drops nonsense', () => {
    const c = parseColor({ exposure: 50, contrast: 'x', mixer: { hue: { red: 500 } }, grading: { midtones: { hue: 400, sat: -5 } }, grain: -3, look: 'nope', lookAmount: 300 });
    expect(c.exposure).toBe(5);
    expect(c.contrast).toBe(0);
    expect(c.mixer.hue.red).toBe(100);
    expect(c.grading.midtones).toEqual({ hue: 359, sat: 0, lum: 0 });
    expect(c.grain).toBe(0);
    expect(c.look).toBeNull();
    expect(c.lookAmount).toBe(100);
    expect(parseColor(null)).toEqual(neutralColor());
  });
});

describe('helpers', () => {
  it('change one value and leave the original alone', () => {
    const a = neutralColor();
    const b = withBand(a, 'hue', 'green', 30);
    expect(b.mixer.hue.green).toBe(30);
    expect(a.mixer.hue.green).toBe(0);
    expect(b.mixer.saturation).toBe(a.mixer.saturation);
    expect(withWheel(a, 'global', 'lum', 500).grading.global.lum).toBe(100);
  });
  it('NEUTRAL_COLOR is frozen all the way down', () => {
    expect(Object.isFrozen(NEUTRAL_COLOR.mixer.hue)).toBe(true);
    expect(Object.isFrozen(NEUTRAL_COLOR.grading.shadows)).toBe(true);
  });
});

describe('looks', () => {
  it('has every look', () => {
    expect(Object.keys(LOOKS).sort()).toEqual([...LOOK_IDS].sort());
  });
  it('adds a look at its amount under the clip’s own settings', () => {
    const own = { ...neutralColor(), contrast: 10, look: 'bleach-bypass' as const, lookAmount: 50 };
    const e = effectiveColor(own);
    expect(e.contrast).toBe(10 + 45 * 0.5);
    expect(e.saturation).toBe(-25);
    expect(own.contrast).toBe(10); // unchanged
  });
  it('does nothing without a look or at amount 0', () => {
    const c = { ...neutralColor(), exposure: 1 };
    expect(effectiveColor(c)).toBe(c);
    expect(effectiveColor({ ...c, look: 'noir', lookAmount: 0 }).saturation).toBe(0);
  });
  it('clamps sums to the ranges', () => {
    expect(effectiveColor({ ...neutralColor(), saturation: -80, look: 'noir', lookAmount: 100 }).saturation).toBe(-100);
  });
  it('combines grading wheels as colours', () => {
    // A look's warm highlights plus the clip's own opposite (blue) highlights partly cancel.
    let c = withWheel(neutralColor(), 'highlights', 'hue', 215);
    c = withWheel(c, 'highlights', 'sat', 35);
    const e = effectiveColor({ ...c, look: 'blockbuster', lookAmount: 100 }).grading.highlights;
    expect(e.sat).toBeLessThan(35);
    // Alone, the look's wheel comes through as set.
    expect(lookColor('blockbuster').grading.highlights).toMatchObject({ hue: 35, sat: 35 });
    const half = lookColor('blockbuster', 50).grading.shadows;
    expect(half.hue).toBe(190);
    expect(half.sat).toBeCloseTo(22.5, 6);
  });
});
