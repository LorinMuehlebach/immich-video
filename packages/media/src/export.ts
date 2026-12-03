// Renders a project to an MP4, in the browser:
//
//   source files ─ Mediabunny + WebCodecs decode ─ FrameRenderer (WebGL, the preview's shader)
//     ─ WebCodecs encode ─ Mediabunny MP4
//
// Sound: each clip's part of its source is decoded, mixed with the soundtracks (mix.ts) and encoded
// alongside the pictures, a second at a time.
//
// The caller says where files come from (export doesn't know Immich), so this runs against any
// server or local files. It runs in a worker (export-run.ts, export-worker.ts), or on the page
// where a worker can't do it.
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BufferTarget,
  CanvasSink,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  getEncodableAudioCodecs,
  getEncodableVideoCodecs,
  UrlSource,
  VideoSample,
  VideoSampleSource,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny';
import { FrameRenderer, loadOverlayFonts, OverlayRasterizer, type OverlayFontFile } from '@immich-video/render';
import { SECOND, soundtrackFileKey, type Clip, type Crop, type CubeLut, type Project } from '@immich-video/timeline';
import { audioBitrate, copyIsEnough, outputCanvas, videoBitrate, type AudioCodecId, type ExportSettings, type VideoCodecId } from './settings.ts';
import { MIX_RATE, mixProject, type Pcm } from './mix.ts';
import { framePlan, frameTime, type ClipFrames } from './plan.ts';

export interface ExportSources {
  /** URLs to try for a video clip's file, best first (e.g. the original, then a transcoded copy). */
  videoUrls(assetId: string): string[];
  /**
   * A copy of a video that is quicker to decode (Immich's playback transcode), read instead of
   * videoUrls when settings.source is 'fast' and it has enough pixels for the output.
   */
  copyUrl?(assetId: string): string;
  /** A photo clip's picture, upright. */
  image(assetId: string): Promise<ImageBitmap>;
  /** The soundtracks' files, by soundtrackFileKey (every soundtrack's file is needed, here or in `songs`). */
  music: ReadonlyMap<string, Blob>;
  /** Soundtrack files already decoded (decodeMusic), by soundtrackFileKey: a worker can't decode them. */
  songs?: ReadonlyMap<string, Pcm>;
  /** An image overlay's photo, upright, with its transparency (the export closes it). */
  overlayImage?(assetId: string): Promise<ImageBitmap>;
  /** The overlay fonts, loaded before the first frame (text without them uses a fallback font). */
  fonts?: readonly OverlayFontFile[];
  /** Request settings for the video URLs (credentials, headers). */
  requestInit?: RequestInit;
}

export type ExportStage = 'opening' | 'sound' | 'pictures' | 'finishing';

export interface ExportOptions {
  settings: ExportSettings;
  sources: ExportSources;
  /** Overall progress, 0..1, with the stage it is in. */
  onProgress?: (fraction: number, stage: ExportStage) => void;
  /** A hardware codec failed and software is used instead (slower), told as soon as it's known. */
  onFallback?: (codec: 'decoder' | 'encoder', reason: string) => void;
  signal?: AbortSignal;
  /** The custom looks (.cube tables) by id, for clips that use one. */
  luts?: ReadonlyMap<string, CubeLut>;
}

export interface ExportResult {
  file: Blob;
  /** Exported without sound although the project has some (no audio encoder in this browser). */
  silent: boolean;
  /** The hardware encoder failed and the software one was used (slower), with why. */
  softwareEncoder: string | null;
  /** Videos whose hardware decoding failed and were decoded in software, with why. */
  softwareDecoders: string[];
  /** Where the file was written while encoding: the browser's file storage, or memory. */
  storage: 'disk' | 'memory';
  /** Frees the file's storage. Call when it has been downloaded or uploaded. */
  release: () => Promise<void>;
}

/** Prefix of export files in the browser's private file storage (OPFS). */
const OPFS_PREFIX = 'immich-video-export-';

/**
 * Where the MP4 goes while it is encoded. A file in the browser's private storage (OPFS) when
 * possible: a 2-minute 4K export at the best quality is over a gigabyte, too much to hold in a
 * tab's memory (phones already fail far below that). Memory otherwise (private windows).
 */
async function openTarget(): Promise<{
  target: StreamTarget | BufferTarget;
  storage: 'disk' | 'memory';
  file: () => Promise<Blob>;
  release: () => Promise<void>;
  /** On failure: close and remove what was written. */
  abandon: () => Promise<void>;
}> {
  try {
    const root = await navigator.storage.getDirectory();
    // Files of exports that ended without cleaning up (closed tab, crash).
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (name.startsWith(OPFS_PREFIX)) await root.removeEntry(name).catch(() => {});
    }
    const name = `${OPFS_PREFIX}${Date.now()}.mp4`;
    const handle = await root.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    const remove = () => root.removeEntry(name).catch(() => {});
    log(`writing the file to the browser's storage (${name})`);
    return {
      // Big chunks: fewer writes to disk.
      target: new StreamTarget(writable as unknown as WritableStream, { chunked: true, chunkSize: 16 * 2 ** 20 }),
      storage: 'disk',
      file: async () => {
        // Mediabunny closes the stream when it finalizes; closing again is harmless.
        await writable.close().catch(() => {});
        const f = await handle.getFile();
        return new File([f], f.name, { type: 'video/mp4' });
      },
      release: remove,
      abandon: async () => {
        await writable.abort().catch(() => {});
        await remove();
      },
    };
  } catch (e) {
    log('no file storage, the file is kept in memory', e);
    const target = new BufferTarget();
    return {
      target,
      storage: 'memory',
      file: async () => {
        if (!target.buffer) throw new Error('The export produced no file.');
        return new Blob([target.buffer], { type: 'video/mp4' });
      },
      release: async () => {},
      abandon: async () => {},
    };
  }
}

interface Working {
  acceleration: Acceleration;
  /** Why the hardware setting was given up, when it was. */
  hardwareError: string | null;
}

/** Output codec names in Mediabunny's terms. */
/** What this browser can encode at `width`×`height`, in the editor's order of preference. */
export async function encodableCodecs(width: number, height: number): Promise<{ video: VideoCodecId[]; audio: AudioCodecId[] }> {
  const [video, audio] = await Promise.all([
    getEncodableVideoCodecs(['avc', 'hevc', 'av1', 'vp9'], { width, height }).catch(() => []),
    getEncodableAudioCodecs(['aac', 'opus'], { numberOfChannels: 2, sampleRate: MIX_RATE }).catch(() => []),
  ]);
  return { video: video as VideoCodecId[], audio: audio as AudioCodecId[] };
}

/** Seconds of sound handed to the encoder at a time. */
const AUDIO_CHUNK = 1;

/**
 * Hardware first (the browser's choice), then software. Hardware codecs can claim support and
 * then fail on the first frame (seen with Firefox on Linux), so each is tried before use.
 */
type Acceleration = 'no-preference' | 'prefer-software';
const accelerations = (s: ExportSettings['acceleration']): Acceleration[] => (s === 'software' ? ['prefer-software'] : ['no-preference', 'prefer-software']);

const STAGE_TEXT: Record<ExportStage, string> = {
  opening: 'reading the videos',
  sound: 'mixing the sound',
  pictures: 'rendering and encoding the video',
  finishing: 'finishing the file',
};

/**
 * Debug log of every codec decision (configs, support answers, each attempt with its error), a
 * few lines per export: browsers' codec errors ("EncodingError") don't say what failed.
 * In the console under "[immich-video export]".
 */
const log = (...args: unknown[]) => console.info('[immich-video export]', ...args);
const logError = (what: string, e: unknown) => console.warn('[immich-video export]', what, e);

/** The parts of a decoder/encoder config worth reading (the description as its byte length). */
function describeConfig(config: VideoDecoderConfig | VideoEncoderConfig): Record<string, unknown> {
  const { description, ...rest } = config as VideoDecoderConfig;
  return { ...rest, ...(description ? { description: `${description.byteLength} bytes` } : {}) };
}

/** What isConfigSupported says for each hardware setting (and the config it would use). */
async function logSupport(kind: 'decoder' | 'encoder', config: VideoDecoderConfig | VideoEncoderConfig): Promise<void> {
  for (const hardwareAcceleration of ['no-preference', 'prefer-hardware', 'prefer-software'] as const) {
    try {
      const c = { ...config, hardwareAcceleration };
      const r = kind === 'decoder' ? await VideoDecoder.isConfigSupported(c as VideoDecoderConfig) : await VideoEncoder.isConfigSupported(c as VideoEncoderConfig);
      log(`${kind} isConfigSupported(${hardwareAcceleration}):`, r.supported, r.config ? describeConfig(r.config) : '');
    } catch (e) {
      logError(`${kind} isConfigSupported(${hardwareAcceleration}) threw`, e);
    }
  }
}

/**
 * After a failed decoder attempt: decodes the first frames with a plain VideoDecoder (no 2D
 * canvas), to tell "the decoder fails" from "its frames can't be drawn".
 */
async function logRawDecode(track: InputVideoTrack, hardwareAcceleration: Acceleration): Promise<void> {
  const config = await track.getDecoderConfig();
  if (!config) return;
  const frames: VideoFrame[] = [];
  let error: unknown = null;
  const decoder = new VideoDecoder({ output: (f) => frames.push(f), error: (e) => (error = e) });
  try {
    decoder.configure({ ...config, hardwareAcceleration });
    let n = 0;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      decoder.decode(packet.toEncodedVideoChunk());
      if (++n >= 5) break;
    }
    await decoder.flush().catch((e: unknown) => (error ??= e));
    const f = frames[0];
    if (error || !f) logError(`plain VideoDecoder (${hardwareAcceleration}) fails too: the decoder itself`, error ?? 'no frames');
    else {
      log(`plain VideoDecoder (${hardwareAcceleration}) works: ${frames.length} frames, format ${f.format ?? 'opaque (GPU memory)'}, ${f.codedWidth}×${f.codedHeight}`);
      try {
        const ctx = new OffscreenCanvas(16, 16).getContext('2d')!;
        ctx.drawImage(f, 0, 0, 16, 16);
        ctx.getImageData(0, 0, 1, 1);
        log(`drawing that frame into a 2D canvas works`);
      } catch (e) {
        logError('drawing that frame into a 2D canvas fails: the frame is fine, using it is not', e);
      }
    }
  } catch (e) {
    logError(`plain VideoDecoder (${hardwareAcceleration}) threw`, e);
  } finally {
    for (const f of frames) f.close();
    if (decoder.state !== 'closed') decoder.close();
  }
}

const errorText = (e: unknown) => (e instanceof Error ? `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}` : String(e));

/**
 * Ways to turn the rendered WebGL picture into a VideoFrame, fastest first (measured at 720p in
 * Chromium: bitmap 3.7 ms, pixels 2 ms but with a copy through memory, which costs more on
 * phones; canvas and copy2d 7.5 ms). Browsers differ: Chromium on some desktop GPUs refuses a
 * frame made from a GPU-backed ImageBitmap. Reading the pixels back always works.
 */
const GRAB_METHODS = ['bitmap', 'pixels', 'canvas', 'copy2d'] as const;
type GrabMethod = (typeof GRAB_METHODS)[number];

/** Turns what the renderer drew into video samples, by the first way seen to work here. */
export class FrameGrabber {
  readonly method: GrabMethod;
  /** Why the ways before `method` were given up. */
  readonly failures: string[];
  #renderer: FrameRenderer;
  #copy: OffscreenCanvasRenderingContext2D | null = null;
  #pixels: Uint8Array | null = null;
  #rows: Uint8Array | null = null;

  /** Picks the way by drawing magenta and checking that a frame of it is magenta. */
  constructor(renderer: FrameRenderer) {
    this.#renderer = renderer;
    const failures: string[] = [];
    let chosen: GrabMethod | null = null;
    for (const method of GRAB_METHODS) {
      try {
        renderer.clear(1, 0, 1);
        const frame = this.#frame(method, 0, 1);
        try {
          if (!isMagenta(frame)) throw new Error('the frame came out with the wrong picture');
        } finally {
          frame.close();
        }
        chosen = method;
        break;
      } catch (e) {
        failures.push(`${method}: ${errorText(e)}`);
      }
    }
    // The pixel copy is right by construction, even where the check itself can't run.
    this.method = chosen ?? 'pixels';
    this.failures = failures;
    renderer.clear();
  }

  /** The picture drawn now, as a sample at `timestamp` (seconds). Draw again before the next. */
  grab(timestamp: number, duration: number): VideoSample {
    return new VideoSample(this.#frame(this.method, timestamp, duration), { timestamp, duration });
  }

  #frame(method: GrabMethod, timestamp: number, duration: number): VideoFrame {
    const canvas = this.#renderer.canvas as OffscreenCanvas;
    const { width, height } = canvas;
    const init = { timestamp: Math.round(timestamp * 1e6), duration: Math.round(duration * 1e6) };
    switch (method) {
      case 'canvas':
        return new VideoFrame(canvas, init);
      case 'copy2d': {
        if (!this.#copy || this.#copy.canvas.width !== width || this.#copy.canvas.height !== height) {
          this.#copy = new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
          if (!this.#copy) throw new Error('no 2D canvas');
        }
        this.#copy.drawImage(canvas, 0, 0);
        return new VideoFrame(this.#copy.canvas, init);
      }
      case 'pixels': {
        const gl = this.#renderer.gl;
        const size = width * height * 4;
        if (this.#pixels?.length !== size) {
          this.#pixels = new Uint8Array(size);
          this.#rows = new Uint8Array(size);
        }
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.#pixels);
        // WebGL counts rows from the bottom, video frames from the top.
        const stride = width * 4;
        for (let y = 0; y < height; y++) this.#rows!.set(this.#pixels.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride);
        return new VideoFrame(this.#rows!, { ...init, format: 'RGBA', codedWidth: width, codedHeight: height });
      }
      case 'bitmap': {
        const bitmap = canvas.transferToImageBitmap();
        try {
          return new VideoFrame(bitmap, init);
        } finally {
          bitmap.close();
        }
      }
    }
  }
}

/** The frame, shrunk to one pixel, is magenta (the probe's colour). */
function isMagenta(frame: VideoFrame): boolean {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D canvas to check the frame');
  ctx.drawImage(frame, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return r! > 200 && g! < 60 && b! > 200;
}

/** Encodes a few black frames at the export's size, to find an encoder setting that really works. */
async function workingEncoder(codec: VideoCodecId, bitrate: number, tries: Acceleration[], renderer: FrameRenderer, grabber: FrameGrabber, fps: number): Promise<Working> {
  const { width, height } = renderer.canvas;
  const failures: string[] = [];
  let logged = false;
  for (const hardwareAcceleration of tries) {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    try {
      log(`encoder test: ${codec} ${width}×${height} @ ${fps} fps, ${bitrate} bit/s, ${hardwareAcceleration}`);
      const source = new VideoSampleSource({
        codec,
        bitrate,
        keyFrameInterval: 2,
        sizeChangeBehavior: 'deny',
        hardwareAcceleration,
        onEncoderConfig: (config) => {
          log(`encoder config (${hardwareAcceleration}):`, describeConfig(config));
          if (!logged) {
            logged = true;
            void logSupport('encoder', config);
          }
        },
      });
      output.addVideoTrack(source, { frameRate: fps });
      await output.start();
      for (let k = 0; k < 3; k++) {
        renderer.clear();
        const sample = grabber.grab(k / fps, 1 / fps);
        try {
          await source.add(sample);
        } finally {
          sample.close();
        }
      }
      await output.finalize();
      log(`encoder test (${hardwareAcceleration}) works`);
      return { acceleration: hardwareAcceleration, hardwareError: failures[0] ?? null };
    } catch (e) {
      logError(`encoder test (${hardwareAcceleration}) failed:`, e);
      failures.push(`${hardwareAcceleration}: ${errorText(e)}`);
      await output.cancel().catch(() => {});
    }
  }
  throw new Error(`this browser’s ${codec === 'avc' ? 'H.264' : 'HEVC'} encoder fails at ${width}×${height} (${failures.join('; ')})`);
}

/** Decodes a video's first frame, to find a decoder setting that really works for it. */
async function workingDecoder(track: InputVideoTrack, tries: Acceleration[]): Promise<Working> {
  const failures: string[] = [];
  const config = await track.getDecoderConfig().catch(() => null);
  log(`decoder: ${track.codec} ${track.displayWidth}×${track.displayHeight} (coded ${track.codedWidth}×${track.codedHeight}), rotation ${track.rotation}°, config:`, config ? describeConfig(config) : 'none');
  if (config) await logSupport('decoder', config);
  for (const hardwareAcceleration of tries) {
    try {
      const sink = new CanvasSink(track, { width: 16, height: 16, fit: 'fill', decoderOptions: { hardwareAcceleration } });
      const first = await track.getFirstTimestamp();
      for await (const frame of sink.canvasesAtTimestamps([first])) if (!frame) throw new Error('no frame');
      log(`decoder test (${hardwareAcceleration}) works`);
      return { acceleration: hardwareAcceleration, hardwareError: failures[0] ?? null };
    } catch (e) {
      logError(`decoder test (${hardwareAcceleration}) failed:`, e);
      await logRawDecode(track, hardwareAcceleration);
      failures.push(`${hardwareAcceleration}: ${errorText(e)}`);
    }
  }
  throw new Error(`this browser can’t decode ${track.codec ?? 'this video'} (${failures.join('; ')})`);
}

interface OpenVideo {
  input: Input;
  video: InputVideoTrack;
  audio: InputAudioTrack | null;
  /** The decoder setting that works for this file. */
  decoder: Working;
}

function aborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The export was cancelled.', 'AbortError');
}

/** Opens the first URL whose video this browser can decode (HEVC originals often aren't). */
async function openVideo(urls: string[], tries: Acceleration[], requestInit?: RequestInit): Promise<OpenVideo> {
  let lastError: unknown = new Error('no file to read');
  for (const url of urls) {
    const input = new Input({ source: new UrlSource(url, { requestInit }), formats: ALL_FORMATS });
    try {
      log(`opening ${url}`);
      const video = await input.getPrimaryVideoTrack();
      if (video && (await video.canDecode())) {
        const decoder = await workingDecoder(video, tries);
        const audio = await input.getPrimaryAudioTrack();
        return { input, video, audio: audio && (await audio.canDecode()) ? audio : null, decoder };
      }
      lastError = new Error(video ? `this browser can't decode ${video.codec ?? 'the video'}` : 'no video track');
    } catch (e) {
      lastError = e;
    }
    input.dispose();
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** Decodes `track` from `from` to `to` (microseconds in the source) into planar float channels. */
async function decodeRange(track: InputAudioTrack, from: number, to: number, signal?: AbortSignal): Promise<Pcm> {
  const rate = track.sampleRate;
  const channelCount = Math.min(2, track.numberOfChannels);
  const length = Math.max(0, Math.round(((to - from) * rate) / SECOND));
  const channels = Array.from({ length: channelCount }, () => new Float32Array(length));
  const sink = new AudioSampleSink(track);
  for await (const sample of sink.samples(from / SECOND, to / SECOND)) {
    try {
      aborted(signal);
      const at = Math.round((sample.timestamp - from / SECOND) * rate);
      const frames = sample.numberOfFrames;
      const buf = new Float32Array(frames);
      for (let ch = 0; ch < channelCount; ch++) {
        sample.copyTo(buf, { planeIndex: Math.min(ch, sample.numberOfChannels - 1), format: 'f32-planar' });
        // The first and last samples straddle the range: copy only the part inside it.
        const skip = Math.max(0, -at);
        const count = Math.min(frames - skip, length - Math.max(0, at));
        if (count > 0) channels[ch]!.set(buf.subarray(skip, skip + count), Math.max(0, at));
      }
    } finally {
      sample.close();
    }
  }
  return { channels, sampleRate: rate };
}

/** Decodes a whole audio file (a soundtrack's) with the browser's own decoder, at MIX_RATE. */
/** A music file's sound. Needs WebAudio: on the page, not in a worker. */
export async function decodeMusic(file: Blob): Promise<Pcm> {
  const ctx = new OfflineAudioContext(2, 1, MIX_RATE);
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  return { channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), sampleRate: buffer.sampleRate };
}

/** Decoded frames at most this big on their long edge: the export size, so 4K sources decode to less work. */
function sinkSize(track: InputVideoTrack, maxEdge: number): { width: number; height: number } {
  const w = track.displayWidth;
  const h = track.displayHeight;
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return { width: Math.max(2, Math.round(w * scale)), height: Math.max(2, Math.round(h * scale)) };
}

export async function exportProject(edited: Project, { settings, sources, onProgress, onFallback, signal, luts }: ExportOptions): Promise<ExportResult> {
  // The project as exported: its canvas at the chosen size and frame rate.
  const project: Project = { ...edited, canvas: outputCanvas(edited.canvas, settings) };
  const { width, height } = project.canvas;
  const fps = project.canvas.fps.num / project.canvas.fps.den;
  const frames = framePlan(project);
  const tries = accelerations(settings.acceleration);
  log('start', { userAgent: navigator.userAgent, settings, output: project.canvas, frames: frames.frameCount });
  if (!frames.frameCount) throw new Error('The project is empty.');
  const missingSong = project.soundtracks.find((st) => !sources.music.has(soundtrackFileKey(st)) && !sources.songs?.has(soundtrackFileKey(st)));
  if (missingSong) throw new Error(`The music file “${missingSong.name}” isn’t on this device.`);
  let stage: ExportStage = 'opening';
  const progress = (f: number, s: ExportStage) => {
    stage = s;
    onProgress?.(Math.max(0, Math.min(1, f)), s);
  };

  // Weights of the stages in the progress bar.
  const OPEN = 0.03;
  const SOUND = 0.12;
  const PICTURES = 0.8;

  // 1. Open every video file once (a split clip uses the same file twice).
  progress(0, 'opening');
  const videoAssets = [...new Set(project.clips.filter((c) => c.kind === 'video').map((c) => c.assetId))];
  const opened = new Map<string, OpenVideo>();
  const images = new Map<string, ImageBitmap>();
  const overlayImages = new Map<string, ImageBitmap>();
  let output: Output | null = null;
  let sinkToAbandon: { abandon: () => Promise<void> } | null = null;
  try {
    /** Immich's quicker copy of a video when it has enough pixels for every clip using it; else null. */
    async function openCopy(url: string, crops: Crop[]): Promise<OpenVideo | null> {
      try {
        const copy = await openVideo([url], tries, sources.requestInit);
        const size = { width: copy.video.displayWidth, height: copy.video.displayHeight };
        if (copyIsEnough(crops, { width, height }, size)) {
          log(`using the copy (${size.width} × ${size.height})`);
          return copy;
        }
        log(`the copy (${size.width} × ${size.height}) is too small for ${width} × ${height}: the original`);
        copy.input.dispose();
      } catch (e) {
        log('the copy can’t be read, the original then', e);
      }
      return null;
    }
    for (const [i, assetId] of videoAssets.entries()) {
      aborted(signal);
      try {
        const crops = project.clips.filter((c) => c.kind === 'video' && c.assetId === assetId).map((c) => c.transform.crop);
        const video = (settings.source === 'fast' && sources.copyUrl ? await openCopy(sources.copyUrl(assetId), crops) : null) ?? (await openVideo(sources.videoUrls(assetId), tries, sources.requestInit));
        opened.set(assetId, video);
        if (video.decoder.hardwareError) onFallback?.('decoder', video.decoder.hardwareError);
      } catch (e) {
        throw new Error(`Can’t read a video of the project: ${e instanceof Error ? e.message : String(e)}`);
      }
      progress((OPEN * (i + 1)) / Math.max(1, videoAssets.length), 'opening');
    }
    for (const clip of project.clips) {
      if (clip.kind === 'image' && !images.has(clip.assetId)) images.set(clip.assetId, await sources.image(clip.assetId));
    }
    // The overlays: fonts, and the photos of image overlays (one missing is left out, not fatal).
    if (project.overlays.length && sources.fonts) await loadOverlayFonts(sources.fonts).catch((e) => log('overlay fonts failed', e));
    for (const o of project.overlays) {
      if (o.kind !== 'image' || overlayImages.has(o.assetId) || !sources.overlayImage) continue;
      try {
        overlayImages.set(o.assetId, await sources.overlayImage(o.assetId));
      } catch (e) {
        log(`overlay photo ${o.assetId} left out`, e);
      }
    }
    const overlays = new OverlayRasterizer();
    overlays.images = overlayImages;

    // 2. The sound, whole (a few MB per minute). Without an audio encoder the video is silent.
    const hasSound = project.clips.some((c) => c.kind === 'video' && !c.audio.muted && opened.get(c.assetId)?.audio) || project.soundtracks.length > 0;
    let mix: [Float32Array, Float32Array] | null = null;
    if (hasSound && settings.audio) {
      const pcm = new Map<string, Pcm>();
      const soundClips = project.clips.filter((c) => c.kind === 'video' && !c.audio.muted && c.audio.volume > 0);
      for (const [i, clip] of soundClips.entries()) {
        const track = opened.get(clip.assetId)?.audio;
        if (track) pcm.set(clip.id, await decodeRange(track, clip.in, clip.out, signal));
        progress(OPEN + (SOUND * (i + 1)) / (soundClips.length + 1), 'sound');
      }
      aborted(signal);
      // Each music file once (split soundtracks share theirs).
      const songs = new Map<string, Pcm>();
      for (const st of project.soundtracks) {
        const key = soundtrackFileKey(st);
        const ready = sources.songs?.get(key);
        const file = sources.music.get(key);
        if (ready) songs.set(key, ready);
        else if (file && !songs.has(key)) songs.set(key, await decodeMusic(file));
        aborted(signal);
      }
      mix = mixProject(project, (id) => pcm.get(id) ?? null, (key) => songs.get(key) ?? null);
    }
    progress(OPEN + SOUND, 'sound');

    // 3. The output file, with an encoder setting that was seen to work.
    progress(OPEN + SOUND, 'pictures');
    const codec = settings.video;
    const bitrate = videoBitrate(codec, width, height, fps, settings.quality);
    const renderer = new FrameRenderer(new OffscreenCanvas(width, height));
    if (luts) renderer.luts = luts;
    const grabber = new FrameGrabber(renderer);
    log(`frames by "${grabber.method}"`, grabber.failures.length ? grabber.failures : '');
    const encoder = await workingEncoder(codec, bitrate, tries, renderer, grabber, fps);
    if (encoder.hardwareError) onFallback?.('encoder', encoder.hardwareError);
    const hardwareAcceleration = encoder.acceleration;
    const sink = await openTarget();
    sinkToAbandon = sink;
    // On disk the index goes at the end (fastStart in memory would hold the whole file again).
    output = new Output({ format: new Mp4OutputFormat({ fastStart: sink.storage === 'disk' ? false : 'in-memory' }), target: sink.target });
    const videoOut = new VideoSampleSource({ codec, bitrate, keyFrameInterval: 2, sizeChangeBehavior: 'deny', hardwareAcceleration });
    output.addVideoTrack(videoOut, { frameRate: fps });
    const audioOut = mix && settings.audio ? new AudioSampleSource({ codec: settings.audio, bitrate: audioBitrate(settings.audio, settings.quality) }) : null;
    if (audioOut) output.addAudioTrack(audioOut);
    await output.start();

    // Sound goes in a second at a time, kept just ahead of the pictures (the MP4 interleaves them).
    let soundSent = 0;
    const sendSoundUntil = async (seconds: number) => {
      if (!audioOut || !mix) return;
      const end = Math.min(mix[0].length, Math.ceil(seconds * MIX_RATE));
      while (soundSent < end) {
        const n = Math.min(Math.round(AUDIO_CHUNK * MIX_RATE), mix[0].length - soundSent);
        const data = new Float32Array(n * 2);
        data.set(mix[0].subarray(soundSent, soundSent + n), 0);
        data.set(mix[1].subarray(soundSent, soundSent + n), n);
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: MIX_RATE, timestamp: soundSent / MIX_RATE });
        try {
          await audioOut.add(sample);
        } finally {
          sample.close();
        }
        soundSent += n;
      }
    };

    // 4. The pictures: each clip's frames, drawn with its look, in order.
    const aspect = width / height;
    const frameSeconds = 1 / fps;
    let done = 0;
    const emit = async (k: number) => {
      const timestamp = frameTime(frames, k) / SECOND;
      const sample = grabber.grab(timestamp, frameSeconds);
      try {
        await videoOut.add(sample);
      } finally {
        sample.close();
      }
      await sendSoundUntil(timestamp + 2 * AUDIO_CHUNK);
      done++;
      progress(OPEN + SOUND + (PICTURES * done) / frames.frameCount, 'pictures');
    };

    // Each clip's frames come from its own source, opened when its first frame is due and
    // closed after its last; in a transition two are open at once and drawn over each other.
    interface Reader {
      clip: Clip;
      run: ClipFrames;
      /** The next frame's picture; null when the source has none there (before its first frame). */
      next: () => Promise<Picture | null>;
      close: () => Promise<void>;
      read: number;
      drewAny: boolean;
    }
    type Picture = { source: HTMLCanvasElement | OffscreenCanvas | ImageBitmap; width: number; height: number };
    const runs = new Map(frames.clips.map((r) => [r.clipIndex, r]));
    const readers = new Map<number, Reader>();
    const openReader = (clipIndex: number): Reader => {
      const clip: Clip = project.clips[clipIndex]!;
      const run = runs.get(clipIndex)!;
      if (clip.kind === 'image') {
        const img = images.get(clip.assetId)!;
        const picture = { source: img, width: img.width, height: img.height };
        return { clip, run, next: async () => picture, close: async () => {}, read: 0, drewAny: false };
      }
      const { video: track, decoder } = opened.get(clip.assetId)!;
      const sink = new CanvasSink(track, {
        ...sinkSize(track, Math.max(width, height)),
        fit: 'fill',
        poolSize: 2,
        decoderOptions: { hardwareAcceleration: decoder.acceleration },
      });
      // A hair past each frame's time, so rounding to whole microseconds never picks the frame before.
      const it = sink.canvasesAtTimestamps(run.sourceTimes.map((t) => (t + 2) / SECOND))[Symbol.asyncIterator]();
      return {
        clip,
        run,
        next: async () => {
          const r = await it.next();
          const c = r.done ? null : r.value?.canvas;
          return c ? { source: c, width: c.width, height: c.height } : null;
        },
        close: async () => {
          await it.return?.(undefined);
        },
        read: 0,
        drewAny: false,
      };
    };

    try {
      for (let k = 0; k < frames.frameCount; k++) {
        aborted(signal);
        const layers = frames.frames[k]!;
        const time = frameTime(frames, k) / SECOND;
        let drew = false;
        for (const layer of layers) {
          let reader = readers.get(layer.clipIndex);
          if (!reader) readers.set(layer.clipIndex, (reader = openReader(layer.clipIndex)));
          const look = { slot: (layer.clipIndex % 2) as 0 | 1, alpha: layer.alpha, dip: layer.dip, dipColor: layer.dipColor };
          const frame = await reader.next();
          reader.read++;
          if (frame) {
            renderer.draw(frame.source, frame.width, frame.height, reader.clip, aspect, time, look);
            reader.drewAny = true;
            drew = true;
          } else if (reader.drewAny && renderer.redraw(reader.clip, aspect, time, look)) {
            // Before the source's first frame there is none: repeat the last picture.
            drew = true;
          } else if (!drew) renderer.clear();
          if (reader.read >= reader.run.sourceTimes.length) {
            await reader.close();
            readers.delete(layer.clipIndex);
          }
        }
        if (!layers.length) renderer.clear();
        renderer.drawOverlays(overlays.draws(project, frameTime(frames, k), width, height));
        await emit(k);
      }
    } finally {
      for (const r of readers.values()) await r.close().catch(() => {});
    }
    await sendSoundUntil(Infinity);

    progress(OPEN + SOUND + PICTURES, 'finishing');
    await output.finalize();
    const file = await sink.file();
    sinkToAbandon = null;
    log(`done: ${file.size} bytes (${sink.storage})`);
    progress(1, 'finishing');
    return {
      file,
      storage: sink.storage,
      release: sink.release,
      silent: hasSound && !settings.audio,
      softwareEncoder: encoder.hardwareError,
      softwareDecoders: [...opened.values()].flatMap((v) => (v.decoder.hardwareError ? [v.decoder.hardwareError] : [])),
    };
  } catch (e) {
    if (output && output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    await sinkToAbandon?.abandon();
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    // Say which step failed: browsers' codec errors alone ("EncodingError") don't.
    console.error('immich-video: export failed', e);
    throw new Error(`Failed while ${STAGE_TEXT[stage]}: ${errorText(e)}`);
  } finally {
    for (const v of opened.values()) v.input.dispose();
    for (const img of images.values()) img.close();
    for (const img of overlayImages.values()) img.close();
  }
}
