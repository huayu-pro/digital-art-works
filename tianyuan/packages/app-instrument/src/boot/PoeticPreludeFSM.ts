import { smootherstep } from "@tianyuan/gpu-physics";
import { MMIO, SPATIAL_VM_COLS, SPATIAL_VM_ROWS, SpatialMaterial, packSpatialWallWord } from "@tianyuan/shared-abi";

/**
 * Round 13 poetic prelude ("启卷序幕").
 *
 * The first screen is the living instrument itself under a borderless title
 * drawn by the inline HTML. Any glide, tap, key or wheel dissolves it into a
 * 3.2 s causal unfurl: a huangzhong chime sounds, the hall lights its first
 * cinnabar lantern, then the solar-term epigraphy resolves from asemic script
 * into clear Song type. A second discrete input during the unfurl skips the
 * rest and hands the instrument over at once.
 *
 * DOM-free. `update()` fills one reused envelope, so the frame loop allocates
 * nothing; `PreludeVeil` performs the RAM side of the unfurl through a port.
 */

export type PreludePhase = "PRELUDE" | "UNFURLING" | "ACTIVE";
export type PreludeInputKind = "pointer" | "key" | "wheel";
export type PreludeInputResult = "dissolve" | "skip" | "none";

export const PRELUDE_UNFURL_SEC = 3.2;
/** Accumulated pointer travel (CSS px) that counts as a deliberate glide. */
export const PRELUDE_GLIDE_DISSOLVE_PX = 24;

/** Unfurl timeline, seconds after the dissolve. */
export const PRELUDE_TIMELINE = Object.freeze({
  /** The inline title, epigraph and ring fade out over [0, titleFadeEnd]. */
  titleFadeEnd: 1.4,
  /** The first cinnabar lantern is relit. */
  firstLantern: 0.9,
  /** The remaining lanterns are relit across this window, nearest first. */
  lanternsStart: 1.4,
  lanternsEnd: 2.0,
  /** WAVE_EMIT strikes start sounding. */
  excitations: 1.0,
  /** Asemic script resolves into Song type across this window. */
  asemicStart: 1.2,
  asemicEnd: PRELUDE_UNFURL_SEC,
  /** The editorial guide (spine, status string, compass, vernier) fades in. */
  guideStart: 2.4,
  guideEnd: PRELUDE_UNFURL_SEC,
});

export interface PreludeEnvelope {
  phase: PreludePhase;
  /** Seconds since the dissolve; 0 during the prelude, the full span once active. */
  unfurlSec: number;
  /** Opacity of the inline HTML prelude. */
  preludeOpacity: number;
  /** Opacity of the editorial guide layer. */
  guideOpacity: number;
  /** 0 = asemic epigraphy, 1 = clear Song type. */
  asemicProgress: number;
  /** Whether the first cinnabar lantern is lit. */
  firstLanternLit: boolean;
  /** Fraction of the remaining lanterns that are lit. */
  lanternProgress: number;
  /** Whether VM WAVE_EMIT strikes may reach the acoustic engine. */
  excitationsEnabled: boolean;
  /** One-shot: the huangzhong chime sounds on this frame. */
  chimeDue: boolean;
  /** One-shot: the instrument became fully active on this frame. */
  becameActive: boolean;
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export interface PoeticPreludeOptions {
  /** Start already active (polyglot cold restore, `?prelude=off`). */
  readonly startActive?: boolean;
}

export class PoeticPreludeFSM {
  private phaseValue: PreludePhase;
  private dissolvedAtMs = 0;
  private glideAccumulatedPx = 0;
  private chimePending = false;
  private activePending = false;
  private readonly envelope: PreludeEnvelope;

  public constructor(options: PoeticPreludeOptions = {}) {
    this.phaseValue = options.startActive === true ? "ACTIVE" : "PRELUDE";
    this.envelope = {
      phase: this.phaseValue,
      unfurlSec: 0,
      preludeOpacity: 1,
      guideOpacity: 0,
      asemicProgress: 0,
      firstLanternLit: false,
      lanternProgress: 0,
      excitationsEnabled: false,
      chimeDue: false,
      becameActive: false,
    };
    if (this.phaseValue === "ACTIVE") this.activePending = true;
  }

  public get phase(): PreludePhase {
    return this.phaseValue;
  }

  public get isActive(): boolean {
    return this.phaseValue === "ACTIVE";
  }

  /** Accumulated glide distance; a deliberate glide dissolves the prelude. */
  public notePointerMove(distancePx: number, nowMs: number): PreludeInputResult {
    if (this.phaseValue !== "PRELUDE" || !Number.isFinite(distancePx) || distancePx <= 0) return "none";
    this.glideAccumulatedPx += distancePx;
    if (this.glideAccumulatedPx < PRELUDE_GLIDE_DISSOLVE_PX) return "none";
    this.dissolve(nowMs);
    return "dissolve";
  }

  /** A tap, key or wheel: dissolves the prelude, or skips an unfurl in progress. */
  public noteDiscreteInput(nowMs: number, _kind: PreludeInputKind): PreludeInputResult {
    if (this.phaseValue === "PRELUDE") {
      this.dissolve(nowMs);
      return "dissolve";
    }
    if (this.phaseValue === "UNFURLING") {
      this.skip(nowMs);
      return "skip";
    }
    return "none";
  }

  /** Begins the unfurl; returns false when already dissolved. */
  public dissolve(nowMs: number): boolean {
    if (this.phaseValue !== "PRELUDE") return false;
    this.phaseValue = "UNFURLING";
    this.dissolvedAtMs = nowMs;
    this.chimePending = true;
    return true;
  }

  /** Jumps straight to the active instrument (second tap, flight, debug step). */
  public skip(nowMs: number): boolean {
    if (this.phaseValue === "ACTIVE") return false;
    if (this.phaseValue === "PRELUDE") {
      this.dissolvedAtMs = nowMs;
      this.chimePending = true;
    }
    this.phaseValue = "ACTIVE";
    this.activePending = true;
    return true;
  }

  /** A restored polyglot scroll replaces the whole machine: no chime, no veil. */
  public adoptRestoredState(): void {
    if (this.phaseValue !== "ACTIVE") this.activePending = true;
    this.phaseValue = "ACTIVE";
    this.chimePending = false;
  }

  public update(nowMs: number): PreludeEnvelope {
    const e = this.envelope;
    e.chimeDue = this.chimePending;
    this.chimePending = false;
    if (this.phaseValue === "UNFURLING" && (nowMs - this.dissolvedAtMs) / 1000 >= PRELUDE_UNFURL_SEC) {
      this.phaseValue = "ACTIVE";
      this.activePending = true;
    }
    e.becameActive = this.activePending;
    this.activePending = false;
    e.phase = this.phaseValue;
    if (this.phaseValue === "PRELUDE") {
      e.unfurlSec = 0;
      e.preludeOpacity = 1;
      e.guideOpacity = 0;
      e.asemicProgress = 0;
      e.firstLanternLit = false;
      e.lanternProgress = 0;
      e.excitationsEnabled = false;
      return e;
    }
    const t = this.phaseValue === "ACTIVE" ? PRELUDE_UNFURL_SEC : Math.max(0, (nowMs - this.dissolvedAtMs) / 1000);
    const tl = PRELUDE_TIMELINE;
    e.unfurlSec = t;
    e.preludeOpacity = 1 - smoothstep(0, tl.titleFadeEnd, t);
    e.guideOpacity = smoothstep(tl.guideStart, tl.guideEnd, t);
    e.asemicProgress = smootherstep(tl.asemicStart, tl.asemicEnd, t);
    e.firstLanternLit = t >= tl.firstLantern;
    e.lanternProgress = smoothstep(tl.lanternsStart, tl.lanternsEnd, t);
    e.excitationsEnabled = t >= tl.excitations;
    return e;
  }
}

/** RAM access the veil needs; the VM's `readWord` / `patchWord` satisfy it. */
export interface PreludeRamPort {
  readWord(address: number): number;
  patchWord(address: number, value: number): void;
}

const FIELD_BASE = 0x3000;
const FIELD_WORDS = SPATIAL_VM_ROWS * SPATIAL_VM_COLS;
const FIELD_FIRST_ROW = FIELD_BASE >> 8;
/** Bit layout comes from the one spatial word packer in shared-abi. */
const EMISSIVE_BIT = packSpatialWallWord(0, SpatialMaterial.PINE_SOOT_INK, true, 0);
const MATERIAL_MASK = packSpatialWallWord(0, 0x07 as SpatialMaterial, false, 0);
const CINNABAR_BITS = packSpatialWallWord(0, SpatialMaterial.CINNABAR_HGS, false, 0);
const ASEMIC_VEILED = 0xffff;
/** Discrete asemic steps: each differs by far more than the 512-word re-morph threshold. */
export const PRELUDE_ASEMIC_STEPS = 16;
/** The hall's optical centre (screen cell) the first lantern is chosen near. */
const HALL_CENTRE_X = 128;
const HALL_CENTRE_Y = 72;

/**
 * RAM side of the unfurl. At boot completion the lit lanterns (emissive
 * spatial words) are dimmed and the epigraphy is veiled in asemic script;
 * during the unfurl they come back in causal order, and once active every
 * concealed word is restored. A word the user or VM changed in the meantime
 * is left alone, and an asemic value written by someone else ends the ramp.
 */
export class PreludeVeil {
  private readonly addresses = new Uint16Array(FIELD_WORDS);
  private readonly words = new Uint16Array(FIELD_WORDS);
  private count = 0;
  private firstCount = 0;
  private relit = 0;
  private clearAsemic = 0;
  private lastAsemicWritten = -1;
  private asemicOwned = false;
  private concealed = false;

  public get isConcealed(): boolean {
    return this.concealed;
  }

  public get lanternCount(): number {
    return this.count;
  }

  public get firstLanternCount(): number {
    return this.firstCount;
  }

  public get relitCount(): number {
    return this.relit;
  }

  /** Whether the boot kernel has written any lit lantern yet. */
  public hasEmissive(port: PreludeRamPort): boolean {
    for (let i = 0; i < FIELD_WORDS; i += 1) {
      if ((port.readWord(FIELD_BASE + i) & EMISSIVE_BIT) !== 0) return true;
    }
    return false;
  }

  /** Dims every lantern and veils the epigraphy; returns false if already concealed. */
  public conceal(port: PreludeRamPort): boolean {
    if (this.concealed) return false;
    const emissive = new Uint8Array(FIELD_WORDS);
    let seed = -1;
    let seedIsCinnabar = false;
    let seedDistance = Infinity;
    for (let i = 0; i < FIELD_WORDS; i += 1) {
      const word = port.readWord(FIELD_BASE + i);
      if ((word & EMISSIVE_BIT) === 0) continue;
      emissive[i] = 1;
      const cinnabar = (word & MATERIAL_MASK) === CINNABAR_BITS;
      const dx = (i & 0xff) - HALL_CENTRE_X;
      const dy = FIELD_FIRST_ROW + (i >> 8) - HALL_CENTRE_Y;
      const distance = dx * dx + dy * dy;
      if ((cinnabar && !seedIsCinnabar) || (cinnabar === seedIsCinnabar && distance < seedDistance)) {
        seed = i;
        seedIsCinnabar = cinnabar;
        seedDistance = distance;
      }
    }
    this.count = 0;
    this.firstCount = 0;
    this.relit = 0;
    if (seed >= 0) {
      // The first lantern is the 8-connected emissive component of the seed
      // (same material class), so a lamp lights as one flame, not one cell.
      const queue = new Int32Array(FIELD_WORDS);
      let head = 0;
      let tail = 0;
      const seedWord = port.readWord(FIELD_BASE + seed);
      const seedMaterial = seedWord & MATERIAL_MASK;
      queue[tail++] = seed;
      emissive[seed] = 2;
      while (head < tail) {
        const cell = queue[head++] ?? 0;
        this.pushConcealed(port, cell);
        const cx = cell & 0xff;
        const cy = cell >> 8;
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const nx = cx + ox;
            const ny = cy + oy;
            if (nx < 0 || nx >= SPATIAL_VM_COLS || ny < 0 || ny >= SPATIAL_VM_ROWS) continue;
            const n = (ny << 8) | nx;
            if (emissive[n] !== 1) continue;
            if ((port.readWord(FIELD_BASE + n) & MATERIAL_MASK) !== seedMaterial) continue;
            emissive[n] = 2;
            queue[tail++] = n;
          }
        }
      }
      this.firstCount = this.count;
      // The rest light outward from the first flame, nearest first.
      const sx = seed & 0xff;
      const sy = seed >> 8;
      const rest: number[] = [];
      for (let i = 0; i < FIELD_WORDS; i += 1) if (emissive[i] === 1) rest.push(i);
      rest.sort((a, b) => {
        const da = ((a & 0xff) - sx) ** 2 + ((a >> 8) - sy) ** 2;
        const db = ((b & 0xff) - sx) ** 2 + ((b >> 8) - sy) ** 2;
        return da - db || a - b;
      });
      for (const cell of rest) this.pushConcealed(port, cell);
    }
    this.clearAsemic = port.readWord(MMIO.ASEMIC_ENTROPY);
    port.patchWord(MMIO.ASEMIC_ENTROPY, ASEMIC_VEILED);
    this.lastAsemicWritten = ASEMIC_VEILED;
    this.asemicOwned = true;
    this.concealed = true;
    return true;
  }

  private pushConcealed(port: PreludeRamPort, cell: number): void {
    const address = FIELD_BASE + cell;
    const word = port.readWord(address);
    this.addresses[this.count] = address;
    this.words[this.count] = word;
    this.count += 1;
    port.patchWord(address, word & ~EMISSIVE_BIT & 0xffff);
  }

  /** Advances the relighting and the asemic ramp; returns true if RAM changed. */
  public update(port: PreludeRamPort, envelope: PreludeEnvelope): boolean {
    if (!this.concealed) return false;
    if (envelope.phase === "ACTIVE") return this.finish(port);
    if (envelope.phase !== "UNFURLING") return false;
    let changed = false;
    let target = envelope.firstLanternLit ? this.firstCount : 0;
    if (envelope.firstLanternLit) target += Math.floor(envelope.lanternProgress * (this.count - this.firstCount));
    while (this.relit < target) {
      changed = this.relightAt(port, this.relit) || changed;
      this.relit += 1;
    }
    if (this.asemicOwned) {
      const current = port.readWord(MMIO.ASEMIC_ENTROPY);
      if (current !== this.lastAsemicWritten) {
        this.asemicOwned = false;
      } else {
        const step = Math.floor(clamp01(envelope.asemicProgress) * PRELUDE_ASEMIC_STEPS);
        const value = Math.round(ASEMIC_VEILED + ((this.clearAsemic - ASEMIC_VEILED) * step) / PRELUDE_ASEMIC_STEPS);
        if (value !== current) {
          port.patchWord(MMIO.ASEMIC_ENTROPY, value);
          this.lastAsemicWritten = value;
          changed = true;
        }
      }
    }
    return changed;
  }

  private relightAt(port: PreludeRamPort, index: number): boolean {
    const address = this.addresses[index] ?? 0;
    const word = this.words[index] ?? 0;
    if (port.readWord(address) !== (word & ~EMISSIVE_BIT & 0xffff)) return false;
    port.patchWord(address, word);
    return true;
  }

  /** Restores everything still concealed; returns true if RAM changed. */
  public finish(port: PreludeRamPort): boolean {
    if (!this.concealed) return false;
    let changed = false;
    while (this.relit < this.count) {
      changed = this.relightAt(port, this.relit) || changed;
      this.relit += 1;
    }
    if (this.asemicOwned && port.readWord(MMIO.ASEMIC_ENTROPY) === this.lastAsemicWritten) {
      port.patchWord(MMIO.ASEMIC_ENTROPY, this.clearAsemic);
      changed = true;
    }
    this.asemicOwned = false;
    this.concealed = false;
    return changed;
  }

  /** Drops the veil without touching RAM (the whole machine was replaced). */
  public release(): void {
    this.concealed = false;
    this.asemicOwned = false;
    this.count = 0;
    this.firstCount = 0;
    this.relit = 0;
  }
}
