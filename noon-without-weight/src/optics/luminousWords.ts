/**
 * Realm 3 (`drift = 3.0`) — 《言即光源 / WORDS AS LIGHT》 (`src/optics/luminousWords.ts`).
 *
 * Completely replaces constellation-line mini-games with a genuine optical-field experience:
 *   - 7 floating LUMAIA 3.0 word-light bodies (`LIGHT`, `OPEN`, `WARMTH`, `DRIFT`, `CLARITY`,
 *     `WILD`, `STILLNESS`) drifting weightlessly inside Eulerian light fluid and emitted as
 *     true Radiance Cascades colored emitters (`materialClass = 0.75`).
 *   - Visitors can either blow words closer via fluid currents or gently drag any word directly.
 *   - Pair GI Halo Overlap (< 195px desktop / < 125px mobile): crystallizes an original,
 *     never-repeating philosophical verse (28 unique verses, zero religious terms) at the
 *     overlap center with continuous calligraphic `unfurl` animation.
 *   - Triad Convergence (all 3 edges < 260px desktop / < 180px mobile): raises a feathered
 *     Rothko warm-light topological chamber blended directly inside `LuminousCompositor`.
 */

import { PALETTE, type OklchColor } from '../core/colorScore';
import { clamp, clamp01, expDamp, lerp, SILK_DRIFT, Spring2D } from '../core/motionPhysics';
import type { EtherFluid } from '../gpu/etherFluid';
import { REALM3_WORDS, type FloatingWordAnchor } from '../movements/realmsData';
import { lumaiaEngine, oklchToLinearRgb } from '../typeface/lumaiaEngine';
import type { TextRunSpec } from '../typeface/types';

/**
 * Complete 28-entry original philosophical verse library covering all 21 unordered pairs
 * of the 7 luminous words plus 7 reverse-approach poetic reflections.
 * Strictly zero repetition, zero religious vocabulary, 100% covered by LUMAIA 3.0 glyphs.
 */
const PAIR_VERSES: Readonly<Record<string, string>> = {
  // All 21 unique unordered pairs (alphabetical canonical key `A+B`)
  'CLARITY+DRIFT': 'CLARITY MOVES MOST FREELY WHEN IT STOPS HOLDING ON.',
  'CLARITY+LIGHT': 'CLARITY IS SIMPLY SUNLIGHT WITHOUT HURRY.',
  'CLARITY+OPEN': 'AN OPEN HORIZON NEVER ARGUES WITH THE WIND.',
  'CLARITY+STILLNESS': 'IN CLEAR STILLNESS EVEN AIR BECOMES VISIBLE.',
  'CLARITY+WARMTH': 'WARMTH SOFTENS EVERY EDGE THAT CLARITY REVEALS.',
  'CLARITY+WILD': 'WILDNESS NEEDS NO MAP WHEN THE DAY IS THIS CLEAR.',
  'DRIFT+LIGHT': 'DRIFTING LIGHT REMEMBERS NO WALL IT PASSED THROUGH.',
  'DRIFT+OPEN': 'NOTHING THAT TRULY FLIES NEEDS A BORDER.',
  'DRIFT+STILLNESS': 'STILLNESS IS ONLY A SLOWER KIND OF DRIFT.',
  'DRIFT+WARMTH': 'FOLLOW THE WARM CURRENT UNTIL GRAVITY FORGETS YOU.',
  'DRIFT+WILD': 'LET THE WILD BREEZE REWRITE YOUR DIRECTION.',
  'LIGHT+OPEN': 'OPEN THE WINDOW AND THE WHOLE NOON ENTERS.',
  'LIGHT+STILLNESS': 'PURE LIGHT RESTS WITHOUT LEAVING A SINGLE WEIGHT.',
  'LIGHT+WARMTH': 'WARMTH IS HOW SUNLIGHT STAYS LONG AFTER NOON.',
  'LIGHT+WILD': 'LIGHT NEVER ASKS PERMISSION TO BECOME THE SKY.',
  'OPEN+STILLNESS': 'WIDE AIR HOLDS MORE QUIET THAN ANY ROOM.',
  'OPEN+WARMTH': 'OPEN ARMS TURN PASSING SUNLIGHT INTO SUMMER.',
  'OPEN+WILD': 'THE WILDEST THOUGHTS BLOOM IN UNBOUNDED SPACE.',
  'STILLNESS+WARMTH': 'WARMTH IS THE QUIETEST FORM OF FREEDOM.',
  'STILLNESS+WILD': 'BENEATH EVERY WILD TIDE LIVES A CALM CENTER.',
  'WARMTH+WILD': 'UNRESTRAINED WARMTH MELTS EVERY IMAGINARY FENCE.',

  // 7 directional approach reflections (active when second word is drawn toward first)
  'WILD->LIGHT': 'A WILD SPARK ONLY WANTS THE WHOLE SKY TO BREATHE.',
  'STILLNESS->LIGHT': 'BE STILL ENOUGH AND EVERY RAY LEARNS YOUR PACE.',
  'WARMTH->LIGHT': 'TWO WARMTHS MEETING TURN THE AIR TO HONEY.',
  'OPEN->LIGHT': 'WHERE SPACE OPENS WIDE, BRIGHTNESS NEEDS NO NAME.',
  'CLARITY->WILD': 'LUCID AND UNTAMED ARE TWO FACES OF THE SAME NOON.',
  'DRIFT->WARMTH': 'UNHURRIED AIR CARRIES WARMTH FARTHER THAN WIND.',
  'STILLNESS->OPEN': 'QUIETNESS EXPANDS UNTIL THE HORIZON DISAPPEARS.',
};

export interface RothkoChamberState {
  /** Three vertices in WebGL bottom-up UV space (6 floats). */
  readonly vertsUv: Float32Array;
  /** Smooth activation weight in [0, 1]. */
  readonly weight: number;
  /** Curated warm Rothko Oklab chamber tint (L, a, b). */
  readonly tintLab: readonly [number, number, number];
  /** Edge-triggered acoustic event emitted once when two words crystallize or triad rises. */
  readonly newlyCrystallized: boolean;
  readonly newlyFormedTriad: boolean;
  readonly eventXNorm: number;
}

export interface WordLightDiagnostics {
  readonly activeVerse: string | null;
  readonly activePairKey: string | null;
  readonly verseUnfurl: number;
  readonly rothkoChamberWeight: number;
  readonly verseLibraryCount: number;
}

interface WordBody {
  readonly anchor: FloatingWordAnchor;
  readonly spring: Spring2D;
  xPx: number;
  yPx: number;
  vxPx: number;
  vyPx: number;
  fontSizePx: number;
  halfWidthPx: number;
  glowBoost: number;
  overrideLocked: boolean;
}

function resolvePairVerse(moverWord: string, partnerWord: string): {
  readonly key: string;
  readonly verse: string;
} {
  const dirKey = `${moverWord}->${partnerWord}`;
  const directional = PAIR_VERSES[dirKey];
  if (directional) {
    return { key: dirKey, verse: directional };
  }
  const canonical =
    moverWord < partnerWord ? `${moverWord}+${partnerWord}` : `${partnerWord}+${moverWord}`;
  return {
    key: canonical,
    verse: PAIR_VERSES[canonical] ?? 'LIGHT NEVER ASKS PERMISSION TO BECOME THE SKY.',
  };
}

function wordColorToOklabDelta(oklch: OklchColor): readonly [number, number, number] {
  const rad = (oklch.h * Math.PI) / 180;
  return [
    -0.025,
    oklch.c * Math.cos(rad) * 0.62,
    oklch.c * Math.sin(rad) * 0.62,
  ];
}

export class LuminousWords {
  private viewportW: number;
  private viewportH: number;
  private isMobile: boolean;

  private readonly bodies: WordBody[] = [];
  private draggingIdx: number | null = null;
  private lastMovedIdx = 0;

  // Live crystallized pair verse state
  private activePairKey: string | null = null;
  private activeVerseText: string | null = null;
  private verseX = 720;
  private verseY = 450;
  private targetVerseX = 720;
  private targetVerseY = 450;
  private verseUnfurl = 0;
  private verseOpacity = 0;

  // Live 3-word Rothko topological light chamber state
  private readonly triadVertsUv = new Float32Array([0.35, 0.5, 0.55, 0.55, 0.45, 0.35]);
  private triadWeight = 0;
  private hadTriadLastFrame = false;
  private auraPulseTimer = 0;

  public constructor(viewportW: number, viewportH: number) {
    this.viewportW = Math.max(1, viewportW);
    this.viewportH = Math.max(1, viewportH);
    this.isMobile = this.viewportW < 720;

    for (const anchor of REALM3_WORDS) {
      const rx = (this.isMobile ? anchor.mobileX : anchor.desktopX) * this.viewportW;
      const ry = (this.isMobile ? anchor.mobileY : anchor.desktopY) * this.viewportH;
      const fontSizePx = this.computeWordFontSize();
      const widthPx = lumaiaEngine.measureTextWidth(anchor.word, fontSizePx, 0.14, 0.5);
      this.bodies.push({
        anchor,
        spring: new Spring2D(rx, ry, SILK_DRIFT),
        xPx: rx,
        yPx: ry,
        vxPx: 0,
        vyPx: 0,
        fontSizePx,
        halfWidthPx: widthPx * 0.5,
        glowBoost: 0,
        overrideLocked: false,
      });
    }
  }

  private computeWordFontSize(): number {
    const minDim = Math.min(this.viewportW, this.viewportH);
    return this.isMobile
      ? clamp(minDim * 0.047, 16, 21)
      : clamp(minDim * 0.029, 21, 28);
  }

  public resize(viewportW: number, viewportH: number): void {
    const prevW = Math.max(1, this.viewportW);
    const prevH = Math.max(1, this.viewportH);
    const prevMobile = this.isMobile;
    this.viewportW = Math.max(1, viewportW);
    this.viewportH = Math.max(1, viewportH);
    this.isMobile = this.viewportW < 720;

    const fontSizePx = this.computeWordFontSize();
    for (const body of this.bodies) {
      body.fontSizePx = fontSizePx;
      body.halfWidthPx = lumaiaEngine.measureTextWidth(body.anchor.word, fontSizePx, 0.14, 0.5) * 0.5;
      if (prevMobile !== this.isMobile) {
        body.xPx = (this.isMobile ? body.anchor.mobileX : body.anchor.desktopX) * this.viewportW;
        body.yPx = (this.isMobile ? body.anchor.mobileY : body.anchor.desktopY) * this.viewportH;
        body.overrideLocked = false;
      } else {
        body.xPx = (body.xPx / prevW) * this.viewportW;
        body.yPx = (body.yPx / prevH) * this.viewportH;
      }
      body.spring.snap(body.xPx, body.yPx);
    }
  }

  public beginDrag(xPx: number, yPx: number, realm3Weight: number): boolean {
    if (realm3Weight < 0.28) return false;
    const idx = this.hitTest(xPx, yPx);
    if (idx === null) return false;
    this.draggingIdx = idx;
    this.lastMovedIdx = idx;
    this.bodies[idx]!.overrideLocked = false;
    return true;
  }

  public moveDrag(xPx: number, yPx: number): void {
    if (this.draggingIdx === null) return;
    const body = this.bodies[this.draggingIdx];
    if (!body) return;

    const padX = Math.max(58, body.halfWidthPx + 24);
    const padYTop = this.viewportH * 0.16;
    const padYBot = this.viewportH * 0.78;
    body.xPx = clamp(xPx, padX, this.viewportW - padX);
    body.yPx = clamp(yPx, padYTop, padYBot);
    body.vxPx = 0;
    body.vyPx = 0;
    body.spring.setTarget(body.xPx, body.yPx);
  }

  public endDrag(): void {
    this.draggingIdx = null;
  }

  public hitTest(xPx: number, yPx: number): number | null {
    let bestIdx: number | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      const rx = Math.max(52, b.halfWidthPx + 22);
      const ry = Math.max(28, b.fontSizePx * 1.15);
      const dx = (xPx - b.spring.x) / rx;
      const dy = (yPx - b.spring.y) / ry;
      const normD = Math.hypot(dx, dy);
      if (normD <= 1.0 && normD < bestDist) {
        bestDist = normD;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  public isHoveringWord(xPx: number, yPx: number, realm3Weight: number): boolean {
    return realm3Weight >= 0.28 && this.hitTest(xPx, yPx) !== null;
  }

  /** Deterministically places a word by uppercase name (e.g. 'LIGHT', 'WILD') for audits. */
  public setWordPositionNormalized(wordName: string, xNorm: number, yNorm: number): void {
    const upper = wordName.toUpperCase();
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i]!;
      if (b.anchor.word === upper) {
        b.xPx = clamp01(xNorm) * this.viewportW;
        b.yPx = clamp01(yNorm) * this.viewportH;
        b.vxPx = 0;
        b.vyPx = 0;
        b.overrideLocked = true;
        b.spring.snap(b.xPx, b.yPx);
        this.lastMovedIdx = i;
        return;
      }
    }
  }

  /** Snaps active verse unfurl & Rothko chamber to steady state for deterministic visual audits. */
  public snapInteractiveVisuals(): void {
    if (this.activeVerseText) {
      this.verseX = this.targetVerseX;
      this.verseY = this.targetVerseY;
      this.verseUnfurl = 1.0;
      this.verseOpacity = 1.0;
    }
    if (this.triadWeight > 0.05) {
      this.triadWeight = 0.92;
    }
  }

  public resetToSpiral(): void {
    for (const body of this.bodies) {
      body.xPx = (this.isMobile ? body.anchor.mobileX : body.anchor.desktopX) * this.viewportW;
      body.yPx = (this.isMobile ? body.anchor.mobileY : body.anchor.desktopY) * this.viewportH;
      body.vxPx = 0;
      body.vyPx = 0;
      body.overrideLocked = false;
      body.spring.snap(body.xPx, body.yPx);
    }
    this.activePairKey = null;
    this.activeVerseText = null;
    this.verseUnfurl = 0;
    this.verseOpacity = 0;
    this.triadWeight = 0;
  }

  public step(params: {
    readonly dt: number;
    readonly time: number;
    readonly breathValue: number;
    readonly reducedMotion: boolean;
    readonly realm3Weight: number;
    readonly etherFluid: EtherFluid;
  }): RothkoChamberState {
    const safeDt = clamp(params.dt, 0, 0.05);
    const w3 = clamp01(params.realm3Weight);

    const pairRadiusPx = this.isMobile ? 125 : 195;
    const triadRadiusPx = this.isMobile ? 180 : 260;

    // 1. Advect free floating word bodies smoothly with Eulerian fluid velocity
    if (w3 > 0.05) {
      const marginTop = this.viewportH * 0.21;
      const marginBottom = this.viewportH * 0.75;

      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i]!;
        if (this.draggingIdx !== i && !b.overrideLocked) {
          if (!params.reducedMotion) {
            const [fvx, fvy] = params.etherFluid.sampleViewportVelocity(
              b.xPx / this.viewportW,
              b.yPx / this.viewportH,
            );
            // Fluid wind gently pushes words across the gallery air
            b.vxPx += fvx * 32 * safeDt;
            b.vyPx += fvy * 32 * safeDt;

            // Very light buoyancy toward resting spiral so space never drifts off-canvas
            const restX = (this.isMobile ? b.anchor.mobileX : b.anchor.desktopX) * this.viewportW;
            const restY = (this.isMobile ? b.anchor.mobileY : b.anchor.desktopY) * this.viewportH;
            b.vxPx += (restX - b.xPx) * 0.09 * safeDt;
            b.vyPx += (restY - b.yPx) * 0.09 * safeDt;

            // Weightless silk drag
            const damp = Math.exp(-safeDt * 1.65);
            b.vxPx *= damp;
            b.vyPx *= damp;

            b.xPx += b.vxPx * safeDt;
            b.yPx += b.vyPx * safeDt;

            const padX = Math.max(58, b.halfWidthPx + 26);
            b.xPx = clamp(b.xPx, padX, this.viewportW - padX);
            b.yPx = clamp(b.yPx, marginTop, marginBottom);

            const floatX = 7 * Math.sin(params.time * 0.34 + b.anchor.driftPhase);
            const floatY =
              6 * Math.cos(params.time * 0.27 + b.anchor.driftPhase) -
              3.5 * (params.breathValue - 0.5);
            b.spring.setTarget(b.xPx + floatX, b.yPx + floatY);
          } else {
            b.spring.setTarget(b.xPx, b.yPx);
          }
        }
        b.spring.step(safeDt);
        b.glowBoost = expDamp(b.glowBoost, 0, 3.5, safeDt);
      }

      // Softly radiate gentle colored aura puffs into Eulerian fluid around words so GI halos feel alive
      this.auraPulseTimer -= safeDt;
      if (!params.reducedMotion && this.auraPulseTimer <= 0 && w3 > 0.55) {
        this.auraPulseTimer = 0.26;
        const idx = Math.floor(params.time * 2.4) % this.bodies.length;
        const b = this.bodies[idx]!;
        params.etherFluid.splat(
          b.spring.x / this.viewportW,
          b.spring.y / this.viewportH,
          0.12 * Math.cos(params.time + b.anchor.driftPhase),
          0.12 * Math.sin(params.time + b.anchor.driftPhase),
          wordColorToOklabDelta(b.anchor.oklch),
          0.072,
          0.085 * w3,
        );
      }
    }

    // 2. Detect closest overlapping word pair inside GI halo overlap radius (< 195px / < 125px)
    let bestPair: { i: number; j: number; dist: number } | null = null;
    if (w3 > 0.25) {
      for (let i = 0; i < this.bodies.length; i++) {
        for (let j = i + 1; j < this.bodies.length; j++) {
          const bi = this.bodies[i]!;
          const bj = this.bodies[j]!;
          const d = Math.hypot(bi.spring.x - bj.spring.x, bi.spring.y - bj.spring.y);
          if (d < pairRadiusPx && (!bestPair || d < bestPair.dist)) {
            bestPair = { i, j, dist: d };
          }
        }
      }
    }

    let newlyCrystallized = false;
    let newlyFormedTriad = false;
    let eventXNorm = 0.5;

    if (bestPair) {
      const bi = this.bodies[bestPair.i]!;
      const bj = this.bodies[bestPair.j]!;
      bi.glowBoost = expDamp(bi.glowBoost, 1.0, 7, safeDt);
      bj.glowBoost = expDamp(bj.glowBoost, 1.0, 7, safeDt);

      const mover = this.lastMovedIdx === bestPair.j ? bj : bi;
      const partner = mover === bi ? bj : bi;
      const { key, verse } = resolvePairVerse(mover.anchor.word, partner.anchor.word);

      if (key !== this.activePairKey) {
        this.activePairKey = key;
        this.activeVerseText = verse;
        this.verseUnfurl = params.reducedMotion ? 1.0 : 0.08;
        newlyCrystallized = true;
        eventXNorm = clamp01((0.5 * (bi.spring.x + bj.spring.x)) / this.viewportW);
      }

      const midX = 0.5 * (bi.spring.x + bj.spring.x);
      // Anchor crystallized verse cleanly below the lower participating word so text NEVER overlaps!
      const lowestY = Math.max(bi.spring.y, bj.spring.y);
      const midY = lowestY + (this.isMobile ? 54 : 68);
      const safeMidX = clamp(midX, this.viewportW * 0.24, this.viewportW * 0.76);
      const safeMidY = clamp(midY, this.viewportH * 0.30, this.viewportH * 0.75);

      this.targetVerseX = safeMidX;
      this.targetVerseY = safeMidY;
      this.verseX = expDamp(this.verseX, safeMidX, 7.5, safeDt);
      this.verseY = expDamp(this.verseY, safeMidY, 7.5, safeDt);
      this.verseUnfurl = params.reducedMotion
        ? 1.0
        : Math.min(1.0, this.verseUnfurl + safeDt * 0.92);
      this.verseOpacity = expDamp(this.verseOpacity, w3, 6.5, safeDt);
    } else {
      this.verseOpacity = expDamp(this.verseOpacity, 0, 4.2, safeDt);
      if (this.verseOpacity < 0.02) {
        this.activePairKey = null;
        this.activeVerseText = null;
        this.verseUnfurl = 0;
      }
    }

    // 3. Detect any 3-word compact cluster (all 3 edges < 260px desktop / < 180px mobile)
    //    -> raises a serene Rothko warm-light topological chamber!
    let bestTriad: { a: number; b: number; c: number; perimeter: number } | null = null;
    if (w3 > 0.25) {
      for (let i = 0; i < this.bodies.length; i++) {
        for (let j = i + 1; j < this.bodies.length; j++) {
          const dij = Math.hypot(
            this.bodies[i]!.spring.x - this.bodies[j]!.spring.x,
            this.bodies[i]!.spring.y - this.bodies[j]!.spring.y,
          );
          if (dij >= triadRadiusPx) continue;
          for (let k = j + 1; k < this.bodies.length; k++) {
            const dik = Math.hypot(
              this.bodies[i]!.spring.x - this.bodies[k]!.spring.x,
              this.bodies[i]!.spring.y - this.bodies[k]!.spring.y,
            );
            if (dik >= triadRadiusPx) continue;
            const djk = Math.hypot(
              this.bodies[j]!.spring.x - this.bodies[k]!.spring.x,
              this.bodies[j]!.spring.y - this.bodies[k]!.spring.y,
            );
            if (djk >= triadRadiusPx) continue;
            const perim = dij + dik + djk;
            if (!bestTriad || perim < bestTriad.perimeter) {
              bestTriad = { a: i, b: j, c: k, perimeter: perim };
            }
          }
        }
      }
    }

    if (bestTriad) {
      const pts = [this.bodies[bestTriad.a]!, this.bodies[bestTriad.b]!, this.bodies[bestTriad.c]!];
      let triadMaxY = 0;
      let triadAvgX = 0;
      for (let m = 0; m < 3; m++) {
        const b = pts[m]!;
        b.glowBoost = expDamp(b.glowBoost, 1.0, 6, safeDt);
        triadMaxY = Math.max(triadMaxY, b.spring.y);
        triadAvgX += b.spring.x / 3;
        const u = clamp01(b.spring.x / this.viewportW);
        const v = clamp01(1 - b.spring.y / this.viewportH);
        this.triadVertsUv[m * 2] = expDamp(this.triadVertsUv[m * 2]!, u, 9, safeDt);
        this.triadVertsUv[m * 2 + 1] = expDamp(this.triadVertsUv[m * 2 + 1]!, v, 9, safeDt);
      }
      if (bestPair) {
        this.targetVerseX = clamp(triadAvgX, this.viewportW * 0.26, this.viewportW * 0.74);
        this.targetVerseY = clamp(
          triadMaxY + (this.isMobile ? 56 : 72),
          this.viewportH * 0.34,
          this.viewportH * 0.75,
        );
        this.verseX = expDamp(this.verseX, this.targetVerseX, 8, safeDt);
        this.verseY = expDamp(this.verseY, this.targetVerseY, 8, safeDt);
      }
      this.triadWeight = expDamp(this.triadWeight, 0.92 * w3, 4.5, safeDt);
      if (!this.hadTriadLastFrame) {
        this.hadTriadLastFrame = true;
        newlyFormedTriad = true;
        eventXNorm = clamp01(triadAvgX / this.viewportW);
      }
    } else {
      this.triadWeight = expDamp(this.triadWeight, 0, 3.2, safeDt);
      if (this.triadWeight < 0.08) {
        this.hadTriadLastFrame = false;
      }
    }

    return {
      vertsUv: this.triadVertsUv,
      weight: this.triadWeight,
      // Warm luminous Rothko saffron-camellia chamber in high-key Oklab
      tintLab: [0.955, 0.042, 0.058],
      newlyCrystallized,
      newlyFormedTriad,
      eventXNorm,
    };
  }

  /** Builds LUMAIA 3.0 TextRunSpecs for all 7 self-emitting word luminaires + crystallized pair verse. */
  public buildTextRuns(realm3Weight: number, useDisplayP3: boolean): TextRunSpec[] {
    if (realm3Weight <= 0.01) return [];
    const runs: TextRunSpec[] = [];

    const warmEnd = oklchToLinearRgb(PALETTE.saffronNoon, useDisplayP3);
    for (const b of this.bodies) {
      const startRgb = oklchToLinearRgb(b.anchor.oklch, useDisplayP3);
      const lift = 1 + 0.22 * b.glowBoost;
      const endRgb: readonly [number, number, number] = [
        lerp(startRgb[0], warmEnd[0], 0.28) * lift,
        lerp(startRgb[1], warmEnd[1], 0.28) * lift,
        lerp(startRgb[2], warmEnd[2], 0.28) * lift,
      ];

      runs.push({
        id: b.anchor.id,
        text: b.anchor.word,
        x: b.spring.x,
        y: b.spring.y + b.fontSizePx * 0.36,
        fontSizePx: b.fontSizePx * (1 + 0.05 * b.glowBoost),
        align: 'center',
        letterSpacingEm: 0.14,
        unfurl: clamp01(realm3Weight * 1.15),
        opacity: clamp01(realm3Weight * (0.88 + 0.12 * b.glowBoost)),
        // True Radiance Cascades colored self-emitting luminaire!
        materialClass: 0.75,
        colorStartRgb: [startRgb[0] * lift, startRgb[1] * lift, startRgb[2] * lift],
        colorEndRgb: endRgb,
        fluidYieldScale: 0.55,
        breathFloatPx: 2.0,
        showBeads: true,
      });
    }

    // Crystallized original philosophical verse between overlapping word halos
    if (this.activeVerseText && this.verseOpacity > 0.02) {
      const verseSize = this.isMobile
        ? clamp(Math.min(this.viewportW, this.viewportH) * 0.029, 11, 13.5)
        : clamp(Math.min(this.viewportW, this.viewportH) * 0.0185, 14, 18);
      const inkStart = oklchToLinearRgb(PALETTE.inkLapis, useDisplayP3);
      const inkEnd = oklchToLinearRgb(PALETTE.persimmonGlow, useDisplayP3);

      // Wrap long verses gracefully into 2 balanced lines on narrow viewports
      const lines = this.wrapVerseLines(this.activeVerseText, this.isMobile ? 28 : 44);
      const lineStep = verseSize * 1.72;
      const baseY = this.verseY - ((lines.length - 1) * lineStep) * 0.5;

      for (let li = 0; li < lines.length; li++) {
        runs.push({
          id: `r3-poem-${li}`,
          text: lines[li]!,
          x: this.verseX,
          y: baseY + li * lineStep,
          fontSizePx: verseSize,
          align: 'center',
          letterSpacingEm: this.isMobile ? 0.08 : 0.105,
          unfurl: clamp01(this.verseUnfurl * 1.15 - li * 0.12),
          opacity: this.verseOpacity,
          materialClass: 0.25,
          colorStartRgb: inkStart,
          colorEndRgb: inkEnd,
          fluidYieldScale: 0.35,
          breathFloatPx: 1.2,
          showBeads: false,
        });
      }
    }

    return runs;
  }

  private wrapVerseLines(text: string, maxChars: number): string[] {
    if (text.length <= maxChars) return [text];
    const words = text.split(' ');
    const lines: string[] = [];
    let curr = '';
    for (const w of words) {
      const next = curr.length === 0 ? w : `${curr} ${w}`;
      if (next.length > maxChars && curr.length > 0) {
        lines.push(curr);
        curr = w;
      } else {
        curr = next;
      }
    }
    if (curr.length > 0) lines.push(curr);
    return lines;
  }

  public getDiagnostics(): WordLightDiagnostics {
    return {
      activeVerse: this.activeVerseText,
      activePairKey: this.activePairKey,
      verseUnfurl: this.verseUnfurl,
      rothkoChamberWeight: this.triadWeight,
      verseLibraryCount: Object.keys(PAIR_VERSES).length,
    };
  }
}
