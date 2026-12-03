// Export settings: codec, quality, size, frame rate, sound, hardware use. Pure (no browser APIs),
// so the choices, bitrates and size estimates are tested; export.ts turns them into encoders.
import { type Canvas, type Crop, type Fps } from '@immich-video/timeline';

export type VideoCodecId = 'avc' | 'hevc' | 'av1' | 'vp9';
export type AudioCodecId = 'aac' | 'opus';
export type QualityId = 'low' | 'medium' | 'high' | 'very-high';

export interface ExportSettings {
  video: VideoCodecId;
  /** Null: no sound track. */
  audio: AudioCodecId | null;
  quality: QualityId;
  /** The output's short edge in pixels (never more than the project's); null: the project's size. */
  shortEdge: number | null;
  /** Frames per second; null: the project's frame rate. */
  fps: number | null;
  /** 'software' skips hardware decoders and encoders (slower, avoids driver bugs). */
  acceleration: 'auto' | 'software';
  /**
   * 'fast' decodes Immich's playback copy of a video (usually a smaller transcode) when it has
   * enough pixels for the output (copyIsEnough), else the original; 'original' always the original.
   */
  source: 'fast' | 'original';
}

export interface CodecInfo {
  label: string;
  note: string;
}

export const VIDEO_CODECS: Record<VideoCodecId, CodecInfo & { efficiency: number }> = {
  avc: { label: 'H.264', note: 'plays everywhere', efficiency: 1 },
  hevc: { label: 'HEVC', note: 'smaller; Apple devices and most phones', efficiency: 0.6 },
  av1: { label: 'AV1', note: 'smallest; newer devices, slow to encode', efficiency: 0.45 },
  vp9: { label: 'VP9', note: 'small; browsers and Android, not QuickTime', efficiency: 0.65 },
};

export const AUDIO_CODECS: Record<AudioCodecId, CodecInfo & { bitrate: Record<QualityId, number> }> = {
  aac: { label: 'AAC', note: 'plays everywhere', bitrate: { low: 96_000, medium: 128_000, high: 192_000, 'very-high': 256_000 } },
  opus: { label: 'Opus', note: 'better at low bitrates', bitrate: { low: 64_000, medium: 96_000, high: 128_000, 'very-high': 192_000 } },
};

/** Relative bitrate per quality: the curve Mediabunny uses for its quality levels. */
export const QUALITIES: Record<QualityId, { label: string; factor: number }> = {
  low: { label: 'Small file', factor: 0.57 },
  medium: { label: 'Medium', factor: 1.07 },
  high: { label: 'High', factor: 2.04 },
  'very-high': { label: 'Best', factor: 3.86 },
};

export const SHORT_EDGES = [480, 720, 1080, 1440, 2160] as const;
export const FRAME_RATES = [24, 25, 30, 50, 60] as const;

export const DEFAULT_SETTINGS: ExportSettings = { video: 'avc', audio: 'aac', quality: 'high', shortEdge: null, fps: null, acceleration: 'auto', source: 'fast' };

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** The canvas the export renders: the project's, made smaller (never larger) and at another rate if chosen. */
export function outputCanvas(canvas: Canvas, settings: Pick<ExportSettings, 'shortEdge' | 'fps'>): Canvas {
  const short = Math.min(canvas.width, canvas.height);
  const scale = settings.shortEdge && settings.shortEdge < short ? settings.shortEdge / short : 1;
  const fps: Fps = settings.fps ? { num: settings.fps, den: 1 } : { ...canvas.fps };
  return { width: even(canvas.width * scale), height: even(canvas.height * scale), fps };
}

/**
 * Video bits per second: 3 Mbit/s for 1080p30 H.264 at factor 1, growing a little slower than
 * the pixel count and the frame rate (more pixels and frames compress better).
 */
export function videoBitrate(codec: VideoCodecId, width: number, height: number, fps: number, quality: QualityId): number {
  const pixels = Math.pow((width * height) / (1920 * 1080), 0.95);
  const rate = Math.pow(fps / 30, 0.75);
  return Math.ceil((3_000_000 * pixels * rate * VIDEO_CODECS[codec].efficiency * QUALITIES[quality].factor) / 1000) * 1000;
}

export const audioBitrate = (codec: AudioCodecId, quality: QualityId): number => AUDIO_CODECS[codec].bitrate[quality];

/** Roughly how big the file gets (the encoder may land a little above or below). */
export function estimateBytes(seconds: number, videoBps: number, audioBps: number): number {
  return Math.round(((videoBps + audioBps) * seconds) / 8);
}

/** "48 MB", "1.2 GB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} kB`;
}

/**
 * Settings that work in this browser: what was saved (or the defaults) with each choice
 * replaced where it isn't available. Null when no video codec can be encoded at all.
 */
export function usableSettings(saved: unknown, encodable: { video: VideoCodecId[]; audio: AudioCodecId[] }): ExportSettings | null {
  if (!encodable.video.length) return null;
  const s = { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? (saved as Partial<ExportSettings>) : {}) };
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
  const video = pick(s.video, encodable.video, encodable.video.includes('avc') ? 'avc' : encodable.video[0]!);
  // Sound: the saved choice, else AAC, else Opus; "no sound" stays when it was chosen.
  const audio = s.audio === null ? null : pick(s.audio, encodable.audio, encodable.audio.includes('aac') ? 'aac' : (encodable.audio[0] ?? null));
  return {
    video,
    audio,
    quality: pick(s.quality, Object.keys(QUALITIES) as QualityId[], 'high'),
    shortEdge: s.shortEdge === null ? null : pick(s.shortEdge, SHORT_EDGES, null),
    fps: s.fps === null ? null : pick(s.fps, FRAME_RATES, null),
    acceleration: s.acceleration === 'software' ? 'software' : 'auto',
    source: s.source === 'original' ? 'original' : 'fast',
  };
}

/** How far below the needed pixels a copy may be and still count as enough (rounding, odd sizes). */
const COPY_SLACK = 0.92;

/**
 * Whether a copy of a video, `copy` pixels in size, has enough detail for every clip that uses it
 * (their crops) on an `output`-sized canvas: each crop's part of the copy has at least about as
 * many pixels as the canvas. Counted by area, so the rotation doesn't matter; a crop of another
 * shape than the canvas fits with bars and needs fewer, so this errs on the side of the original.
 */
export function copyIsEnough(crops: readonly Crop[], output: { width: number; height: number }, copy: { width: number; height: number }): boolean {
  if (!crops.length || copy.width <= 0 || copy.height <= 0) return false;
  const need = output.width * output.height * COPY_SLACK;
  return crops.every((c) => copy.width * copy.height * c.w * c.h >= need);
}
