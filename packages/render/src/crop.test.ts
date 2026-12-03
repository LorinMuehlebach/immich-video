import { describe, expect, it } from 'vitest';
import { dragCrop, MIN_CROP } from './geometry.ts';

const whole = { x: 0, y: 0, w: 1, h: 1 };
const mid = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
const close = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => {
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(a[k]).toBeCloseTo(b[k], 6);
};

describe('dragCrop, free', () => {
  it('moves the box, staying inside', () => {
    close(dragCrop(mid, 'move', 0.1, -0.1), { x: 0.35, y: 0.15, w: 0.5, h: 0.5 });
    close(dragCrop(mid, 'move', 1, 1), { x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
  });
  it('moves an edge or a corner on its own', () => {
    close(dragCrop(whole, 'e', -0.3, 0.5), { x: 0, y: 0, w: 0.7, h: 1 });
    close(dragCrop(whole, 'nw', 0.2, 0.1), { x: 0.2, y: 0.1, w: 0.8, h: 0.9 });
  });
  it('stops at the picture and at the smallest size', () => {
    close(dragCrop(mid, 'sw', -1, 1), { x: 0, y: 0.25, w: 0.75, h: 0.75 });
    expect(dragCrop(mid, 'e', -1, 0).w).toBeCloseTo(MIN_CROP);
  });
});

describe('dragCrop, keeping the shape', () => {
  // A 9:16 box in a 16:9 picture: width/height in picture units = (9/16) × (9/16).
  const a = (9 / 16) * (9 / 16);
  const tall = { x: 0.4, y: 0, w: a, h: 1 };
  it('corners keep the shape and the opposite corner', () => {
    const c = dragCrop(tall, 'se', -0.1, 0, a);
    expect(c.w / c.h).toBeCloseTo(a);
    expect(c.x).toBeCloseTo(0.4);
    expect(c.y).toBeCloseTo(0);
  });
  it('edges keep the shape, centred on the other axis', () => {
    const c = dragCrop({ x: 0.4, y: 0.1, w: a * 0.8, h: 0.8 }, 's', 0, -0.2, a);
    expect(c.w / c.h).toBeCloseTo(a);
    expect(c.h).toBeCloseTo(0.6);
    expect(c.x + c.w / 2).toBeCloseTo(0.4 + (a * 0.8) / 2);
  });
  it('stops where the box would leave the picture', () => {
    const c = dragCrop(tall, 'se', 0.5, 0.5, a);
    expect(c.w / c.h).toBeCloseTo(a);
    expect(c.y + c.h).toBeLessThanOrEqual(1 + 1e-9);
    expect(c.h).toBeCloseTo(1, 3);
  });
});
