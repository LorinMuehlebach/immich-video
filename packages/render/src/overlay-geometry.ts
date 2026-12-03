// Where an overlay goes on the canvas. Pure, so it is tested without a GPU; the editor uses the
// same box for the selection handles.
import type { Overlay, OverlayState } from '@immich-video/timeline';

/** An overlay's rectangle on the canvas, in canvas pixels: centre, size, and rotation about the centre. */
export interface OverlayBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotate: number;
}

/**
 * The box of an overlay whose picture is `width` × `height` canvas pixels at its own size (the
 * rasteriser's `width`/`height`), on a `canvasW` × `canvasH` canvas, at animation `state`.
 */
export function overlayBox(o: Pick<Overlay, 'x' | 'y' | 'rotate'>, state: Pick<OverlayState, 'dy' | 'scale'>, width: number, height: number, canvasW: number, canvasH: number): OverlayBox {
  return { cx: o.x * canvasW, cy: (o.y + state.dy) * canvasH, w: width * state.scale, h: height * state.scale, rotate: o.rotate };
}

/** The box's corners in canvas pixels: top-left, top-right, bottom-left, bottom-right (y down). */
export function boxCorners(b: OverlayBox): [number, number][] {
  const a = (b.rotate * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const hw = b.w / 2, hh = b.h / 2;
  return ([[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]] as const).map(([x, y]) => [b.cx + x * cos - y * sin, b.cy + x * sin + y * cos]);
}

/**
 * The quad to draw, as a triangle strip of (clip-space x, y, texture u, v) per corner: what
 * FrameRenderer.drawOverlays takes.
 */
export function overlayQuad(b: OverlayBox, canvasW: number, canvasH: number): Float32Array {
  const uv = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
  const out = new Float32Array(16);
  boxCorners(b).forEach(([x, y], i) => out.set([(x / canvasW) * 2 - 1, 1 - (y / canvasH) * 2, uv[i]![0], uv[i]![1]], i * 4));
  return out;
}

/** Whether canvas point (px, py) is inside the box, with `slop` pixels to spare (for fingers). */
export function boxContains(b: OverlayBox, px: number, py: number, slop = 0): boolean {
  const a = (-b.rotate * Math.PI) / 180;
  const dx = px - b.cx, dy = py - b.cy;
  const x = dx * Math.cos(a) - dy * Math.sin(a);
  const y = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(x) <= b.w / 2 + slop && Math.abs(y) <= b.h / 2 + slop;
}

/** Direction from (cx, cy) to (px, py) in degrees, clockwise from pointing right (y down). */
export const angleOf = (cx: number, cy: number, px: number, py: number): number => (Math.atan2(py - cy, px - cx) * 180) / Math.PI;

/** `deg` in -180..180, snapped to the nearest multiple of `step` when within `tolerance` of it. */
export function snapAngle(deg: number, step = 45, tolerance = 4): number {
  let a = ((((deg + 180) % 360) + 360) % 360) - 180;
  const near = Math.round(a / step) * step;
  if (Math.abs(a - near) <= tolerance) a = near;
  return a === -180 ? 180 : a === 0 ? 0 : a;
}

/** `v` moved onto `target` when within `tolerance` of it, else unchanged. */
export const snapTo = (v: number, target: number, tolerance: number): number => (Math.abs(v - target) <= tolerance ? target : v);

/** Insets of a safe zone, as fractions of the canvas's width (left, right) and height (top, bottom). */
export interface SafeZone {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Where TikTok, Instagram Reels and YouTube Shorts keep clear of their own buttons and captions on
 * a full-screen tall video, roughly (the union of their published guides for 1080 × 1920): the
 * account name and caption at the bottom, the like / comment / share column on the right.
 */
export const SOCIAL_SAFE_ZONE: SafeZone = { top: 0.11, right: 0.13, bottom: 0.22, left: 0.06 };

/**
 * The safe zone for a canvas of `width` × `height`, or null when it isn't tall enough to be shown
 * full-screen in those apps (taller than 3:4 → narrower than 0.7 of its height; 9:16 is 0.5625).
 */
export const safeZone = (width: number, height: number): SafeZone | null => (width > 0 && height > 0 && width / height < 0.7 ? SOCIAL_SAFE_ZONE : null);
