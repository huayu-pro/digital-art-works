/**
 * Strict Type Contracts for 《流曦体 / LUMAIA 3.0》 Live Optical-Relief Zero-Font Engine.
 *
 * Normalized glyph box:
 *   x in [0, advanceWidth]
 *   y in [0, 100]  (ascender = 8, capTop = 14, baseline = 92, descender = 114)
 */

export interface CubicStroke {
  /** Start anchor in normalized glyph coordinates. */
  p0: [number, number];
  /** First cubic Bézier handle. */
  c1: [number, number];
  /** Second cubic Bézier handle. */
  c2: [number, number];
  /** End anchor in normalized glyph coordinates. */
  p3: [number, number];
  /** Relative ribbon weight multiplier (default 1.0). */
  weightScale?: number;
  /** Start terminal fullness in [0.35, 1.0] (warm droplet start, NEVER 0.0 needle spike). */
  taperStart?: number;
  /** End terminal fullness in [0.35, 1.0] (warm droplet end, NEVER 0.0 needle spike). */
  taperEnd?: number;
  /** Stagger order in [0.0, 1.0] for continuous topological light-ribbon unfurling. */
  phaseOrder: number;
}

export type LightBeadColorRole = 'saffron' | 'persimmon' | 'cerulean' | 'camellia';

export interface LightBeadAccent {
  x: number;
  y: number;
  /** Radius in normalized glyph units (2.8..5.2). */
  radius: number;
  colorRole: LightBeadColorRole;
}

export interface GlyphDefinition {
  char: string;
  advanceWidth: number;
  strokes: CubicStroke[];
  beads?: LightBeadAccent[];
  /** Optional flag for CJK hero glyphs to use airy internal counter width tuning. */
  isCJK?: boolean;
}

export type KerningTable = Record<string, number>;

export type TextAlign = 'left' | 'center' | 'right';

/**
 * Material classes encoded into uSceneOpticalA.a (multiplied by sub-pixel coverage):
 *   0.25 = translucent refractive liquid-crystal glyph
 *   0.75 = soft global-illumination word emitter
 *   1.00 = saturated luminous pearl accent bead
 */
export type OpticalMaterialClass = 0.25 | 0.75 | 1.0;

/** Linear Display-P3 or linear sRGB RGB triplet matching the active WebGL2 drawing buffer. */
export type LinearRgb = readonly [number, number, number];

/** Smooth local fluid displacement sampler returning pixel-space offset (dxPx, dyPx). */
export type FluidDisplacementSampler = (
  worldX: number,
  worldY: number,
) => readonly [number, number];

export interface TextRunSpec {
  readonly id: string;
  readonly text: string;
  /** Anchor X in CSS viewport pixels. */
  readonly x: number;
  /** Baseline Y in CSS viewport pixels (glyph y = 92 aligns here). */
  readonly y: number;
  /** Em box size in CSS pixels. */
  readonly fontSizePx: number;
  readonly align?: TextAlign;
  /** Extra tracking in em units (0.04 = +4% em). */
  readonly letterSpacingEm?: number;
  /** Continuous topological unfurl progress in [0, 1] (default 1.0). */
  readonly unfurl?: number;
  /** Overall opacity multiplier in [0, 1] (default 1.0). */
  readonly opacity?: number;
  /** Material class written into uSceneOpticalA.a (default 0.25). */
  readonly materialClass?: OpticalMaterialClass;
  /** Linear RGB start color (top/left of stroke). */
  readonly colorStartRgb?: LinearRgb;
  /** Linear RGB end color (bottom/right gradient accent). */
  readonly colorEndRgb?: LinearRgb;
  /** Scalar multiplier for local fluid displacement yield (default 1.0). */
  readonly fluidYieldScale?: number;
  /** Max breath-coupled vertical buoyancy in CSS px (default 2.2). */
  readonly breathFloatPx?: number;
  /** Whether to emit luminous LightBeadAccents (default true). */
  readonly showBeads?: boolean;
  /** Exclude purely decorative diagnostic tags from .sr-only announcements. */
  readonly srHidden?: boolean;
}

export interface OpticalMeshStats {
  readonly strokeCount: number;
  readonly beadCount: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly maxFluidDispPx: number;
}
