#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

cargo build -p vm-tianyuan16 --target wasm32-unknown-unknown --release
wasm-bindgen \
  --target web \
  --out-dir packages/vm-tianyuan16/pkg \
  --out-name vm_tianyuan16 \
  target/wasm32-unknown-unknown/release/vm_tianyuan16.wasm

RUSTFLAGS="-C target-feature=+simd128" \
  cargo build -p audio-fdtd --target wasm32-unknown-unknown --release
mkdir -p packages/audio-fdtd/pkg
cp target/wasm32-unknown-unknown/release/audio_fdtd.wasm packages/audio-fdtd/pkg/audio_fdtd.wasm

cargo build -p sim-wasm --target wasm32-unknown-unknown --release
wasm-bindgen \
  --target web \
  --out-dir packages/sim-wasm/pkg \
  --out-name sim_wasm \
  target/wasm32-unknown-unknown/release/sim_wasm.wasm