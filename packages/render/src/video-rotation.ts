// Does this browser turn a video upright when it uploads it to WebGL? Phones store portrait
// video as landscape pixels with a rotation in the file. `videoWidth`/`videoHeight` are the
// upright size everywhere, and Chromium and Safari upload upright pixels too, but Firefox
// uploads the pixels as stored: drawn as they are, a portrait video comes out sideways and
// squeezed. Then the caller reads the file's rotation and passes it to `FrameRenderer.draw`.

/**
 * A 32 × 16 VP9 frame in MP4, left half red, right half green, turned 90° clockwise by its
 * rotation: upright it is 16 × 32, red above green.
 */
const PROBE = 'data:video/mp4;base64,AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAtptb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAKAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAACKXRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAD//wAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAIAAAABAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAACgAAAAAAAEAAAAAAaFtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAADIAAAACAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAFMbWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABDHN0YmwAAACoc3RzZAAAAAAAAAABAAAAmHZwMDkAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAIAAQAEgAAABIAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY//8AAAAUdnBjQwEAAAAACoICAgIAAAAAAApmaWVsAQAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAqMAAAKjAAAAAYc3R0cwAAAAAAAAABAAAAAQAAAgAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAFHN0c3oAAAAAAAAANgAAAAEAAAAUc3RjbwAAAAAAAAABAAADBgAAAD11ZHRhAAAANW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAACGlsc3QAAAAIZnJlZQAAAD5tZGF0gkmDQgAB8AD2ADgkHBhCAAAwYAAADR7//7+if/+4T////+Fxf///p9/////z9Y////9SIwAA';

let answer: Promise<boolean> | null = null;

/**
 * True when WebGL gets a video's pixels without its rotation (Firefox). Asked once; false when
 * the probe can't play (then the browser's own behaviour, normally right, is kept).
 */
export function videoRotationIgnored(): Promise<boolean> {
  return (answer ??= probe().catch(() => false));
}

async function probe(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 3000);
      video.addEventListener('loadeddata', () => (clearTimeout(timer), resolve()), { once: true });
      video.addEventListener('error', () => (clearTimeout(timer), reject(new Error('error'))), { once: true });
      video.src = PROBE;
    });
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    try {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      // Texel (24, 4): upright (16 wide) it is outside the texture and reads as nothing; as
      // stored (32 × 16) it is in the green half.
      const px = new Uint8Array(4);
      gl.readPixels(24, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px[1]! > 128 && px[0]! < 128;
    } finally {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
