// Waveforms on the timeline: the loudest peak of a file's sound over each step of a lane, shaped
// by the gain heard there (volume, fades, transitions). Songs and clips' own sound both use it.
import { SECOND, type Micros } from './types.ts';

export interface WaveInput {
  /** The file's peaks: the loudest sample of each 1/perSecond s, 0..1 (null: not known yet). */
  peaks: ArrayLike<number> | null;
  perSecond: number;
  /** The lane's length on the timeline. */
  length: Micros;
  /** Points to compute along it (at least 2): the first at 0, the last at `length`. */
  points: number;
  /** The file's time shown at an offset into the lane (a clip's speed and in-point). */
  sourceAt: (offset: Micros) => Micros;
  /** The gain heard at an offset into the lane (0 silent, 1 as recorded, up to 2). */
  gainAt: (offset: Micros) => number;
  /** The peak drawn where none is known (without peaks: the gain alone). */
  fallback?: number;
}

/**
 * How high the wave is drawn at each point, 0..1 of half the lane: the square root of the level
 * heard (peak × gain), so quiet sound still shows (−16 dB draws at 40 %, −6 dB at 71 %), at most
 * 0.92.
 */
export function waveAmplitudes({ peaks, perSecond, length, points, sourceAt, gainAt, fallback = 0.6 }: WaveInput): number[] {
  const n = Math.max(2, Math.round(points));
  const step = length / (n - 1);
  const bucket = (t: Micros) => Math.floor((t / SECOND) * perSecond);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const offset = step * i;
    let peak = fallback;
    if (peaks) {
      // The loudest peak between this point and the next (the last point: the previous one), in
      // source time, which runs faster or slower than the lane with the clip's speed.
      const from = i === n - 1 ? offset - step : offset;
      const a = bucket(sourceAt(from));
      const b = Math.max(a + 1, bucket(sourceAt(from + step)));
      peak = 0;
      for (let k = Math.max(0, a); k < b && k < peaks.length; k++) peak = Math.max(peak, peaks[k]!);
    }
    out.push(Math.sqrt(Math.min(1, Math.max(0, peak * gainAt(offset)))) * 0.92);
  }
  return out;
}

/** The wave as an SVG path, mirrored around the middle, in a box `amplitudes.length - 1` wide and 2 high. */
export function wavePath(amplitudes: readonly number[]): string {
  const top = amplitudes.map((a, i) => `${i},${(1 - a).toFixed(3)}`);
  const bottom = amplitudes.map((a, i) => `${i},${(1 + a).toFixed(3)}`).reverse();
  return `M${top.join('L')}L${bottom.join('L')}Z`;
}
