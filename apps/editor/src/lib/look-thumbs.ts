// Look thumbnails: the selected clip's picture rendered once per look, for the Looks tab. A small
// renderer of its own (a second WebGL context, freed when the tab closes) draws each look and
// the result is copied into that look's canvas. The source is the clip's current frame when the
// playhead is on it, otherwise the asset's preview still from Immich.
import { FrameRenderer, type FrameSource } from '@immich-video/render';
import type { ColorAdjust, CubeLut, Transform } from '@immich-video/timeline';

/** Long side of the downscaled source, in pixels: enough for a crop to still look sharp. */
const SOURCE_PX = 480;
/** Width of a thumbnail's drawing buffer, in pixels (cells are ~140–200 CSS px). */
export const THUMB_PX = 280;

export interface ThumbPicture {
  source: FrameSource;
  width: number;
  height: number;
}

/** What the Looks tab needs from the editor to draw the thumbnails. */
export interface LookPreview {
  clipId: string;
  transform: Transform;
  /** The project's width/height. */
  aspect: number;
  /** Changes when the clip's frame at the playhead changed (constant while playing). */
  tick: number;
  /** The clip's frame now, or null (playhead elsewhere, seeking, loading). */
  frame: () => ThumbPicture | null;
  /** The asset's preview still, used when there is no frame. */
  still: string;
}

export interface ThumbJob {
  canvas: HTMLCanvasElement;
  color: ColorAdjust;
}

export class LookThumbs {
  #renderer: FrameRenderer;
  #glCanvas = document.createElement('canvas');
  /** The picture, downscaled once so each look uploads a small texture. */
  #small = document.createElement('canvas');
  /** Whose picture `#small` holds. */
  #key: string | null = null;
  #stills = new Map<string, Promise<HTMLImageElement | null>>();

  constructor() {
    this.#renderer = new FrameRenderer(this.#glCanvas);
  }

  /** The asset's still (cached per URL); null when it doesn't load. */
  still(url: string): Promise<HTMLImageElement | null> {
    let p = this.#stills.get(url);
    if (!p) {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      p = img.decode().then(
        () => img,
        () => null,
      );
      this.#stills.set(url, p);
    }
    return p;
  }

  /** A picture of `key` was drawn already (render can redraw it without a new one). */
  has(key: string): boolean {
    return this.#key === key;
  }

  /**
   * Draws `picture` (null: the last one of `key` again) with `transform` and each job's colour
   * into the job's canvas. `aspect` is the thumbnail's width/height; the picture is fitted inside
   * it (bars where the clip is narrower). False when there was nothing to draw.
   */
  render(picture: ThumbPicture | null, key: string, transform: Transform, aspect: number, luts: ReadonlyMap<string, CubeLut>, jobs: ThumbJob[]): boolean {
    if (picture && picture.width > 0 && picture.height > 0) {
      const scale = Math.min(1, SOURCE_PX / Math.max(picture.width, picture.height));
      const ctx = this.#small.getContext('2d');
      if (!ctx) return false;
      this.#small.width = Math.max(1, Math.round(picture.width * scale));
      this.#small.height = Math.max(1, Math.round(picture.height * scale));
      ctx.drawImage(picture.source as CanvasImageSource, 0, 0, this.#small.width, this.#small.height);
      this.#key = key;
    } else if (this.#key !== key) return false;
    if (!jobs.length) return true;
    const sw = this.#small.width;
    const sh = this.#small.height;

    const w = THUMB_PX;
    const h = Math.max(2, Math.round(THUMB_PX / aspect));
    const r = this.#renderer;
    r.luts = luts;
    r.resize(w, h);
    jobs.forEach((job, i) => {
      const look = { transform, color: job.color };
      if (i === 0) r.draw(this.#small, sw, sh, look, aspect);
      else r.redraw(look, aspect);
      if (job.canvas.width !== w) job.canvas.width = w;
      if (job.canvas.height !== h) job.canvas.height = h;
      // Copied in the same task as the draw, so the WebGL buffer still holds it.
      job.canvas.getContext('2d')?.drawImage(this.#glCanvas, 0, 0);
    });
    return true;
  }

  dispose(): void {
    this.#renderer.dispose();
    this.#stills.clear();
    this.#key = null;
  }
}
