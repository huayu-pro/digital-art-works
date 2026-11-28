// Round 14 因果丝线: GPU MDL classification of the instrument event ring.
//
// Contract (shared with @tianyuan/shared-abi):
//   CAUSAL_EVENT_CAPACITY = 8192, CAUSAL_EVENT_BYTES = 64, words = 16.
//   Input word layout: 0 id, 1 seq, 2 cycle, 3 source, 4 simTime (f32 bits),
//   5 entropyBefore (f32), 6 entropyAfter (f32), 7 pointerSeq (i32),
//   8..15 reserved.
//   Output repeats words 0..7 and writes 8 kind, 9 parentId (i32),
//   10 score (f32), 11 mdlResidual (f32).
//
// The tests are the same deterministic rules as the TypeScript reference in
// CausalThreadSession.classifyEvent — no keyword colouring.

struct CausalParams {
  count: u32,
  capacity: u32,
  flags: u32,
  pad0: u32,
  direct_residual_max: f32,
  conditional_min_gain: f32,
  input_window_sec: f32,
  pad1: f32,
  parent_window: u32,
  pad2: u32,
  pad3: u32,
  pad4: u32,
};

@group(0) @binding(0) var<uniform> params: CausalParams;
@group(0) @binding(1) var<storage, read> events_in: array<u32>;
@group(0) @binding(2) var<storage, read_write> events_out: array<u32>;

const WORDS: u32 = 16u;
const KIND_INTENTIONAL: u32 = 0u;
const KIND_CONDITIONAL: u32 = 1u;
const KIND_AUTONOMOUS: u32 = 2u;

fn f32_at(word_index: u32) -> f32 {
  return bitcast<f32>(events_in[word_index]);
}

fn i32_at(word_index: u32) -> i32 {
  return bitcast<i32>(events_in[word_index]);
}

@compute @workgroup_size(64)
fn causal_classify(@builtin(global_invocation_id) gid: vec3<u32>) {
  let index = gid.x;
  if (index >= params.count) {
    return;
  }
  let base = index * WORDS;
  // Copy the raw event so the readback always carries the true input.
  for (var w = 0u; w < 8u; w = w + 1u) {
    events_out[base + w] = events_in[base + w];
  }

  let sim_time = f32_at(base + 4u);
  let before = f32_at(base + 5u);
  let after = f32_at(base + 6u);
  let pointer_seq = i32_at(base + 7u);
  let delta = after - before;
  let direct_residual = abs(delta);

  var has_input_window = false;
  let earliest = select(0u, index - params.parent_window, index > params.parent_window);
  var j = index;
  loop {
    if (j == 0u) {
      break;
    }
    j = j - 1u;
    let pb = j * WORDS;
    let p_source = events_in[pb + 3u];
    if (p_source == 0u) {
      let p_pointer = i32_at(pb + 7u);
      let p_time = f32_at(pb + 4u);
      if (pointer_seq >= 0 && p_pointer == pointer_seq) {
        has_input_window = true;
      } else if (abs(sim_time - p_time) <= params.input_window_sec) {
        has_input_window = true;
      }
    }
    if (has_input_window || j <= earliest) {
      break;
    }
  }

  var kind = KIND_AUTONOMOUS;
  var parent: i32 = -1;
  var score = 0.0;
  var residual = direct_residual;

  if (has_input_window && direct_residual <= params.direct_residual_max) {
    kind = KIND_INTENTIONAL;
    score = 1.0 - direct_residual;
  } else {
    var best_gain = 0.0;
    var best_parent: i32 = -1;
    var best_residual = direct_residual;
    var k = index;
    loop {
      if (k == 0u) {
        break;
      }
      k = k - 1u;
      let pb = k * WORDS;
      let prev_delta = f32_at(pb + 6u) - f32_at(pb + 5u);
      let cond_residual = abs(delta - prev_delta);
      let gain = direct_residual - cond_residual;
      if (gain > best_gain + 1.0e-9) {
        best_gain = gain;
        best_parent = i32(events_in[pb + 0u]);
        best_residual = cond_residual;
      }
      if (k <= earliest) {
        break;
      }
    }
    if (best_parent >= 0 && best_gain >= params.conditional_min_gain) {
      kind = KIND_CONDITIONAL;
      parent = best_parent;
      score = best_gain;
      residual = best_residual;
    }
  }

  events_out[base + 8u] = kind;
  events_out[base + 9u] = bitcast<u32>(parent);
  events_out[base + 10u] = bitcast<u32>(score);
  events_out[base + 11u] = bitcast<u32>(residual);
}
