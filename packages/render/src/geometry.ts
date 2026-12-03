// Where a clip's picture goes on the output canvas. Pure, so it is tested without a GPU; the
// shader does the same per pixel (shaders.ts).
import type { Crop, Rotation } from '@immich-video/timeline';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Size of the source after its quarter turns. */
export function rotatedSize(width: number, height: number, rotate: Rotation): { width: number; height: number } {
  return rotate === 90 || rotate === 270 ? { width: height, height: width } : { width, height };
}

/**
 * The part of the canvas (in 0..1) the cropped picture fills: as large as fits, centred, the rest
 * black ("contain"), so nothing of the picture is cut off when its shape differs from the canvas.
 */
export function placement(srcWidth: number, srcHeight: number, rotate: Rotation, crop: Crop, canvasWidth: number, canvasHeight: number): Rect {
  const r = rotatedSize(srcWidth, srcHeight, rotate);
  const contentAspect = (crop.w * r.width) / (crop.h * r.height);
  const canvasAspect = canvasWidth / canvasHeight;
  if (contentAspect > canvasAspect) {
    const h = canvasAspect / contentAspect;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = contentAspect / canvasAspect;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/**
 * Source texture coordinate (0..1, top-left origin) for a point (rx, ry) in the rotated picture.
 * Rotation is clockwise: at 90° the source's top-left corner shows top-right.
 */
export function unrotate(rx: number, ry: number, rotate: Rotation): [number, number] {
  switch (rotate) {
    case 90:
      return [ry, 1 - rx];
    case 180:
      return [1 - rx, 1 - ry];
    case 270:
      return [1 - ry, rx];
    default:
      return [rx, ry];
  }
}

/**
 * How much to enlarge a straightened picture so no black corners show (Lightroom's auto crop).
 * The crop window is rotated by `degrees` about its centre; the zoom is the smallest (≥ 1) that
 * keeps all four of its corners inside the whole rotated picture, so a crop away from the edges
 * needs less zoom (or none). Width and height are the rotated picture's size in pixels.
 */
export function straightenZoom(width: number, height: number, crop: Crop, degrees: number): number {
  if (degrees === 0) return 1;
  const a = (degrees * Math.PI) / 180;
  const sin = Math.sin(a), cos = Math.cos(a);
  const cx = (crop.x + crop.w / 2) * width, cy = (crop.y + crop.h / 2) * height;
  const hw = (crop.w * width) / 2, hh = (crop.h * height) / 2;
  let zoom = 1;
  for (const [x, y] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]] as const) {
    const dx = cos * x - sin * y, dy = sin * x + cos * y;
    if (dx > 0) zoom = Math.max(zoom, dx / (width - cx));
    if (dx < 0) zoom = Math.max(zoom, -dx / cx);
    if (dy > 0) zoom = Math.max(zoom, dy / (height - cy));
    if (dy < 0) zoom = Math.max(zoom, -dy / cy);
  }
  return zoom;
}

/** What a crop drag holds: the box itself (move), an edge, or a corner. */
export type CropGrip = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** The smallest crop, as a fraction of the picture's width and height. */
export const MIN_CROP = 0.05;

const inUnit = (c: Crop) => c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9;

/**
 * A crop dragged by `grip` by (dx, dy) (fractions of the picture), from `start`, kept inside the
 * picture and at least MIN_CROP. With `aspect` (width / height in these units, i.e. the wanted
 * shape × the picture's height / width), the shape is kept: corners hold the opposite corner, edges
 * stay centred on the other axis, and the box stops where it would leave the picture.
 */
export function dragCrop(start: Crop, grip: CropGrip, dx: number, dy: number, aspect: number | null = null): Crop {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  if (grip === 'move') return { ...start, x: clamp(start.x + dx, 0, 1 - start.w), y: clamp(start.y + dy, 0, 1 - start.h) };
  let l = start.x, r = start.x + start.w, t = start.y, b = start.y + start.h;
  if (grip.includes('w')) l += dx;
  if (grip.includes('e')) r += dx;
  if (grip.includes('n')) t += dy;
  if (grip.includes('s')) b += dy;
  if (!aspect) {
    // Each edge on its own: stop at the picture's edge and at the smallest size.
    if (grip.includes('w')) l = clamp(l, 0, r - MIN_CROP);
    if (grip.includes('e')) r = clamp(r, l + MIN_CROP, 1);
    if (grip.includes('n')) t = clamp(t, 0, b - MIN_CROP);
    if (grip.includes('s')) b = clamp(b, t + MIN_CROP, 1);
    return { x: l, y: t, w: r - l, h: b - t };
  }
  const min = Math.max(MIN_CROP, MIN_CROP * aspect);
  if (r - l < min) grip.includes('w') ? (l = r - min) : (r = l + min);
  if ((r - l) / aspect < MIN_CROP && (grip === 'n' || grip === 's')) grip === 'n' ? (t = b - MIN_CROP) : (b = t + MIN_CROP);
  if (grip === 'n' || grip === 's') {
    const h = Math.max(MIN_CROP, b - t);
    const w = h * aspect;
    const c = (l + r) / 2;
    [l, r] = [c - w / 2, c + w / 2];
    grip === 'n' ? (t = b - h) : (b = t + h);
  } else if (grip === 'e' || grip === 'w') {
    const h = (r - l) / aspect;
    const c = (t + b) / 2;
    [t, b] = [c - h / 2, c + h / 2];
  } else {
    const h = (r - l) / aspect;
    grip.includes('n') ? (t = b - h) : (b = t + h);
  }
  const target: Crop = { x: l, y: t, w: r - l, h: b - t };
  if (inUnit(target)) return target;
  // Too far: as far towards it as stays inside (same shape all the way, as both ends have it).
  const from: Crop = inUnit(start) ? start : target;
  let lo = 0, hi = 1;
  const lerp = (k: number): Crop => ({ x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k, w: from.w + (target.w - from.w) * k, h: from.h + (target.h - from.h) * k });
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (inUnit(lerp(mid))) lo = mid;
    else hi = mid;
  }
  return lerp(lo);
}
