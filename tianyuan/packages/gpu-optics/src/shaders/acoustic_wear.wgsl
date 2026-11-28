// Round 12 pressure-driven acoustic wear.
//
// A 16-byte-per-cell sidecar (scratch, pressure, seed, flags) is rebuilt from
// the full-resolution FDTD pressure field. Four hashed crack directions are
// tested per cell with a Gaussian main peak; silent pressure is exactly zero.
// This mirrors packages/gpu-optics/src/AcousticWear.ts bit-for-bit in intent.

struct AcousticWearParams {
  gridWidth: u32,
  gridHeight: u32,
  screenWidth: u32,
  screenHeight: u32,
  frameIndex: u32,
  salt: u32,
  pixelSize: f32,
  cocT: f32,
  impulseEnvelope: f32,
  intensity: f32,
  pressureThreshold: f32,
  exposure: f32,
  apertureRadius: f32,
  fNumber: f32,
  _pad0: f32,
  _pad1: f32,
};

@group(0) @binding(0) var<uniform> params: AcousticWearParams;
@group(0) @binding(1) var<storage, read> pressureField: array<f32>;
@group(0) @binding(2) var<storage, read_write> sidecar: array<u32>;

fn hash32(a: u32, b: u32, salt: u32) -> u32 {
  var h: u32 = (a * 0x27d4eb2du) ^ (b * 0x165667b1u) ^ (salt * 0x9e3779b1u);
  h = h ^ (h >> 15u);
  h = h * 0x85ebca6bu;
  h = h ^ (h >> 13u);
  h = h * 0xc2b2ae35u;
  h = h ^ (h >> 16u);
  return h;
}

fn hashUnit(a: u32, b: u32, salt: u32) -> f32 {
  return f32(hash32(a, b, salt)) / 4294967295.0;
}

fn acousticBell(distance: f32, pixelSize: f32) -> f32 {
  let sigma: f32 = max(1e-6, pixelSize * 0.09);
  let t: f32 = distance / sigma;
  return exp(-2.0 * t * t);
}

fn crackDistance(seed: u32, direction: u32, localX: f32, localY: f32) -> f32 {
  let angle: f32 = hashUnit(seed, direction, 0x85ebca6bu) * 6.28318530718;
  let offset: f32 = (hashUnit(seed, direction, 0x27d4eb2du) - 0.5) * 0.6;
  let nx: f32 = -sin(angle);
  let ny: f32 = cos(angle);
  return abs(localX * nx + localY * ny + offset);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.screenWidth || gid.y >= params.screenHeight) {
    return;
  }
  let sx: u32 = gid.x;
  let sy: u32 = gid.y;
  let gx: u32 = min(params.gridWidth - 1u, (sx * params.gridWidth) / params.screenWidth);
  let gy: u32 = min(params.gridHeight - 1u, (sy * params.gridHeight) / params.screenHeight);
  let pressure: f32 = pressureField[gy * params.gridWidth + gx];
  let cell: u32 = sy * params.screenWidth + sx;
  let seed: u32 = hash32(sx, sy, params.salt);

  let localX: f32 = (f32(sx & 7u) - 3.5) * params.pixelSize;
  let localY: f32 = (f32(sy & 15u) - 7.5) * params.pixelSize;

  let magnitude: f32 = abs(pressure) + params.impulseEnvelope * 0.05;
  var scratch: f32 = 0.0;
  if (magnitude >= params.pressureThreshold) {
    var best: f32 = 0.0;
    for (var d: u32 = 0u; d < 4u; d = d + 1u) {
      let distance: f32 = crackDistance(seed, d, localX, localY);
      let value: f32 = acousticBell(distance, params.pixelSize);
      best = max(best, value);
    }
    let gain: f32 = min(1.0, log2(1.0 + magnitude * 4096.0) * 0.2);
    scratch = best * gain * params.intensity * (1.0 - clamp(params.cocT, 0.0, 1.0));
  }

  let base: u32 = cell * 4u;
  sidecar[base + 0u] = bitcast<u32>(scratch);
  sidecar[base + 1u] = bitcast<u32>(pressure);
  sidecar[base + 2u] = seed;
  var flags: u32 = 0u;
  if (scratch > 0.0) {
    flags = flags | 1u;
  }
  if (params.impulseEnvelope > 0.0) {
    flags = flags | 2u;
  }
  sidecar[base + 3u] = flags;
}
