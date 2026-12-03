import { describe, expect, it } from 'vitest';
import { angleOf, boxContains, boxCorners, overlayBox, overlayQuad, safeZone, snapAngle, snapTo, SOCIAL_SAFE_ZONE } from './overlay-geometry.ts';

const still = { dy: 0, scale: 1 };

describe('overlayBox', () => {
  it('centres the picture at x, y of the canvas, with the animation’s offset and scale', () => {
    expect(overlayBox({ x: 0.5, y: 0.25, rotate: 10 }, still, 200, 100, 1920, 1080)).toEqual({ cx: 960, cy: 270, w: 200, h: 100, rotate: 10 });
    expect(overlayBox({ x: 0.5, y: 0.25, rotate: 0 }, { dy: 0.1, scale: 0.5 }, 200, 100, 1920, 1080)).toMatchObject({ cy: 378, w: 100, h: 50 });
  });
});

describe('corners and quad', () => {
  const box = { cx: 100, cy: 50, w: 40, h: 20, rotate: 0 };
  it('lists the corners top-left, top-right, bottom-left, bottom-right', () => {
    expect(boxCorners(box)).toEqual([[80, 40], [120, 40], [80, 60], [120, 60]]);
  });
  it('turns clockwise (y down)', () => {
    const [tl] = boxCorners({ ...box, rotate: 90 });
    expect(tl![0]).toBeCloseTo(110);
    expect(tl![1]).toBeCloseTo(30);
  });
  it('maps to clip space with the texture’s top-left at the top-left corner', () => {
    const q = overlayQuad({ cx: 50, cy: 50, w: 100, h: 100, rotate: 0 }, 100, 100);
    expect([...q]).toEqual([-1, 1, 0, 0, 1, 1, 1, 0, -1, -1, 0, 1, 1, -1, 1, 1]);
  });
});

describe('boxContains', () => {
  const box = { cx: 100, cy: 100, w: 100, h: 20, rotate: 90 };
  it('hits inside the turned box only', () => {
    expect(boxContains(box, 100, 140)).toBe(true);
    expect(boxContains(box, 140, 100)).toBe(false);
    expect(boxContains(box, 115, 100, 10)).toBe(true);
  });
});

describe('angles and snapping', () => {
  it('measures clockwise from the right, y down', () => {
    expect(angleOf(0, 0, 1, 0)).toBe(0);
    expect(angleOf(0, 0, 0, 1)).toBe(90);
    expect(angleOf(0, 0, 0, -1)).toBe(-90);
  });
  it('wraps into -180..180 and snaps near multiples of 45°', () => {
    expect(snapAngle(370)).toBe(10);
    expect(snapAngle(-182)).toBe(180);
    expect(snapAngle(43)).toBe(45);
    expect(snapAngle(2)).toBe(0);
    expect(snapAngle(-2)).toBe(0);
    expect(snapAngle(30)).toBe(30);
    expect(snapAngle(12, 45, 0)).toBe(12);
  });
  it('snaps a value to a target', () => {
    expect(snapTo(0.51, 0.5, 0.02)).toBe(0.5);
    expect(snapTo(0.6, 0.5, 0.02)).toBe(0.6);
  });
});

describe('safeZone', () => {
  it('is there for tall canvases only', () => {
    expect(safeZone(1080, 1920)).toBe(SOCIAL_SAFE_ZONE);
    expect(safeZone(720, 1280)).toBe(SOCIAL_SAFE_ZONE);
    expect(safeZone(1080, 1350)).toBeNull(); // 4:5
    expect(safeZone(1920, 1080)).toBeNull();
    expect(safeZone(1080, 1080)).toBeNull();
    expect(safeZone(0, 0)).toBeNull();
  });
  it('leaves more room at the bottom and right, where the apps put their buttons', () => {
    const z = SOCIAL_SAFE_ZONE;
    expect(z.bottom).toBeGreaterThan(z.top);
    expect(z.right).toBeGreaterThan(z.left);
  });
});
