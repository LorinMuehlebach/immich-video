import { describe, expect, it } from 'vitest';
import { SECOND } from './types.ts';
import { waveAmplitudes, wavePath } from './wave.ts';

const flat = (n: number, v: number) => new Float32Array(n).fill(v);

describe('waveAmplitudes', () => {
  it('follows the peaks on a square-root scale, at most 0.92 of the half lane', () => {
    // 10 per second; loud in the second second only.
    const peaks = flat(30, 0.04);
    peaks.fill(1, 10, 20);
    const a = waveAmplitudes({ peaks, perSecond: 10, length: 3 * SECOND, points: 4, sourceAt: (o) => o, gainAt: () => 1 });
    expect(a.map((x) => +x.toFixed(3))).toEqual([0.184, 0.92, 0.184, 0.184]);
  });

  it('takes the loudest peak between two points', () => {
    const peaks = flat(100, 0);
    peaks[57] = 0.5;
    const a = waveAmplitudes({ peaks, perSecond: 10, length: 10 * SECOND, points: 3, sourceAt: (o) => o, gainAt: () => 1 });
    expect(a[1]).toBeCloseTo(Math.sqrt(0.5) * 0.92);
    expect(a[0]).toBe(0);
  });

  it('reads the source at the clip’s speed and in-point', () => {
    const peaks = flat(100, 0);
    peaks.fill(1, 40, 50); // 4–5 s of the file
    // At 2× from 2 s in: lane offset 1 s shows source 4 s.
    const a = waveAmplitudes({ peaks, perSecond: 10, length: 2 * SECOND, points: 5, sourceAt: (o) => 2 * SECOND + 2 * o, gainAt: () => 1 });
    expect(a.map((x) => (x > 0.5 ? 1 : 0))).toEqual([0, 0, 1, 0, 0]);
  });

  it('shapes by the gain, never above the lane', () => {
    const peaks = flat(20, 0.8);
    const a = waveAmplitudes({ peaks, perSecond: 10, length: 2 * SECOND, points: 3, sourceAt: (o) => o, gainAt: (o) => (o < SECOND ? 0 : 2) });
    expect(a[0]).toBe(0);
    expect(a[2]).toBeCloseTo(0.92);
  });

  it('without peaks, draws the gain alone; past the file’s end, silence', () => {
    const a = waveAmplitudes({ peaks: null, perSecond: 10, length: SECOND, points: 2, sourceAt: (o) => o, gainAt: () => 0.5 });
    expect(a[0]).toBeCloseTo(Math.sqrt(0.6 * 0.5) * 0.92);
    const b = waveAmplitudes({ peaks: flat(5, 1), perSecond: 10, length: 2 * SECOND, points: 3, sourceAt: (o) => o, gainAt: () => 1 });
    expect(b[2]).toBe(0);
  });
});

describe('wavePath', () => {
  it('is mirrored around the middle', () => {
    expect(wavePath([0, 0.5])).toBe('M0,1.000L1,0.500L1,1.500L0,1.000Z');
  });
});
