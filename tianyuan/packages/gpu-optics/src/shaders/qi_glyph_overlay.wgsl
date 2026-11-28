// Round 12 Qi glyph overlay.
//
// The Qi ink field (96x64) is expanded by `QiFieldGlyphEngine` into per-screen
// cell source data: a `(rho, u, v, salt)` buffer, a logical glyph id buffer and
// a source mask. This pass turns that into the same quantization the rest of
// the pipeline uses, so the Round 12 glyphs travel through the existing RD LUT
// and MSDF atlas instead of bypassing them.
//
// The pass runs between the RD-ASCII quantization and the VM fusion, so the
// documented priority holds by construction: an explicit VM glyph or a user
// repair overwrites the Qi overlay, which in turn overwrites the RD result.

struct QuantizedCell { glyph_id: u32, angle_confidence: u32, fracture_seed: u32, cost: f32 };

@group(0) @binding(0) var<storage, read> qi_source_cells: array<f32>;
@group(0) @binding(1) var<storage, read> qi_glyph_ids: array<u32>;
@group(0) @binding(2) var<storage, read> qi_source_mask: array<u32>;
@group(0) @binding(3) var<storage, read_write> quantized: array<QuantizedCell>;

// Logical Round 12 ids are 0x100..0x19F; the physical LUT index is
// `RD_GLYPH_COUNT + (logical - 0x100)` = 2432 + (logical - 0x100).
const R12_ID_MIN: u32 = 0x100u;
const R12_ID_MAX: u32 = 0x19fu;
const R12_LUT_BASE: u32 = 2432u;
// Bit 24 of the packed angle/confidence word is the reserved "owned by Qi" flag.
const QI_FLAG: u32 = 0x01000000u;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= 256u || gid.y >= 128u) {
    return;
  }
  let cell: u32 = gid.y * 256u + gid.x;
  if (qi_source_mask[cell] == 0u) {
    return;
  }
  let logical: u32 = qi_glyph_ids[cell];
  if (logical < R12_ID_MIN || logical > R12_ID_MAX) {
    return;
  }
  // Dry ink carries no stroke: leave the RD-ASCII result untouched.
  let rho: f32 = qi_source_cells[cell * 4u];
  if (rho <= 1e-5) {
    return;
  }

  let velocity_u: f32 = qi_source_cells[cell * 4u + 1u];
  let velocity_v: f32 = qi_source_cells[cell * 4u + 2u];
  let salt: f32 = qi_source_cells[cell * 4u + 3u];
  let angle: f32 = atan2(velocity_v, velocity_u);
  let angle_q: u32 = u32(clamp(angle / 3.14159265359 + 0.5, 0.0, 1.0) * 65535.0);

  var q: QuantizedCell = quantized[cell];
  q.glyph_id = R12_LUT_BASE + (logical - R12_ID_MIN);
  q.angle_confidence = (angle_q & 0xffffu) | (q.angle_confidence & 0x00ff0000u) | QI_FLAG;
  // The Qi salt drives the stroke erosion so ink never inherits the RD seed.
  // The upper bound stays inside the exactly representable float range.
  q.fracture_seed = u32(clamp(salt, 0.0, 0.9999999) * 4294967040.0);
  quantized[cell] = q;
}
