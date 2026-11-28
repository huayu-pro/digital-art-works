/**
 * Untyped Call-by-Value Lambda Calculus Engine with De Bruijn Indexing,
 * 4,096-step divergence circuit breaker, Church arithmetic / Y-combinator prelude,
 * and 4-fold symmetric fractal ASCII projection of every beta-reduction step.
 */

import { FormalLangError, createDiagnostic, type SourceSpan } from "./lexer.ts";
import { Parser, type LambdaAst } from "./parser.ts";

export const DEFAULT_LAMBDA_MAX_STEPS = 4096;

export type DbTerm =
  | { readonly kind: "Var"; readonly index: number; readonly hint: string }
  | { readonly kind: "Lam"; readonly param: string; readonly body: DbTerm }
  | { readonly kind: "App"; readonly fn: DbTerm; readonly arg: DbTerm };

export interface FractalAsciiFrame {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly string[];
  readonly codes: Uint16Array;
  readonly styles: Uint8Array;
}

export interface LambdaReductionStep {
  readonly step: number;
  readonly phase: "cbv" | "norm";
  readonly nodeCount: number;
  readonly term: DbTerm;
  readonly formatted: string;
  readonly fractal: FractalAsciiFrame;
}

export interface LambdaEvalResult {
  readonly steps: number;
  readonly normalForm: DbTerm;
  readonly formatted: string;
  readonly churchNumeral: number | null;
  readonly churchBoolean: boolean | null;
  readonly trace: readonly LambdaReductionStep[];
  readonly fractal: FractalAsciiFrame;
}

export interface LambdaEvalOptions {
  readonly maxSteps?: number;
  readonly normalize?: boolean;
  readonly captureTrace?: boolean;
  readonly fractalWidth?: number;
  readonly fractalHeight?: number;
  readonly env?: ReadonlyMap<string, DbTerm>;
  readonly source?: string;
  readonly span?: SourceSpan;
}

export function dbVar(index: number, hint = "_"): DbTerm {
  return { kind: "Var", index, hint };
}

export function dbLam(param: string, body: DbTerm): DbTerm {
  return { kind: "Lam", param, body };
}

export function dbApp(fn: DbTerm, arg: DbTerm): DbTerm {
  return { kind: "App", fn, arg };
}

export function shiftDb(delta: number, cutoff: number, term: DbTerm): DbTerm {
  if (delta === 0) return term;
  switch (term.kind) {
    case "Var":
      return term.index >= cutoff ? dbVar(term.index + delta, term.hint) : term;
    case "Lam":
      return dbLam(term.param, shiftDb(delta, cutoff + 1, term.body));
    case "App":
      return dbApp(shiftDb(delta, cutoff, term.fn), shiftDb(delta, cutoff, term.arg));
  }
}

export function substDb(targetIndex: number, replacement: DbTerm, term: DbTerm): DbTerm {
  switch (term.kind) {
    case "Var":
      if (term.index === targetIndex) return replacement;
      return term;
    case "Lam":
      return dbLam(
        term.param,
        substDb(targetIndex + 1, shiftDb(1, 0, replacement), term.body),
      );
    case "App":
      return dbApp(
        substDb(targetIndex, replacement, term.fn),
        substDb(targetIndex, replacement, term.arg),
      );
  }
}

export function betaApply(body: DbTerm, arg: DbTerm): DbTerm {
  return shiftDb(-1, 0, substDb(0, shiftDb(1, 0, arg), body));
}

export function countAstNodes(term: DbTerm): number {
  switch (term.kind) {
    case "Var":
      return 1;
    case "Lam":
      return 1 + countAstNodes(term.body);
    case "App":
      return 1 + countAstNodes(term.fn) + countAstNodes(term.arg);
  }
}

export function churchNumeral(n: number): DbTerm {
  let inner: DbTerm = dbVar(0, "x");
  for (let i = 0; i < n; i += 1) {
    inner = dbApp(dbVar(1, "f"), inner);
  }
  return dbLam("f", dbLam("x", inner));
}

export function decodeChurchNumeral(term: DbTerm): number | null {
  if (term.kind !== "Lam" || term.body.kind !== "Lam") return null;
  let count = 0;
  let cur = term.body.body;
  while (cur.kind === "App") {
    if (cur.fn.kind !== "Var" || cur.fn.index !== 1) return null;
    count += 1;
    cur = cur.arg;
  }
  if (cur.kind === "Var" && cur.index === 0) {
    return count;
  }
  return null;
}

export function decodeChurchBoolean(term: DbTerm): boolean | null {
  if (term.kind !== "Lam" || term.body.kind !== "Lam") return null;
  const inner = term.body.body;
  if (inner.kind !== "Var") return null;
  if (inner.index === 1) return true;
  if (inner.index === 0) return false;
  return null;
}

export function termsAlphaEqual(a: DbTerm, b: DbTerm): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "Var" && b.kind === "Var") return a.index === b.index;
  if (a.kind === "Lam" && b.kind === "Lam") return termsAlphaEqual(a.body, b.body);
  if (a.kind === "App" && b.kind === "App") {
    return termsAlphaEqual(a.fn, b.fn) && termsAlphaEqual(a.arg, b.arg);
  }
  return false;
}

export function formatDbTerm(term: DbTerm, binders: readonly string[] = []): string {
  const pickFresh = (hint: string): string => {
    let candidate = hint || "x";
    while (binders.includes(candidate)) {
      candidate += "'";
    }
    return candidate;
  };
  const go = (t: DbTerm, ctx: readonly string[], prec: number): string => {
    switch (t.kind) {
      case "Var": {
        if (t.index < ctx.length) {
          return ctx[t.index] ?? t.hint;
        }
        return t.hint || `#${t.index}`;
      }
      case "Lam": {
        let name = t.param || "x";
        while (ctx.includes(name)) {
          name += "'";
        }
        const bodyStr = go(t.body, [name, ...ctx], 0);
        const raw = `\\${name}. ${bodyStr}`;
        return prec > 0 ? `(${raw})` : raw;
      }
      case "App": {
        const fnStr = go(t.fn, ctx, 1);
        const argStr = go(t.arg, ctx, 2);
        const raw = `${fnStr} ${argStr}`;
        return prec >= 2 ? `(${raw})` : raw;
      }
    }
  };
  void pickFresh;
  return go(term, binders, 0);
}

/**
 * Compile a named LambdaAst into a capture-free De Bruijn term, resolving local
 * binders, user `let` bindings, and the built-in Church + CBV Y-combinator prelude.
 */
export function astToDeBruijn(
  ast: LambdaAst,
  globals: ReadonlyMap<string, DbTerm> = DEFAULT_CHURCH_PRELUDE,
): DbTerm {
  const freeNames: string[] = [];
  const go = (node: LambdaAst, binders: readonly string[]): DbTerm => {
    switch (node.kind) {
      case "Numeral":
        return churchNumeral(node.value);
      case "Var": {
        const idx = binders.indexOf(node.name);
        if (idx >= 0) {
          return dbVar(idx, node.name);
        }
        const bound = globals.get(node.name);
        if (bound !== undefined) {
          return shiftDb(binders.length, 0, bound);
        }
        let freeSlot = freeNames.indexOf(node.name);
        if (freeSlot === -1) {
          freeSlot = freeNames.length;
          freeNames.push(node.name);
        }
        return dbVar(binders.length + freeSlot, node.name);
      }
      case "Lam":
        return dbLam(node.param, go(node.body, [node.param, ...binders]));
      case "App":
        return dbApp(go(node.fn, binders), go(node.arg, binders));
      case "Let": {
        const valDb = go(node.value, binders);
        const bodyDb = go(node.body, [node.name, ...binders]);
        return dbApp(dbLam(node.name, bodyDb), valDb);
      }
      case "If": {
        // Strictly Call-by-Value thunked conditional:
        // ((cond (\_if. then) (\_if. else)) (\_id. _id))
        const condDb = go(node.cond, binders);
        const thenDb = dbLam("_if", go(node.thenBranch, ["_if", ...binders]));
        const elseDb = dbLam("_if", go(node.elseBranch, ["_if", ...binders]));
        const forceId = dbLam("_id", dbVar(0, "_id"));
        return dbApp(dbApp(dbApp(condDb, thenDb), elseDb), forceId);
      }
    }
  };
  return go(ast, []);
}

function buildPrelude(): ReadonlyMap<string, DbTerm> {
  const map = new Map<string, DbTerm>();
  const defs: readonly (readonly [string, string])[] = [
    ["I", "\\x. x"],
    ["K", "\\x.\\y. x"],
    ["S", "\\x.\\y.\\z. x z (y z)"],
    ["TRUE", "\\t.\\f. t"],
    ["FALSE", "\\t.\\f. f"],
    ["AND", "\\p.\\q. p q p"],
    ["OR", "\\p.\\q. p p q"],
    ["NOT", "\\p.\\t.\\f. p f t"],
    ["PAIR", "\\a.\\b.\\f. f a b"],
    ["FST", "\\p. p (\\a.\\b. a)"],
    ["SND", "\\p. p (\\a.\\b. b)"],
    ["ZERO", "\\f.\\x. x"],
    ["SUCC", "\\n.\\f.\\x. f (n f x)"],
    ["PRED", "\\n.\\f.\\x. n (\\g.\\h. h (g f)) (\\u. x) (\\u. u)"],
    ["ADD", "\\m.\\n.\\f.\\x. m f (n f x)"],
    ["SUB", "\\m.\\n. n PRED m"],
    ["MUL", "\\m.\\n.\\f. m (n f)"],
    ["POW", "\\b.\\e. e b"],
    ["ISZERO", "\\n. n (\\x. FALSE) TRUE"],
    ["LEQ", "\\m.\\n. ISZERO (SUB m n)"],
    ["EQ", "\\m.\\n. AND (LEQ m n) (LEQ n m)"],
    // Call-by-Value Z / Y fixed-point combinator
    ["Y", "\\f. (\\x. f (\\v. x x v)) (\\x. f (\\v. x x v))"],
    ["Z", "\\f. (\\x. f (\\v. x x v)) (\\x. f (\\v. x x v))"],
    ["OMEGA", "(\\x. x x) (\\x. x x)"],
    ["true", "TRUE"],
    ["false", "FALSE"],
    ["and", "AND"],
    ["or", "OR"],
    ["not", "NOT"],
    ["pair", "PAIR"],
    ["fst", "FST"],
    ["snd", "SND"],
    ["zero", "ZERO"],
    ["succ", "SUCC"],
    ["pred", "PRED"],
    ["add", "ADD"],
    ["sub", "SUB"],
    ["mul", "MUL"],
    ["pow", "POW"],
    ["iszero", "ISZERO"],
    ["leq", "LEQ"],
    ["eq", "EQ"],
  ];

  for (const [name, src] of defs) {
    const ast = new Parser(src).parseLambdaExpr();
    const db = astToDeBruijn(ast, map);
    map.set(name, db);
  }
  return map;
}

export const DEFAULT_CHURCH_PRELUDE: ReadonlyMap<string, DbTerm> = buildPrelude();

/**
 * Project any De Bruijn lambda syntax tree into a 4-fold dihedral symmetric fractal
 * ASCII & Braille glyph structure suitable for GPU character-matrix overlay.
 */
export function projectLambdaToFractal(
  term: DbTerm,
  width = 48,
  height = 18,
): FractalAsciiFrame {
  const w = Math.max(8, width & ~1);
  const h = Math.max(6, height & ~1);
  const codes = new Uint16Array(w * h);
  const styles = new Uint8Array(w * h);
  codes.fill(0x20);
  styles.fill(3);

  const halfW = Math.floor(w / 2);
  const halfH = Math.floor(h / 2);

  const plotQuad = (x: number, y: number, code: number, style: number): void => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || xi >= halfW || yi < 0 || yi >= halfH) return;
    const lx = halfW - 1 - xi;
    const rx = halfW + xi;
    const ty = (halfH - 1 - yi) * w;
    const by = (halfH + yi) * w;
    codes[ty + lx] = code;
    styles[ty + lx] = style;
    codes[ty + rx] = code;
    styles[ty + rx] = style;
    codes[by + lx] = code;
    styles[by + lx] = style;
    codes[by + rx] = code;
    styles[by + rx] = style;
  };

  const drawSegmentQuad = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    code: number,
    style: number,
  ): void => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      plotQuad(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, code, style);
    }
  };

  const visit = (
    node: DbTerm,
    x: number,
    y: number,
    spanX: number,
    spanY: number,
    depth: number,
  ): void => {
    if (depth > 14 || (spanX < 0.45 && spanY < 0.45)) return;
    switch (node.kind) {
      case "Var": {
        const brailleDot = 0x2801 + ((node.index * 37 + depth * 13) & 0xff);
        plotQuad(x, y, depth === 0 ? 0x25c6 : brailleDot, 4);
        break;
      }
      case "Lam": {
        const nextY = y + spanY * 0.55;
        drawSegmentQuad(x, y, x, nextY, 0x2502, 5);
        plotQuad(x, y, depth === 0 ? 0x253c : 0x2550, 6);
        visit(node.body, x, nextY, spanX * 0.86, spanY * 0.65, depth + 1);
        break;
      }
      case "App": {
        const dx = Math.max(0.8, spanX * 0.48);
        const dy = Math.max(0.6, spanY * 0.52);
        const lx = Math.max(0, x - dx);
        const rx = Math.min(halfW - 1, x + dx);
        const ny = Math.min(halfH - 1, y + dy);
        drawSegmentQuad(x, y, lx, ny, 0x2500, 3);
        drawSegmentQuad(x, y, rx, ny, 0x2502, 5);
        plotQuad(x, y, 0x253c, 6);
        visit(node.fn, lx, ny, spanX * 0.56, spanY * 0.62, depth + 1);
        visit(node.arg, rx, ny, spanX * 0.56, spanY * 0.62, depth + 1);
        break;
      }
    }
  };

  visit(term, 0, 0, Math.max(2, halfW * 0.62), Math.max(2, halfH * 0.62), 0);

  // Outer Song border anchor ticks preserving 4-fold symmetry
  plotQuad(halfW - 1, halfH - 1, 0x253c, 6);

  let cachedLines: string[] | null = null;
  return {
    width: w,
    height: h,
    get lines(): string[] {
      if (cachedLines !== null) return cachedLines;
      const out = new Array<string>(h);
      for (let row = 0; row < h; row += 1) {
        const base = row * w;
        out[row] = String.fromCharCode(...codes.subarray(base, base + w));
      }
      cachedLines = out;
      return out;
    },
    codes,
    styles,
  };
}

/**
 * Evaluate a De Bruijn lambda term under Call-by-Value (with optional strong
 * CBV normalization inside lambda bodies once a top-level value is reached),
 * enforcing a strict shared beta-reduction step ceiling (default 4,096 steps).
 */
/**
 * Exactly one weak call-by-value β-step at the head of an application spine.
 *
 * Used by the Round 14 braiding instrument, where every pointer release is one
 * real reduction of the frozen AST rather than a replay of a pre-recorded
 * string. Returns the same term when there is no redex.
 */
export function singleBetaStep(term: DbTerm): { readonly term: DbTerm; readonly reduced: boolean } {
  if (term.kind !== "App") return { term, reduced: false };
  const fnStep = singleBetaStep(term.fn);
  if (fnStep.reduced) return { term: dbApp(fnStep.term, term.arg), reduced: true };
  const argStep = singleBetaStep(term.arg);
  if (argStep.reduced) return { term: dbApp(term.fn, argStep.term), reduced: true };
  if (term.fn.kind === "Lam") {
    return { term: betaApply(term.fn.body, term.arg), reduced: true };
  }
  return { term, reduced: false };
}

export function evaluateLambdaTerm(
  initial: DbTerm,
  options: LambdaEvalOptions = {},
): LambdaEvalResult {
  const maxSteps = Math.max(1, options.maxSteps ?? DEFAULT_LAMBDA_MAX_STEPS);
  const normalize = options.normalize ?? true;
  const captureTrace = options.captureTrace ?? true;
  const fw = options.fractalWidth ?? 48;
  const fh = options.fractalHeight ?? 18;

  let steps = 0;
  const trace: LambdaReductionStep[] = [];

  const record = (phase: "cbv" | "norm", term: DbTerm): void => {
    if (!captureTrace) return;
    trace.push({
      step: steps,
      phase,
      nodeCount: countAstNodes(term),
      term,
      formatted: formatDbTerm(term),
      fractal: projectLambdaToFractal(term, fw, fh),
    });
  };

  const tripBreaker = (): never => {
    const src = options.source ?? formatDbTerm(initial);
    const span = options.span ?? {
      start: { offset: 0, line: 1, column: 1 },
      end: { offset: src.length, line: 1, column: src.length + 1 },
    };
    throw new FormalLangError(
      createDiagnostic(
        src,
        "TY-LAM-4096",
        "演算",
        `β-归约步数越 ${maxSteps} 限，已自动熔断防 Ω 死循环`,
        span,
      ),
    );
  };

  const bumpStep = (phase: "cbv" | "norm", term: DbTerm): void => {
    steps += 1;
    if (steps >= maxSteps) {
      tripBreaker();
    }
    record(phase, term);
  };

  // Phase 1: Weak Call-by-Value (never reduces under Lam, so Y combinator terminates cleanly)
  const evalWeak = (term: DbTerm): DbTerm => {
    let cur = term;
    while (cur.kind === "App") {
      const fnVal = evalWeak(cur.fn);
      const argVal = evalWeak(cur.arg);
      if (fnVal.kind === "Lam") {
        const reduced = betaApply(fnVal.body, argVal);
        bumpStep("cbv", reduced);
        cur = reduced;
      } else {
        return dbApp(fnVal, argVal);
      }
    }
    return cur;
  };

  // Phase 2: Full CBV normalization under Lam bodies under the same shared step budget
  const evalStrong = (term: DbTerm): DbTerm => {
    switch (term.kind) {
      case "Var":
        return term;
      case "Lam":
        return dbLam(term.param, evalStrong(term.body));
      case "App": {
        const fnNorm = evalStrong(term.fn);
        const argNorm = evalStrong(term.arg);
        if (fnNorm.kind === "Lam") {
          const reduced = betaApply(fnNorm.body, argNorm);
          bumpStep("norm", reduced);
          return evalStrong(reduced);
        }
        return dbApp(fnNorm, argNorm);
      }
    }
  };

  record("cbv", initial);
  const weakResult = evalWeak(initial);
  const finalTerm = normalize ? evalStrong(weakResult) : weakResult;
  const fractal = projectLambdaToFractal(finalTerm, fw, fh);

  return {
    steps,
    normalForm: finalTerm,
    formatted: formatDbTerm(finalTerm),
    churchNumeral: decodeChurchNumeral(finalTerm),
    churchBoolean: decodeChurchBoolean(finalTerm),
    trace,
    fractal,
  };
}

export function evaluateLambdaSource(
  source: string,
  options: LambdaEvalOptions = {},
): LambdaEvalResult {
  const parser = new Parser(source);
  const ast = parser.parseLambdaExpr();
  const env = options.env ?? DEFAULT_CHURCH_PRELUDE;
  const db = astToDeBruijn(ast, env);
  return evaluateLambdaTerm(db, {
    ...options,
    source,
    span: ast.span,
  });
}
