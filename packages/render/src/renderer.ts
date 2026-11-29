// Draws one frame of a clip (a video element, image, ImageBitmap or WebCodecs VideoFrame) onto
// a canvas with the clip's crop, rotation and colour.
import type { ColorAdjust, Transform } from '@immich-video/timeline';
import { placement, rotatedSize } from './geometry.ts';
import { FRAGMENT, VERTEX } from './shaders.ts';

export type FrameSource = TexImageSource;

export interface FrameLook {
  transform: Transform;
  color: ColorAdjust;
}

type Uniforms = Record<
  | 'tex'
  | 'place'
  | 'crop'
  | 'rotate'
  | 'straighten'
  | 'contentPx'
  | 'flip'
  | 'exposure'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'saturation'
  | 'temperature'
  | 'tint',
  WebGLUniformLocation | null
>;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

export class FrameRenderer {
  readonly gl: WebGL2RenderingContext;
  #program: WebGLProgram;
  #texture: WebGLTexture;
  #u: Uniforms;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
    this.#program = program;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.#texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.#texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    const u = (name: string) => gl.getUniformLocation(program, `u_${name}`);
    this.#u = {
      tex: u('tex'),
      place: u('place'),
      crop: u('crop'),
      rotate: u('rotate'),
      straighten: u('straighten'),
      contentPx: u('contentPx'),
      flip: u('flip'),
      exposure: u('exposure'),
      contrast: u('contrast'),
      highlights: u('highlights'),
      shadows: u('shadows'),
      saturation: u('saturation'),
      temperature: u('temperature'),
      tint: u('tint'),
    };
    gl.uniform1i(this.#u.tex, 0);
  }

  /** Resizes the drawing buffer (the caller picks the size: canvas size for export, screen pixels for preview). */
  resize(width: number, height: number): void {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  /** Fills the canvas with black (between clips, or while a source loads). */
  clear(): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * Draws `source` (srcWidth × srcHeight, upright) with `look`, fitted into the canvas.
   * `canvasAspect` is the project's width/height; the drawing buffer may be smaller (preview).
   */
  draw(source: FrameSource, srcWidth: number, srcHeight: number, look: FrameLook, canvasAspect = this.canvas.width / this.canvas.height): void {
    const gl = this.gl;
    const { transform: t, color: c } = look;
    gl.useProgram(this.#program);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const place = placement(srcWidth, srcHeight, t.rotate, t.crop, canvasAspect, 1);
    const r = rotatedSize(srcWidth, srcHeight, t.rotate);
    gl.uniform4f(this.#u.place, place.x, place.y, place.w, place.h);
    gl.uniform4f(this.#u.crop, t.crop.x, t.crop.y, t.crop.w, t.crop.h);
    gl.uniform1i(this.#u.rotate, t.rotate);
    gl.uniform1f(this.#u.straighten, (t.straighten * Math.PI) / 180);
    gl.uniform2f(this.#u.contentPx, t.crop.w * r.width, t.crop.h * r.height);
    gl.uniform1i(this.#u.flip, t.flipH ? 1 : 0);
    gl.uniform1f(this.#u.exposure, c.exposure);
    gl.uniform1f(this.#u.contrast, c.contrast / 100);
    gl.uniform1f(this.#u.highlights, c.highlights / 100);
    gl.uniform1f(this.#u.shadows, c.shadows / 100);
    gl.uniform1f(this.#u.saturation, c.saturation / 100);
    gl.uniform1f(this.#u.temperature, c.temperature / 100);
    gl.uniform1f(this.#u.tint, c.tint / 100);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
