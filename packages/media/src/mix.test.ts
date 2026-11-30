import { describe, expect, it } from 'vitest';
import { addSoundtrack, createProject, insertClip, newClip, SECOND, setSpeed, setTransition, soundtrackFileKey, updateClip, updateSoundtrack, type Project } from '@immich-video/timeline';
import { MIX_RATE, mixProject, resample, timeStretch, toStereo, type Pcm } from './mix.ts';
import { framePlan, frameTime } from './plan.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function sine(freq: number, seconds: number, rate: number, amp = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return out;
}

/** Frequency from upward zero crossings over the middle 80 % (the ends may be windowed). */
function frequency(x: Float32Array, rate: number): number {
  const from = Math.floor(x.length * 0.1);
  const to = Math.floor(x.length * 0.9);
  let n = 0;
  for (let i = from + 1; i < to; i++) if (x[i - 1]! < 0 && x[i]! >= 0) n++;
  return n / ((to - from) / rate);
}

const rms = (x: Float32Array, from = 0, to = x.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / Math.max(1, to - from));
};

describe('resample', () => {
  it('changes the length and keeps the pitch', () => {
    const x = sine(440, 1, 44_100);
    const y = resample(x, 44_100, 48_000);
    expect(y.length).toBe(48_000);
    expect(frequency(y, 48_000)).toBeCloseTo(440, -1);
  });
  it('copies when the rates match', () => {
    const x = sine(440, 0.1, 48_000);
    const y = resample(x, 48_000, 48_000);
    expect(y).toEqual(x);
    expect(y).not.toBe(x);
  });
});

describe('timeStretch', () => {
  it.each([2, 0.5, 1.5, 4, 0.25])('plays %s× as fast at the same pitch', (speed) => {
    const x = sine(440, 2, 48_000);
    const [y] = timeStretch([x], 48_000, speed);
    expect(y!.length).toBe(Math.round(x.length / speed));
    expect(frequency(y!, 48_000)).toBeGreaterThan(440 * 0.97);
    expect(frequency(y!, 48_000)).toBeLessThan(440 * 1.03);
    // About as loud as the input (no gaps, no doubling) in the middle.
    expect(rms(y!, y!.length * 0.2, y!.length * 0.8)).toBeCloseTo(rms(x), 1);
  });
  it('keeps stereo channels in step and copies at 1×', () => {
    const l = sine(300, 1, 48_000);
    const [a, b] = timeStretch([l, l], 48_000, 2);
    expect(a).toEqual(b);
    expect(timeStretch([l], 48_000, 1)[0]).toEqual(l);
  });
});

describe('toStereo', () => {
  it('doubles mono and drops extra channels', () => {
    const a = new Float32Array([1]);
    const b = new Float32Array([2]);
    expect(toStereo([a])).toEqual([a, a]);
    expect(toStereo([a, b, new Float32Array([3])])).toEqual([a, b]);
  });
});

/** A 2 s video, a 1 s photo, a 2 s video: 5 s. */
function sample(): Project {
  let n = 0;
  let p = createProject({ assetId: A, kind: 'video', duration: 2 * SECOND, width: 1920, height: 1080 }, () => `v${++n}`);
  p = insertClip(p, newClip('photo', { assetId: B, kind: 'image' }));
  p = updateClip(p, 'photo', (c) => ({ ...c, out: SECOND }));
  return insertClip(p, newClip('v2', { assetId: A, kind: 'video', duration: 2 * SECOND }));
}

describe('mixProject', () => {
  const tone = (clipId: string): Pcm => ({ channels: [sine(clipId === 'v1' ? 440 : 880, 2, 44_100)], sampleRate: 44_100 });
  const at = (s: number) => Math.round(s * MIX_RATE);

  it('places each clip’s sound at its place, silent under photos', () => {
    const [l, r] = mixProject(sample(), tone, () => null);
    expect(l.length).toBe(at(5));
    expect(frequency(l.subarray(0, at(2)), MIX_RATE)).toBeCloseTo(440, -1);
    expect(rms(l, at(2.05), at(2.95))).toBe(0);
    expect(frequency(l.subarray(at(3), at(5)), MIX_RATE)).toBeCloseTo(880, -1);
    expect(r).toEqual(l);
  });
  it('applies volume, mute and fades', () => {
    let p = updateClip(sample(), 'v1', (c) => ({ ...c, audio: { ...c.audio, volume: 0.5, fadeIn: SECOND } }));
    p = updateClip(p, 'v2', (c) => ({ ...c, audio: { ...c.audio, muted: true } }));
    const [l] = mixProject(p, tone, () => null);
    const full = rms(sine(440, 1, 48_000));
    expect(rms(l, at(1.2), at(1.9))).toBeCloseTo(full * 0.5, 2);
    expect(rms(l, 0, at(0.2))).toBeLessThan(full * 0.1);
    expect(rms(l, at(3), at(5))).toBe(0);
  });
  it('fades a clip’s sound out under a dissolve', () => {
    const p = setTransition(sample(), 'v1', { kind: 'dissolve', duration: SECOND / 2 });
    const [l] = mixProject(p, tone, () => null);
    const full = rms(sine(440, 1, 48_000));
    expect(l.length).toBe(at(4.5));
    expect(rms(l, at(0.5), at(1.4))).toBeCloseTo(full, 2);
    // Linear ramp 1 → 0 over 1.5..2 s: RMS of the ramp is 1/√3.
    expect(rms(l, at(1.5), at(2))).toBeCloseTo(full / Math.sqrt(3), 2);
  });
  it('speeds a clip’s sound up with the clip', () => {
    const p = setSpeed(sample(), 'v1', 2); // 1 s on the timeline now
    const [l] = mixProject(p, tone, () => null);
    expect(l.length).toBe(at(4));
    expect(frequency(l.subarray(0, at(1)), MIX_RATE)).toBeCloseTo(440, -1);
    expect(rms(l, at(1.05), at(1.95))).toBe(0); // the photo
  });
  it('mixes a soundtrack from its start in the song, with its gain', () => {
    let p = addSoundtrack(sample(), { name: 's.mp3', size: 1, duration: 10 * SECOND }, 0, 's1');
    p = updateSoundtrack(p, 's1', { in: 2 * SECOND, volume: 0.5, fadeOut: 0 });
    // A song that is silent for 2 s, then a 220 Hz tone.
    const song = new Float32Array(10 * 44_100);
    song.set(sine(220, 8, 44_100), 2 * 44_100);
    const [l] = mixProject(p, () => null, () => ({ channels: [song], sampleRate: 44_100 }));
    expect(frequency(l.subarray(at(2.1), at(2.9)), MIX_RATE)).toBeCloseTo(220, -1); // under the photo
    expect(rms(l, at(2.1), at(2.9))).toBeCloseTo(rms(sine(220, 1, 48_000)) * 0.5, 2);
  });
  it('stops a soundtrack where the song ends and clips at full scale', () => {
    let p = addSoundtrack(sample(), { name: 's.mp3', size: 1, duration: 3 * SECOND }, 0, 's1');
    p = updateSoundtrack(p, 's1', { volume: 2, fadeOut: 0 });
    const loud = { channels: [new Float32Array(3 * 48_000).fill(0.9)], sampleRate: 48_000 };
    const [l] = mixProject(p, () => null, () => loud);
    expect(l.subarray(0, at(2.9)).reduce((m, v) => Math.max(m, v), 0)).toBe(1);
    expect(rms(l, at(3.05), at(4.5))).toBe(0);
  });
  it('places each soundtrack at its start, each with its own file', () => {
    let p = addSoundtrack(sample(), { name: 'a.mp3', size: 1, duration: SECOND }, SECOND, 's1');
    p = addSoundtrack(p, { name: 'b.mp3', size: 2, duration: SECOND }, 3 * SECOND, 's2');
    p = updateSoundtrack(updateSoundtrack(p, 's1', { fadeOut: 0 }), 's2', { fadeOut: 0 });
    const files: Record<string, Pcm> = {
      [soundtrackFileKey({ name: 'a.mp3', size: 1 })]: { channels: [sine(220, 1, 48_000)], sampleRate: 48_000 },
      [soundtrackFileKey({ name: 'b.mp3', size: 2 })]: { channels: [sine(880, 1, 48_000)], sampleRate: 48_000 },
    };
    const [l] = mixProject(p, () => null, (key) => files[key] ?? null);
    expect(rms(l, 0, at(0.95))).toBe(0);
    expect(frequency(l.subarray(at(1.1), at(1.9)), MIX_RATE)).toBeCloseTo(220, -1);
    expect(rms(l, at(2.05), at(2.95))).toBe(0);
    expect(frequency(l.subarray(at(3.1), at(3.9)), MIX_RATE)).toBeCloseTo(880, -1);
    // A missing file is left out.
    expect(rms(mixProject(p, () => null, () => null)[0])).toBe(0);
  });
});

describe('framePlan', () => {
  it('has a frame every 1/30 s, in runs per clip', () => {
    const plan = framePlan(sample());
    expect(plan.frameCount).toBe(150);
    expect(plan.clips.map((c) => [c.clipIndex, c.firstFrame, c.sourceTimes.length])).toEqual([
      [0, 0, 60],
      [1, 60, 30],
      [2, 90, 60],
    ]);
    expect(frameTime(plan, 1)).toBe(33_333);
    expect(plan.clips[2]!.sourceTimes[1]).toBe(33_333);
  });
  it('steps through the source at the clip’s speed', () => {
    const plan = framePlan(setSpeed(sample(), 'v1', 2));
    expect(plan.clips[0]!.sourceTimes.length).toBe(30);
    expect(plan.clips[0]!.sourceTimes[1]).toBe(66_666);
  });
  it('keeps a last partial frame', () => {
    const p = updateClip(sample(), 'photo', (c) => ({ ...c, out: SECOND + 10_000 }));
    expect(framePlan(p).frameCount).toBe(151);
  });
  it('draws both clips in a dissolve, the incoming one blended over', () => {
    const plan = framePlan(setTransition(sample(), 'photo', { kind: 'dissolve', duration: SECOND / 2 }));
    expect(plan.frameCount).toBe(135);
    // The photo runs 2..3 s, the second video from 2.5 s: frames 76..89 show both (at frame 75
    // the incoming clip is fully transparent, so it isn't drawn).
    expect(plan.clips.map((c) => [c.clipIndex, c.firstFrame, c.sourceTimes.length])).toEqual([
      [0, 0, 60],
      [1, 60, 30],
      [2, 76, 59],
    ]);
    expect(plan.frames[74]!.map((l) => l.clipIndex)).toEqual([1]);
    const mid = plan.frames[82]!;
    expect(mid.map((l) => l.clipIndex)).toEqual([1, 2]);
    expect(mid[0]!.alpha).toBe(1);
    expect(mid[1]!.alpha).toBeGreaterThan(0.4);
    expect(mid[1]!.alpha).toBeLessThan(0.6);
    expect(plan.clips[2]!.sourceTimes[0]).toBe(33_333);
  });
  it('dips through black one clip at a time', () => {
    const plan = framePlan(setTransition(sample(), 'v1', { kind: 'black', duration: SECOND / 2 }));
    // Overlap 1.5..2 s (frames 45..59): the video until the middle, then the photo.
    expect(plan.frames[50]!.map((l) => [l.clipIndex, l.dipColor])).toEqual([[0, [0, 0, 0]]]);
    expect(plan.frames[50]!.at(0)!.dip).toBeGreaterThan(0.5);
    expect(plan.frames[54]!.map((l) => l.clipIndex)).toEqual([1]);
    expect(plan.clips.map((c) => [c.clipIndex, c.firstFrame, c.sourceTimes.length])).toEqual([
      [0, 0, 53],
      [1, 53, 22],
      [2, 75, 60],
    ]);
  });
});
