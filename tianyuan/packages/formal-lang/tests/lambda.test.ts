import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAMBDA_MAX_STEPS,
  FormalLangError,
  FormalSession,
  astToDeBruijn,
  dbApp,
  decodeChurchNumeral,
  evaluateLambdaSource,
  evaluateLambdaTerm,
  Parser,
  projectLambdaToFractal,
  termsAlphaEqual,
} from "../src/index";

describe("formal-lang Call-by-Value De Bruijn lambda calculus engine", () => {
  it("reduces (\\f.\\x. f (f x)) (\\n.\\f.\\x. f (n f x)) avoiding variable capture", () => {
    const res = evaluateLambdaSource("(\\f.\\x. f (f x)) (\\n.\\f.\\x. f (n f x))");
    const expected = astToDeBruijn(
      new Parser("\\x.\\f.\\y. f (f (x f y))").parseLambdaExpr(),
    );
    expect(termsAlphaEqual(res.normalForm, expected)).toBe(true);

    // Applying the reduced +2 combinator to Church 3 produces 5
    const applied = evaluateLambdaTerm(
      dbApp(res.normalForm, astToDeBruijn(new Parser("3").parseLambdaExpr())),
    );
    expect(applied.churchNumeral).toBe(5);
  });

  it("computes 5! = 120 using let bindings, Church arithmetic, and CBV Y-combinator", () => {
    const session = new FormalSession();
    const out = session.execute([
      "let fact = Y (\\f.\\n. if (iszero n) then 1 else (mul n (f (pred n))))",
      "fact 5",
    ].join("\n"));
    const evalRec = out[1];
    expect(evalRec?.kind).toBe("lambda");
    if (evalRec?.kind === "lambda") {
      expect(evalRec.result.churchNumeral).toBe(120);
      expect(decodeChurchNumeral(evalRec.result.normalForm)).toBe(120);
      expect(evalRec.result.steps).toBeLessThan(DEFAULT_LAMBDA_MAX_STEPS);
    }
  });

  it("trips the 4,096-step circuit breaker cleanly on Omega (\\x. x x)(\\x. x x)", () => {
    const t0 = performance.now();
    let caught: FormalLangError | null = null;
    try {
      evaluateLambdaSource("(\\x. x x)(\\x. x x)");
    } catch (err) {
      caught = err as FormalLangError;
    }
    const elapsedMs = performance.now() - t0;
    expect(caught).toBeInstanceOf(FormalLangError);
    expect(caught?.diagnostic.code).toBe("TY-LAM-4096");
    expect(caught?.diagnostic.formatted).toContain("4096");
    expect(elapsedMs).toBeLessThan(500);
  });

  it("projects every beta-reduction step into a 4-fold symmetric fractal ASCII structure", () => {
    const res = evaluateLambdaSource("(\\f.\\x. f (f x)) (\\n.\\f.\\x. f (n f x))", {
      fractalWidth: 32,
      fractalHeight: 12,
    });
    expect(res.trace.length).toBeGreaterThan(2);
    const frame = projectLambdaToFractal(res.normalForm, 32, 12);
    expect(frame.lines).toHaveLength(12);
    // Check 4-fold vertical + horizontal symmetry of code grid
    for (let y = 0; y < frame.height / 2; y += 1) {
      const mirrorY = frame.height - 1 - y;
      for (let x = 0; x < frame.width / 2; x += 1) {
        const mirrorX = frame.width - 1 - x;
        const c00 = frame.codes[y * frame.width + x];
        const c10 = frame.codes[y * frame.width + mirrorX];
        const c01 = frame.codes[mirrorY * frame.width + x];
        const c11 = frame.codes[mirrorY * frame.width + mirrorX];
        expect(c10).toBe(c00);
        expect(c01).toBe(c00);
        expect(c11).toBe(c00);
      }
    }
  });
});
