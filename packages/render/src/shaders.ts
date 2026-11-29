// One full-screen pass: geometry (placement, straighten, crop, flip, quarter turns) and then
// colour (exposure, white balance, contrast, highlights/shadows, saturation).
//
// Colour works on the display-referred (sRGB) picture with a simple 2.2 gamma for the parts that
// should be linear (exposure, white balance). Good enough for phone video; HDR sources are
// tone-mapped by the browser before they reach the texture.

export const VERTEX = /* glsl */ `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  // a_pos is -1..1; v_uv is 0..1 with y down (top-left origin, like the crop).
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform vec4 u_place;      // x, y, w, h of the picture on the canvas (0..1)
uniform vec4 u_crop;       // x, y, w, h of the crop in the rotated picture (0..1)
uniform int u_rotate;      // 0, 90, 180, 270
uniform float u_straighten;// radians
uniform vec2 u_contentPx;  // cropped picture size in pixels (for an undistorted straighten)
uniform bool u_flip;

uniform float u_exposure;  // EV
uniform float u_contrast;  // -1..1
uniform float u_highlights;// -1..1
uniform float u_shadows;   // -1..1
uniform float u_saturation;// -1..1
uniform float u_temperature;// -1..1
uniform float u_tint;      // -1..1

vec2 unrotate(vec2 r) {
  if (u_rotate == 90) return vec2(r.y, 1.0 - r.x);
  if (u_rotate == 180) return vec2(1.0 - r.x, 1.0 - r.y);
  if (u_rotate == 270) return vec2(1.0 - r.y, r.x);
  return r;
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec2 p = (v_uv - u_place.xy) / u_place.zw;
  if (any(lessThan(p, vec2(0.0))) || any(greaterThan(p, vec2(1.0)))) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  if (u_straighten != 0.0) {
    vec2 q = (p - 0.5) * u_contentPx;
    float s = sin(-u_straighten), c = cos(-u_straighten);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    p = q / u_contentPx + 0.5;
  }

  vec2 r = u_crop.xy + p * u_crop.zw;
  if (u_flip) r.x = 1.0 - r.x;
  vec2 uv = unrotate(r);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  vec3 col = texture(u_tex, uv).rgb;

  // Linear-ish: exposure and white balance.
  vec3 lin = pow(col, vec3(2.2));
  lin *= exp2(u_exposure);
  lin *= vec3(1.0 + 0.25 * u_temperature, 1.0 - 0.25 * u_tint, 1.0 - 0.25 * u_temperature);
  col = pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));

  // Display-referred: tone and saturation.
  float l = clamp(luma(col), 0.0, 1.0);
  col += u_shadows * 0.5 * (1.0 - l) * (1.0 - l) * (1.0 - l);
  col += u_highlights * 0.5 * l * l * l;
  col = (col - 0.5) * (1.0 + u_contrast) + 0.5;
  col = mix(vec3(luma(col)), col, 1.0 + u_saturation);

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
