// A clip's audio gain over time. The preview (WebAudio GainNode automation) and the export
// (sample-by-sample mix) both use this, so they sound the same.
import { clipLength } from './ops.ts';
import type { Clip, Micros } from './types.ts';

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
