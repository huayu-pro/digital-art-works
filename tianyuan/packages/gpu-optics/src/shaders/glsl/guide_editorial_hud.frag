#version 300 es
// Round 13 editorial HUD (WebGL2): mirrors fs_main in guide_editorial_hud.wgsl.
precision highp float;

uniform sampler2D u_atlas;
uniform vec4 u_viewport; // css width, css height, dpr, time
uniform vec4 u_reveal;   // unfold centre x, half width, feather (css px), enabled
uniform vec4 u_misc;     // layer alpha

in vec2 v_uv;
in vec2 v_local_px;
in vec2 v_css_pos;
flat in vec2 v_half_px;
flat in vec2 v_uv_per_px;
flat in vec4 v_color;
flat in vec4 v_params;
flat in vec4 v_meta;

out vec4 out_color;

float median3(vec3 c) {
  return max(min(c.r, c.g), min(max(c.r, c.g), c.b));
}

float glyph_tap(vec2 uv, float range_px, float weight_px) {
  vec3 msd = textureLod(u_atlas, uv, 0.0).rgb;
  return clamp((median3(msd) - 0.5) * range_px + weight_px + 0.5, 0.0, 1.0);
}

float glyph_coverage() {
  float range_px = max(v_meta.y, 1.0);
  float weight_px = v_meta.z;
  vec2 step_uv = v_uv_per_px;
  float sum = glyph_tap(v_uv + vec2(0.125, 0.375) * step_uv, range_px, weight_px);
  sum += glyph_tap(v_uv + vec2(-0.375, 0.125) * step_uv, range_px, weight_px);
  sum += glyph_tap(v_uv + vec2(0.375, -0.125) * step_uv, range_px, weight_px);
  sum += glyph_tap(v_uv + vec2(-0.125, -0.375) * step_uv, range_px, weight_px);
  return sum * 0.25;
}

float triangle_coverage(vec2 p, float size_px) {
  float h = 0.5 * size_px;
  float k = 0.42 * size_px;
  vec2 tip = vec2(-h, 0.0);
  vec2 n_upper = normalize(vec2(-k, -2.0 * h));
  vec2 n_lower = normalize(vec2(-k, 2.0 * h));
  float d = max(p.x - h, max(dot(n_upper, p - tip), dot(n_lower, p - tip)));
  return clamp(0.5 - d, 0.0, 1.0);
}

float veil_coverage(vec2 p, vec2 half_px, float feather_px) {
  float f = max(feather_px, 1.0);
  vec2 d = (abs(p) - (half_px - vec2(f))) / f;
  float fx = 1.0 - smoothstep(0.0, 1.0, clamp(d.x, 0.0, 1.0));
  float fy = 1.0 - smoothstep(0.0, 1.0, clamp(d.y, 0.0, 1.0));
  return fx * fy;
}

void main() {
  float dpr = u_viewport.z;
  int kind = int(v_meta.x + 0.5);
  float coverage;
  if (kind == 0) {
    coverage = glyph_coverage();
  } else if (kind == 1) {
    vec2 d = abs(v_local_px) - v_half_px;
    coverage = clamp(0.5 - d.x, 0.0, 1.0) * clamp(0.5 - d.y, 0.0, 1.0);
  } else if (kind == 2) {
    float radius = v_params.x * dpr;
    float stroke = max(v_params.y * dpr, 1.0);
    float d = abs(length(v_local_px) - radius) - 0.5 * stroke;
    coverage = clamp(0.5 - d, 0.0, 1.0) * min(1.0, v_params.y * dpr);
  } else if (kind == 3) {
    float radius = v_params.x * dpr;
    float feather = max(v_params.y * dpr, 1.0);
    coverage = clamp(0.5 - (length(v_local_px) - radius) / feather, 0.0, 1.0);
  } else if (kind == 4) {
    coverage = triangle_coverage(v_local_px, v_params.x * dpr);
  } else {
    coverage = veil_coverage(v_local_px, v_half_px, v_params.x * dpr);
  }
  if (v_meta.w == 1.0 && u_reveal.w > 0.5) {
    float dx = abs(v_css_pos.x - u_reveal.x);
    coverage *= clamp((u_reveal.y - dx) / max(u_reveal.z, 1.0), 0.0, 1.0);
  }
  float alpha = v_color.a * coverage * u_misc.x;
  out_color = vec4(v_color.rgb * alpha, alpha);
}
