// The photos of image overlays, loaded once per asset from Immich's original (the thumbnails are
// JPEG or WebP without transparency, so a PNG logo or sticker would get a background). Kept for the
// session; shared by the preview and the export.
import type { Project } from '@immich-video/timeline';
import { originalUrl, thumbnailUrl } from './api.ts';

/** Longest side a photo is kept at: as large as the biggest export canvas. */
const MAX_EDGE = 3840;

async function fetchBitmap(url: string): Promise<ImageBitmap | null> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) return null;
  const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: 'from-image' });
  const scale = MAX_EDGE / Math.max(bitmap.width, bitmap.height);
  if (scale >= 1) return bitmap;
  // Smaller copy for huge originals (memory and upload time).
  const small = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * scale), resizeHeight: Math.round(bitmap.height * scale), resizeQuality: 'high' });
  bitmap.close();
  return small;
}

/** The original, or Immich's full-size preview when the browser can't decode the original (e.g. HEIC). */
async function load(assetId: string): Promise<ImageBitmap> {
  for (const url of [originalUrl(assetId), thumbnailUrl(assetId, 'fullsize')]) {
    try {
      const b = await fetchBitmap(url);
      if (b) return b;
    } catch {
      // Not decodable here: try the next.
    }
  }
  throw new Error('A photo of an overlay couldn’t be loaded.');
}

class OverlayImages {
  /** The loaded photos by asset id; a new map after each load, so effects redraw. */
  map = $state<ReadonlyMap<string, ImageBitmap>>(new Map());
  #loading = new Map<string, Promise<ImageBitmap>>();

  /** A photo, loaded once. */
  get(assetId: string): Promise<ImageBitmap> {
    let p = this.#loading.get(assetId);
    if (!p) {
      p = load(assetId).then((b) => {
        this.map = new Map(this.map).set(assetId, b);
        return b;
      });
      p.catch((e) => {
        console.warn('immich-video:', e);
        this.#loading.delete(assetId);
      });
      this.#loading.set(assetId, p);
    }
    return p;
  }

  /** Starts loading the photos a project's overlays use. */
  want(project: Project): void {
    for (const o of project.overlays) if (o.kind === 'image' && !this.map.has(o.assetId)) void this.get(o.assetId).catch(() => {});
  }
}

export const overlayImages = new OverlayImages();
