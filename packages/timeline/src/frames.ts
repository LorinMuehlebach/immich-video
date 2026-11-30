import { SECOND, type Fps, type Micros } from './types.ts';

export const DEFAULT_FPS: Fps = { num: 30, den: 1 };

/** Length of one frame in microseconds (not an integer for 29.97 and the like). */
export function frameDuration(fps: Fps): number {
  return (SECOND * fps.den) / fps.num;
}

/** The start of the frame nearest to `t`. */
export function snapToFrame(t: Micros, fps: Fps): Micros {
  const frame = frameDuration(fps);
  return Math.round(Math.round(t / frame) * frame);
}

/** Frame number `t` falls in. */
export function frameIndex(t: Micros, fps: Fps): number {
  return Math.floor((t + 0.5) / frameDuration(fps));
}

/** The start of the frame `n` frames after (or, negative, before) the one `t` falls in. */
export function stepFrames(t: Micros, n: number, fps: Fps): Micros {
  return Math.round((frameIndex(t, fps) + n) * frameDuration(fps));
}

/** "1:02.5" style label for the timeline ruler and the playhead. */
export function formatTime(t: Micros, decimals = 1): string {
  const total = Math.max(0, t) / SECOND;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  const s = seconds.toFixed(decimals);
  // toFixed can round 59.96 up to "60.0".
  if (Number(s) >= 60) return `${minutes + 1}:${(0).toFixed(decimals).padStart(decimals ? decimals + 3 : 2, '0')}`;
  return `${minutes}:${s.padStart(decimals ? decimals + 3 : 2, '0')}`;
}
