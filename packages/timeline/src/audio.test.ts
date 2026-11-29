import { describe, expect, it } from 'vitest';
import { newClip } from './defaults.ts';
import { gainAt, gainEnvelope } from './audio.ts';
import { SECOND, type Clip } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function clip(audio: Partial<Clip['audio']> = {}): Clip {
  const c = newClip('x', { assetId: A, kind: 'video', duration: 10 * SECOND });
  return { ...c, audio: { ...c.audio, ...audio } };
}

describe('gainAt', () => {
  it('is the volume without fades', () => {
    expect(gainAt(clip({ volume: 1.5 }), 5 * SECOND)).toBe(1.5);
  });
  it('ramps in and out', () => {
    const c = clip({ fadeIn: 2 * SECOND, fadeOut: 4 * SECOND });
    expect(gainAt(c, 0)).toBe(0);
    expect(gainAt(c, SECOND)).toBe(0.5);
    expect(gainAt(c, 5 * SECOND)).toBe(1);
    expect(gainAt(c, 8 * SECOND)).toBe(0.5);
    expect(gainAt(c, 10 * SECOND)).toBe(0);
  });
  it('is silent when muted, for photos and outside the clip', () => {
    expect(gainAt(clip({ muted: true }), SECOND)).toBe(0);
    expect(gainAt({ ...newClip('p', { assetId: A, kind: 'image' }) }, SECOND)).toBe(0);
    expect(gainAt(clip(), 11 * SECOND)).toBe(0);
  });
});

describe('gainEnvelope', () => {
  it('lists the corners of the fades', () => {
    const c = clip({ volume: 0.8, fadeIn: SECOND, fadeOut: 2 * SECOND });
    expect(gainEnvelope(c)).toEqual([
      { offset: 0, gain: 0 },
      { offset: SECOND, gain: 0.8 },
      { offset: 8 * SECOND, gain: 0.8 },
      { offset: 10 * SECOND, gain: 0 },
    ]);
  });
  it('is flat without fades', () => {
    expect(gainEnvelope(clip())).toEqual([
      { offset: 0, gain: 1 },
      { offset: 10 * SECOND, gain: 1 },
    ]);
  });
});
