import { describe, expect, it } from 'vitest';
import { copyIsEnough, DEFAULT_SETTINGS, estimateBytes, formatBytes, outputCanvas, usableSettings, videoBitrate } from './settings.ts';

const canvas = { width: 3840, height: 2160, fps: { num: 30000, den: 1001 } };
const all = { video: ['avc', 'hevc', 'av1', 'vp9'] as const, audio: ['aac', 'opus'] as const };

describe('outputCanvas', () => {
  it('keeps the project size and rate by default', () => {
    expect(outputCanvas(canvas, { shortEdge: null, fps: null })).toEqual(canvas);
  });
  it('scales down by the short edge, even sizes, also for portrait', () => {
    expect(outputCanvas(canvas, { shortEdge: 1080, fps: null })).toMatchObject({ width: 1920, height: 1080 });
    expect(outputCanvas({ ...canvas, width: 1080, height: 1920 }, { shortEdge: 720, fps: null })).toMatchObject({ width: 720, height: 1280 });
    expect(outputCanvas({ ...canvas, width: 1000, height: 750 }, { shortEdge: 480, fps: null })).toMatchObject({ width: 640, height: 480 });
  });
  it('never scales up', () => {
    expect(outputCanvas({ ...canvas, width: 1280, height: 720 }, { shortEdge: 2160, fps: null })).toMatchObject({ width: 1280, height: 720 });
  });
  it('sets another frame rate', () => {
    expect(outputCanvas(canvas, { shortEdge: null, fps: 60 }).fps).toEqual({ num: 60, den: 1 });
  });
});

describe('bitrates and sizes', () => {
  it('is 3 Mbit/s × the quality factor for 1080p30 H.264', () => {
    expect(videoBitrate('avc', 1920, 1080, 30, 'medium')).toBe(3_210_000);
  });
  it('grows with pixels and frame rate, shrinks with better codecs', () => {
    const base = videoBitrate('avc', 1920, 1080, 30, 'high');
    expect(videoBitrate('avc', 3840, 2160, 30, 'high') / base).toBeCloseTo(3.73, 1);
    expect(videoBitrate('avc', 1920, 1080, 60, 'high') / base).toBeCloseTo(1.68, 1);
    expect(videoBitrate('hevc', 1920, 1080, 30, 'high') / base).toBeCloseTo(0.6, 2);
    expect(videoBitrate('avc', 1920, 1080, 30, 'low')).toBeLessThan(base);
  });
  it('estimates the file size', () => {
    expect(estimateBytes(60, 8_000_000, 192_000)).toBe(61_440_000);
    expect(formatBytes(61_440_000)).toBe('61 MB');
    expect(formatBytes(1_234_000_000)).toBe('1.2 GB');
    expect(formatBytes(800)).toBe('1 kB');
  });
});

describe('usableSettings', () => {
  it('starts with H.264 + AAC, high, the project size', () => {
    expect(usableSettings(null, { video: [...all.video], audio: [...all.audio] })).toEqual(DEFAULT_SETTINGS);
  });
  it('keeps saved choices that work here', () => {
    const saved = { video: 'av1', audio: null, quality: 'low', shortEdge: 720, fps: 60, acceleration: 'software', source: 'original' };
    expect(usableSettings(saved, { video: [...all.video], audio: [...all.audio] })).toEqual(saved);
  });
  it('replaces choices this browser lacks (Firefox: no AAC encoder)', () => {
    const s = usableSettings({ video: 'hevc', audio: 'aac' }, { video: ['avc', 'vp9'], audio: ['opus'] })!;
    expect(s.video).toBe('avc');
    expect(s.audio).toBe('opus');
  });
  it('drops nonsense and has no sound without an audio encoder', () => {
    const s = usableSettings({ quality: 'ultra', shortEdge: 999, fps: 1000, acceleration: 'x' }, { video: ['vp9'], audio: [] })!;
    expect(s).toEqual({ video: 'vp9', audio: null, quality: 'high', shortEdge: null, fps: null, acceleration: 'auto', source: 'fast' });
    expect(usableSettings(null, { video: [], audio: ['aac'] })).toBeNull();
  });
});

describe('copyIsEnough', () => {
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  const p720 = { width: 1280, height: 720 };
  it('takes a copy as big as the output, also turned (portrait phone videos)', () => {
    expect(copyIsEnough([whole], p720, p720)).toBe(true);
    expect(copyIsEnough([whole], { width: 720, height: 1280 }, p720)).toBe(true);
    expect(copyIsEnough([whole], { width: 640, height: 360 }, p720)).toBe(true);
    expect(copyIsEnough([whole], { width: 1278, height: 720 }, { width: 1280, height: 718 })).toBe(true);
  });
  it('wants the original for a bigger output', () => {
    expect(copyIsEnough([whole], { width: 1920, height: 1080 }, p720)).toBe(false);
  });
  it('counts the crop of every clip using the file', () => {
    const half = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    expect(copyIsEnough([whole, half], { width: 640, height: 360 }, p720)).toBe(true);
    expect(copyIsEnough([whole, half], p720, p720)).toBe(false);
    // A 9:16 cut out of a 16:9 1080p copy for a 720 × 1280 output: 607 × 1080 is too few.
    expect(copyIsEnough([{ x: 0.35, y: 0, w: 0.316, h: 1 }], { width: 720, height: 1280 }, { width: 1920, height: 1080 })).toBe(false);
  });
  it('is never enough without clips or a size', () => {
    expect(copyIsEnough([], p720, p720)).toBe(false);
    expect(copyIsEnough([whole], p720, { width: 0, height: 0 })).toBe(false);
  });
});
