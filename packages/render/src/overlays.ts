// Turns overlays into pictures for FrameRenderer.drawOverlays: text drawn with the 2D canvas
// (fillText) in one of the bundled fonts, photos scaled to the size they show at. Each is drawn at
// the output's own pixel size (sharp in the preview and the export alike) and kept until it
// changes. Works on the page and in a worker (OffscreenCanvas, self.fonts).
import { overlaysAt, type ImageOverlay, type Micros, type Overlay, type OverlayFont, type OverlayState, type Project, type TextOverlay } from '@immich-video/timeline';
import { overlayBox, overlayQuad, type OverlayBox } from './overlay-geometry.ts';
import type { OverlayDraw } from './renderer.ts';

/** The bundled fonts (OFL, from Fontsource): the family each role uses, at one weight. */
export const OVERLAY_FONT_FACES: Readonly<Record<OverlayFont, { family: string; weight: number; label: string }>> = {
  sans: { family: 'Inter', weight: 700, label: 'Sans' },
  condensed: { family: 'Bebas Neue', weight: 400, label: 'Condensed' },
  serif: { family: 'Playfair Display', weight: 700, label: 'Serif' },
  hand: { family: 'Caveat', weight: 700, label: 'Hand' },
  heavy: { family: 'Anton', weight: 400, label: 'Heavy' },
};

/** The family name a font is registered under (its own, so a font installed on the device isn't used instead). */
export const overlayFontFamily = (font: OverlayFont): string => `immich-video ${OVERLAY_FONT_FACES[font].family}`;

/** The CSS font for a text at `px` pixels (emoji and other scripts fall back to the system's fonts). */
export const overlayFontCss = (font: OverlayFont, px: number): string =>
  `${OVERLAY_FONT_FACES[font].weight} ${px}px "${overlayFontFamily(font)}", sans-serif`;

/** A font file: which role it is for, where it is, and the characters it has. */
export interface OverlayFontFile {
  font: OverlayFont;
  url: string;
  unicodeRange?: string;
}

type FontSet = { add(face: FontFace): void };
let fontsVersion = 0;
const loaded = new Map<string, Promise<void>>();

/**
 * Loads the fonts into this page or worker (each file once). Text drawn before they are here uses
 * a fallback font and is drawn again once they are (OverlayRasterizer keys on fontsVersion).
 */
export async function loadOverlayFonts(files: readonly OverlayFontFile[]): Promise<void> {
  const set = ((globalThis as { fonts?: FontSet }).fonts ?? (globalThis as { document?: { fonts: FontSet } }).document?.fonts) as FontSet | undefined;
  if (!set || typeof FontFace === 'undefined') return;
  await Promise.all(
    files.map((f) => {
      let p = loaded.get(f.url);
      if (!p) {
        const { weight } = OVERLAY_FONT_FACES[f.font];
        const face = new FontFace(overlayFontFamily(f.font), `url("${f.url}")`, { weight: String(weight), ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}) });
        p = face.load().then((ff) => {
          set.add(ff);
          fontsVersion++;
        });
        // A file that fails can be tried again later.
        p.catch(() => loaded.delete(f.url));
        loaded.set(f.url, p);
      }
      return p;
    }),
  );
}

/** Line height, as a multiple of the font size (the editor's text field matches it). */
export const TEXT_LINE = 1.25;
/** Room around the text for the outline, shadow and box, as a multiple of the font size. */
export const TEXT_PAD = 0.4;
const LINE = TEXT_LINE;
const PAD = TEXT_PAD;
/** Biggest bitmap side; larger overlays are drawn smaller and scaled up. */
const MAX_PX = 4096;

type Canvas2D = OffscreenCanvas | HTMLCanvasElement;
type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function newCanvas(w: number, h: number): Canvas2D {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** An overlay's picture: `width` × `height` is its size on the canvas, in canvas pixels. */
export interface OverlayPicture {
  source: Canvas2D;
  width: number;
  height: number;
}

/** `#rrggbb` with an alpha 0..1. */
const withAlpha = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

/** Draws a text overlay with its font size at `px` canvas pixels; null when it has no text. */
export function rasterText(o: TextOverlay, px: number): OverlayPicture | null {
  if (!o.text.trim()) return null;
  const font = overlayFontCss(o.font, px);
  const lines = o.text.split('\n');
  const probe = newCanvas(1, 1).getContext('2d') as Ctx2D;
  probe.font = font;
  const widths = lines.map((l) => probe.measureText(l).width);
  const textW = Math.max(...widths);
  const pad = PAD * px;
  const width = textW + 2 * pad;
  const height = lines.length * LINE * px + 2 * pad;
  // Drawn smaller when huge; the renderer scales it to `width` × `height`.
  const r = Math.min(1, MAX_PX / Math.max(width, height));
  const canvas = newCanvas(Math.max(1, Math.ceil(width * r)), Math.max(1, Math.ceil(height * r)));
  const ctx = canvas.getContext('2d') as Ctx2D;
  ctx.scale(r, r);
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const xOf = (i: number) => pad + (o.align === 'left' ? 0 : o.align === 'right' ? textW - widths[i]! : (textW - widths[i]!) / 2);
  const yOf = (i: number) => pad + (i + 0.5) * LINE * px;

  if (o.style === 'box') {
    // A box behind each line, the lines' boxes touching (the label look of social apps).
    const padX = 0.3 * px;
    const radius = 0.22 * px;
    ctx.fillStyle = o.accent;
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      const x = xOf(i) - padX, y = pad + i * LINE * px, w = widths[i]! + 2 * padX, h = LINE * px;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
      else ctx.rect(x, y, w, h);
      ctx.fill();
    });
  }
  if (o.style === 'outline') {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.16 * px;
    ctx.strokeStyle = o.accent;
    lines.forEach((line, i) => ctx.strokeText(line, xOf(i), yOf(i)));
  }
  if (o.style === 'shadow') {
    ctx.shadowColor = withAlpha(o.accent, 0.7);
    ctx.shadowBlur = 0.15 * px * r;
    ctx.shadowOffsetY = 0.05 * px * r;
  }
  ctx.fillStyle = o.color;
  lines.forEach((line, i) => ctx.fillText(line, xOf(i), yOf(i)));
  return { source: canvas, width, height };
}

/** Draws a photo `width` canvas pixels wide (its height from its shape). */
export function rasterImage(image: CanvasImageSource & { width: number; height: number }, width: number): OverlayPicture | null {
  if (!image.width || !image.height || width <= 0) return null;
  const height = (width * image.height) / image.width;
  // Never larger than the photo itself or MAX_PX: the renderer scales it up.
  const r = Math.min(1, image.width / width, MAX_PX / Math.max(width, height));
  const canvas = newCanvas(Math.max(1, Math.round(width * r)), Math.max(1, Math.round(height * r)));
  const ctx = canvas.getContext('2d') as Ctx2D;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { source: canvas, width, height };
}

type ImageSource = CanvasImageSource & { width: number; height: number };

/** How many pictures are kept (the overlays showing, and some to go back to). */
const KEEP = 32;

/**
 * Makes and keeps the overlays' pictures. `images` are the image overlays' photos by asset id
 * (upright); an overlay whose photo isn't there yet isn't drawn.
 */
export class OverlayRasterizer {
  images: ReadonlyMap<string, ImageSource> = new Map();
  #cache = new Map<string, OverlayPicture | null>();

  /** The picture of `o` on a canvas whose short edge is `shortEdge` pixels. */
  picture(o: Overlay, shortEdge: number): OverlayPicture | null {
    const px = o.size * shortEdge;
    const key = o.kind === 'text' ? textKey(o, px) : this.#imageKey(o, px);
    if (key === null) return null;
    let pic = this.#cache.get(key);
    if (pic === undefined) {
      pic = o.kind === 'text' ? rasterText(o, px) : rasterImage(this.images.get(o.assetId)!, px);
      if (this.#cache.size >= KEEP) this.#cache.delete(this.#cache.keys().next().value!);
    } else this.#cache.delete(key); // to the end: most recently used
    this.#cache.set(key, pic);
    return pic;
  }

  #imageKey(o: ImageOverlay, px: number): string | null {
    const img = this.images.get(o.assetId);
    if (!img) return null;
    return `i|${o.assetId}|${img.width}x${img.height}|${Math.round(px)}|${imageIds.get(img) ?? imageIds.set(img, ++imageCount).get(img)}`;
  }

  /**
   * What to draw at timeline time `t` on a `canvasW` × `canvasH` canvas (the drawing buffer's
   * size; the project's shape), bottom first.
   */
  draws(project: Project, t: Micros, canvasW: number, canvasH: number): OverlayDraw[] {
    const short = Math.min(canvasW, canvasH);
    const out: OverlayDraw[] = [];
    for (const { overlay, state } of overlaysAt(project, t)) {
      const pic = this.picture(overlay, short);
      if (!pic) continue;
      const box = overlayBox(overlay, state, pic.width, pic.height, canvasW, canvasH);
      out.push({ key: overlay.id, source: pic.source, quad: overlayQuad(box, canvasW, canvasH), alpha: state.opacity });
    }
    return out;
  }

  /**
   * An overlay's box on a `canvasW` × `canvasH` canvas at animation `state` (overlayStateAt), for
   * selection handles and hit tests; null when it has nothing to draw (empty text, photo not here).
   */
  box(o: Overlay, state: Pick<OverlayState, 'dy' | 'scale'>, canvasW: number, canvasH: number): OverlayBox | null {
    const pic = this.picture(o, Math.min(canvasW, canvasH));
    return pic ? overlayBox(o, state, pic.width, pic.height, canvasW, canvasH) : null;
  }
}

/** Ids for photo objects, so a photo loaded again (another object) is drawn again. */
const imageIds = new WeakMap<object, number>();
let imageCount = 0;

const textKey = (o: TextOverlay, px: number): string =>
  `t|${fontsVersion}|${Math.round(px * 4) / 4}|${o.font}|${o.color}|${o.style}|${o.accent}|${o.align}|${o.text}`;
