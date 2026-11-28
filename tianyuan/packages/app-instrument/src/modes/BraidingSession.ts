/**
 * Round 14 Mode 2 — 词形编织 · 蝉翼宣卷 (word braiding).
 *
 * The session is pure state: it owns the source text, the four stages
 * `begin → end → gather → resolve`, the bracket-mode rendering and one real
 * β-reduction per pointer release. It never draws, so it can be unit-tested
 * without a GPU; `DepthToolRuntime` typesets it onto the vellum layer.
 *
 * Evaluation is explicit and cached. Ω is never re-run per animation frame:
 * its 4,096-step fuse is measured once when the user asks for it, and a
 * result (or the TY-LAM-4096 diagnostic) is reused afterwards.
 */

import {
  DEFAULT_CHURCH_PRELUDE,
  DEFAULT_LAMBDA_MAX_STEPS,
  FormalLangError,
  Parser,
  astToDeBruijn,
  evaluateLambdaSource,
  formatDbTerm,
  singleBetaStep,
  type DbTerm,
  type LambdaEvalResult,
} from "@tianyuan/formal-lang";

export type BraidStage = 0 | 1 | 2 | 3;

export const BRAID_STAGE_NAMES = ["begin", "end", "gather", "resolve"] as const;
export const BRAID_IDLE_EXIT_MS = 10_000;

export interface BracketToken {
  readonly text: string;
  readonly kind: "lambda" | "open" | "close" | "name" | "body" | "space";
}

export interface BraidSegment {
  readonly strand: number;
  readonly from: number;
  readonly to: number;
  readonly crossing: boolean;
}

export interface BraidingSnapshot {
  readonly active: boolean;
  readonly stage: BraidStage;
  readonly stageName: (typeof BRAID_STAGE_NAMES)[number];
  readonly source: string;
  readonly bracket: string;
  readonly currentTerm: string;
  readonly weaveCount: number;
  readonly normalForm: string | null;
  readonly lastError: string | null;
  readonly omegaSteps: number;
  readonly omegaTripped: boolean;
  readonly yz: { readonly classicY: string; readonly cbvZ: string; readonly differ: boolean } | null;
  readonly zeno: { readonly term: string; readonly steps: number; readonly frozen: string } | null;
  readonly idleMs: number;
}

/**
 * Bracket-mode projection of lambda source: `\x. body` becomes `[x] body`.
 * The transform is a pure token walk, so the braided卷 and the reduction trace
 * always show the same characters the parser consumed.
 */
export function toBracketMode(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    if (source[i] === "\\") {
      let j = i + 1;
      while (j < source.length && /[A-Za-z0-9_']/.test(source[j]!)) j += 1;
      const name = source.slice(i + 1, j);
      out += `[${name}]`;
      i = j;
      // `\x. body` drops the dot; the bracket already closed the binder.
      if (source[i] === ".") i += 1;
      continue;
    }
    out += source[i];
    i += 1;
  }
  return out;
}

/** Tokens of the bracket projection, for the braid diagram and hit tests. */
export function bracketTokens(source: string): readonly BracketToken[] {
  const text = toBracketMode(source);
  const out: BracketToken[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "[") {
      const close = text.indexOf("]", i);
      if (close !== -1) {
        out.push({ text: text.slice(i, close + 1), kind: "open" });
        i = close + 1;
        continue;
      }
    }
    const ch = text[i]!;
    out.push({ text: ch, kind: /\s/.test(ch) ? "space" : "name" });
    i += 1;
  }
  return out;
}

/**
 * Deterministic braid diagram: each token contributes one strand crossing the
 * central axis. Even indices run upward, odd indices downward, so the weave is
 * symmetric and its strand count is exactly the token count.
 */
export function assembleBraids(tokens: readonly BracketToken[]): readonly BraidSegment[] {
  const segments: BraidSegment[] = [];
  const visible = tokens.filter((token) => token.kind !== "space");
  visible.forEach((_token, index) => {
    const strand = index % 2;
    const t = index / Math.max(1, visible.length - 1);
    segments.push({
      strand,
      from: strand === 0 ? t : 1 - t,
      to: strand === 0 ? 1 - t : t,
      crossing: index > 0,
    });
  });
  return segments;
}

export class BraidingSession {
  private readonly now: () => number;
  private activeState = false;
  private stage: BraidStage = 0;
  private source = "(\\x. x) (\\y. y)";
  private weaveCount = 0;
  private currentTerm: DbTerm | null = null;
  private normalForm: string | null = null;
  private lastError: string | null = null;
  private evaluated: LambdaEvalResult | null = null;
  private omegaSteps = 0;
  private omegaTripped = false;
  private yz: BraidingSnapshot["yz"] = null;
  private zeno: BraidingSnapshot["zeno"] = null;
  private lastInteractionMs = 0;

  public constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  public get isActive(): boolean {
    return this.activeState;
  }

  public enter(nowMs = this.now()): void {
    this.activeState = true;
    this.stage = 0;
    this.lastInteractionMs = nowMs;
  }

  public leave(): void {
    this.activeState = false;
  }

  /** True when the 10 s idle budget has elapsed; the caller returns to Mode 1. */
  public idleExpired(nowMs = this.now()): boolean {
    return this.activeState && nowMs - this.lastInteractionMs >= BRAID_IDLE_EXIT_MS;
  }

  public touch(nowMs = this.now()): void {
    this.lastInteractionMs = nowMs;
  }

  public setSource(next: string, nowMs = this.now()): void {
    this.touch(nowMs);
    if (next === this.source) return;
    this.source = next;
    this.weaveCount = 0;
    this.currentTerm = null;
    this.normalForm = null;
    this.evaluated = null;
    this.lastError = null;
  }

  public get currentSource(): string {
    return this.source;
  }

  public get currentStage(): BraidStage {
    return this.stage;
  }

  public setStage(stage: BraidStage, nowMs = this.now()): void {
    this.touch(nowMs);
    this.stage = stage;
  }

  public advanceStage(nowMs = this.now()): BraidStage {
    this.touch(nowMs);
    this.stage = ((this.stage + 1) % 4) as BraidStage;
    return this.stage;
  }

  /**
   * Runs the full reduction once and caches it. Repeated calls without a source
   * change return the cached result, so animation frames never re-run Ω.
   */
  public weave(nowMs = this.now()): void {
    this.touch(nowMs);
    if (this.evaluated !== null) return;
    try {
      const result = evaluateLambdaSource(this.source, {
        maxSteps: DEFAULT_LAMBDA_MAX_STEPS,
        captureTrace: true,
        fractalWidth: 48,
        fractalHeight: 18,
      });
      this.evaluated = result;
      this.weaveCount = result.steps;
      this.normalForm = result.formatted;
      this.currentTerm = result.normalForm;
      this.lastError = null;
    } catch (err) {
      this.evaluated = null;
      this.lastError = err instanceof FormalLangError ? err.diagnostic.code : String(err);
      this.normalForm = null;
    }
  }

  /**
   * One real β-step of the frozen term. On the `end` stage this is the current
   * source; afterwards it continues from the last stepped term.
   */
  public stepOnce(nowMs = this.now()): boolean {
    this.touch(nowMs);
    if (this.currentTerm === null) {
      try {
        const ast = new Parser(this.source).parseLambdaExpr();
        this.currentTerm = astToDeBruijn(ast, DEFAULT_CHURCH_PRELUDE);
      } catch (err) {
        this.lastError = err instanceof FormalLangError ? err.diagnostic.code : String(err);
        return false;
      }
    }
    const stepped = singleBetaStep(this.currentTerm);
    if (!stepped.reduced) {
      this.normalForm = formatDbTerm(this.currentTerm);
      return false;
    }
    this.currentTerm = stepped.term;
    this.weaveCount += 1;
    this.normalForm = formatDbTerm(stepped.term);
    return true;
  }

  public get currentTermText(): string {
    if (this.currentTerm !== null) return formatDbTerm(this.currentTerm);
    return this.source;
  }

  /** Measures the Ω fuse exactly once: 4,096 steps then TY-LAM-4096. */
  public runOmega(nowMs = this.now()): void {
    this.touch(nowMs);
    if (this.omegaSteps > 0) return;
    try {
      evaluateLambdaSource("(\\x. x x) (\\x. x x)", {
        maxSteps: DEFAULT_LAMBDA_MAX_STEPS,
        captureTrace: false,
      });
      this.omegaSteps = -1;
      this.omegaTripped = false;
    } catch (err) {
      this.omegaTripped = err instanceof FormalLangError && err.diagnostic.code === "TY-LAM-4096";
      this.omegaSteps = this.omegaTripped ? DEFAULT_LAMBDA_MAX_STEPS : -1;
    }
  }

  /**
   * Compares the classic (non-CBV) Y combinator with this prelude's CBV-safe Z
   * combinator. The shipped `Y` binding is itself CBV-safe, so it is named
   * `cbvZ` here; the classic form is built locally to show the real difference:
   * the classic form diverges under call-by-value and trips the fuse, while Z
   * reaches a normal form.
   */
  public compareYz(nowMs = this.now()): void {
    this.touch(nowMs);
    const classicY = "(\\f. (\\x. f (x x)) (\\x. f (x x))) (\\g.\\x. x)";
    const cbvZ = "Z (\\g.\\x. x)";
    const render = (src: string): string => {
      try {
        const r = evaluateLambdaSource(src, { maxSteps: DEFAULT_LAMBDA_MAX_STEPS, captureTrace: false });
        return r.formatted;
      } catch (err) {
        return err instanceof FormalLangError ? err.diagnostic.code : String(err);
      }
    };
    const y = render(classicY);
    const z = render(cbvZ);
    this.yz = { classicY: y, cbvZ: z, differ: y !== z };
  }

  /**
   * Zeno single step: freezes the current AST text, then advances exactly one
   * β-step. The frozen string is what the instrument displays; the step is the
   * live reducer, never a pre-recorded animation frame.
   */
  public zenoStep(nowMs = this.now()): void {
    this.touch(nowMs);
    const frozen = this.currentTermText;
    const before = this.weaveCount;
    this.stepOnce(nowMs);
    this.zeno = { term: this.currentTermText, steps: this.weaveCount - before, frozen };
  }

  public snapshot(nowMs = this.now()): BraidingSnapshot {
    return {
      active: this.activeState,
      stage: this.stage,
      stageName: BRAID_STAGE_NAMES[this.stage]!,
      source: this.source,
      bracket: toBracketMode(this.source),
      currentTerm: this.currentTermText,
      weaveCount: this.weaveCount,
      normalForm: this.normalForm,
      lastError: this.lastError,
      omegaSteps: this.omegaSteps,
      omegaTripped: this.omegaTripped,
      yz: this.yz,
      zeno: this.zeno,
      idleMs: Math.max(0, nowMs - this.lastInteractionMs),
    };
  }
}
