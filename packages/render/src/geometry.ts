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
