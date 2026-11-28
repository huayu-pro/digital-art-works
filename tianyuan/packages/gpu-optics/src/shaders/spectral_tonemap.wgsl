// 8-band spectral radiance (380-730 nm) -> CIE 1931 XYZ -> Linear Rec.2020
// -> luminance-preserving gamut compression -> Rec.709 -> AgX -> sRGB.
struct SpectralTonemapUniform {
  field_width: u32,
  field_height: u32,
  exposure: f32,
  polarity: f32,
  paper_contrast: f32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
};

@group(0) @binding(0) var<storage, read> spectral_in: array<vec4<u32>>;
@group(0) @binding(1) var tonemapped_out: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform> uniforms: SpectralTonemapUniform;

const CIE = array<f32, 24>(
  0.001423, 0.108585, 0.057183, 0.090576, 0.408035, 0.303456, 0.028315, 0.000260,
  0.000216, 0.006716, 0.077874, 0.375669, 0.393147, 0.133426, 0.012655, 0.000297,
  0.008936, 0.538355, 0.421671, 0.029675, 0.000530, 0.000001, 0.000000, 0.000000,
);

const D65_LUMINANCE_INV: f32 = 1.056832;
const D65_WHITE_BALANCE: vec3<f32> = vec3<f32>(1.026526, 1.0, 1.095745);

const XYZ_TO_REC2020 = mat3x3<f32>(
  vec3<f32>(1.71665119, -0.66668435, 0.01763986),
  vec3<f32>(-0.35567078, 1.61648124, -0.04277061),
  vec3<f32>(-0.25336628, 0.01576855, 0.94210312),
);
const REC2020_TO_REC709 = mat3x3<f32>(
  vec3<f32>(1.6604910, -0.1245505, -0.0181508),
  vec3<f32>(-0.5876411, 1.1328999, -0.1005789),
  vec3<f32>(-0.0728499, -0.0083494, 1.1187297),
);
const AGX_INSET = mat3x3<f32>(
  vec3<f32>(0.842479062253094, 0.0784335999999992, 0.0792237451477643),
  vec3<f32>(0.0423282422610123, 0.878468636469772, 0.0791661274605434),
  vec3<f32>(0.0423756549057051, 0.0784336, 0.879142973793104),
);
const AGX_OUTSET = mat3x3<f32>(
  vec3<f32>(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
  vec3<f32>(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
  vec3<f32>(-0.0990297440797205, -0.0980377206830521, 1.19758576511639),
);
const AGX_MIN_EV: f32 = -12.47393;
const AGX_MAX_EV: f32 = 4.026069;
const AGX_SHADOW_LIFT: f32 = 0.1;
const AGX_LOOK_GAMMA: f32 = 1.5;

fn spectral_xyz(radiance: array<f32, 8>) -> vec3<f32> {
  var xyz = vec3<f32>(0.0);
  for (var i = 0u; i < 8u; i++) {
    xyz += vec3<f32>(CIE[i], CIE[i + 8u], CIE[i + 16u]) * radiance[i];
  }
  return xyz * D65_LUMINANCE_INV * D65_WHITE_BALANCE;
}

// Luminance-preserving desaturation of out-of-gamut Rec.2020. Never truncates
// highlights and never leaves a negative component behind.
fn gamut_compress(rec2020: vec3<f32>) -> vec3<f32> {
  let luma = dot(rec2020, vec3<f32>(0.2126, 0.7152, 0.0722));
  let min_c = min(rec2020.r, min(rec2020.g, rec2020.b));
  if (min_c < 0.0) {
    let t = clamp(luma / max(luma - min_c, 1e-6), 0.0, 1.0);
    return mix(vec3<f32>(luma), rec2020, t);
  }
  return rec2020;
}

fn agx_contrast(x: f32) -> f32 {
  let v = clamp(x, 0.0, 1.0);
  let v2 = v * v;
  let v4 = v2 * v2;
  return 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
}

fn agx_filmic(rec709: vec3<f32>) -> vec3<f32> {
  let inset = AGX_INSET * max(rec709, vec3<f32>(0.0));
  let logv = log2(max(inset, vec3<f32>(1e-10)));
  let norm = (logv - vec3<f32>(AGX_MIN_EV)) / (AGX_MAX_EV - AGX_MIN_EV);
  let mapped = vec3<f32>(
    agx_contrast(norm.r),
    agx_contrast(norm.g),
    agx_contrast(norm.b),
  );
  let outset = AGX_OUTSET * mapped;
  let lifted = clamp((outset - vec3<f32>(AGX_SHADOW_LIFT)) / (1.0 - AGX_SHADOW_LIFT), vec3<f32>(0.0), vec3<f32>(1.0));
  let look = pow(lifted, vec3<f32>(AGX_LOOK_GAMMA));
  return clamp(look, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_srgb(x: f32) -> f32 {
  let v = clamp(x, 0.0, 1.0);
  return select(1.055 * pow(v, 1.0 / 2.4) - 0.055, 12.92 * v, v <= 0.0031308);
}

fn spectral_tonemap(radiance: array<f32, 8>, exposure: f32) -> vec3<f32> {
  let xyz = spectral_xyz(radiance);
  let rec2020 = (XYZ_TO_REC2020 * xyz) * exposure;
  let compressed = gamut_compress(rec2020);
  let rec709 = REC2020_TO_REC709 * compressed;
  let agx = agx_filmic(rec709);
  return vec3<f32>(
    linear_srgb(agx.r),
    linear_srgb(agx.g),
    linear_srgb(agx.b),
  );
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.field_width || id.y >= uniforms.field_height) {
    return;
  }
  let idx = id.y * uniforms.field_width + id.x;
  let packed = spectral_in[idx];
  let b01 = unpack2x16float(packed.x);
  let b23 = unpack2x16float(packed.y);
  let b45 = unpack2x16float(packed.z);
  let b67 = unpack2x16float(packed.w);
  let radiance = array<f32, 8>(b01.x, b01.y, b23.x, b23.y, b45.x, b45.y, b67.x, b67.y);
  var rgb = spectral_tonemap(radiance, uniforms.exposure);
  // Round 15: the 阴拓 grade is a continuous duotone push — deep lacquer
  // shadows, bone-white highlights — mixed by the polarity. There is no
  // threshold: every frame of the transition carries part of the grade.
  let p = clamp(uniforms.polarity, 0.0, 1.0);
  if (p > 0.0) {
    let luma = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let duotone = mix(vec3<f32>(0.045, 0.052, 0.075), vec3<f32>(0.965, 0.950, 0.910), luma);
    rgb = mix(rgb, mix(rgb, duotone, 0.35), p);
  }
  let luma = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
  textureStore(tonemapped_out, vec2<i32>(id.xy), vec4<f32>(rgb, luma));
}