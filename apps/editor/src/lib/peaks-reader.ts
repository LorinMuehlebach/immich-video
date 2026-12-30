// Reads a video's sound peaks for the timeline: loaded on demand (Mediabunny is big), with named
// imports so only what it uses is bundled. The audio is decoded from the file streamed once from
// start to end: in Immich's copies (and most phone videos) the sound is interleaved with the
// picture packet by packet, so reading only the sound costs nearly as much as the whole file.
import { ALL_FORMATS, AudioSampleSink, Input, UrlSource } from 'mediabunny';

/** The most one request asks for: a paused or stopped read wastes at most this much. */
const CHUNK = 8 * 2 ** 20;

const chunkedFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  const open = /^bytes=(\d+)-$/.exec(headers.get('Range') ?? '');
  if (open) headers.set('Range', `bytes=${open[1]}-${Number(open[1]) + CHUNK - 1}`);
  return fetch(input, { ...init, headers });
};

export type PeaksResult =
  | { kind: 'peaks'; peaks: Float32Array }
  /** The file has no sound (or none this browser can decode). */
  | { kind: 'silent' }
  /** Larger than `maxBytes`: not read. */
  | { kind: 'too-big'; bytes: number };

export interface ReadOptions {
  perSecond: number;
  maxBytes: number;
  /** Resolves when reading may go on (the editor holds it while the video plays). */
  waitWhilePaused: () => Promise<void>;
  signal?: AbortSignal;
}

/** The loudest sample of each 1/perSecond s of the video's sound at `url`, 0..1 over all channels. */
export async function readPeaks(url: string, { perSecond, maxBytes, waitWhilePaused, signal }: ReadOptions): Promise<PeaksResult> {
  const source = new UrlSource(url, { requestInit: { credentials: 'same-origin' }, fetchFn: chunkedFetch, maxCacheSize: 16 * 2 ** 20 });
  const input = new Input({ source, formats: ALL_FORMATS });
  try {
    const bytes = await source.getSize();
    if (bytes > maxBytes) return { kind: 'too-big', bytes };
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return { kind: 'silent' };
    const duration = await track.computeDuration();
    let peaks = new Float32Array(Math.max(1, Math.ceil(duration * perSecond)));
    let channel = new Float32Array(0);
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        signal?.throwIfAborted();
        const frames = sample.numberOfFrames;
        if (channel.length < frames) channel = new Float32Array(frames);
        const first = sample.timestamp * perSecond;
        const per = perSecond / sample.sampleRate;
        // Room for a stream that runs past its stated duration.
        const last = Math.floor(first + frames * per);
        if (last >= peaks.length) {
          const grown = new Float32Array(last + 1);
          grown.set(peaks);
          peaks = grown;
        }
        for (let c = 0; c < sample.numberOfChannels; c++) {
          sample.copyTo(channel, { planeIndex: c, format: 'f32-planar' });
          for (let i = 0; i < frames; i++) {
            const v = Math.abs(channel[i]!);
            const k = Math.floor(first + i * per);
            if (k >= 0 && v > peaks[k]!) peaks[k] = v;
          }
        }
      } finally {
        sample.close();
      }
      await waitWhilePaused();
    }
    return { kind: 'peaks', peaks };
  } finally {
    input.dispose();
  }
}
