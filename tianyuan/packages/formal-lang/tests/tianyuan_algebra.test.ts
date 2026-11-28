import { describe, expect, it } from "vitest";
import {
  FormalSession,
  cAbs,
  cSub,
  evaluatePolyComplex,
  type Complex,
} from "../src/index";

function assertRootsMatch(
  actual: readonly Complex[],
  expected: readonly Complex[],
  tol = 1e-6,
): void {
  expect(actual).toHaveLength(expected.length);
  const used = new Set<number>();
  for (const exp of expected) {
    let bestIdx = -1;
    let bestErr = Number.POSITIVE_INFINITY;
    for (let i = 0; i < actual.length; i += 1) {
      if (used.has(i)) continue;
      const err = cAbs(cSub(actual[i]!, exp));
      if (err < bestErr) {
        bestErr = err;
        bestIdx = i;
      }
    }
    expect(bestIdx).toBeGreaterThanOrEqual(0);
    expect(bestErr).toBeLessThan(tol);
    used.add(bestIdx);
  }
}

describe("formal-lang Song-Yuan Tian-Yuan Durand-Kerner algebra engine", () => {
  it("solves x^4 - 1 = 0 with all 4 complex roots accurate to < 1e-6", () => {
    const session = new FormalSession();
    const [rec] = session.execute("solve x^4 - 1 = 0");
    expect(rec?.kind).toBe("solve");
    if (rec?.kind === "solve") {
      assertRootsMatch(
        rec.result.roots,
        [
          { re: 1, im: 0 },
          { re: -1, im: 0 },
          { re: 0, im: 1 },
          { re: 0, im: -1 },
        ],
        1e-6,
      );
      expect(rec.result.maxResidual).toBeLessThan(1e-10);
      expect(rec.result.trajectories.length).toBeGreaterThan(1);
      expect(rec.result.rodMatrixText).toContain("太");
      expect(rec.result.rodMatrixText).toContain("x^4");
      for (const r of rec.result.roots) {
        expect(cAbs(evaluatePolyComplex(rec.result.polynomial, r))).toBeLessThan(1e-10);
      }
    }
  });

  it("solves x^3 - 6x^2 + 11x - 6 = 0 with roots {1, 2, 3} accurate to < 1e-6", () => {
    const session = new FormalSession();
    const [rec] = session.execute("天元 x^3 - 6x^2 + 11x - 6 = 0");
    expect(rec?.kind).toBe("solve");
    if (rec?.kind === "solve") {
      assertRootsMatch(
        rec.result.roots,
        [
          { re: 1, im: 0 },
          { re: 2, im: 0 },
          { re: 3, im: 0 },
        ],
        1e-6,
      );
      expect(rec.result.maxResidual).toBeLessThan(1e-10);
      expect(rec.result.fdtdSources).toHaveLength(3);
      expect(rec.result.so4Mapping.omegaWords).toHaveLength(6);
    }
  });
});
