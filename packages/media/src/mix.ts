// The export's sound, as plain arrays of samples (no WebAudio: OfflineAudioContext doesn't exist
// in workers, and this keeps the mix testable). The preview plays the same mix through WebAudio
// with the same gain curves (clipGainAt, soundtrackGainAt).
import { clipGainAt, clipLength, clipStarts, projectDuration, SECOND, soundtrackEnd, soundtrackFileKey, soundtrackGainAt, type Micros, type Project } from '@immich-video/timeline';

/** Decoded sound: one Float32Array per channel, all the same length. */
export interface Pcm {
  channels: Float32Array[];
  sampleRate: number;
}

/** The output sample rate: what AAC and Opus encoders take everywhere. */
export const MIX_RATE = 48_000;

/** Two channels: mono is doubled, more than two keeps the first two. */
export function toStereo(channels: Float32Array[]): [Float32Array, Float32Array] {
  if (!channels.length) return [new Float32Array(0), new Float32Array(0)];
  const left = channels[0]!;
  return [left, channels[1] ?? left];
}

/** Linear-interpolation resampling: plenty for speech and music at 44.1/48 kHz. */
export function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || !input.length) return input.slice();
  const length = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(length);
  const step = fromRate / toRate;
  const last = input.length - 1;
  for (let i = 0; i < length; i++) {
    const x = i * step;
    const j = Math.min(last, Math.floor(x));
    const f = x - j;
    out[i] = input[j]! + (input[Math.min(last, j + 1)]! - input[j]!) * f;
  }
  return out;
}

/**
 * Plays sound `speed` times as fast at the same pitch (WSOLA: overlapping windows taken from the
 * input every `hop × speed` samples, each shifted by up to 10 ms to where it lines up best with
 * the previous one). All channels use the same windows, so stereo stays in step.
 */
export function timeStretch(channels: Float32Array[], sampleRate: number, speed: number): Float32Array[] {
  const inLength = channels[0]?.length ?? 0;
  if (speed === 1 || !inLength) return channels.map((c) => c.slice());
  const outLength = Math.max(1, Math.round(inLength / speed));
  const size = Math.max(64, Math.round(0.04 * sampleRate) & ~1); // 40 ms windows
  const hop = size / 2; // 50 % overlap: Hann windows add up to 1
  const tolerance = Math.round(0.01 * sampleRate);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);

  // The alignment search looks at a mono mix-down, every 4th sample, to stay fast on phones.
  const mono = new Float32Array(inLength);
  for (const c of channels) for (let i = 0; i < inLength; i++) mono[i]! += c[i]! / channels.length;
  const at = (i: number) => (i >= 0 && i < inLength ? mono[i]! : 0);

  const out = channels.map(() => new Float32Array(outLength + size));
  let previous = -1; // where the previous window was taken from
  for (let o = 0, m = 0; o < outLength; o += hop, m++) {
    const nominal = Math.round(m * hop * speed);
    let best = nominal;
    if (previous >= 0) {
      // The window should continue where the previous one's second half leads to.
      const natural = previous + hop;
      let bestScore = -Infinity;
      for (let shift = -tolerance; shift <= tolerance; shift += 4) {
        const start = nominal + shift;
        let score = 0;
        for (let i = 0; i < size; i += 4) score += at(start + i) * at(natural + i);
        if (score > bestScore) {
          bestScore = score;
          best = start;
        }
      }
    }
    previous = best;
    for (let ch = 0; ch < channels.length; ch++) {
      const src = channels[ch]!;
      const dst = out[ch]!;
      for (let i = 0; i < size; i++) {
        const s = best + i;
        if (s >= 0 && s < inLength) dst[o + i]! += src[s]! * window[i]!;
      }
    }
  }
  return out.map((c) => c.subarray(0, outLength));
}

/**
 * The project's whole sound track at MIX_RATE in stereo: every video clip's sound (its part of the
 * source, at its speed, with its volume and fades) at its place, plus every soundtrack at its place.
 *
 * `clipSound` gives a clip's decoded source between its `in` and `out` (null: no sound, e.g. a
 * video without an audio track); `music` a soundtrack file's decoded sound, whole, by its
 * soundtrackFileKey (null: not at hand, left out).
 */
export function mixProject(project: Project, clipSound: (clipId: string) => Pcm | null, music: (fileKey: string) => Pcm | null): [Float32Array, Float32Array] {
  const total = Math.ceil((projectDuration(project) * MIX_RATE) / SECOND);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const starts = clipStarts(project);
  const toSamples = (t: Micros) => Math.round((t * MIX_RATE) / SECOND);

  project.clips.forEach((clip, i) => {
    if (clip.kind !== 'video' || clip.audio.muted || clip.audio.volume === 0) return;
    const pcm = clipSound(clip.id);
    if (!pcm || !pcm.channels.length) return;
    const stretched = timeStretch(toStereo(pcm.channels), pcm.sampleRate, clip.speed);
    const [l, r] = stretched.map((c) => resample(c, pcm.sampleRate, MIX_RATE)) as [Float32Array, Float32Array];
    const first = toSamples(starts[i]!);
    // Never past the clip's end on the timeline (rounding, or a source longer than its in..out).
    const count = Math.min(l.length, toSamples(starts[i]! + clipLength(clip)) - first, total - first);
    for (let k = 0; k < count; k++) {
      const g = clipGainAt(project, i, (k * SECOND) / MIX_RATE);
      left[first + k]! += l[k]! * g;
      right[first + k]! += r[k]! * g;
    }
  });

  for (const st of project.soundtracks) {
    const pcm = music(soundtrackFileKey(st));
    if (!pcm || !pcm.channels.length || st.volume === 0) continue;
    const [sl, sr] = toStereo(pcm.channels);
    const first = toSamples(st.start);
    const count = Math.min(total, toSamples(soundtrackEnd(project, st))) - first;
    const step = pcm.sampleRate / MIX_RATE;
    const startAt = (st.in * pcm.sampleRate) / SECOND;
    const last = sl.length - 1;
    for (let k = 0; k < count; k++) {
      const x = startAt + k * step;
      const j = Math.floor(x);
      if (j >= last) break;
      const f = x - j;
      const g = soundtrackGainAt(project, st, st.start + (k * SECOND) / MIX_RATE);
      left[first + k]! += (sl[j]! + (sl[j + 1]! - sl[j]!) * f) * g;
      right[first + k]! += (sr[j]! + (sr[j + 1]! - sr[j]!) * f) * g;
    }
  }

  // Hard limit: louder than full scale would wrap around in the encoder.
  for (let k = 0; k < total; k++) {
    left[k] = Math.max(-1, Math.min(1, left[k]!));
    right[k] = Math.max(-1, Math.min(1, right[k]!));
  }
  return [left, right];
}
