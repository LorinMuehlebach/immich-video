// The project: one main track of clips that close up behind each other ("magnetic"), drawn
// from Immich videos and photos.
//
// All times are integer microseconds (Micros). Seconds as floats drift after a few splits;
// frames depend on each source's frame rate. Microseconds are exact enough and snap to any
// frame rate when needed (frames.ts).

export type Micros = number;

export const SECOND: Micros = 1_000_000;

export interface Fps {
  num: number;
  den: number;
}

export type Rotation = 0 | 90 | 180 | 270;

/** Part of the source frame (after rotation), in 0..1 of its width and height. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Transform {
  crop: Crop;
  /** Quarter turns, clockwise. */
  rotate: Rotation;
  /** Fine rotation in degrees, -45..45, applied after the quarter turns. */
  straighten: number;
  flipH: boolean;
}

/** Colour and tone. Exposure is in EV (-5..5); the others are -100..100 with 0 for no change. */
export interface ColorAdjust {
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  saturation: number;
  temperature: number;
  tint: number;
}

export interface AudioAdjust {
  /** Gain, 0..2 (0 % .. 200 %). */
  volume: number;
  muted: boolean;
  fadeIn: Micros;
  fadeOut: Micros;
}

export type ClipKind = 'video' | 'image';

export interface ClipSource {
  /** Length of the source video; null for a photo (any length). */
  duration: Micros | null;
  width: number;
  height: number;
}

export interface Clip {
  /** Unique within the project (a split makes a second clip of the same asset). */
  id: string;
  assetId: string;
  kind: ClipKind;
  source: ClipSource;
  /** The part of the source that plays: [in, out). For a photo, 0 and its display length. */
  in: Micros;
  out: Micros;
  transform: Transform;
  color: ColorAdjust;
  audio: AudioAdjust;
}

export interface Canvas {
  /** Output size in pixels, always even (H.264/HEVC encoders need that). */
  width: number;
  height: number;
  fps: Fps;
}

export const PROJECT_VERSION = 1;

export interface Project {
  version: typeof PROJECT_VERSION;
  /** The asset the project was started from and is stored on. */
  anchorAssetId: string;
  canvas: Canvas;
  clips: Clip[];
}
