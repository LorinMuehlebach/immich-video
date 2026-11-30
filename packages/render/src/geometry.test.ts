import { describe, expect, it } from 'vitest';
import { placement, rotatedSize, straightenZoom, unrotate } from './geometry.ts';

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

describe('straightenZoom', () => {
  const FULL = { x: 0, y: 0, w: 1, h: 1 };
  const corners = (w: number, h: number, crop: typeof FULL, deg: number) => {
    const z = straightenZoom(w, h, crop, deg);
    const a = (deg * Math.PI) / 180;
    const cx = (crop.x + crop.w / 2) * w, cy = (crop.y + crop.h / 2) * h;
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => {
      const x = (sx * crop.w * w) / 2 / z, y = (sy * crop.h * h) / 2 / z;
      return [cx + Math.cos(a) * x - Math.sin(a) * y, cy + Math.sin(a) * x + Math.cos(a) * y];
    });
  };

  it('is 1 without straightening', () => {
    expect(straightenZoom(1920, 1080, FULL, 0)).toBe(1);
  });

  it('matches the closed form for a full frame', () => {
    const a = (10 * Math.PI) / 180;
    expect(straightenZoom(1920, 1080, FULL, 10)).toBeCloseTo(Math.cos(a) + (1920 / 1080) * Math.sin(a), 9);
    expect(straightenZoom(1920, 1080, FULL, -10)).toBeCloseTo(straightenZoom(1920, 1080, FULL, 10), 9);
  });

  it('keeps every corner inside the picture, with one on its edge', () => {
    for (const crop of [FULL, { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, { x: 0, y: 0, w: 0.5, h: 0.5 }]) {
      for (const deg of [-45, -7.5, 3, 30]) {
        const pts = corners(1080, 1920, crop, deg);
        for (const [x, y] of pts) {
          expect(x).toBeGreaterThanOrEqual(-1e-6);
          expect(x).toBeLessThanOrEqual(1080 + 1e-6);
          expect(y).toBeGreaterThanOrEqual(-1e-6);
          expect(y).toBeLessThanOrEqual(1920 + 1e-6);
        }
        if (straightenZoom(1080, 1920, crop, deg) > 1) {
          const touches = pts.some(([x, y]) => Math.min(Math.abs(x), Math.abs(x - 1080), Math.abs(y), Math.abs(y - 1920)) < 1e-6);
          expect(touches).toBe(true);
        }
      }
    }
  });

  it('needs no zoom for a small crop in the middle', () => {
    expect(straightenZoom(1920, 1080, { x: 0.3, y: 0.3, w: 0.4, h: 0.4 }, 5)).toBe(1);
  });
});
