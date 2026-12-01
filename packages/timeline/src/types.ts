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

import type { ColorAdjust } from './color.ts';
export type { ColorAdjust } from './color.ts';

export interface AudioAdjust {
  /** Gain, 0..2 (0 % .. 200 %). */
  volume: number;
  muted: boolean;
  fadeIn: Micros;
  fadeOut: Micros;
}

export type ClipKind = 'video' | 'image';

/**
 * How one clip passes into the next: `dissolve` blends the two, `black` and `white` fade the
 * first out to that colour and the second in from it. The clips overlap by the transition's
 * length (the project gets that much shorter), with the cut in the middle.
 */
export type TransitionKind = 'dissolve' | 'black' | 'white';

export interface Transition {
  kind: TransitionKind;
  duration: Micros;
}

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
  /**
   * Playback speed, MIN_SPEED..MAX_SPEED (1: normal, 2: twice as fast, 0.5: slow motion). The
   * clip takes (out - in) / speed on the timeline. Always 1 for a photo.
   */
  speed: number;
  transform: Transform;
  color: ColorAdjust;
  audio: AudioAdjust;
  /** Into the next clip; null: a plain cut. Ignored on the last clip. */
  transition: Transition | null;
}

export interface Canvas {
  /** Output size in pixels, always even (H.264/HEVC encoders need that). */
  width: number;
  height: number;
  fps: Fps;
}

export const PROJECT_VERSION = 1;

/**
 * A piece of music (or any sound) on its own lane under the clips, from an audio file on the
 * user's device (Immich doesn't store audio files). The project keeps only what identifies the
 * file; the file itself stays on the device and is asked for again elsewhere. Soundtracks don't
 * move with the clips: each has its own place on the timeline, and may overlap others. It stops at
 * its end or the project's, whichever comes first (the fade-out ends there).
 */
export interface Soundtrack {
  /** Unique within the project (a split makes a second soundtrack of the same file). */
  id: string;
  /** The file's name and size in bytes: to recognise it when it is picked again. */
  name: string;
  size: number;
  /** Length of the whole file. */
  duration: Micros;
  /** Where it starts on the timeline. */
  start: Micros;
  /** The part of the file that plays: [in, out). */
  in: Micros;
  out: Micros;
  /** Gain, 0..2 (0 % .. 200 %). */
  volume: number;
  fadeIn: Micros;
  fadeOut: Micros;
}

/** How an overlay comes in or goes out. `pop` grows from small, `slide` rises from below. */
export type OverlayAnimKind = 'none' | 'fade' | 'pop' | 'slide';

export interface OverlayAnim {
  kind: OverlayAnimKind;
  duration: Micros;
}

/** The bundled fonts (self-hosted, OFL), by role; the renderer maps them to font families. */
export type OverlayFont = 'sans' | 'condensed' | 'serif' | 'hand' | 'heavy';

/** Plain text, an outline around the letters, a soft shadow, or a box behind each line. */
export type TextStyle = 'plain' | 'outline' | 'shadow' | 'box';

export type TextAlign = 'left' | 'center' | 'right';

interface OverlayBase {
  /** Unique within the project (a split makes a second overlay). */
  id: string;
  /** Timeline time it shows from and until: [start, end). It doesn't move with the clips. */
  start: Micros;
  end: Micros;
  /** Its centre, 0..1 of the canvas's width and height. */
  x: number;
  y: number;
  /** Fraction of the canvas's short edge: the font size of a text, the width of an image. */
  size: number;
  /** Degrees, clockwise, -180..180. */
  rotate: number;
  /** 0..1. */
  opacity: number;
  in: OverlayAnim;
  out: OverlayAnim;
}

export interface TextOverlay extends OverlayBase {
  kind: 'text';
  /** Lines are split at newlines only. */
  text: string;
  font: OverlayFont;
  /** `#rrggbb`. */
  color: string;
  style: TextStyle;
  /** The box's colour for `box`, the outline's for `outline` (`#rrggbb`). */
  accent: string;
  align: TextAlign;
}

export interface ImageOverlay extends OverlayBase {
  kind: 'image';
  /** An Immich photo; drawn from its original (thumbnails lose transparency). */
  assetId: string;
  /** Its size in pixels (upright), for its shape before it loads. */
  width: number;
  height: number;
}

/** Text or a picture over the video, drawn after the clips (not colour-graded). */
export type Overlay = TextOverlay | ImageOverlay;

export interface Project {
  version: typeof PROJECT_VERSION;
  /** The asset the project was started from and is stored on. */
  anchorAssetId: string;
  canvas: Canvas;
  clips: Clip[];
  /** Music and other sounds on their own lanes; empty: only the clips' own sound. */
  soundtracks: Soundtrack[];
  /** Text and pictures over the video; drawn in this order (the last on top). */
  overlays: Overlay[];
}
