#version 300 es
// Round 13 editorial HUD (WebGL2): same instance layout and maths as
// guide_editorial_hud.wgsl; instances arrive as per-instance attributes.
precision highp float;

layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_params;
layout(location = 2) in vec4 a_color;
layout(location = 3) in vec4 a_meta;

uniform vec4 u_viewport; // css width, css height, dpr, time

out vec2 v_uv;
out vec2 v_local_px;
out vec2 v_css_pos;
flat out vec2 v_half_px;
flat out vec2 v_uv_per_px;
flat out vec4 v_color;
flat out vec4 v_params;
flat out vec4 v_meta;

void main() {
  float dpr = u_viewport.z;
  int kind = int(a_meta.x + 0.5);
  float pad = kind == 0 ? 0.0 : 1.5 / dpr;
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 origin = a_rect.xy - vec2(pad);
  vec2 extent = a_rect.zw + vec2(2.0 * pad);
  vec2 css = origin + corner * extent;
  gl_Position = vec4(css.x / u_viewport.x * 2.0 - 1.0, 1.0 - css.y / u_viewport.y * 2.0, 0.0, 1.0);
  v_uv = mix(a_params.xy, a_params.zw, corner);
  v_local_px = (css - (a_rect.xy + a_rect.zw * 0.5)) * dpr;
  v_css_pos = css;
  v_half_px = a_rect.zw * 0.5 * dpr;
  v_uv_per_px = (a_params.zw - a_params.xy) / max(a_rect.zw * dpr, vec2(1.0e-3));
  v_color = a_color;
  v_params = a_params;
  v_meta = a_meta;
}
