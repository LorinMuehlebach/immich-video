// Checks the WebGL2 renderer on this device: which GPU it runs on, whether that is a software
// fallback, whether it draws the right pixels the right way up, and how fast it renders 1080p
// frames. For the ?probe page; nothing here runs in the editor itself.
import { IDENTITY_TRANSFORM, NEUTRAL_COLOR } from '@immich-video/timeline';
import { FrameRenderer } from './renderer.ts';

export interface RendererCheck {
  /** The GPU as the browser names it (Safari only says "Apple GPU"), or '' if it hides it. */
  renderer: string;
  /** The browser refuses a context without a major performance caveat: no usable GPU. */
  majorPerformanceCaveat: boolean;
  /** The renderer is a CPU fallback (SwiftShader, llvmpipe, …) or the caveat above applies. */
  software: boolean;
  /** The four corners of a test image came out in the right colour and place. */
  pixelsOk: boolean;
  /** Per frame, uploading a new 1080p source and drawing it with a colour adjustment. */
  msPerFrame: number;
  frames: number;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;

function canvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function release(gl: WebGL2RenderingContext | null): void {
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

function rendererName(gl: WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
}

/** A 2×2 source with a different colour in each corner, so a flip or a turn shows. */
const CORNERS = { topLeft: [255, 0, 0], topRight: [0, 255, 0], bottomLeft: [0, 0, 255], bottomRight: [255, 255, 255] } as const;

function cornersCorrect(): boolean {
  const src = canvas(2, 2);
  const ctx = src.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const put = (x: number, y: number, [r, g, b]: readonly number[]) => {
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 1, 1);
  };
  put(0, 0, CORNERS.topLeft);
  put(1, 0, CORNERS.topRight);
  put(0, 1, CORNERS.bottomLeft);
  put(1, 1, CORNERS.bottomRight);

  const out = new FrameRenderer(canvas(16, 16));
  try {
    out.clear();
    out.draw(src, 2, 2, { transform: IDENTITY_TRANSFORM, color: NEUTRAL_COLOR }, 1);
    const gl = out.gl;
    const px = new Uint8Array(4);
    // readPixels counts rows from the bottom.
    const at = (x: number, yFromTop: number) => {
      gl.readPixels(x, 15 - yFromTop, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return [px[0], px[1], px[2]];
    };
    const near = (a: number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 8);
    return (
      near(at(1, 1), CORNERS.topLeft) &&
      near(at(14, 1), CORNERS.topRight) &&
      near(at(1, 14), CORNERS.bottomLeft) &&
      near(at(14, 14), CORNERS.bottomRight)
    );
  } finally {
    release(out.gl);
  }
}

function benchmark(frames: number, width: number, height: number): number {
  const src = canvas(width, height);
  const ctx = src.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#203040');
  gradient.addColorStop(1, '#e0c090');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const out = new FrameRenderer(canvas(width, height));
  const look = { transform: IDENTITY_TRANSFORM, color: { ...NEUTRAL_COLOR, exposure: 0.3, contrast: 10, saturation: 15 } };
  const px = new Uint8Array(4);
  const frame = (i: number) => {
    // A changed source each frame, as with video, so no upload is skipped.
    ctx.fillStyle = `rgb(${i % 256},0,0)`;
    ctx.fillRect(0, 0, 8, 8);
    out.draw(src, width, height, look);
  };
  try {
    for (let i = 0; i < 5; i++) frame(i);
    out.gl.readPixels(0, 0, 1, 1, out.gl.RGBA, out.gl.UNSIGNED_BYTE, px);
    const start = performance.now();
    for (let i = 0; i < frames; i++) frame(i);
    // readPixels waits until the GPU has finished every frame queued before it.
    out.gl.readPixels(0, 0, 1, 1, out.gl.RGBA, out.gl.UNSIGNED_BYTE, px);
    return (performance.now() - start) / frames;
  } finally {
    release(out.gl);
  }
}

/** Runs every check; takes about a second on a GPU, longer on a software renderer. */
export function checkRenderer(frames = 60, width = 1920, height = 1080): RendererCheck {
  const strict = canvas(1, 1).getContext('webgl2', { failIfMajorPerformanceCaveat: true }) as WebGL2RenderingContext | null;
  const majorPerformanceCaveat = !strict;
  release(strict);

  const any = canvas(1, 1).getContext('webgl2') as WebGL2RenderingContext | null;
  if (!any) throw new Error('WebGL2 is not available');
  const renderer = rendererName(any);
  release(any);

  return {
    renderer,
    majorPerformanceCaveat,
    software: majorPerformanceCaveat || SOFTWARE.test(renderer),
    pixelsOk: cornersCorrect(),
    msPerFrame: benchmark(frames, width, height),
    frames,
  };
}
