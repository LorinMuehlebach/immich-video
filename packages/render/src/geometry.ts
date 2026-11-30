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
