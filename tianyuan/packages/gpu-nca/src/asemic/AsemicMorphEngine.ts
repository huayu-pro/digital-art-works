import {
  MMIO,
  Pcg64,
  TIANYUAN_SEED,
  decodeAsemicEntropyWord,
} from "@tianyuan/shared-abi";
import {
  CLASSICAL_IDS_BY_CHAR,
  CLASSICAL_IDS_ENTRIES,
  IDS_OPERATORS,
  childSlotsForOperator,
  collectIdsLeaves,
  countIdsStrokes,
  isRealUnicodeCjkCodepoint,
  isRealUnicodeCjkIds,
  parseIds,
  serializeIds,
  validateIdsPlacement,
  type IdsNode,
  type IdsOperator,
} from "./ids_database.ts";
import {
  RADICAL_BY_ID,
  RADICAL_OUTLINES,
  type RadicalOutlineRecord,
  type RadicalSlot,
} from "./radical_outlines.ts";
import {
  DynamicMsdfSlotPool,
  computeContourCenterOfGravity,
  evaluatePlacedContours,
  type ComponentPlacement,
  type DynamicSlotTarget,
} from "./msdfBaker.ts";

export interface AsemicGlyphResult {
  readonly codepoint: number;
  readonly ids: string;
  readonly ast: IdsNode;
  readonly totalStrokes: number;
  readonly placements: readonly ComponentPlacement[];
  readonly cogX: number;
  readonly cogY: number;
  readonly cogOffset: number;
  readonly minComponentGap: number;
}

export interface MorphedGlyphBinding {
  readonly sourceChar: string;
  readonly sourceCodepoint: number;
  readonly entropy: number;
  readonly isAsemic: boolean;
  readonly glyphId: number | null;
  readonly asemic: AsemicGlyphResult | null;
}

interface MutableBox {
  readonly radicalId: string;
  readonly slot: RadicalSlot;
  readonly weight: number;
  readonly localCx: number;
  readonly localCy: number;
  readonly targetAspect: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  vx0: number;
  vy0: number;
  vx1: number;
  vy1: number;
  /** Enclosing frame constraint [minX, minY, maxX, maxY]. */
  readonly boundX0: number;
  readonly boundY0: number;
  readonly boundX1: number;
  readonly boundY1: number;
}

interface PairSpacingConstraint {
  readonly a: number;
  readonly b: number;
  readonly axis: "x" | "y";
  readonly minGap: number;
}

const FRAME_PAD = 0.055;
const MIN_BOX_DIM = 0.14;
const SURROUND_MARGIN = 0.025;

function initBoxesRecursive(
  node: IdsNode,
  slot: RadicalSlot,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  boxes: MutableBox[],
  constraints: PairSpacingConstraint[],
): number[] {
  if (node.kind === "leaf") {
    const rec = RADICAL_BY_ID.get(node.radicalId);
    const weight = (rec?.inkWeight ?? 0.35) * Math.sqrt(Math.max(1, rec?.strokes ?? 4));
    const localCx = rec?.localCentroid[0] ?? 0.5;
    const localCy = rec?.localCentroid[1] ?? 0.5;
    const targetAspect =
      rec?.slotAspectOverrides[slot] ??
      (slot === "left"
        ? Math.min(rec?.naturalAspect ?? 0.6, 0.55)
        : slot === "right"
          ? Math.min(rec?.naturalAspect ?? 0.75, 0.75)
          : slot === "top" || slot === "bottom"
            ? Math.max(rec?.naturalAspect ?? 1.5, 1.55)
            : (rec?.naturalAspect ?? 0.95));

    const idx = boxes.length;
    boxes.push({
      radicalId: node.radicalId,
      slot,
      weight,
      localCx,
      localCy,
      targetAspect,
      x0,
      y0,
      x1,
      y1,
      vx0: 0,
      vy0: 0,
      vx1: 0,
      vy1: 0,
      boundX0: FRAME_PAD,
      boundY0: FRAME_PAD,
      boundX1: 1.0 - FRAME_PAD,
      boundY1: 1.0 - FRAME_PAD,
    });
    return [idx];
  }

  const w = x1 - x0;
  const h = y1 - y0;
  const gap = 0.032;

  if (node.op === "⿰") {
    const split = x0 + w * 0.42;
    const leftIdxs = initBoxesRecursive(node.children[0]!, "left", x0, y0, split - gap * 0.5, y1, boxes, constraints);
    const rightIdxs = initBoxesRecursive(node.children[1]!, "right", split + gap * 0.5, y0, x1, y1, boxes, constraints);
    for (const a of leftIdxs) for (const b of rightIdxs) constraints.push({ a, b, axis: "x", minGap: 0.02 });
    return [...leftIdxs, ...rightIdxs];
  }
  if (node.op === "⿱") {
    const split = y0 + h * 0.42;
    const topIdxs = initBoxesRecursive(node.children[0]!, "top", x0, y0, x1, split - gap * 0.5, boxes, constraints);
    const botIdxs = initBoxesRecursive(node.children[1]!, "bottom", x0, split + gap * 0.5, x1, y1, boxes, constraints);
    for (const a of topIdxs) for (const b of botIdxs) constraints.push({ a, b, axis: "y", minGap: 0.02 });
    return [...topIdxs, ...botIdxs];
  }
  if (node.op === "⿲") {
    const w3 = (w - 2 * gap) / 3;
    const i0 = initBoxesRecursive(node.children[0]!, "left", x0, y0, x0 + w3, y1, boxes, constraints);
    const i1 = initBoxesRecursive(node.children[1]!, "center", x0 + w3 + gap, y0, x0 + 2 * w3 + gap, y1, boxes, constraints);
    const i2 = initBoxesRecursive(node.children[2]!, "right", x0 + 2 * w3 + 2 * gap, y0, x1, y1, boxes, constraints);
    for (const a of i0) for (const b of i1) constraints.push({ a, b, axis: "x", minGap: 0.015 });
    for (const a of i1) for (const b of i2) constraints.push({ a, b, axis: "x", minGap: 0.015 });
    return [...i0, ...i1, ...i2];
  }
  if (node.op === "⿳") {
    const h3 = (h - 2 * gap) / 3;
    const i0 = initBoxesRecursive(node.children[0]!, "top", x0, y0, x1, y0 + h3, boxes, constraints);
    const i1 = initBoxesRecursive(node.children[1]!, "center", x0, y0 + h3 + gap, x1, y0 + 2 * h3 + gap, boxes, constraints);
    const i2 = initBoxesRecursive(node.children[2]!, "bottom", x0, y0 + 2 * h3 + 2 * gap, x1, y1, boxes, constraints);
    for (const a of i0) for (const b of i1) constraints.push({ a, b, axis: "y", minGap: 0.015 });
    for (const a of i1) for (const b of i2) constraints.push({ a, b, axis: "y", minGap: 0.015 });
    return [...i0, ...i1, ...i2];
  }

  // Surround topologies
  const slots = childSlotsForOperator(node.op);
  const outerIdxs = initBoxesRecursive(node.children[0]!, slots[0]!, x0, y0, x1, y1, boxes, constraints);
  let ix0 = x0 + w * 0.20;
  let iy0 = y0 + h * 0.20;
  let ix1 = x1 - w * 0.20;
  let iy1 = y1 - h * 0.20;

  if (node.op === "⿵") {
    iy0 = y0 + h * 0.26;
    iy1 = y1 - h * 0.05;
  } else if (node.op === "⿶") {
    iy0 = y0 + h * 0.05;
    iy1 = y1 - h * 0.26;
  } else if (node.op === "⿷") {
    ix0 = x0 + w * 0.26;
    ix1 = x1 - w * 0.05;
  } else if (node.op === "⿸") {
    ix0 = x0 + w * 0.28;
    iy0 = y0 + h * 0.26;
    ix1 = x1 - w * 0.04;
    iy1 = y1 - w * 0.04;
  } else if (node.op === "⿹") {
    ix0 = x0 + w * 0.04;
    iy0 = y0 + h * 0.26;
    ix1 = x1 - w * 0.26;
    iy1 = y1 - h * 0.04;
  } else if (node.op === "⿺") {
    ix0 = x0 + w * 0.30;
    iy0 = y0 + h * 0.04;
    ix1 = x1 - w * 0.04;
    iy1 = y1 - h * 0.26;
  }

  const innerIdxs = initBoxesRecursive(node.children[1]!, "inner", ix0, iy0, ix1, iy1, boxes, constraints);
  // Lock inner cavity bounds strictly inside frame
  for (const idx of innerIdxs) {
    const b = boxes[idx]!;
    (b as { boundX0: number }).boundX0 = Math.max(b.boundX0, ix0 - SURROUND_MARGIN);
    (b as { boundY0: number }).boundY0 = Math.max(b.boundY0, iy0 - SURROUND_MARGIN);
    (b as { boundX1: number }).boundX1 = Math.min(b.boundX1, ix1 + SURROUND_MARGIN);
    (b as { boundY1: number }).boundY1 = Math.min(b.boundY1, iy1 + SURROUND_MARGIN);
  }
  return [...outerIdxs, ...innerIdxs];
}

/**
 * Iterative gradient-descent stroke center-of-gravity mechanics solver.
 * Minimizes:
 *   E = λ_cog * ||G(B) - (0.5, 0.5)||^2
 *     + λ_gap * Φ_gap(B)
 *     + λ_aspect * Φ_aspect(B)
 *     + λ_fill * Φ_fill(B)
 * with exact non-overlapping margin projection and final contour-level Green's-theorem verification.
 */
export function solveStrokeMechanics(ast: IdsNode): {
  readonly placements: readonly ComponentPlacement[];
  readonly cogX: number;
  readonly cogY: number;
  readonly cogOffset: number;
  readonly minComponentGap: number;
} {
  const boxes: MutableBox[] = [];
  const constraints: PairSpacingConstraint[] = [];
  initBoxesRecursive(ast, "inner", FRAME_PAD, FRAME_PAD, 1.0 - FRAME_PAD, 1.0 - FRAME_PAD, boxes, constraints);

  const lr = 0.045;
  const momentum = 0.72;
  const lambdaCog = 6.5;
  const lambdaAspect = 0.35;
  const lambdaFill = 1.15;

  for (let iter = 0; iter < 50; iter += 1) {
    let totalW = 0;
    let sumWx = 0;
    let sumWy = 0;
    for (const b of boxes) {
      const gx = b.x0 + b.localCx * (b.x1 - b.x0);
      const gy = b.y0 + b.localCy * (b.y1 - b.y0);
      sumWx += b.weight * gx;
      sumWy += b.weight * gy;
      totalW += b.weight;
    }
    const cx = sumWx / Math.max(1e-6, totalW);
    const cy = sumWy / Math.max(1e-6, totalW);
    const errX = cx - 0.5;
    const errY = cy - 0.5;

    for (const b of boxes) {
      const wNorm = b.weight / Math.max(1e-6, totalW);
      let gx0 = 2 * lambdaCog * errX * wNorm * (1 - b.localCx);
      let gx1 = 2 * lambdaCog * errX * wNorm * b.localCx;
      let gy0 = 2 * lambdaCog * errY * wNorm * (1 - b.localCy);
      let gy1 = 2 * lambdaCog * errY * wNorm * b.localCy;

      // Aspect ratio preservation term
      const bw = Math.max(MIN_BOX_DIM, b.x1 - b.x0);
      const bh = Math.max(MIN_BOX_DIM, b.y1 - b.y0);
      const aspectDiff = bw / bh - b.targetAspect;
      gx0 += -lambdaAspect * aspectDiff / bh;
      gx1 += lambdaAspect * aspectDiff / bh;
      gy0 += lambdaAspect * aspectDiff * (bw / (bh * bh));
      gy1 += -lambdaAspect * aspectDiff * (bw / (bh * bh));

      // Gentle expansion toward comfortable Songti calligraphic fill: d/dx [0.5 * (x - bound)^2] = x - bound
      gx0 += lambdaFill * (b.x0 - b.boundX0);
      gx1 += lambdaFill * (b.x1 - b.boundX1);
      gy0 += lambdaFill * (b.y0 - b.boundY0);
      gy1 += lambdaFill * (b.y1 - b.boundY1);

      b.vx0 = momentum * b.vx0 - lr * gx0;
      b.vx1 = momentum * b.vx1 - lr * gx1;
      b.vy0 = momentum * b.vy0 - lr * gy0;
      b.vy1 = momentum * b.vy1 - lr * gy1;

      b.x0 += b.vx0;
      b.x1 += b.vx1;
      b.y0 += b.vy0;
      b.y1 += b.vy1;

      // Clamp within frame bounds and enforce minimum component dimensions
      b.x0 = Math.max(b.boundX0, Math.min(b.boundX1 - MIN_BOX_DIM, b.x0));
      b.x1 = Math.max(b.x0 + MIN_BOX_DIM, Math.min(b.boundX1, b.x1));
      b.y0 = Math.max(b.boundY0, Math.min(b.boundY1 - MIN_BOX_DIM, b.y0));
      b.y1 = Math.max(b.y0 + MIN_BOX_DIM, Math.min(b.boundY1, b.y1));
    }

    // Project non-overlapping inter-component Songti breathing margins
    for (let pass = 0; pass < 2; pass += 1) {
      for (const c of constraints) {
        const a = boxes[c.a]!;
        const b = boxes[c.b]!;
        if (c.axis === "x") {
          const overlap = a.x1 + c.minGap - b.x0;
          if (overlap > 0) {
            const half = overlap * 0.5;
            a.x1 = Math.max(a.x0 + MIN_BOX_DIM, a.x1 - half);
            b.x0 = Math.min(b.x1 - MIN_BOX_DIM, b.x0 + half);
          }
        } else {
          const overlap = a.y1 + c.minGap - b.y0;
          if (overlap > 0) {
            const half = overlap * 0.5;
            a.y1 = Math.max(a.y0 + MIN_BOX_DIM, a.y1 - half);
            b.y0 = Math.min(b.y1 - MIN_BOX_DIM, b.y0 + half);
          }
        }
      }
    }
  }

  // Final deterministic non-overlap enforcement across all sibling pairs
  for (let pass = 0; pass < 4; pass += 1) {
    for (const c of constraints) {
      const a = boxes[c.a]!;
      const b = boxes[c.b]!;
      if (c.axis === "x") {
        const overlap = a.x1 + c.minGap - b.x0;
        if (overlap > 0) {
          const half = overlap * 0.5;
          a.x1 = Math.max(a.x0 + 0.04, a.x1 - half);
          b.x0 = Math.min(b.x1 - 0.04, b.x0 + half);
          if (a.x1 > b.x0) {
            const mid = (a.x1 + b.x0) * 0.5;
            a.x1 = mid - 0.004;
            b.x0 = mid + 0.004;
          }
        }
      } else {
        const overlap = a.y1 + c.minGap - b.y0;
        if (overlap > 0) {
          const half = overlap * 0.5;
          a.y1 = Math.max(a.y0 + 0.04, a.y1 - half);
          b.y0 = Math.min(b.y1 - 0.04, b.y0 + half);
          if (a.y1 > b.y0) {
            const mid = (a.y1 + b.y0) * 0.5;
            a.y1 = mid - 0.004;
            b.y0 = mid + 0.004;
          }
        }
      }
    }
  }

  let placements: ComponentPlacement[] = boxes.map((b) => ({
    radicalId: b.radicalId,
    x0: b.x0,
    y0: b.y0,
    x1: b.x1,
    y1: b.y1,
  }));

  // Exact Green's-theorem contour center-of-gravity verification + bounded frame-safe centering
  let polys = evaluatePlacedContours(placements);
  let cog = computeContourCenterOfGravity(polys);
  let offset = Math.hypot(cog.cogX - 0.5, cog.cogY - 0.5);

  if (offset > 0.03) {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const p of placements) {
      minX = Math.min(minX, p.x0);
      minY = Math.min(minY, p.y0);
      maxX = Math.max(maxX, p.x1);
      maxY = Math.max(maxY, p.y1);
    }
    const shiftX = Math.max(0.02 - minX, Math.min(0.98 - maxX, 0.5 - cog.cogX));
    const shiftY = Math.max(0.02 - minY, Math.min(0.98 - maxY, 0.5 - cog.cogY));
    placements = placements.map((p) => ({
      radicalId: p.radicalId,
      x0: p.x0 + shiftX,
      y0: p.y0 + shiftY,
      x1: p.x1 + shiftX,
      y1: p.y1 + shiftY,
    }));
    polys = evaluatePlacedContours(placements);
    cog = computeContourCenterOfGravity(polys);
    offset = Math.hypot(cog.cogX - 0.5, cog.cogY - 0.5);
  }

  let minGap = 1.0;
  for (const c of constraints) {
    const a = placements[c.a]!;
    const b = placements[c.b]!;
    const g = c.axis === "x" ? b.x0 - a.x1 : b.y0 - a.y1;
    if (g < minGap) minGap = g;
  }

  return {
    placements,
    cogX: cog.cogX,
    cogY: cog.cogY,
    cogOffset: offset,
    minComponentGap: constraints.length > 0 ? minGap : 0.04,
  };
}

/**
 * Xu Bing-Style Position-Conditional Markov & Stroke-Mechanics Asemic Morphogenesis Engine.
 * Responds live to TIANYUAN-16 MMIO `0x200A` (`ASEMIC_ENTROPY` in [0.0, 1.0]).
 */
export class AsemicMorphEngine {
  private readonly prng: Pcg64;
  private readonly slotPool = new DynamicMsdfSlotPool();
  private readonly slotRadicals: ReadonlyMap<RadicalSlot, readonly RadicalOutlineRecord[]>;
  private readonly opWeights: ReadonlyMap<IdsOperator, number>;
  private readonly slotTransitions: ReadonlyMap<string, ReadonlyMap<string, number>>;
  private readonly generatedIds = new Set<string>();
  private readonly charCache = new Map<string, AsemicGlyphResult>();
  private nextPuaCodepoint = 0xe000;
  private currentEntropy = 0.0;

  public constructor(seed: bigint = TIANYUAN_SEED) {
    this.prng = new Pcg64(seed);

    // Group radicals by legal orthographic slots
    const bySlot = new Map<RadicalSlot, RadicalOutlineRecord[]>();
    for (const r of RADICAL_OUTLINES) {
      for (const s of r.allowedSlots) {
        const list = bySlot.get(s) ?? [];
        list.push(r);
        bySlot.set(s, list);
      }
    }
    this.slotRadicals = bySlot;

    // Learn operator frequencies & slot-conditioned co-occurrence from classical IDS corpus
    const opCounts = new Map<IdsOperator, number>();
    for (const op of IDS_OPERATORS) opCounts.set(op, 2);

    const trans = new Map<string, Map<string, number>>();
    for (const entry of CLASSICAL_IDS_ENTRIES) {
      const ast = parseIds(entry.ids);
      if (ast.kind === "compound") {
        opCounts.set(ast.op, (opCounts.get(ast.op) ?? 0) + 1);
      }
      const leaves = collectIdsLeaves(ast);
      for (let i = 0; i < leaves.length - 1; i += 1) {
        const key = `${leaves[i]!.slot}:${leaves[i]!.radicalId}`;
        const next = `${leaves[i + 1]!.slot}:${leaves[i + 1]!.radicalId}`;
        const row = trans.get(key) ?? new Map<string, number>();
        row.set(next, (row.get(next) ?? 0) + 1);
        trans.set(key, row);
      }
    }
    this.opWeights = opCounts;
    this.slotTransitions = trans;
  }

  public get entropy(): number {
    return this.currentEntropy;
  }

  /** Sync ASEMIC_ENTROPY directly from TIANYUAN-16 MMIO `0x200A` (`[0x0000..0xFFFF] -> [0.0..1.0]`). */
  public syncFromMmio(ram: Uint16Array, mmioAddress: number = MMIO.ASEMIC_ENTROPY): number {
    this.currentEntropy = decodeAsemicEntropyWord(ram[mmioAddress] ?? 0);
    return this.currentEntropy;
  }

  private sampleOperator(preferMulti = false): IdsOperator {
    let total = 0;
    const entries: [IdsOperator, number][] = [];
    for (const op of IDS_OPERATORS) {
      let w = this.opWeights.get(op) ?? 2;
      if (preferMulti && (op === "⿲" || op === "⿳" || op === "⿺" || op === "⿸" || op === "⿵")) {
        w *= 3.5;
      }
      entries.push([op, w]);
      total += w;
    }
    let r = this.prng.nextF64() * total;
    for (const [op, w] of entries) {
      r -= w;
      if (r <= 0) return op;
    }
    return "⿰";
  }

  private sampleRadicalForSlot(
    slot: RadicalSlot,
    prevKey: string | null,
    targetSlotStrokes?: number,
  ): string {
    const candidates = this.slotRadicals.get(slot) ?? RADICAL_OUTLINES;
    const transRow = prevKey !== null ? this.slotTransitions.get(prevKey) : undefined;

    let total = 0;
    const weights = new Float64Array(candidates.length);
    for (let i = 0; i < candidates.length; i += 1) {
      const r = candidates[i]!;
      const transBoost = transRow?.get(`${slot}:${r.id}`) ?? 0;
      const strokeMatch =
        targetSlotStrokes !== undefined
          ? Math.exp(-Math.abs(r.strokes - targetSlotStrokes) * 0.35)
          : 1.0;
      const w = (1.0 + transBoost * 2.5) * strokeMatch;
      weights[i] = w;
      total += w;
    }

    let pick = this.prng.nextF64() * total;
    for (let i = 0; i < candidates.length; i += 1) {
      pick -= weights[i] ?? 0;
      if (pick <= 0) return candidates[i]!.id;
    }
    return candidates[0]!.id;
  }

  private sampleCandidateAst(targetStrokes?: number): IdsNode {
    const op = this.sampleOperator(true);
    const slots = childSlotsForOperator(op);
    const children: IdsNode[] = [];
    let prevKey: string | null = null;
    const perSlotStrokes =
      targetStrokes !== undefined ? Math.max(2, Math.round(targetStrokes / slots.length)) : undefined;

    // 45% chance of depth-2 Xu Bing compound subtree in non-surround child slots
    const expandChild =
      slots.length === 2 && this.prng.nextF64() < 0.45 ? 1 : -1;

    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i]!;
      if (i === expandChild && (slot === "right" || slot === "bottom" || slot === "inner")) {
        const subOp: IdsOperator = slot === "right" ? "⿱" : "⿰";
        const subSlots = childSlotsForOperator(subOp);
        const subChildren: IdsNode[] = [];
        for (const subSlot of subSlots) {
          const rad = this.sampleRadicalForSlot(
            subSlot,
            prevKey,
            perSlotStrokes !== undefined ? Math.max(2, Math.round(perSlotStrokes * 0.5)) : undefined,
          );
          prevKey = `${subSlot}:${rad}`;
          subChildren.push({ kind: "leaf", radicalId: rad });
        }
        children.push({ kind: "compound", op: subOp, children: subChildren });
      } else {
        const rad = this.sampleRadicalForSlot(slot, prevKey, perSlotStrokes);
        prevKey = `${slot}:${rad}`;
        children.push({ kind: "leaf", radicalId: rad });
      }
    }

    return { kind: "compound", op, children };
  }

  /**
   * Generate a single Xu Bing-style asemic pseudo-glyph guaranteed to:
   *   1) Pass strict calligraphic slot placement (`validateIdsPlacement`),
   *   2) Not collide with any real Unicode CJK character (`!isRealUnicodeCjkIds` + PUA codepoint),
   *   3) Satisfy stroke center-of-gravity balance (`cogOffset < 0.08`).
   */
  public generatePseudoGlyph(targetStrokes?: number): AsemicGlyphResult {
    for (let attempt = 0; attempt < 256; attempt += 1) {
      const ast = this.sampleCandidateAst(targetStrokes);
      if (!validateIdsPlacement(ast)) continue;
      const ids = serializeIds(ast);
      if (isRealUnicodeCjkIds(ids) || this.generatedIds.has(ids)) continue;

      const mechanics = solveStrokeMechanics(ast);
      if (mechanics.cogOffset >= 0.08) continue;

      this.generatedIds.add(ids);
      const cp = this.nextPuaCodepoint;
      this.nextPuaCodepoint = cp >= 0xf8ff ? 0xe000 : cp + 1;

      return {
        codepoint: cp,
        ids,
        ast,
        totalStrokes: countIdsStrokes(ast),
        placements: mechanics.placements,
        cogX: mechanics.cogX,
        cogY: mechanics.cogY,
        cogOffset: mechanics.cogOffset,
        minComponentGap: mechanics.minComponentGap,
      };
    }
    throw new Error("AsemicMorphEngine could not satisfy placement + CJK-exclusion + CoG constraints");
  }

  /** Deterministically map a classical Hanzi character into its entropy-modulated pseudo-glyph. */
  public morphChar(
    char: string,
    entropy: number,
    slotTarget?: DynamicSlotTarget,
  ): MorphedGlyphBinding {
    const cp = char.codePointAt(0) ?? 0;
    const clamped = Math.max(0.0, Math.min(1.0, entropy));
    const entry = CLASSICAL_IDS_BY_CHAR.get(char);
    if (entry === undefined && !isRealUnicodeCjkCodepoint(cp)) {
      return {
        sourceChar: char,
        sourceCodepoint: cp,
        entropy: clamped,
        isAsemic: false,
        glyphId: null,
        asemic: null,
      };
    }

    // Deterministic per-character morph threshold in [0.08, 0.92] so a passage transitions smoothly
    const threshold = 0.08 + (((cp * 2654435761) >>> 0) / 0xffffffff) * 0.84;
    if (clamped < threshold) {
      return {
        sourceChar: char,
        sourceCodepoint: cp,
        entropy: clamped,
        isAsemic: false,
        glyphId: null,
        asemic: null,
      };
    }

    let asemic = this.charCache.get(char);
    if (asemic === undefined) {
      asemic = this.generatePseudoGlyph(entry?.strokes);
      this.charCache.set(char, asemic);
    }

    const acquired = this.slotPool.acquireSlot(
      asemic.ids,
      asemic.placements,
      slotTarget,
      cp,
    );

    return {
      sourceChar: char,
      sourceCodepoint: cp,
      entropy: clamped,
      isAsemic: true,
      glyphId: acquired.glyphId,
      asemic,
    };
  }

  /** Morph a full classical 《周易》 / 《墨经》 passage and update dynamic GPU MSDF slots. */
  public morphClassicalText(
    text: string,
    entropy: number = this.currentEntropy,
    slotTarget?: DynamicSlotTarget,
  ): MorphedGlyphBinding[] {
    const out: MorphedGlyphBinding[] = [];
    for (const ch of text) {
      out.push(this.morphChar(ch, entropy, slotTarget));
    }
    return out;
  }

  public reset(): void {
    this.generatedIds.clear();
    this.charCache.clear();
    this.slotPool.clear();
    this.nextPuaCodepoint = 0xe000;
  }
}
