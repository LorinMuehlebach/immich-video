// The filmstrip's file reader: loaded on demand (Mediabunny is big), with named imports so only
// what it uses is bundled. Mediabunny finds the packets; the frames are decoded here with a
// VideoDecoder fed exactly the packets needed (Mediabunny's frame sinks decode ahead, which for a
// strip of single frames read many times the bytes).
import { ALL_FORMATS, EncodedPacketSink, Input, UrlSource, type EncodedPacket } from 'mediabunny';

type Picture = OffscreenCanvas | HTMLCanvasElement;

export interface Reader {
  /** The key frame's timestamp (seconds) at or before `t`, or null. */
  keyAt: (t: number) => Promise<number | null>;
  /**
   * Decodes from the key frame at `key` (seconds) up to the last of `times` (ascending, seconds,
   * from `key` up to the next key frame); one picture per time (the frame showing then). Reads at
   * most `maxBytes` of packets past the key frame: null for the times further on (and where it
   * fails). Just `[key]` decodes the key frame alone.
   */
  frames: (key: number, times: number[], maxBytes?: number) => Promise<(Picture | null)[]>;
  dispose: () => void;
}

/** The most one request asks for. */
const CHUNK = 2 ** 20;
/** Packets decoded past the last time wanted: B-frames come after a later frame they refer to. */
const REORDER = 4;
/** Seconds: times this close count as the same (a frame lasts at least 4 ms even at 240 fps). */
const SLACK = 1e-4;

/**
 * fetch with open-ended ranges (`bytes=N-`, what Mediabunny asks for) capped at CHUNK: Mediabunny
 * stops reading when it has what it needs, but over a fast connection the server has sent far more
 * by then. Mediabunny goes on with a new request when a response ends early.
 */
const chunkedFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  const open = /^bytes=(\d+)-$/.exec(headers.get('Range') ?? '');
  if (open) headers.set('Range', `bytes=${open[1]}-${Number(open[1]) + CHUNK - 1}`);
  return fetch(input, { ...init, headers });
};

function makeCanvas(w: number, h: number): Picture {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** A reader for the video at `url` making `height`-pixel pictures, or null when this browser can't decode it. */
export async function openReader(url: string, height: number): Promise<Reader | null> {
  const source = new UrlSource(url, { requestInit: { credentials: 'same-origin' }, maxCacheSize: 16 * 2 ** 20, fetchFn: chunkedFetch });
  const input = new Input({ source, formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  const config = track && typeof VideoDecoder !== 'undefined' ? await track.getDecoderConfig() : null;
  if (!track || !config || !(await VideoDecoder.isConfigSupported(config)).supported) {
    input.dispose();
    return null;
  }
  const sink = new EncodedPacketSink(track);
  const rotation = track.rotation;
  const flip = await track.getFlip();
  // The picture as it shows (turned), `height` pixels high.
  const turned = rotation % 180 !== 0;
  const showW = turned ? track.squarePixelHeight : track.squarePixelWidth;
  const showH = turned ? track.squarePixelWidth : track.squarePixelHeight;
  const outH = Math.min(height, showH);
  const outW = Math.max(2, Math.round((outH * showW) / showH));

  function draw(frame: VideoFrame): Picture {
    const canvas = makeCanvas(outW, outH);
    const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
    ctx.translate(outW / 2, outH / 2);
    if (flip) ctx.scale(-1, 1);
    ctx.rotate((rotation * Math.PI) / 180);
    // Before turning, the frame's box is the shown one with its sides swapped.
    const [w, h] = turned ? [outH, outW] : [outW, outH];
    ctx.drawImage(frame, -w / 2, -h / 2, w, h);
    return canvas;
  }

  async function frames(key: number, times: number[], maxBytes = Infinity): Promise<(Picture | null)[]> {
    const out: (Picture | null)[] = times.map(() => null);
    // `key` may be rounded (to microseconds) to just before the key frame: a little slack.
    const at = key + SLACK;
    const first = await sink.getKeyPacket(at, { metadataOnly: true });
    if (!first) return out;
    const last = times[times.length - 1] ?? key;
    // Which packets, from the key frame on in decode order, until a few show after the last time:
    // first only their sizes (nothing read), to stop at maxBytes.
    const plan: EncodedPacket[] = [first];
    let past = 0;
    let bytes = 0;
    let cut = false;
    for (let p: EncodedPacket | null = first; last > first.timestamp + SLACK && past < REORDER; ) {
      p = await sink.getNextPacket(p, { metadataOnly: true });
      if (!p || p.type === 'key') break;
      if ((bytes += p.byteLength) > maxBytes) {
        cut = true;
        break;
      }
      plan.push(p);
      if (p.timestamp > last) past++;
    }
    // Cut short: only the times shown before the last few packets planned are sure to come out right.
    const reach = cut ? Math.max(first.timestamp, ...plan.slice(0, -REORDER).map((p) => p.timestamp)) : Infinity;
    const wanted = times.filter((t) => t <= reach + SLACK);
    if (!wanted.length) return out;
    const packets: EncodedPacket[] = [];
    for (let p = await sink.getKeyPacket(at); p && packets.length < plan.length; p = await sink.getNextPacket(p)) packets.push(p);
    // Frames come out in presentation order; each time gets the last frame showing at or before it
    // (the first, if none). Each frame is closed as soon as the next is in: decoders have few.
    let prev: VideoFrame | null = null;
    let next = 0;
    let failed = false;
    const decoder = new VideoDecoder({
      output: (f) => {
        while (next < wanted.length && f.timestamp > (wanted[next]! + SLACK) * 1e6) out[next++] = draw(prev ?? f);
        prev?.close();
        prev = f;
      },
      error: () => (failed = true),
    });
    try {
      decoder.configure(config!);
      for (const p of packets) decoder.decode(p.toEncodedVideoChunk());
      await decoder.flush();
      const end = prev as VideoFrame | null;
      if (end && !failed) while (next < wanted.length) out[next++] = draw(end);
    } catch {
      // A decoder error: what is in so far stays.
    } finally {
      (prev as VideoFrame | null)?.close();
      if (decoder.state !== 'closed') decoder.close();
    }
    return out;
  }

  return {
    keyAt: async (t) => (await sink.getKeyPacket(t, { metadataOnly: true }))?.timestamp ?? null,
    frames,
    dispose: () => input.dispose(),
  };
}
