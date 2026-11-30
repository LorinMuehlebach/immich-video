// A step-by-step video decoding test for the ?probe page: decodes the first frames of a video with
// each hardware setting, then tries every way the editor uses a decoded frame. It finds where a
// browser fails (the decoder itself, or using its frames), which the export only sees as one
// "EncodingError".
import { ALL_FORMATS, EncodedPacketSink, Input, UrlSource } from 'mediabunny';

export interface DecodeStep {
  step: string;
  ok: boolean;
  detail: string;
}

export interface DecodeRun {
  acceleration: HardwareAcceleration;
  steps: DecodeStep[];
}

export interface DecodeReport {
  source: string;
  codec: string;
  runs: DecodeRun[];
}

const text = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/** The first `count` chunks of a video and its decoder config: a file's, or a few frames encoded here. */
async function chunks(url: string | null, count: number): Promise<{ config: VideoDecoderConfig; chunks: EncodedVideoChunk[]; source: string }> {
  if (url) {
    const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('no video track');
      const config = await track.getDecoderConfig();
      if (!config) throw new Error('no decoder config');
      const out: EncodedVideoChunk[] = [];
      for await (const packet of new EncodedPacketSink(track).packets()) {
        out.push(packet.toEncodedVideoChunk());
        if (out.length >= count) break;
      }
      return { config, chunks: out, source: `${url} (${track.displayWidth}×${track.displayHeight})` };
    } finally {
      input.dispose();
    }
  }
  // No file: encode a few 1280×720 frames in software, then decode those.
  const out: EncodedVideoChunk[] = [];
  let config: VideoDecoderConfig | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      out.push(chunk);
      if (meta?.decoderConfig) config = meta.decoderConfig;
    },
    error: () => {},
  });
  encoder.configure({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 4e6, framerate: 30, hardwareAcceleration: 'prefer-software', avc: { format: 'avc' } });
  const canvas = new OffscreenCanvas(1280, 720);
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = `hsl(${i * 30} 70% 50%)`;
    ctx.fillRect(0, 0, 1280, 720);
    const frame = new VideoFrame(canvas, { timestamp: i * 33_333 });
    encoder.encode(frame, { keyFrame: i === 0 });
    frame.close();
  }
  await encoder.flush();
  encoder.close();
  if (!config) throw new Error('the test encoder gave no decoder config');
  return { config, chunks: out, source: 'frames encoded here (H.264 1280×720)' };
}

async function step(steps: DecodeStep[], name: string, run: () => unknown | Promise<unknown>): Promise<boolean> {
  try {
    const detail = await run();
    steps.push({ step: name, ok: true, detail: detail === undefined ? '' : String(detail) });
    return true;
  } catch (e) {
    steps.push({ step: name, ok: false, detail: text(e) });
    return false;
  }
}

/** Runs the test on `url` (null: frames encoded here). */
export async function decodeTest(url: string | null): Promise<DecodeReport> {
  const input = await chunks(url, 8);
  const runs: DecodeRun[] = [];
  for (const acceleration of ['no-preference', 'prefer-hardware', 'prefer-software'] as const) {
    const steps: DecodeStep[] = [];
    runs.push({ acceleration, steps });
    const config: VideoDecoderConfig = { ...input.config, hardwareAcceleration: acceleration };
    if (!(await step(steps, 'isConfigSupported', async () => {
      const r = await VideoDecoder.isConfigSupported(config);
      if (!r.supported) throw new Error('not supported');
      return 'yes';
    })))
      continue;

    const frames: VideoFrame[] = [];
    let decodeError: unknown = null;
    const decoded = await step(steps, 'decode the first frames', async () => {
      const decoder = new VideoDecoder({ output: (f) => frames.push(f), error: (e) => (decodeError = e) });
      decoder.configure(config);
      for (const c of input.chunks) decoder.decode(c);
      await decoder.flush().catch((e: unknown) => {
        throw decodeError ?? e;
      });
      if (decodeError) throw decodeError;
      decoder.close();
      if (!frames.length) throw new Error('no frames came out');
      return `${frames.length} frames`;
    });
    const frame = frames[0];
    if (!decoded || !frame) {
      for (const f of frames) f.close();
      continue;
    }
    await step(steps, 'frame', () => `${frame.format ?? 'opaque (GPU)'} ${frame.codedWidth}×${frame.codedHeight}`);
    await step(steps, 'draw into a 2D canvas (what the export reads)', () => {
      const ctx = new OffscreenCanvas(frame.displayWidth, frame.displayHeight).getContext('2d')!;
      ctx.drawImage(frame, 0, 0);
      const [r, g, b] = ctx.getImageData(frame.displayWidth >> 1, frame.displayHeight >> 1, 1, 1).data;
      return `centre pixel ${r},${g},${b}`;
    });
    await step(steps, 'upload to WebGL2', () => {
      const gl = new OffscreenCanvas(4, 4).getContext('webgl2');
      if (!gl) throw new Error('no WebGL2');
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      const err = gl.getError();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      if (err) throw new Error(`GL error ${err}`);
      return 'ok';
    });
    await step(steps, 'createImageBitmap', async () => {
      const bitmap = await createImageBitmap(frame);
      bitmap.close();
      return 'ok';
    });
    await step(steps, 'copy the pixels out', async () => {
      const buffer = new Uint8Array(frame.allocationSize());
      await frame.copyTo(buffer);
      return `${buffer.length} bytes`;
    });
    for (const f of frames) f.close();
  }
  return { source: input.source, codec: input.config.codec, runs };
}
