// Draws one frame of a clip (a video element, image, ImageBitmap or WebCodecs VideoFrame) onto
// a canvas with the clip's crop, rotation and colour.
import { effectiveColor, type ColorAdjust, type CubeLut, type Rotation, type Transform } from '@immich-video/timeline';
import { colorUniforms, type ColorUniforms } from './color.ts';
import { placement, rotatedSize, straightenZoom } from './geometry.ts';
import { FRAGMENT, OVERLAY_FRAGMENT, OVERLAY_VERTEX, VERTEX } from './shaders.ts';

export type FrameSource = TexImageSource;

export interface FrameLook {
  transform: Transform;
  color: ColorAdjust;
}

/**
 * How a picture goes onto the canvas, for transitions. `slot` (0 or 1) is the texture it is kept
 * in, so the two clips of a transition can each be redrawn; `alpha` < 1 blends it over what is
 * there; `dip` fades it towards `dipColor` (RGB 0..1).
 */
export interface Layer {
  slot?: 0 | 1;
  alpha?: number;
  dip?: number;
  dipColor?: readonly [number, number, number];
}

/**
 * An overlay to draw over the frame: its picture (kept as a texture by `key` until the picture
 * object changes), where it goes (overlayQuad), and its opacity.
 */
export interface OverlayDraw {
  key: string;
  source: TexImageSource;
  quad: Float32Array;
  alpha: number;
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
  return program;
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
  #vao: WebGLVertexArrayObject;
  #overlay: { program: WebGLProgram; vao: WebGLVertexArrayObject; buffer: WebGLBuffer; alpha: WebGLUniformLocation | null };
  /** The overlays' textures by key, with the picture each holds. */
  #overlayTextures = new Map<string, { texture: WebGLTexture; source: TexImageSource }>();
  #textures: [WebGLTexture, WebGLTexture];
  #u = new Map<string, WebGLUniformLocation | null>();
  #toneTexture: WebGLTexture;
  /** The colour whose uniforms were computed last (the same object while nothing changes). */
  #lastColor: ColorAdjust | null = null;
  #colorU: ColorUniforms | null = null;
  /** Size (as stored, before `turn`) of the source in each texture slot, once one was drawn there. */
  #uploaded: ({ width: number; height: number; turn: Rotation } | null)[] = [null, null];
  /**
   * The custom looks (.cube tables) by id. A clip whose LUT isn't here renders without it.
   * Replace the map when the library changes; its textures are made on first use.
   */
  luts: ReadonlyMap<string, CubeLut> = new Map();
  #lutTextures = new Map<CubeLut, WebGLTexture>();

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    const program = link(gl, VERTEX, FRAGMENT);
    this.#program = program;
    gl.useProgram(program);

    this.#vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.#vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    // Overlays: a textured quad each (x, y, u, v per corner), on texture unit 3.
    const op = link(gl, OVERLAY_VERTEX, OVERLAY_FRAGMENT);
    const ovao = gl.createVertexArray()!;
    gl.bindVertexArray(ovao);
    const obuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, obuf);
    gl.bufferData(gl.ARRAY_BUFFER, 16 * 4, gl.DYNAMIC_DRAW);
    const opos = gl.getAttribLocation(op, 'a_pos');
    const ouv = gl.getAttribLocation(op, 'a_uv');
    gl.enableVertexAttribArray(opos);
    gl.vertexAttribPointer(opos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(ouv);
    gl.vertexAttribPointer(ouv, 2, gl.FLOAT, false, 16, 8);
    gl.useProgram(op);
    gl.uniform1i(gl.getUniformLocation(op, 'u_tex'), 3);
    this.#overlay = { program: op, vao: ovao, buffer: obuf, alpha: gl.getUniformLocation(op, 'u_alpha') };
    gl.bindVertexArray(this.#vao);
    gl.useProgram(program);

    const texture = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.#textures = [texture(), texture()];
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
    // Unit 2: the custom look's 3D table; a 2³ identity until a clip has one.
    this.#lutTexture({ size: 2, data: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]) });
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.#loc('tex'), 0);
    gl.uniform1i(this.#loc('toneTex'), 1);
    gl.uniform1i(this.#loc('lutTex'), 2);
  }

  /** Binds a LUT's 3D texture to unit 2 (made once per table), leaving unit 2 active. */
  #lutTexture(lut: CubeLut): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    let tex = this.#lutTextures.get(lut);
    if (tex) {
      gl.bindTexture(gl.TEXTURE_3D, tex);
      return;
    }
    // Tables of looks no longer in the library are dropped.
    for (const [old, t] of this.#lutTextures) {
      if (old.size > 2 && ![...this.luts.values()].includes(old)) {
        gl.deleteTexture(t);
        this.#lutTextures.delete(old);
      }
    }
    tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    const n = lut.size;
    const rgba = new Float32Array(n * n * n * 4);
    for (let i = 0; i < n * n * n; i++) {
      rgba[i * 4] = lut.data[i * 3]!;
      rgba[i * 4 + 1] = lut.data[i * 3 + 1]!;
      rgba[i * 4 + 2] = lut.data[i * 3 + 2]!;
      rgba[i * 4 + 3] = 1;
    }
    // Half floats: filterable everywhere WebGL2 runs. Red is fastest, so x = red, z = blue.
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, rgba);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    this.#lutTextures.set(lut, tex);
  }

  /** Frees the GPU memory now rather than when the canvas is collected (browsers cap live contexts). */
  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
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
   * `time` (seconds) moves the film grain from frame to frame. `layer`: see Layer.
   * `turn`: the source arrives still turned back by this much (clockwise) from upright, and is
   * turned here; Firefox uploads a video's pixels as stored, without its rotation (see
   * `videoRotationIgnored`). Sizes stay the upright ones.
   */
  draw(source: FrameSource, srcWidth: number, srcHeight: number, look: FrameLook, canvasAspect = this.canvas.width / this.canvas.height, time = 0, layer: Layer = {}, turn: Rotation = 0): void {
    const gl = this.gl;
    const slot = layer.slot ?? 0;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#textures[slot]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    // The texture's own size: the upright one turned back.
    const stored = rotatedSize(srcWidth, srcHeight, turn);
    this.#uploaded[slot] = { ...stored, turn };
    this.#render(stored.width, stored.height, turn, look, canvasAspect, time, layer);
  }

  /**
   * Draws the last source of `layer.slot` again with a new `look`, without reading the source:
   * for edits while the video element is seeking and has no frame to give. False when nothing
   * was drawn in that slot yet.
   */
  redraw(look: FrameLook, canvasAspect = this.canvas.width / this.canvas.height, time = 0, layer: Layer = {}): boolean {
    const slot = layer.slot ?? 0;
    const up = this.#uploaded[slot];
    if (!up) return false;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#textures[slot]);
    this.#render(up.width, up.height, up.turn, look, canvasAspect, time, layer);
    return true;
  }

  /**
   * Draws overlays over what is on the canvas, in order (the last on top). Pictures are uploaded
   * when new or changed; textures of overlays not in `items` are freed.
   */
  drawOverlays(items: readonly OverlayDraw[]): void {
    const gl = this.gl;
    const keep = new Set(items.map((i) => i.key));
    for (const [key, t] of this.#overlayTextures) {
      if (!keep.has(key)) {
        gl.deleteTexture(t.texture);
        this.#overlayTextures.delete(key);
      }
    }
    if (!items.length) return;
    const o = this.#overlay;
    gl.useProgram(o.program);
    gl.bindVertexArray(o.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.buffer);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.BLEND);
    // Premultiplied pictures: no dark fringes where transparent pixels are filtered in.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE3);
    for (const item of items) {
      let t = this.#overlayTextures.get(item.key);
      if (!t) {
        const texture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        t = { texture, source: null as unknown as TexImageSource };
        this.#overlayTextures.set(item.key, t);
      } else gl.bindTexture(gl.TEXTURE_2D, t.texture);
      if (t.source !== item.source) {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, item.source);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        t.source = item.source;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, item.quad);
      gl.uniform1f(o.alpha, Math.min(1, Math.max(0, item.alpha)));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.#vao);
    gl.useProgram(this.#program);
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

  /** `srcWidth` × `srcHeight`: the texture as stored; `turn` turns it upright, before the clip's own rotation. */
  #render(srcWidth: number, srcHeight: number, turn: Rotation, look: FrameLook, canvasAspect: number, time: number, layer: Layer): void {
    const gl = this.gl;
    // Quarter turns add up (both about the centre), and the crop is in the finally turned picture.
    const t = { ...look.transform, rotate: ((look.transform.rotate + turn) % 360) as Rotation };
    gl.useProgram(this.#program);
    gl.bindVertexArray(this.#vao);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const c = this.#colorUniforms(look.color);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.#toneTexture);
    gl.activeTexture(gl.TEXTURE0);

    const u = (name: string) => this.#loc(name);
    const alpha = Math.min(1, Math.max(0, layer.alpha ?? 1));
    gl.uniform1f(u('alpha'), alpha);
    gl.uniform1f(u('dip'), Math.min(1, Math.max(0, layer.dip ?? 0)));
    gl.uniform3f(u('dipColor'), ...(layer.dipColor ?? ([0, 0, 0] as const)));
    if (alpha < 1) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    } else gl.disable(gl.BLEND);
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
    const lut = look.color.lut && look.color.lookAmount > 0 ? this.luts.get(look.color.lut.id) : undefined;
    gl.uniform1i(u('lut'), lut ? 1 : 0);
    if (lut) {
      this.#lutTexture(lut);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u('lutAmount'), look.color.lookAmount / 100);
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
