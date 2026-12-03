import { neutralColor } from './color.ts';
import { DEFAULT_FPS } from './frames.ts';
import { SECOND, type AudioAdjust, type Canvas, type Clip, type ClipKind, type Micros, type Project, type Transform, PROJECT_VERSION } from './types.ts';

/** How long a photo shows when added. */
export const DEFAULT_IMAGE_DURATION: Micros = 3 * SECOND;
/** Shortest clip a trim or split may leave. */
export const MIN_CLIP: Micros = 100_000;
/** Longest a photo may show. */
export const MAX_IMAGE_DURATION: Micros = 60 * SECOND;
/** Slowest and fastest clip speed (browsers play 0.25×..4× with sound). */
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
/** The speeds the editor offers. */
export const SPEEDS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

/** Transition lengths: what a new one gets, and the range offered. */
export const DEFAULT_TRANSITION: Micros = SECOND;
export const MIN_TRANSITION: Micros = 100_000;
export const MAX_TRANSITION: Micros = 3 * SECOND;

/** The fade-out a newly added soundtrack gets, and the fade a double-tap on a fade knob adds. */
export const DEFAULT_SOUNDTRACK_FADE: Micros = 2 * SECOND;
export const DEFAULT_FADE: Micros = SECOND;

export { NEUTRAL_COLOR } from './color.ts';

export const IDENTITY_TRANSFORM: Readonly<Transform> = Object.freeze({
  crop: Object.freeze({ x: 0, y: 0, w: 1, h: 1 }),
  rotate: 0,
  straighten: 0,
  flipH: false,
});

export const DEFAULT_AUDIO: Readonly<AudioAdjust> = Object.freeze({ volume: 1, muted: false, fadeIn: 0, fadeOut: 0 });

/** What a clip is made from: an Immich asset as the editor read it. */
export interface ClipAsset {
  assetId: string;
  kind: ClipKind;
  /** Video length; ignored for photos. */
  duration?: Micros | null;
  width?: number | null;
  height?: number | null;
}

export function newClip(id: string, asset: ClipAsset): Clip {
  const isVideo = asset.kind === 'video';
  const duration = isVideo ? Math.max(MIN_CLIP, Math.round(asset.duration ?? 0)) : null;
  return {
    id,
    assetId: asset.assetId,
    kind: asset.kind,
    source: { duration, width: asset.width || 1920, height: asset.height || 1080 },
    in: 0,
    out: duration ?? DEFAULT_IMAGE_DURATION,
    speed: 1,
    transform: { ...IDENTITY_TRANSFORM, crop: { ...IDENTITY_TRANSFORM.crop } },
    color: neutralColor(),
    audio: { ...DEFAULT_AUDIO },
    transition: null,
  };
}

/** Even width and height (encoders need them), the long edge at most `maxEdge`. */
export function canvasSize(width: number, height: number, maxEdge = 3840): { width: number; height: number } {
  let w = width > 0 ? width : 1920;
  let h = height > 0 ? height : 1080;
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  w = Math.max(2, Math.round((w * scale) / 2) * 2);
  h = Math.max(2, Math.round((h * scale) / 2) * 2);
  return { width: w, height: h };
}

/** A new project on `anchor`, with the anchor as its only clip; the canvas takes the anchor's size. */
export function createProject(anchor: ClipAsset, newId: () => string): Project {
  const clip = newClip(newId(), anchor);
  const canvas: Canvas = { ...canvasSize(clip.source.width, clip.source.height), fps: { ...DEFAULT_FPS } };
  return { version: PROJECT_VERSION, anchorAssetId: anchor.assetId, canvas, clips: [clip], soundtracks: [], overlays: [] };
}
