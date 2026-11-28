// TIANYUAN-16 Memory-IS-Display optical injection and final glyph/wear fusion.
struct SceneCellOptics {
  emit_packed: vec4<u32>,
  albedo_packed: vec4<u32>,
  flags: u32,
  glyph_id: u32,
  wear: f32,
  fracture_seed: u32,
};

struct QuantizedCell {
  glyph_id: u32,
  angle_confidence: u32,
  fracture_seed: u32,
  cost: f32,
};

struct WearCell {
  wear: f32,
  fracture_seed: f32,
  padding: vec2<f32>,
};

struct VmFusionUniform {
  grid_width: u32,
  grid_height: u32,
  pc: u32,
  cycle_count: u32,
  polarity: f32,
  atten_q88: f32,
  asemic_entropy: f32,
  base_wear: f32,
  heatmap_fade_cycles: f32,
  fault_wear_boost: f32,
  _pad0: u32,
  _pad1: u32,
  // Round 15 阴阳墨浪: (origin x, origin y, front radius, capillary feather)
  // in aspect-corrected grid space.
  wave_origin: vec4<f32>,
  // (source polarity, target polarity, unused, unused)
  wave_poles: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> vm_ram: array<u32>;
@group(0) @binding(1) var<storage, read> vm_heatmap: array<u32>;
@group(0) @binding(2) var<storage, read> vm_fault: array<u32>;
@group(0) @binding(3) var<storage, read> codepoint_lut: array<u32>;
@group(0) @binding(4) var<storage, read_write> scene_optics: array<SceneCellOptics>;
@group(0) @binding(5) var<storage, read_write> quantized: array<QuantizedCell>;
@group(0) @binding(6) var<storage, read_write> wear_cells: array<WearCell>;
@group(0) @binding(7) var<uniform> uniforms: VmFusionUniform;
@group(0) @binding(8) var<storage, read> cell_wear_in: array<f32>;

const D65_0 = vec4<f32>(0.4998, 0.8668, 1.1592, 1.0769);
const D65_1 = vec4<f32>(0.9579, 0.8329, 0.7828, 0.6994);

const PAPER_0 = vec4<f32>(0.76, 0.81, 0.85, 0.88);
const PAPER_1 = vec4<f32>(0.90, 0.91, 0.91, 0.90);

const INK_0 = vec4<f32>(0.025, 0.024, 0.024, 0.025);
const INK_1 = vec4<f32>(0.027, 0.029, 0.031, 0.033);

const CINNABAR_0 = vec4<f32>(0.04, 0.04, 0.05, 0.07);
const CINNABAR_1 = vec4<f32>(0.16, 0.68, 0.82, 0.84);

const AZURITE_0 = vec4<f32>(0.18, 0.44, 0.56, 0.28);
const AZURITE_1 = vec4<f32>(0.11, 0.07, 0.06, 0.06);

const GOLD_0 = vec4<f32>(0.28, 0.31, 0.39, 0.68);
const GOLD_1 = vec4<f32>(0.86, 0.93, 0.95, 0.96);

const MAX_ALBEDO: f32 = 0.75;

fn read_ram_u16(addr: u32) -> u32 {
  let word = vm_ram[addr >> 1u];
  return (word >> ((addr & 1u) * 16u)) & 0xffffu;
}

fn read_fault_u8(addr: u32) -> u32 {
  let word = vm_fault[addr >> 2u];
  return (word >> ((addr & 3u) * 8u)) & 0xffu;
}

fn pack_spectrum(lo: vec4<f32>, hi: vec4<f32>) -> vec4<u32> {
  return vec4<u32>(
    pack2x16float(lo.xy),
    pack2x16float(lo.zw),
    pack2x16float(hi.xy),
    pack2x16float(hi.zw),
  );
}

fn cell_hash(addr: u32, word: u32, fault: u32) -> u32 {
  var x = addr ^ ((word + 1u) * 0x9e3779b1u) ^ (fault * 0x85ebca6bu);
  x = (x ^ (x >> 16u)) * 0x21f0aaadu;
  x = (x ^ (x >> 15u)) * 0x735a2d97u;
  return x ^ (x >> 15u);
}

fn material_reflectance(material_id: u32) -> array<vec4<f32>, 2> {
  switch (material_id) {
    case 1u: { return array<vec4<f32>, 2>(PAPER_0 * 0.75, PAPER_1 * 0.75); }
    case 2u: { return array<vec4<f32>, 2>(CINNABAR_0 * 0.75, CINNABAR_1 * 0.75); }
    case 3u: { return array<vec4<f32>, 2>(AZURITE_0 * 0.75, AZURITE_1 * 0.75); }
    case 4u: { return array<vec4<f32>, 2>(GOLD_0 * 0.75, GOLD_1 * 0.75); }
    // Pine-soot stone wall: authentic soot spectral curve scaled for measurable indirect bounce while remaining dark.
    default: { return array<vec4<f32>, 2>(INK_0 * 4.5, INK_1 * 4.5); }
  }
}

fn decode_vm_glyph(addr: u32, word: u32, fault: u32) -> u32 {
  if (fault != 0u && word == 0u) {
    // Crackle topology on empty cell renders Song/Braille stress glyph.
    return codepoint_lut[0x253cu];
  }
  if (addr < 0x2000u) {
    if (word == 0u) {
      return 0xffffffffu;
    }
    return word & 0x0fu;
  }
  if (addr < 0x2080u) {
    if (word == 0u) {
      return 0xffffffffu;
    }
    return word & 0x0fu;
  }
  if (addr < 0x3000u) {
    if (word == 0u) {
      return 0xffffffffu;
    }
    return codepoint_lut[0x2800u + (word & 0xffu)];
  }
  if (addr < 0x6000u) {
    let density = word & 0xffu;
    if (density < 128u) {
      return 0xffffffffu;
    }
    let is_emissive = ((word >> 11u) & 1u) != 0u;
    if (is_emissive) {
      return codepoint_lut[0x2551u];
    }
    return codepoint_lut[0x28ffu];
  }
  if (addr < 0x7c00u) {
    if (word == 0u) {
      return 0xffffffffu;
    }
    let mapped = codepoint_lut[word & 0xffffu];
    if (mapped != 0xffffffffu) {
      return mapped;
    }
    return 16u + (word % 95u);
  }
  if (word == 0u) {
    return 0xffffffffu;
  }
  return word & 0x0fu;
}

/**
 * Round 15 — 阴阳墨浪.
 *
 * `polarity_local` returns the polarity at one grid cell: the wave sweeps
 * outward from the trigger coordinate, so the material inversion travels
 * across the world instead of switching everywhere at once.
 *
 * `wave_bleed` returns the capillary halo at the front: a fibrous 生宣
 * water-mark that darkens the paper where the ink front wets it.
 */
fn polarity_local(cx: f32, cy: f32) -> f32 {
  let aspect = f32(uniforms.grid_width) / max(1.0, f32(uniforms.grid_height));
  let uv = vec2<f32>(cx / f32(uniforms.grid_width), cy / f32(uniforms.grid_height));
  let o = uniforms.wave_origin.xy;
  let d = length(vec2<f32>((uv.x - o.x) * aspect, uv.y - o.y));
  let radius = uniforms.wave_origin.z;
  let feather = max(1e-4, uniforms.wave_origin.w);
  let t = clamp((d - (radius - feather)) / (2.0 * feather), 0.0, 1.0);
  let s = t * t * (3.0 - 2.0 * t);
  return mix(uniforms.wave_poles.x, uniforms.wave_poles.y, s);
}

/** Signed distance to the wave front, in the same aspect-corrected units. */
fn wave_front_distance(cx: f32, cy: f32) -> f32 {
  let aspect = f32(uniforms.grid_width) / max(1.0, f32(uniforms.grid_height));
  let uv = vec2<f32>(cx / f32(uniforms.grid_width), cy / f32(uniforms.grid_height));
  let o = uniforms.wave_origin.xy;
  let d = length(vec2<f32>((uv.x - o.x) * aspect, uv.y - o.y));
  return d - uniforms.wave_origin.z;
}

/** Deterministic mulberry-paper fibre used by the capillary bleed. */
fn paper_fibre(cx: f32, cy: f32) -> f32 {
  let p = vec2<f32>(floor(cx), floor(cy));
  let h = fract(sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453);
  let streak = fract(sin(dot(p, vec2<f32>(3.117, 91.771))) * 24634.6345);
  return 0.62 + 0.38 * h * (0.55 + 0.45 * streak);
}

@compute @workgroup_size(8, 8)
fn inject_vm_scene(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.grid_width || id.y >= uniforms.grid_height) {
    return;
  }
  let addr = id.y * uniforms.grid_width + id.x;
  let word = read_ram_u16(addr);
  let heat = vm_heatmap[addr];
  let fault = read_fault_u8(addr);

  let heat_kind = heat & 3u;
  let heat_cycle = heat >> 2u;
  let age = select(999999u, uniforms.cycle_count - heat_cycle, uniforms.cycle_count >= heat_cycle);
  let fade = max(1.0, uniforms.heatmap_fade_cycles);
  let heat_weight = select(
    0.0,
    exp(-f32(age) / fade),
    heat_kind != 0u && f32(age) < fade * 4.0,
  );

  var emit0 = vec4<f32>(0.0);
  var emit1 = vec4<f32>(0.0);
  var albedo0 = vec4<f32>(0.0);
  var albedo1 = vec4<f32>(0.0);
  var solid = false;
  var emissive = false;
  var vm_active = false;
  var material_id = 0u;

  if (addr < 0x2000u) {
    if (addr == uniforms.pc) {
      // Live CPU PC beacon: pure physical cinnabar (HgS) emitter.
      emit0 = CINNABAR_0 * D65_0 * 6.0;
      emit1 = CINNABAR_1 * D65_1 * 6.0;
      solid = true;
      emissive = true;
      vm_active = true;
      material_id = 2u;
    } else if (heat_kind == 1u && heat_weight > 0.02) {
      emit0 = CINNABAR_0 * D65_0 * (heat_weight * 2.6);
      emit1 = CINNABAR_1 * D65_1 * (heat_weight * 2.6);
      solid = heat_weight > 0.3;
      emissive = true;
      vm_active = true;
      material_id = 2u;
    } else if (heat_kind == 3u && heat_weight > 0.02) {
      emit0 = GOLD_0 * D65_0 * (heat_weight * 2.2);
      emit1 = GOLD_1 * D65_1 * (heat_weight * 2.2);
      emissive = true;
      vm_active = true;
      material_id = 4u;
    } else if (word != 0u) {
      let mat = material_reflectance(0u);
      albedo0 = mat[0];
      albedo1 = mat[1];
      vm_active = true;
    }
  } else if (addr < 0x2080u) {
    if (heat_kind == 3u && heat_weight > 0.02) {
      // Active MMIO write: physical gold-leaf (Au) excitation.
      emit0 = GOLD_0 * D65_0 * (heat_weight * 4.0);
      emit1 = GOLD_1 * D65_1 * (heat_weight * 4.0);
      solid = heat_weight > 0.25;
      emissive = true;
      vm_active = true;
      material_id = 4u;
    } else if (word != 0u) {
      let mat = material_reflectance(4u);
      albedo0 = mat[0] * 0.45;
      albedo1 = mat[1] * 0.45;
      vm_active = true;
      material_id = 4u;
    }
  } else if (addr < 0x3000u) {
    if (word != 0u) {
      let mat = material_reflectance(3u);
      albedo0 = mat[0] * 0.35;
      albedo1 = mat[1] * 0.35;
      vm_active = true;
      material_id = 3u;
    }
  } else if (addr < 0x6000u) {
    let density = word & 0xffu;
    if (density >= 128u) {
      material_id = (word >> 8u) & 0x07u;
      let is_emit = ((word >> 11u) & 1u) != 0u;
      let intensity = f32((word >> 12u) & 0x0fu) / 15.0;
      let mat = material_reflectance(material_id);
      albedo0 = mat[0];
      albedo1 = mat[1];
      solid = true;
      vm_active = true;
      if (is_emit && intensity > 0.0) {
        var c0 = PAPER_0;
        var c1 = PAPER_1;
        if (material_id == 2u) {
          c0 = CINNABAR_0;
          c1 = CINNABAR_1;
        } else if (material_id == 3u) {
          c0 = AZURITE_0;
          c1 = AZURITE_1;
        } else if (material_id == 4u) {
          c0 = GOLD_0;
          c1 = GOLD_1;
        }
        let gain = 0.5 + 7.5 * intensity;
        emit0 = c0 * D65_0 * gain;
        emit1 = c1 * D65_1 * gain;
        emissive = true;
      }
    }
  } else if (addr < 0x7c00u) {
    if (word != 0u) {
      let mat = material_reflectance(0u);
      albedo0 = mat[0];
      albedo1 = mat[1];
      solid = word > 0x20u;
      vm_active = true;
      material_id = 0u;
    }
  } else if (word != 0u) {
    let mat = material_reflectance(0u);
    albedo0 = mat[0] * 0.5;
    albedo1 = mat[1] * 0.5;
    vm_active = true;
  }

  // Round 15: the material inversion is driven by the *local* polarity, so the
  // 阴阳墨浪 carries the world from 阳刻 to 阴拓 across the screen. There is
  // no threshold anywhere: every mix factor is continuous.
  let polarity = clamp(polarity_local(f32(id.x) + 0.5, f32(id.y) + 0.5), 0.0, 1.0);
  if (polarity > 0.0) {
    // Smooth Yin rubbing inversion: dim outer lamps (< 0.25x for Yin contrast) while keeping
    // the live CPU PC lantern and dark courtyard walls illuminated cleanly in night obsidian view.
    let emit_keep = select(1.0 - polarity * 0.78, 1.0 - polarity * 0.45, addr == uniforms.pc);
    emit0 *= emit_keep;
    emit1 *= emit_keep;
    if (!solid) {
      let yin_wall = material_reflectance(0u);
      albedo0 = mix(albedo0, yin_wall[0], polarity);
      albedo1 = mix(albedo1, yin_wall[1], polarity);
    } else {
      albedo0 *= (1.0 - polarity * 0.58);
      albedo1 *= (1.0 - polarity * 0.58);
    }
    // The ink front wets the paper: a fibrous 生宣 water-mark rides the wave.
    let front = wave_front_distance(f32(id.x) + 0.5, f32(id.y) + 0.5);
    let band = 1.0 - smoothstep(0.0, max(1e-4, uniforms.wave_origin.w * 1.6), abs(front));
    if (band > 0.0) {
      let wet = band * band * paper_fibre(f32(id.x) + 0.5, f32(id.y) + 0.5);
      let lacquer = material_reflectance(0u);
      albedo0 = mix(albedo0, lacquer[0] * 0.55, wet * 0.75);
      albedo1 = mix(albedo1, lacquer[1] * 0.55, wet * 0.75);
      emit0 += CINNABAR_0 * D65_0 * wet * 0.10;
      emit1 += CINNABAR_1 * D65_1 * wet * 0.10;
    }
  }

  if (fault != 0u) {
    emit0 += GOLD_0 * D65_0 * 0.35;
    emit1 += GOLD_1 * D65_1 * 0.35;
    vm_active = true;
  }

  albedo0 = clamp(albedo0, vec4<f32>(0.0), vec4<f32>(MAX_ALBEDO));
  albedo1 = clamp(albedo1, vec4<f32>(0.0), vec4<f32>(MAX_ALBEDO));

  var flags = 0u;
  if (solid) { flags |= 1u; }
  if (emissive) { flags |= 2u; }
  if (vm_active) { flags |= 4u; }
  if (fault != 0u) { flags |= 8u; }
  flags |= (material_id & 0x07u) << 8u;

  var out_cell: SceneCellOptics;
  out_cell.emit_packed = pack_spectrum(emit0, emit1);
  out_cell.albedo_packed = pack_spectrum(albedo0, albedo1);
  out_cell.flags = flags;
  out_cell.glyph_id = decode_vm_glyph(addr, word, fault);
  let extra_wear = clamp(cell_wear_in[addr], 0.0, 1.0);
  let wear_val = clamp(
    uniforms.base_wear + extra_wear + select(0.0, uniforms.fault_wear_boost, fault != 0u),
    0.0,
    1.0,
  );
  out_cell.wear = wear_val;
  out_cell.fracture_seed = cell_hash(addr, word, fault);
  scene_optics[addr] = out_cell;
}

@compute @workgroup_size(8, 8)
fn fuse_vm_glyphs(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.grid_width || id.y >= uniforms.grid_height) {
    return;
  }
  let addr = id.y * uniforms.grid_width + id.x;
  let optics = scene_optics[addr];
  let is_solid = (optics.flags & 1u) != 0u;
  let is_emissive = (optics.flags & 2u) != 0u;
  let is_vm_active = (optics.flags & 4u) != 0u;
  let is_faulted = (optics.flags & 8u) != 0u;

  if (is_vm_active && optics.glyph_id != 0xffffffffu) {
    var q = quantized[addr];
    q.glyph_id = optics.glyph_id;
    q.fracture_seed = optics.fracture_seed;
    // An explicit VM glyph clears the Round 12 Qi flag: the dynamic asemic
    // slots share the 2432..2559 id range with the Round 12 glyphs.
    q.angle_confidence = q.angle_confidence & 0x00ffffffu;
    quantized[addr] = q;
  }

  var w: WearCell;
  w.wear = optics.wear;
  w.fracture_seed = bitcast<f32>(select(quantized[addr].fracture_seed, optics.fracture_seed, is_vm_active));
  w.padding = vec2<f32>(
    select(0.0, 1.0, is_faulted),
    select(select(0.0, 1.0, is_solid), 2.0, is_emissive),
  );
  wear_cells[addr] = w;
}
