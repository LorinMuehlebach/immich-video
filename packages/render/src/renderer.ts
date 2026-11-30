// Draws one frame of a clip (a video element, image, ImageBitmap or WebCodecs VideoFrame) onto
// a canvas with the clip's crop, rotation and colour.
import { effectiveColor, type ColorAdjust, type Transform } from '@immich-video/timeline';
import { colorUniforms, type ColorUniforms } from './color.ts';
import { placement, rotatedSize, straightenZoom } from './geometry.ts';
import { FRAGMENT, VERTEX } from './shaders.ts';

export type FrameSource = TexImageSource;

export interface FrameLook {
  transform: Transform;
  color: ColorAdjust;
}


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
  #u = new Map<string, WebGLUniformLocation | null>();
  #toneTexture: WebGLTexture;
  /** The colour whose uniforms were computed last (the same object while nothing changes). */
  #lastColor: ColorAdjust | null = null;
  #colorU: ColorUniforms | null = null;
  /** Size of the source in the texture, once one was drawn. */
  #uploaded: { width: number; height: number } | null = null;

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

    // The tone curve: 256 × 1, half floats (filterable everywhere WebGL2 runs), on unit 1.
    this.#toneTexture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.#toneTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 256, 1, 0, gl.RED, gl.FLOAT, new Float32Array(256).map((_, i) => i / 255));
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.#loc('tex'), 0);
    gl.uniform1i(this.#loc('toneTex'), 1);
  }

  #loc(name: string): WebGLUniformLocation | null {
    if (!this.#u.has(name)) this.#u.set(name, this.gl.getUniformLocation(this.#program, `u_${name}`));
    return this.#u.get(name)!;
  }

  /** Resizes the drawing buffer (the caller picks the size: canvas size for export, screen pixels for preview). */
  resize(width: number, height: number): void {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  /** Fills the canvas with black (between clips, or while a source loads), or a colour (0..1). */
  clear(r = 0, g = 0, b = 0): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * Draws `source` (srcWidth × srcHeight, upright) with `look`, fitted into the canvas.
   * `canvasAspect` is the project's width/height; the drawing buffer may be smaller (preview).
   * `time` (seconds) moves the film grain from frame to frame.
   */
  draw(source: FrameSource, srcWidth: number, srcHeight: number, look: FrameLook, canvasAspect = this.canvas.width / this.canvas.height, time = 0): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.#uploaded = { width: srcWidth, height: srcHeight };
    this.#render(srcWidth, srcHeight, look, canvasAspect, time);
  }

  /**
   * Draws the last source again with a new `look`, without reading the source: for edits while
   * the video element is seeking and has no frame to give. False when nothing was drawn yet.
   */
  redraw(look: FrameLook, canvasAspect = this.canvas.width / this.canvas.height, time = 0): boolean {
    if (!this.#uploaded) return false;
    this.#render(this.#uploaded.width, this.#uploaded.height, look, canvasAspect, time);
    return true;
  }

  /** The colour's uniforms, recomputed only when the colour object changes (edits make new ones). */
  #colorUniforms(c: ColorAdjust): ColorUniforms {
    if (c !== this.#lastColor || !this.#colorU) {
      this.#colorU = colorUniforms(effectiveColor(c));
      this.#lastColor = c;
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.#toneTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RED, gl.FLOAT, this.#colorU.tone);
      gl.activeTexture(gl.TEXTURE0);
    }
    return this.#colorU;
  }

  #render(srcWidth: number, srcHeight: number, look: FrameLook, canvasAspect: number, time: number): void {
    const gl = this.gl;
    const { transform: t } = look;
    gl.useProgram(this.#program);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const c = this.#colorUniforms(look.color);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.#toneTexture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#texture);

    const u = (name: string) => this.#loc(name);
    const place = placement(srcWidth, srcHeight, t.rotate, t.crop, canvasAspect, 1);
    const r = rotatedSize(srcWidth, srcHeight, t.rotate);
    gl.uniform4f(u('place'), place.x, place.y, place.w, place.h);
    gl.uniform4f(u('crop'), t.crop.x, t.crop.y, t.crop.w, t.crop.h);
    gl.uniform1i(u('rotate'), t.rotate);
    gl.uniform1f(u('straighten'), (t.straighten * Math.PI) / 180);
    gl.uniform1f(u('zoom'), straightenZoom(r.width, r.height, t.crop, t.straighten));
    gl.uniform2f(u('contentPx'), t.crop.w * r.width, t.crop.h * r.height);
    gl.uniform1i(u('flip'), t.flipH ? 1 : 0);

    gl.uniform1f(u('exposure'), c.exposure);
    gl.uniform1i(u('balanced'), c.balanced ? 1 : 0);
    gl.uniformMatrix3fv(u('wb'), true, c.whiteBalance);
    gl.uniform2f(u('presence'), c.presence[0], c.presence[1]);
    gl.uniform1i(u('mixer'), c.mixer ? 1 : 0);
    if (c.mixer) {
      gl.uniform1fv(u('bandHue'), c.bandHue);
      gl.uniform1fv(u('mixHue'), c.mixHue);
      gl.uniform1fv(u('mixSat'), c.mixSat);
      gl.uniform1fv(u('mixLum'), c.mixLum);
    }
    gl.uniform1i(u('tone'), c.toneIdentity ? 0 : 1);
    gl.uniform1i(u('grading'), c.grading ? 1 : 0);
    if (c.grading) {
      gl.uniform2fv(u('gradeAB'), c.gradeAB);
      gl.uniform4f(u('gradeLum'), ...c.gradeLum);
      gl.uniform2f(u('gradeShape'), ...c.gradeShape);
    }
    gl.uniform1f(u('vignette'), c.vignette);
    gl.uniform1f(u('grain'), c.grain);
    // Grains about one pixel at 1080p, as big relative to the picture at other sizes.
    gl.uniform1f(u('grainCell'), Math.max(1, Math.round(Math.min(this.canvas.width, this.canvas.height) / 1080)));
    // New grain 24 times a second, like film.
    gl.uniform1f(u('seed'), Math.floor(time * 24) % 100000);
    gl.uniform1f(u('aspect'), this.canvas.width / this.canvas.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
