import {
  DYNAMIC_ASEMIC_GLYPH_OFFSET,
  DYNAMIC_ASEMIC_SLOT_COUNT,
  MSDF_ATLAS_CELL_SIZE,
  MSDF_ATLAS_RANGE_EM,
} from "@tianyuan/shared-abi";
import { RADICAL_BY_ID } from "./radical_outlines.ts";

export interface ComponentPlacement {
  readonly radicalId: string;
  /** Normalized glyph-space box [x0, y0, x1, y1] inside [0, 1]^2 (y=0 top, y=1 bottom). */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

interface ColoredSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly dx: number;
  readonly dy: number;
  readonly len2: number;
  /** Bitmask: 1 = R, 2 = G, 4 = B. */
  readonly colorMask: number;
}

/**
 * Evaluate a normalized radical's command stream into closed polygons in glyph-space [0, 1]^2.
 * Note: `radical_outlines.ts` stores `y` in font-space (0 at bottom, 1 at top).
 * We flip y -> (1 - y) into top-down [0, 1]^2 UV space to match `OpticsPipeline` atlas textures.
 */
export function evaluatePlacedContours(
  placements: readonly ComponentPlacement[],
): Vec2[][] {
  const polygons: Vec2[][] = [];
  for (const box of placements) {
    const rec = RADICAL_BY_ID.get(box.radicalId);
    if (rec === undefined) continue;
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    const mapX = (u: number): number => box.x0 + u * bw;
    // Both radical_outlines (opentype getPath) and top-down box use y=0 top, y=1 bottom.
    const mapY = (v: number): number => box.y0 + v * bh;

    const cmds = rec.path;
    let cur: Vec2[] = [];
    let x = 0;
    let y = 0;
    let sx = 0;
    let sy = 0;
    const finish = (): void => {
      if (cur.length >= 3) {
        // Deduplicate consecutive identical vertices
        const cleaned: Vec2[] = [];
        for (const pt of cur) {
          const prev = cleaned[cleaned.length - 1];
          if (prev === undefined || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-5) {
            cleaned.push(pt);
          }
        }
        if (cleaned.length >= 3) {
          const first = cleaned[0]!;
          const last = cleaned[cleaned.length - 1]!;
          if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-5) {
            cleaned.pop();
          }
          if (cleaned.length >= 3) polygons.push(cleaned);
        }
      }
      cur = [];
    };

    for (let i = 0; i < cmds.length; ) {
      const t = cmds[i] as string;
      if (t === "M") {
        finish();
        x = Number(cmds[i + 1] ?? 0);
        y = Number(cmds[i + 2] ?? 0);
        sx = x;
        sy = y;
        cur.push({ x: mapX(x), y: mapY(y) });
        i += 3;
      } else if (t === "L") {
        x = Number(cmds[i + 1] ?? 0);
        y = Number(cmds[i + 2] ?? 0);
        cur.push({ x: mapX(x), y: mapY(y) });
        i += 3;
      } else if (t === "Q") {
        const x0 = x;
        const y0 = y;
        const x1 = Number(cmds[i + 1] ?? 0);
        const y1 = Number(cmds[i + 2] ?? 0);
        const x2 = Number(cmds[i + 3] ?? 0);
        const y2 = Number(cmds[i + 4] ?? 0);
        for (let sIdx = 1; sIdx <= 6; sIdx += 1) {
          const u = sIdx / 6;
          const inv = 1 - u;
          x = inv * inv * x0 + 2 * inv * u * x1 + u * u * x2;
          y = inv * inv * y0 + 2 * inv * u * y1 + u * u * y2;
          cur.push({ x: mapX(x), y: mapY(y) });
        }
        i += 5;
      } else if (t === "C") {
        const x0 = x;
        const y0 = y;
        const x1 = Number(cmds[i + 1] ?? 0);
        const y1 = Number(cmds[i + 2] ?? 0);
        const x2 = Number(cmds[i + 3] ?? 0);
        const y2 = Number(cmds[i + 4] ?? 0);
        const x3 = Number(cmds[i + 5] ?? 0);
        const y3 = Number(cmds[i + 6] ?? 0);
        for (let sIdx = 1; sIdx <= 8; sIdx += 1) {
          const u = sIdx / 8;
          const inv = 1 - u;
          x =
            inv * inv * inv * x0 +
            3 * inv * inv * u * x1 +
            3 * inv * u * u * x2 +
            u * u * u * x3;
          y =
            inv * inv * inv * y0 +
            3 * inv * inv * u * y1 +
            3 * inv * u * u * y2 +
            u * u * u * y3;
          cur.push({ x: mapX(x), y: mapY(y) });
        }
        i += 7;
      } else {
        x = sx;
        y = sy;
        finish();
        i += 1;
      }
    }
    finish();
  }
  return polygons;
}

/** Exact Green's-theorem ink area and 2D center of gravity over placed glyph contours. */
export function computeContourCenterOfGravity(polygons: readonly Vec2[][]): {
  readonly area: number;
  readonly cogX: number;
  readonly cogY: number;
} {
  let area2 = 0;
  let cx6 = 0;
  let cy6 = 0;
  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const cross = a.x * b.y - b.x * a.y;
      area2 += cross;
      cx6 += (a.x + b.x) * cross;
      cy6 += (a.y + b.y) * cross;
    }
  }
  const absArea = Math.abs(area2) * 0.5;
  if (absArea < 1e-8) {
    return { area: 0, cogX: 0.5, cogY: 0.5 };
  }
  return {
    area: absArea,
    cogX: cx6 / (3 * area2),
    cogY: cy6 / (3 * area2),
  };
}

/** Chlumsky simple edge-coloring across sharp corners (< 135 deg) -> MAGENTA(5), YELLOW(3), CYAN(6). */
function colorizePolygons(polygons: readonly Vec2[][]): ColoredSegment[] {
  const segments: ColoredSegment[] = [];
  const palette = [5, 3, 6] as const; // R|B, R|G, G|B
  const cosCornerThreshold = Math.cos((135 * Math.PI) / 180);

  for (const poly of polygons) {
    const n = poly.length;
    if (n < 3) continue;

    // Identify sharp corner indices
    const isCorner = new Uint8Array(n);
    let cornerCount = 0;
    for (let i = 0; i < n; i += 1) {
      const prev = poly[(i - 1 + n) % n]!;
      const curr = poly[i]!;
      const next = poly[(i + 1) % n]!;
      const d1x = curr.x - prev.x;
      const d1y = curr.y - prev.y;
      const d2x = next.x - curr.x;
      const d2y = next.y - curr.y;
      const l1 = Math.hypot(d1x, d1y);
      const l2 = Math.hypot(d2x, d2y);
      if (l1 > 1e-6 && l2 > 1e-6) {
        const cosA = (d1x * d2x + d1y * d2y) / (l1 * l2);
        if (cosA < cosCornerThreshold) {
          isCorner[i] = 1;
          cornerCount += 1;
        }
      }
    }

    let colorIdx = 0;
    for (let i = 0; i < n; i += 1) {
      if (cornerCount >= 2 && isCorner[i] === 1) {
        colorIdx = (colorIdx + 1) % 3;
      } else if (cornerCount < 2) {
        // Smooth loop: split across 3 phases to avoid single-channel artifacts
        colorIdx = Math.floor((i * 3) / n) % 3;
      }
      const a = poly[i]!;
      const b = poly[(i + 1) % n]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      if (len2 > 1e-10) {
        segments.push({
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          dx,
          dy,
          len2,
          colorMask: palette[colorIdx] ?? 7,
        });
      }
    }
  }
  return segments;
}

/**
 * Bake a 64x64 RGBA8 3-channel Chlumsky MSDF tile matching `msdf_wear_render.wgsl`
 * (`median3(rgb) - 0.5 > 0` inside, `MSDF_ATLAS_RANGE_EM = 0.125`).
 */
export function bakePlacementsToMsdf64(
  placements: readonly ComponentPlacement[],
  size = MSDF_ATLAS_CELL_SIZE,
  rangeEm = MSDF_ATLAS_RANGE_EM,
): Uint8Array {
  const polygons = evaluatePlacedContours(placements);
  const segments = colorizePolygons(polygons);
  const out = new Uint8Array(size * size * 4);
  const invRange = 1.0 / (2.0 * rangeEm);

  for (let py = 0; py < size; py += 1) {
    const sy = (py + 0.5) / size;
    for (let px = 0; px < size; px += 1) {
      const sx = (px + 0.5) / size;

      // Non-zero winding test for inside/outside sign
      let winding = 0;
      let minD2R = 1e9;
      let minD2G = 1e9;
      let minD2B = 1e9;

      for (let i = 0; i < segments.length; i += 1) {
        const s = segments[i]!;
        if (s.ay <= sy) {
          if (s.by > sy && s.dx * (sy - s.ay) - (sx - s.ax) * s.dy > 0) {
            winding += 1;
          }
        } else if (s.by <= sy && s.dx * (sy - s.ay) - (sx - s.ax) * s.dy < 0) {
          winding -= 1;
        }

        const t = Math.max(0.0, Math.min(1.0, ((sx - s.ax) * s.dx + (sy - s.ay) * s.dy) / s.len2));
        const cx = s.ax + t * s.dx - sx;
        const cy = s.ay + t * s.dy - sy;
        const d2 = cx * cx + cy * cy;

        if ((s.colorMask & 1) !== 0 && d2 < minD2R) minD2R = d2;
        if ((s.colorMask & 2) !== 0 && d2 < minD2G) minD2G = d2;
        if ((s.colorMask & 4) !== 0 && d2 < minD2B) minD2B = d2;
      }

      const sign = winding !== 0 ? 1.0 : -1.0;
      const dR = sign * Math.sqrt(minD2R);
      const dG = sign * Math.sqrt(minD2G);
      const dB = sign * Math.sqrt(minD2B);

      const off = (py * size + px) * 4;
      out[off + 0] = Math.round(Math.max(0, Math.min(1, dR * invRange + 0.5)) * 255);
      out[off + 1] = Math.round(Math.max(0, Math.min(1, dG * invRange + 0.5)) * 255);
      out[off + 2] = Math.round(Math.max(0, Math.min(1, dB * invRange + 0.5)) * 255);
      out[off + 3] = 255;
    }
  }
  return out;
}

export interface DynamicSlotTarget {
  uploadDynamicMsdfSlot(slotIndex: number, rgba64x64: Uint8Array): void;
  setCodepointDynamicGlyph(codepoint: number, glyphId: number): void;
}

/**
 * Manages the 128 dynamic Layer-2 MSDF slots (`glyphId 2432..2559`) with deterministic LRU eviction.
 */
export class DynamicMsdfSlotPool {
  private readonly keyToSlot = new Map<string, number>();
  private readonly slotToKey = new Array<string | null>(DYNAMIC_ASEMIC_SLOT_COUNT).fill(null);
  private readonly slotLastTick = new Uint32Array(DYNAMIC_ASEMIC_SLOT_COUNT);
  private tick = 1;

  public acquireSlot(
    key: string,
    placements: readonly ComponentPlacement[],
    target?: DynamicSlotTarget,
    bindCodepoint?: number,
  ): { readonly slot: number; readonly glyphId: number; readonly baked: boolean } {
    this.tick += 1;
    const existing = this.keyToSlot.get(key);
    if (existing !== undefined) {
      this.slotLastTick[existing] = this.tick;
      const glyphId = DYNAMIC_ASEMIC_GLYPH_OFFSET + existing;
      if (target !== undefined && bindCodepoint !== undefined) {
        target.setCodepointDynamicGlyph(bindCodepoint, glyphId);
      }
      return { slot: existing, glyphId, baked: false };
    }

    let chosen = -1;
    let oldestTick = 0xffffffff;
    for (let i = 0; i < DYNAMIC_ASEMIC_SLOT_COUNT; i += 1) {
      if (this.slotToKey[i] === null) {
        chosen = i;
        break;
      }
      const t = this.slotLastTick[i] ?? 0;
      if (t < oldestTick) {
        oldestTick = t;
        chosen = i;
      }
    }
    if (chosen < 0) chosen = 0;

    const prevKey = this.slotToKey[chosen];
    if (prevKey !== null && prevKey !== undefined) {
      this.keyToSlot.delete(prevKey);
    }
    this.keyToSlot.set(key, chosen);
    this.slotToKey[chosen] = key;
    this.slotLastTick[chosen] = this.tick;

    const glyphId = DYNAMIC_ASEMIC_GLYPH_OFFSET + chosen;
    if (target !== undefined) {
      const rgba = bakePlacementsToMsdf64(placements);
      target.uploadDynamicMsdfSlot(chosen, rgba);
      if (bindCodepoint !== undefined) {
        target.setCodepointDynamicGlyph(bindCodepoint, glyphId);
      }
    }
    return { slot: chosen, glyphId, baked: true };
  }

  public clear(): void {
    this.keyToSlot.clear();
    this.slotToKey.fill(null);
    this.slotLastTick.fill(0);
    this.tick = 1;
  }
}
