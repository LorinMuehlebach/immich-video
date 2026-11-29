import { describe, expect, it } from 'vitest';
import { placement, rotatedSize, unrotate } from './geometry.ts';

const FULL = { x: 0, y: 0, w: 1, h: 1 };

describe('placement', () => {
  it('fills a canvas of the same shape', () => {
    expect(placement(1920, 1080, 0, FULL, 1920, 1080)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it('pillarboxes a portrait video on a landscape canvas', () => {
    const p = placement(1080, 1920, 0, FULL, 1920, 1080);
    expect(p.h).toBe(1);
    expect(p.w).toBeCloseTo((1080 / 1920) * (1080 / 1920));
    expect(p.x).toBeCloseTo((1 - p.w) / 2);
  });
  it('takes the quarter turn into account', () => {
    // A landscape video turned 90° is portrait.
    expect(placement(1920, 1080, 90, FULL, 1080, 1920)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it('letterboxes a wide crop', () => {
    const p = placement(1920, 1080, 0, { x: 0, y: 0.25, w: 1, h: 0.5 }, 1920, 1080);
    expect(p.w).toBe(1);
    expect(p.h).toBeCloseTo(0.5);
    expect(p.y).toBeCloseTo(0.25);
  });
});

describe('rotation', () => {
  it('swaps sides for quarter turns', () => {
    expect(rotatedSize(4, 3, 90)).toEqual({ width: 3, height: 4 });
    expect(rotatedSize(4, 3, 180)).toEqual({ width: 4, height: 3 });
  });
  it('maps rotated corners back to the source', () => {
    // At 90° clockwise the source's top-left shows top-right, its bottom-left shows top-left.
    expect(unrotate(1, 0, 90)).toEqual([0, 0]);
    expect(unrotate(0, 0, 90)).toEqual([0, 1]);
    expect(unrotate(0, 0, 180)).toEqual([1, 1]);
    expect(unrotate(0, 0, 270)).toEqual([1, 0]);
    expect(unrotate(0.3, 0.7, 0)).toEqual([0.3, 0.7]);
  });
});
