// Composes 160x90 16-channel NCA visible state onto OpticsPipeline 512x256 8-band spectral radiance.
struct NcaComposeUniform {
  nca_width: u32,
  nca_height: u32,
  field_width: u32,
  field_height: u32,
  blend_weight: f32,
  polarity: f32,
  scar_glow: f32,
  _pad: u32,
};

@group(0) @binding(0) var<storage, read> nca_state: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> radiance_spectral: array<vec4<u32>>;
@group(0) @binding(2) var<uniform> compose_u: NcaComposeUniform;

const D65_0 = vec4<f32>(0.4998, 0.8668, 1.1592, 1.0769);
const D65_1 = vec4<f32>(0.9579, 0.8329, 0.7828, 0.6994);

const CINNABAR_0 = vec4<f32>(0.04, 0.04, 0.05, 0.07);
const CINNABAR_1 = vec4<f32>(0.16, 0.68, 0.82, 0.84);

const AZURITE_0 = vec4<f32>(0.18, 0.44, 0.56, 0.28);
const AZURITE_1 = vec4<f32>(0.11, 0.07, 0.06, 0.06);

const GOLD_0 = vec4<f32>(0.28, 0.31, 0.39, 0.68);
const GOLD_1 = vec4<f32>(0.86, 0.93, 0.95, 0.96);

const PAPER_0 = vec4<f32>(0.76, 0.81, 0.85, 0.88);
const PAPER_1 = vec4<f32>(0.90, 0.91, 0.91, 0.90);

fn sample_nca_bilinear(uv: vec2<f32>) -> vec4<f32> {
  let fx = clamp(uv.x * f32(compose_u.nca_width) - 0.5, 0.0, f32(compose_u.nca_width - 1u));
  let fy = clamp(uv.y * f32(compose_u.nca_height) - 0.5, 0.0, f32(compose_u.nca_height - 1u));
  let x0 = u32(floor(fx));
  let y0 = u32(floor(fy));
  let x1 = min(x0 + 1u, compose_u.nca_width - 1u);
  let y1 = min(y0 + 1u, compose_u.nca_height - 1u);
  let tx = fx - f32(x0);
  let ty = fy - f32(y0);

  let c00 = nca_state[(y0 * compose_u.nca_width + x0) * 4u];
  let c10 = nca_state[(y0 * compose_u.nca_width + x1) * 4u];
  let c01 = nca_state[(y1 * compose_u.nca_width + x0) * 4u];
  let c11 = nca_state[(y1 * compose_u.nca_width + x1) * 4u];

  return mix(mix(c00, c10, tx), mix(c01, c11, tx), ty);
}

@compute @workgroup_size(8, 8)
fn compose_nca_spectral(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= compose_u.field_width || gid.y >= compose_u.field_height) {
    return;
  }
  if (compose_u.blend_weight <= 1e-4) {
    return;
  }

  let uv = (vec2<f32>(f32(gid.x), f32(gid.y)) + 0.5) /
    vec2<f32>(f32(compose_u.field_width), f32(compose_u.field_height));
  let vis = clamp(sample_nca_bilinear(uv), vec4<f32>(0.0), vec4<f32>(1.5));
  let alpha = clamp(vis.w, 0.0, 1.0);
  if (alpha <= 0.02) {
    return;
  }

  // Map RGB visible channels to physical mineral pigment spectra
  let r_w = max(0.0, vis.r - 0.5 * vis.b);
  let b_w = max(0.0, vis.b - 0.5 * vis.r);
  let g_w = max(0.0, vis.g);
  let lum = dot(vis.rgb, vec3<f32>(0.299, 0.587, 0.114));

  var s0 = (CINNABAR_0 * r_w + AZURITE_0 * b_w + GOLD_0 * (g_w * 0.65) + PAPER_0 * (lum * 0.35)) * D65_0;
  var s1 = (CINNABAR_1 * r_w + AZURITE_1 * b_w + GOLD_1 * (g_w * 0.65) + PAPER_1 * (lum * 0.35)) * D65_1;

  let pol_scale = mix(1.0, 0.85, clamp(compose_u.polarity, 0.0, 1.0));
  let gain = compose_u.blend_weight * alpha * pol_scale * 2.2;
  s0 *= gain;
  s1 *= gain;

  let idx = gid.y * compose_u.field_width + gid.x;
  let packed = radiance_spectral[idx];
  let cur0 = vec4<f32>(unpack2x16float(packed.x), unpack2x16float(packed.y)) + s0;
  let cur1 = vec4<f32>(unpack2x16float(packed.z), unpack2x16float(packed.w)) + s1;
  radiance_spectral[idx] = vec4<u32>(
    pack2x16float(cur0.xy),
    pack2x16float(cur0.zw),
    pack2x16float(cur1.xy),
    pack2x16float(cur1.zw),
  );
}
