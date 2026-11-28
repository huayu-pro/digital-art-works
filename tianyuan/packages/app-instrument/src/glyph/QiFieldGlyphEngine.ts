import { QiFluidField, type QiFields } from "@tianyuan/gpu-optics";

/**
 * Round 12 Qi glyph engine.
 *
 * Reads the 96x64 Qi fluid field and produces per-screen-cell coverage data for
 * the 256x128 character matrix: a `(rho, u, v, salt)` source buffer, a glyph id
 * buffer and a source mask. Cells with no fluid occupancy keep their mask at
 * zero, so the engine never replaces the whole screen with strokes — only the
 * cells under active ink are overridden. All buffers are pre-allocated.
 */

export const QI_SCREEN_WIDTH = 256;
export const QI_SCREEN_HEIGHT = 128;
export const QI_SCREEN_CELLS = QI_SCREEN_WIDTH * QI_SCREEN_HEIGHT;
export const QI_GLYPH_ID_MIN = 0x100;
export const QI_GLYPH_VARIANTS = 20;
export const QI_GLYPH_FAMILIES = 8;

const SOURCE_STRIDE = 4;

/** Quantise `atan2(v,u)` into one of eight clockwise directions. */
export function quantizeDirection(u: number, v: number): number {
  const angle = Math.atan2(v, u); // -PI..PI
  const normalized = angle < 0 ? angle + Math.PI * 2 : angle;
  return Math.min(7, Math.max(0, Math.floor(normalized / (Math.PI / 4))));
}

/**
 * Map a quantised direction to a stroke family. Directions with effectively
 * zero speed fall back to the 散点/点阵 family (0).
 */
export function directionToFamily(direction: number, speed: number): number {
  if (speed <= 1e-5) return 0;
  return (direction % 7) + 1;
}

/** Map mass and speed to one of 20 variants, saturated to the valid range. */
export function selectVariant(mass: number, speed: number): number {
  const energy = Math.abs(mass) * 120 + speed * 8;
  const variant = Math.floor(energy * QI_GLYPH_VARIANTS);
  return variant < 0 ? 0 : variant >= QI_GLYPH_VARIANTS ? QI_GLYPH_VARIANTS - 1 : variant;
}

export function encodeQiGlyphId(family: number, variant: number): number {
  return QI_GLYPH_ID_MIN + (family % QI_GLYPH_FAMILIES) * QI_GLYPH_VARIANTS + (variant % QI_GLYPH_VARIANTS);
}

function cellSalt(sx: number, sy: number, frameIndex: number): number {
  let h = (Math.imul(sx + 1, 0x27d4eb2d) ^ Math.imul(sy + 1, 0x165667b1) ^ Math.imul(frameIndex + 1, 0x9e3779b1)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}

export interface QiGlyphEngineOptions {
  readonly screenWidth?: number;
  readonly screenHeight?: number;
}

export class QiFieldGlyphEngine {
  public readonly screenWidth: number;
  public readonly screenHeight: number;
  private readonly field: QiFluidField;
  private readonly sourceCells: Float32Array;
  private readonly glyphIds: Uint16Array;
  private readonly sourceMask: Uint8Array;
  private activeCount = 0;
  private frameIndex = 0;

  public constructor(field: QiFluidField, options: QiGlyphEngineOptions = {}) {
    this.field = field;
    this.screenWidth = Math.max(1, Math.floor(options.screenWidth ?? QI_SCREEN_WIDTH));
    this.screenHeight = Math.max(1, Math.floor(options.screenHeight ?? QI_SCREEN_HEIGHT));
    const cells = this.screenWidth * this.screenHeight;
    this.sourceCells = new Float32Array(cells * SOURCE_STRIDE);
    this.glyphIds = new Uint16Array(cells);
    this.sourceMask = new Uint8Array(cells);
  }

  /**
   * Rebuild the screen-cell buffers from the current fluid state. Zero-alloc.
   * `frameIndex` only perturbs the per-cell salt, never the glyph selection.
   */
  public update(frameIndex = this.frameIndex): void {
    this.frameIndex = frameIndex >>> 0;
    const fields: QiFields = this.field.getFields();
    const { mass, u, v, occupancy, width, height } = fields;
    const sw = this.screenWidth;
    const sh = this.screenHeight;
    let active = 0;
    for (let sy = 0; sy < sh; sy += 1) {
      const qy = Math.min(height - 1, Math.floor((sy * height) / sh));
      for (let sx = 0; sx < sw; sx += 1) {
        const qx = Math.min(width - 1, Math.floor((sx * width) / sw));
        const qIndex = qy * width + qx;
        const screenIndex = sy * sw + sx;
        const occupied = occupancy[qIndex] === 1;
        const m = mass[qIndex] ?? 0;
        const uu = u[qIndex] ?? 0;
        const vv = v[qIndex] ?? 0;
        const stride = screenIndex * SOURCE_STRIDE;
        this.sourceCells[stride] = m;
        this.sourceCells[stride + 1] = uu;
        this.sourceCells[stride + 2] = vv;
        this.sourceCells[stride + 3] = cellSalt(sx, sy, this.frameIndex) / 0xffffffff;
        if (!occupied) {
          this.sourceMask[screenIndex] = 0;
          this.glyphIds[screenIndex] = 0;
          continue;
        }
        const speed = Math.hypot(uu, vv);
        const direction = quantizeDirection(uu, vv);
        const family = directionToFamily(direction, speed);
        const variant = selectVariant(m, speed);
        this.glyphIds[screenIndex] = encodeQiGlyphId(family, variant);
        this.sourceMask[screenIndex] = 1;
        active += 1;
      }
    }
    this.activeCount = active;
  }

  /** `(rho, u, v, salt)` source cells, `screenWidth * screenHeight * 4` floats. */
  public getScreenCells(): Float32Array {
    return this.sourceCells;
  }

  /** Logical glyph id per screen cell (`0` when the cell keeps its base glyph). */
  public getGlyphIds(): Uint16Array {
    return this.glyphIds;
  }

  /** Source mask per screen cell: `1` when the Qi overlay owns the cell. */
  public getSourceMask(): Uint8Array {
    return this.sourceMask;
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  /** Read the glyph id at a screen cell, or 0 when out of range / inactive. */
  public glyphIdAt(sx: number, sy: number): number {
    if (sx < 0 || sx >= this.screenWidth || sy < 0 || sy >= this.screenHeight) return 0;
    return this.glyphIds[sy * this.screenWidth + sx] ?? 0;
  }
}
