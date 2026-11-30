// A clip's audio gain over time. The preview (WebAudio GainNode automation) and the export
// (sample-by-sample mix) both use this, so they sound the same.
import { clipLength, overlapAfter, projectDuration } from './ops.ts';
import type { Clip, Micros, Project, Soundtrack } from './types.ts';

/** Gain at `offset` microseconds into the clip: volume × the fade-in and fade-out ramps (linear). */
export function gainAt(clip: Clip, offset: Micros): number {
  if (clip.kind !== 'video' || clip.audio.muted) return 0;
  const len = clipLength(clip);
  if (offset < 0 || offset > len) return 0;
  const { volume, fadeIn, fadeOut } = clip.audio;
  let ramp = 1;
  if (fadeIn > 0 && offset < fadeIn) ramp = Math.min(ramp, offset / fadeIn);
  if (fadeOut > 0 && offset > len - fadeOut) ramp = Math.min(ramp, (len - offset) / fadeOut);
  return volume * ramp;
}

/**
 * How loud a clip's own sound is in a transition, 0..1, `offset` into the clip: a dissolve
 * crossfades the two clips, a dip fades the first out in its first half and the second in in its
 * second half (the sound dips with the picture).
 */
export function transitionGain(project: Project, index: number, offset: Micros): number {
  const clip = project.clips[index];
  if (!clip) return 0;
  const len = clipLength(clip);
  let g = 1;
  const dIn = index > 0 ? overlapAfter(project, index - 1) : 0;
  if (dIn > 0 && offset < dIn) {
    const p = Math.max(0, offset) / dIn;
    g *= project.clips[index - 1]!.transition!.kind === 'dissolve' ? p : Math.max(0, 2 * p - 1);
  }
  const dOut = overlapAfter(project, index);
  if (dOut > 0 && offset > len - dOut) {
    const p = Math.min(1, (offset - (len - dOut)) / dOut);
    g *= clip.transition!.kind === 'dissolve' ? 1 - p : Math.max(0, 1 - 2 * p);
  }
  return g;
}

/** A clip's gain in the project: its own volume and fades × its transitions. */
export const clipGainAt = (project: Project, index: number, offset: Micros): number =>
  gainAt(project.clips[index]!, offset) * transitionGain(project, index, offset);

export interface GainPoint {
  /** Microseconds into the clip. */
  offset: Micros;
  gain: number;
}

/**
 * The gain envelope as points to ramp linearly between: what a GainNode's
 * linearRampToValueAtTime calls need.
 */
export function gainEnvelope(clip: Clip): GainPoint[] {
  const len = clipLength(clip);
  const offsets = new Set<Micros>([0, len]);
  if (clip.audio.fadeIn > 0) offsets.add(Math.min(len, clip.audio.fadeIn));
  if (clip.audio.fadeOut > 0) offsets.add(Math.max(0, len - clip.audio.fadeOut));
  return [...offsets].sort((a, b) => a - b).map((offset) => ({ offset, gain: gainAt(clip, offset) }));
}

/** Identifies a soundtrack's file: its name and size (two soundtracks may share one file). */
export const soundtrackFileKey = (st: Pick<Soundtrack, 'name' | 'size'>): string => `${st.size}:${st.name}`;

/** Its length as placed: the part of the file that plays. */
export const soundtrackLength = (st: Soundtrack): Micros => st.out - st.in;

/** Where it stops on the timeline: at its end, or the project's when that comes first. */
export const soundtrackEnd = (project: Project, st: Soundtrack): Micros =>
  Math.max(st.start, Math.min(st.start + soundtrackLength(st), projectDuration(project)));

/** Where in the file timeline time `t` is. */
export const soundtrackTime = (st: Soundtrack, t: Micros): Micros => st.in + (t - st.start);

/**
 * A soundtrack's gain at timeline time `t`: its volume × its fades. The fade-out ends where it
 * stops (its end, or the project's), so music never cuts off mid-note.
 */
export function soundtrackGainAt(project: Project, st: Soundtrack, t: Micros): number {
  const end = soundtrackEnd(project, st);
  if (t < st.start || t > end) return 0;
  const len = end - st.start;
  const offset = t - st.start;
  const fadeIn = Math.min(st.fadeIn, len);
  const fadeOut = Math.min(st.fadeOut, len - fadeIn);
  let ramp = 1;
  if (fadeIn > 0 && offset < fadeIn) ramp = Math.min(ramp, offset / fadeIn);
  if (fadeOut > 0 && offset > len - fadeOut) ramp = Math.min(ramp, (len - offset) / fadeOut);
  return st.volume * ramp;
}
