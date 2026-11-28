# AGENT.md — 《天元》(TIANYUAN) Autonomous Engineering Constitution

## 1. Project Identity & Ontological Law
`TIANYUAN` (`《天元》`) is a browser-native, self-hosting computational ASCII monument running on WebGPU (WGSL), Rust/WASM (SIMD + Threads), and AudioWorklet.

Core ontological invariant:
- **Memory IS Display**: The 64 KB linear address space (32,768 × 16-bit words) of the `TIANYUAN-16` virtual machine maps 1:1 to the `256 × 128` logical character matrix on screen.
- **Geometry IS Acoustics**: Dense ASCII walls on screen serve directly as Neumann reflective boundaries for a live 2D FDTD acoustic wave PDE whose sampled pressure field outputs raw PCM audio.
- **Physics IS Continuous**: No toy particles, no gamified metaphors, no static sprites. Every visual phenomenon derives from Radiance Cascades global illumination, 8-band physical pigment spectra, MLS-MPM continuum mechanics, Split-Step Fourier 2D TDSE quantum evolution, 16-channel Neural Cellular Automata, and 4D $SO(4)$ / Schwarzschild geometry.

---

## 2. Mandatory Monorepo Layout & Acyclic Dependency DAG

```text
tianyuan/
├── AGENT.md
├── package.json                  # pnpm workspace root + unified scripts
├── pnpm-workspace.yaml
├── turbo.json
├── Cargo.toml                    # Rust workspace root (wasm32-unknown-unknown)
├── packages/
│   ├── shared-abi/               # Zero-dep binary ABI, MMIO map, constants (TS + Rust crate)
│   ├── vm-tianyuan16/            # Rust WASM 16-bit self-hosting VM, ASM/DISASM, boot.asm
│   ├── gpu-optics/               # WebGPU/WebGL2 Radiance Cascades, 8-band spectral, RD-ASCII, MSDF+Wear
│   ├── gpu-physics/              # WebGPU MLS-MPM, 2D FFT TDSE, SO(4) 4D SDF, Schwarzschild RK4
│   ├── gpu-nca/                  # WebGPU 16-ch NCA compute, PyTorch trainer, IDS Asemic generator
│   ├── audio-fdtd/               # Rust WASM SIMD 2D FDTD acoustic PDE + AudioWorklet raw PCM
│   ├── formal-lang/              # Untyped λ-calculus, Song Tian-Yuan algebra, inline ASM compiler
│   ├── host-bus/                 # URL IRQ bus, clipboard forge, BroadcastChannel multi-window, MediaPipe CV
│   ├── edge-fabric/              # Cloudflare Workers + Durable Objects CRDT shared memory (0x6000..0x7BFF)
│   └── app-instrument/           # Vite host, 4-mode scientific HUD, Braille scopes, time-travel, Polyglot export
├── tools/
│   ├── msdf-pipeline/            # Offline 6-era MSDF atlas + 8x16 glyph feature moment generator
│   └── nca-trainer/              # PyTorch damage-pool NCA training & binary weight quantization script
└── tests/
    ├── e2e/                      # Playwright headless Chromium WebGPU visual/roundtrip/soak tests
    └── bench/                    # Microbenchmarks for VM, FDTD SIMD, FFT unitarity, MPM conservation
```

Strict DAG rule: `shared-abi` has zero internal dependencies. No circular imports between packages. All cross-language structs MUST originate from `packages/shared-abi`.

---

## 3. Shared Binary ABI & Memory Map Contract

### 3.1 Cross-Origin Isolation (Mandatory for `SharedArrayBuffer` & WASM Threads)
Every dev server, preview server, and production Cloudflare header MUST serve:
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`

### 3.2 `TIANYUAN-16` Linear Address Space (64 KB = 32,768 Words `0x0000..0x7FFF`)
Screen coordinate bijection: `x = addr & 0xFF` (`0..255`), `y = (addr >> 8) & 0x7F` (`0..127`).

| Word Range | Size | Region | Ownership & Live Coupling |
| :--- | :--- | :--- | :--- |
| `0x0000..0x1FFF` | 8K W | Boot Kernel & Live Bytecode | Executed by VM; PC trace feeds `AccessHeatmap` |
| `0x2000..0x207F` | 128 W | Hardware MMIO Registers | Direct control of Optics, 4D $SO(4)$, TDSE, FDTD, NCA, Asemic |
| `0x2080..0x2FFF` | 3968 W | Instrument & Scope Scratch | Braille oscilloscope framebuffers & debugger breakpoints |
| `0x3000..0x5FFF` | 12K W | Spatial Field Coupling | Wall acoustic reflectance $R_{ij}$, TDSE barrier $V_{ij}$, NCA mask |
| `0x6000..0x7BFF` | 7K W | Epigraphy Heap / CRDT Segment | Classical texts, Asemic morph targets, Cloudflare LWW-CRDT sync |
| `0x7C00..0x7EFF` | 768 W | Hardware Call Stack | Grows downward from `0x7EFF`; overflow triggers `CRACKLE_FAULT` |
| `0x7F00..0x7FFF` | 256 W | Interrupt Vector Table (IVT) | Fault handlers, URL IRQ vectors, timer & measure traps |

### 3.3 Mandatory MMIO Register Map (`0x2000..0x203F`)
- `0x2000`: `OPTICS_CASCADE_ATTEN` (Q8.8) — Radiance Cascades distance attenuation
- `0x2001..0x2006`: `SO4_OMEGA_XY / XZ / XW / YZ / YW / ZW` (signed Q4.12 rad/s)
- `0x2007`: `SO4_W_SLICE` (signed Q4.12 hyperplane $w$ offset)
- `0x2008`: `SCALE_LOG10` (signed Q8.8, spans `-6.0` Quantum to `+6.0` Relativistic)
- `0x2009`: `TDSE_HBAR_EFF` (Q8.8 effective $\hbar$)
- `0x200A`: `ASEMIC_ENTROPY` (`0x0000` authentic text → `0xFFFF` pure Xu Bing-style asemic glyphs)
- `0x200B`: `FDTD_WAVE_C` (Q8.8, clamped strictly by CFL $\lambda \le 0.6929$)
- `0x200C`: `FDTD_DAMPING` (Q8.8 damping coefficient $\gamma$)
- `0x200D`: `POLARITY_INVERT` (`0x0000` Yang paper/ink → `0xFFFF` Yin rubbing/void-matter inversion)
- `0x200E`: `INTERCALARY_DRIFT_LO` (read-only low 16 bits of accumulated floating-point remainder reservoir)
- `0x200F`: `INTERCALARY_DRIFT_HI` (read-only high 16 bits + overflow phase flag)
- `0x2010..0x2017`: Host read-only inputs (`POINTER_X`, `POINTER_Y`, `POINTER_BTN`, `KEY_MASK`, `MIC_RMS`, `HEAD_DX`, `HEAD_DY`, `HEAD_DZ`)
- `0x2020..0x203F`: 16 Acoustic Excitation Channels (`word[2k] = [inst:4b | lu_idx:6b | oct:3b | trigger:1b | vel:2b]`, `word[2k+1] = [posY:8b | posX:8b]`)

### 3.4 WGSL / Rust Alignment Rules
- All GPU storage structs MUST be `16-byte` aligned (`#[repr(C, align(16))]` in Rust, explicit `_pad` fields in WGSL).
- Every cross-boundary struct MUST have a compile-time `const_assert_eq!(std::mem::size_of::<T>(), EXPECTED_BYTES)` in Rust AND a runtime byte-layout check test in Vitest.

---

## 4. Spectral Colorimetry & Typographic Discipline

- Working color space: **8-band Spectral Radiance** (`380, 430, 480, 530, 580, 630, 680, 730 nm`) integrated via precomputed CIE 1931 2° standard observer matrix → Linear Rec.2020 → luminance-preserving gamut compression → Rec.709 → **AgX** (inset / log₂ / contrast / outset + look) → sRGB output. The 4D SO(4) and Schwarzschild 4K direct-output shaders share the same AgX path; ACES is no longer the display transform.
- Reference mineral reflectance curves (defined as exact `const [f32; 8]` tables in `packages/shared-abi/src/spectra.ts`):
  - `XUAN_PAPER`: `[0.76, 0.81, 0.85, 0.88, 0.90, 0.91, 0.91, 0.90]` (warm unbleached mulberry paper)
  - `PINE_SOOT_INK`: `[0.025, 0.024, 0.024, 0.025, 0.027, 0.029, 0.031, 0.033]`
  - `CINNABAR_HGS`: `[0.04, 0.04, 0.05, 0.07, 0.16, 0.68, 0.82, 0.84]` (sharp semiconductor band-edge ~610 nm)
  - `AZURITE_CUCO3`: `[0.18, 0.44, 0.56, 0.28, 0.11, 0.07, 0.06, 0.06]` (peak ~465 nm)
  - `GOLD_LEAF_AU`: `[0.28, 0.31, 0.39, 0.68, 0.86, 0.93, 0.95, 0.96]`
- Strict typographic grid: half-width ASCII/box-drawing/Braille = 1 column; full-width CJK/Asemic = exact 2 columns. Zero sub-pixel drift across `1x` to `10,000x` MSDF zoom.
- Aesthetic prohibition: zero rounded cards, zero drop-shadow buttons, zero onboarding modals, zero Matrix-green themes, zero cartoonish/game-jam icons.

---

## 5. Quantitative Performance & Numerical Budgets

| Subsystem | Hard Budget | Numerical / Stability Invariant |
| :--- | :--- | :--- |
| Full Frame (3840×2160) | `<= 16.0 ms` (60 FPS) | `<= 10` Draw Calls; VRAM `<= 320 MB` |
| `TIANYUAN-16` VM (65,536 cycles/frame) | `<= 1.2 ms` | Zero heap allocation; bit-exact determinism |
| Radiance Cascades (4 cascades) + RD-ASCII | `<= 6.5 ms` | Zero temporal Monte Carlo noise on static frames |
| 2D FDTD Acoustic PDE (128-sample block) | `<= 1.8 ms` | CFL $\lambda \le 0.6929$; zero XRuns; 0 heap allocs |
| MLS-MPM (131,072 pts) + 2D FFT TDSE (256²) | `<= 3.8 ms` | TDSE $\|\sum|\psi|^2 \Delta A - 1\| < 10^{-4}$ over 5k steps |
| 16-ch WebGPU NCA (`160×90` grid) | `<= 0.6 ms` | 50% damage IoU recovery `>= 0.82` in 240 steps |
| Main DOM / Memory Hygiene | `<= 32` DOM nodes | 30-min soak JS Heap delta `< 4 MB` |

---

## 6. Agent Execution Protocol & Anti-Degradation Rules

Before editing ANY code, the agent MUST follow this exact loop:
1. **READ FIRST**: Inspect `packages/shared-abi` and relevant RFC contracts before creating/modifying files. Never invent duplicate constants.
2. **NO SILENT DOWNGRADES**: If a shader, WASM SIMD intrinsic, or numerical solver fails to compile or runs slowly, **fix the root algorithm**. It is STRICTLY FORBIDDEN to silently swap Radiance Cascades for Gaussian blur, FDTD for Biquad reverb, TDSE for Perlin noise, MLS-MPM for Euler particles, or `TIANYUAN-16` boot assembly for hardcoded JS loops.
3. **ZERO PLACEHOLDERS**: Never leave `TODO`, `FIXME`, `unimplemented!()`, `stub`, or fake hardcoded arrays where computed tables are mandated.
4. **DETERMINISM**: `Math.random()` is banned repository-wide (enforced via ESLint rule `no-restricted-properties`). All stochasticity uses `packages/shared-abi` `PCG64` / `Xoshiro256++`. All truncated residuals feed `INTERCALARY_DRIFT`.
5. **HOT-LOOP ALLOCATION AUDIT**: Inside `tick()`, `render()`, and `AudioWorkletProcessor.process()`, pre-allocate all buffers at init time.
6. **GATE BEFORE HANDOFF**: A round is ONLY complete when EVERY verification command listed in that round passes with exit code `0` and all numerical assertions hold.

---

## 7. Standard Toolchain & Verification Commands

- Install & link workspace: `pnpm install`
- Build all Rust WASM targets (with SIMD + Atomics): `pnpm run build:wasm`
- Type-check all TS packages: `pnpm run typecheck`
- Lint (includes `Math.random` ban & WGSL syntax validation via `naga`): `pnpm run lint`
- Rust unit & numerical tests: `cargo test --workspace --release`
- TypeScript unit tests: `pnpm run test:unit`
- Headless Chromium WebGPU E2E & soak tests: `pnpm run test:e2e`
- Full CI gate: `pnpm run verify:all`
