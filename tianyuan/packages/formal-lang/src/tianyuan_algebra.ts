/**
 * Song-Yuan "Tian-Yuan" (天元术) Polynomial Engine, Spatial Counting-Rod Matrix,
 * Simultaneous Durand-Kerner Complex Root Solver, and 4D SO(4) / 2D FDTD Coupling.
 */

import {
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  FDTD_PML_LAYERS,
  MMIO,
  encodeQ4_12Signed,
} from "@tianyuan/shared-abi";
import { FormalLangError, createDiagnostic, type SourceSpan } from "./lexer.ts";
import type { PolyExprAst } from "./parser.ts";

export interface Complex {
  readonly re: number;
  readonly im: number;
}

export interface Polynomial {
  /** Ascending power order: `coeffs[k]` is the coefficient of `x^k`. */
  readonly coeffs: readonly number[];
  readonly degree: number;
}

export interface RodMatrixColumn {
  readonly power: number;
  readonly label: string;
  readonly coeff: number;
  readonly rods: string;
}

export interface TianYuanSolveResult {
  readonly polynomial: Polynomial;
  readonly roots: readonly Complex[];
  readonly maxResidual: number;
  readonly iterations: number;
  readonly trajectories: readonly (readonly Complex[])[];
  readonly rodColumns: readonly RodMatrixColumn[];
  readonly rodMatrixText: string;
  readonly so4Mapping: So4RootMapping;
  readonly fdtdSources: readonly FdtdRootSource[];
}

export interface So4RootMapping {
  readonly wSliceFloat: number;
  readonly wSliceWord: number;
  readonly omegaFloats: readonly [number, number, number, number, number, number];
  readonly omegaWords: readonly [number, number, number, number, number, number];
}

export interface FdtdRootSource {
  readonly rootIndex: number;
  readonly gridX: number;
  readonly gridY: number;
  readonly luIndex: number;
  readonly octave: number;
}

export function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function cMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

export function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.re * b.re + b.im * b.im;
  if (denom === 0) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

export function cAbs(z: Complex): number {
  return Math.hypot(z.re, z.im);
}

export function formatComplex(z: Complex, digits = 6): string {
  const re = Math.abs(z.re) < 1e-11 ? 0 : z.re;
  const im = Math.abs(z.im) < 1e-11 ? 0 : z.im;
  if (im === 0) return re.toFixed(digits);
  const sign = im >= 0 ? "+" : "-";
  if (re === 0) return `${im >= 0 ? "" : "-"}${Math.abs(im).toFixed(digits)}i`;
  return `${re.toFixed(digits)}${sign}${Math.abs(im).toFixed(digits)}i`;
}

function trimPoly(coeffs: number[]): Polynomial {
  let deg = coeffs.length - 1;
  while (deg > 0 && Math.abs(coeffs[deg] ?? 0) <= 1e-14) {
    deg -= 1;
  }
  return {
    coeffs: coeffs.slice(0, deg + 1),
    degree: deg,
  };
}

function addPoly(a: Polynomial, b: Polynomial, sign = 1): Polynomial {
  const len = Math.max(a.coeffs.length, b.coeffs.length);
  const out = new Array<number>(len).fill(0);
  for (let i = 0; i < len; i += 1) {
    out[i] = (a.coeffs[i] ?? 0) + sign * (b.coeffs[i] ?? 0);
  }
  return trimPoly(out);
}

function mulPoly(a: Polynomial, b: Polynomial): Polynomial {
  const out = new Array<number>(a.coeffs.length + b.coeffs.length - 1).fill(0);
  for (let i = 0; i < a.coeffs.length; i += 1) {
    const ai = a.coeffs[i] ?? 0;
    if (ai === 0) continue;
    for (let j = 0; j < b.coeffs.length; j += 1) {
      out[i + j] = (out[i + j] ?? 0) + ai * (b.coeffs[j] ?? 0);
    }
  }
  return trimPoly(out);
}

function powPoly(base: Polynomial, exp: number): Polynomial {
  let result: Polynomial = { coeffs: [1], degree: 0 };
  let b = base;
  let e = exp;
  while (e > 0) {
    if ((e & 1) === 1) result = mulPoly(result, b);
    e >>= 1;
    if (e > 0) b = mulPoly(b, b);
  }
  return result;
}

function diagError(
  source: string,
  code: string,
  message: string,
  span: SourceSpan,
): never {
  throw new FormalLangError(createDiagnostic(source, code, "天元", message, span));
}

export function extractPolynomial(
  expr: PolyExprAst,
  source = "",
): Polynomial {
  const go = (node: PolyExprAst): Polynomial => {
    switch (node.kind) {
      case "Const":
        return { coeffs: [node.value], degree: 0 };
      case "Var":
        if (node.name !== "x" && node.name !== "X" && node.name !== "天元") {
          diagError(
            source,
            "TY-ALG-001",
            `天元术方程唯认未知元 'x' 或 '天元'，未识 '${node.name}'`,
            node.span,
          );
        }
        return { coeffs: [0, 1], degree: 1 };
      case "Neg": {
        const inner = go(node.inner);
        return trimPoly(inner.coeffs.map((c) => -c));
      }
      case "Binary": {
        const l = go(node.left);
        const r = go(node.right);
        switch (node.op) {
          case "+":
            return addPoly(l, r, 1);
          case "-":
            return addPoly(l, r, -1);
          case "*":
            return mulPoly(l, r);
          case "/": {
            if (r.degree > 0) {
              diagError(source, "TY-ALG-003", "分母含未知元，非整式天元方程", node.right.span);
            }
            const denom = r.coeffs[0] ?? 0;
            if (Math.abs(denom) <= 1e-15) {
              diagError(source, "TY-ALG-004", "算式除以零", node.right.span);
            }
            return trimPoly(l.coeffs.map((c) => c / denom));
          }
          case "^": {
            if (r.degree > 0) {
              diagError(source, "TY-ALG-002", "天元幂次不可含未知元", node.right.span);
            }
            const exp = r.coeffs[0] ?? 0;
            if (!Number.isInteger(exp) || exp < 0 || exp > 32) {
              diagError(
                source,
                "TY-ALG-002",
                `天元幂次须为 0..32 之非负整数，实得 ${exp}`,
                node.right.span,
              );
            }
            return powPoly(l, exp);
          }
        }
      }
    }
  };
  return go(expr);
}

export function evaluateConstantExpr(
  expr: PolyExprAst,
  source = "",
): number {
  const poly = extractPolynomial(expr, source);
  if (poly.degree > 0) {
    diagError(source, "TY-ALG-005", "此处须为常数值，不可含天元 'x'", expr.span);
  }
  return poly.coeffs[0] ?? 0;
}

export function evaluatePolyComplex(poly: Polynomial, z: Complex): Complex {
  let acc: Complex = { re: poly.coeffs[poly.degree] ?? 0, im: 0 };
  for (let k = poly.degree - 1; k >= 0; k -= 1) {
    const c = poly.coeffs[k] ?? 0;
    acc = {
      re: acc.re * z.re - acc.im * z.im + c,
      im: acc.re * z.im + acc.im * z.re,
    };
  }
  return acc;
}

function digitToRod(digit: number, vertical: boolean): string {
  if (digit === 0) return "o";
  if (vertical) {
    switch (digit) {
      case 1:
        return "|";
      case 2:
        return "||";
      case 3:
        return "|||";
      case 4:
        return "||||";
      case 5:
        return "|||||";
      case 6:
        return "T";
      case 7:
        return "TT";
      case 8:
        return "TTT";
      default:
        return "TTTT";
    }
  }
  switch (digit) {
    case 1:
      return "-";
    case 2:
      return "=";
    case 3:
      return "≡";
    case 4:
      return "☰";
    case 5:
      return "䷀";
    case 6:
      return "┴";
    case 7:
      return "┴=";
    case 8:
      return "┴≡";
    default:
      return "┴☰";
  }
}

export function formatCountingRodNumber(value: number): string {
  if (Math.abs(value) < 1e-12) return "0";
  const sign = value < 0 ? "/" : "";
  const abs = Math.abs(value);
  if (Math.abs(abs - Math.round(abs)) < 1e-6) {
    const digits = String(Math.round(abs));
    const parts: string[] = [];
    for (let i = 0; i < digits.length; i += 1) {
      const placeFromRight = digits.length - 1 - i;
      const d = digits.charCodeAt(i) - 48;
      parts.push(digitToRod(d, (placeFromRight & 1) === 0));
    }
    return `${sign}${parts.join(" ")}`;
  }
  return `${value < 0 ? "-" : ""}${abs.toFixed(3)}`;
}

function powerLabel(power: number): string {
  if (power === 0) return "太";
  if (power === 1) return "元";
  return `x^${power}`;
}

export function buildRodMatrix(
  poly: Polynomial,
  trajectories: readonly (readonly Complex[])[],
): { readonly columns: readonly RodMatrixColumn[]; readonly text: string } {
  const columns: RodMatrixColumn[] = [];
  for (let p = poly.degree; p >= 0; p -= 1) {
    const coeff = poly.coeffs[p] ?? 0;
    columns.push({
      power: p,
      label: powerLabel(p),
      coeff,
      rods: formatCountingRodNumber(coeff),
    });
  }
  const lines: string[] = [];
  lines.push("┌────────┬──────────┬────────────────┐");
  lines.push("│ 位次   │ 系数     │ 筹算算式       │");
  lines.push("├────────┼──────────┼────────────────┤");
  for (const col of columns) {
    const lbl = col.label.padEnd(6, " ");
    const val = col.coeff.toFixed(3).padStart(8, " ");
    const rod = col.rods.slice(0, 14).padEnd(14, " ");
    lines.push(`│ ${lbl} │ ${val} │ ${rod} │`);
  }
  lines.push("└────────┴──────────┴────────────────┘");
  if (trajectories.length > 0) {
    const first = trajectories[0]!;
    const last = trajectories[trajectories.length - 1]!;
    lines.push(`收敛轨 (${trajectories.length} 步):`);
    for (let k = 0; k < last.length; k += 1) {
      lines.push(
        `  r${k}: ${formatComplex(first[k]!, 3)} -> ${formatComplex(last[k]!, 6)}`,
      );
    }
  }
  return { columns, text: lines.join("\n") };
}

export function mapRootsToSo4Mmio(roots: readonly Complex[]): So4RootMapping {
  if (roots.length === 0) {
    return {
      wSliceFloat: 0,
      wSliceWord: 0,
      omegaFloats: [0, 0, 0, 0, 0, 0],
      omegaWords: [0, 0, 0, 0, 0, 0],
    };
  }
  let meanMag = 0;
  for (const r of roots) {
    meanMag += cAbs(r);
  }
  meanMag /= roots.length;
  const wSliceFloat = Math.max(-1.5, Math.min(1.5, meanMag - 1.0));
  const omegas: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 6; i += 1) {
    const root = roots[i % roots.length]!;
    const val = (i & 1) === 0 ? root.re : root.im;
    omegas[i] = Math.max(-3.5, Math.min(3.5, val * 0.65));
  }
  const omegaWords: [number, number, number, number, number, number] = [
    encodeQ4_12Signed(omegas[0]),
    encodeQ4_12Signed(omegas[1]),
    encodeQ4_12Signed(omegas[2]),
    encodeQ4_12Signed(omegas[3]),
    encodeQ4_12Signed(omegas[4]),
    encodeQ4_12Signed(omegas[5]),
  ];
  return {
    wSliceFloat,
    wSliceWord: encodeQ4_12Signed(wSliceFloat),
    omegaFloats: omegas,
    omegaWords,
  };
}

export function mapRootsToFdtdSources(roots: readonly Complex[]): FdtdRootSource[] {
  const cx = FDTD_GRID_WIDTH * 0.5;
  const cy = FDTD_GRID_HEIGHT * 0.5;
  const spanX = FDTD_GRID_WIDTH * 0.5 - FDTD_PML_LAYERS - 4;
  const spanY = FDTD_GRID_HEIGHT * 0.5 - FDTD_PML_LAYERS - 4;
  return roots.map((r, idx) => {
    const mag = cAbs(r);
    const scale = mag > 1e-6 ? Math.tanh(mag * 0.65) / mag : 0;
    const gridX = Math.round(cx + r.re * scale * spanX);
    const gridY = Math.round(cy - r.im * scale * spanY);
    const angle = Math.atan2(r.im, r.re);
    const normAngle = ((angle / (2 * Math.PI)) % 1 + 1) % 1;
    const luIndex = Math.floor(normAngle * 12) % 12;
    const octave = Math.max(0, Math.min(4, Math.floor(1 + Math.log2(1 + mag))));
    return {
      rootIndex: idx,
      gridX: Math.max(FDTD_PML_LAYERS + 2, Math.min(FDTD_GRID_WIDTH - FDTD_PML_LAYERS - 2, gridX)),
      gridY: Math.max(FDTD_PML_LAYERS + 2, Math.min(FDTD_GRID_HEIGHT - FDTD_PML_LAYERS - 2, gridY)),
      luIndex,
      octave,
    };
  });
}

/**
 * Solve all real and complex roots of a Song-Yuan Tian-Yuan polynomial
 * simultaneously via Gauss-Seidel Durand-Kerner iteration.
 */
export function solvePolynomialDurandKerner(
  poly: Polynomial,
  source = "",
  span?: SourceSpan,
  maxIterations = 512,
): TianYuanSolveResult {
  if (poly.degree === 0) {
    if (span !== undefined && Math.abs(poly.coeffs[0] ?? 0) > 1e-12) {
      diagError(source, "TY-ALG-006", "常数方程非零，无天元根可求", span);
    }
    const rod = buildRodMatrix(poly, []);
    return {
      polynomial: poly,
      roots: [],
      maxResidual: 0,
      iterations: 0,
      trajectories: [],
      rodColumns: rod.columns,
      rodMatrixText: rod.text,
      so4Mapping: mapRootsToSo4Mmio([]),
      fdtdSources: [],
    };
  }

  // Factor out exact zero roots x^zeroCount before Durand-Kerner
  let zeroCount = 0;
  while (
    zeroCount < poly.degree &&
    Math.abs(poly.coeffs[zeroCount] ?? 0) <= 1e-14
  ) {
    zeroCount += 1;
  }

  const reducedCoeffs = poly.coeffs.slice(zeroCount);
  const reducedDeg = reducedCoeffs.length - 1;
  const lead = reducedCoeffs[reducedDeg] ?? 1;
  const monic = reducedCoeffs.map((c) => c / lead);
  const monicPoly: Polynomial = { coeffs: monic, degree: reducedDeg };

  const rootsOut: Complex[] = [];
  for (let z = 0; z < zeroCount; z += 1) {
    rootsOut.push({ re: 0, im: 0 });
  }

  const trajectories: Complex[][] = [];
  let iterations = 0;

  if (reducedDeg === 1) {
    const r0: Complex = { re: -(monic[0] ?? 0), im: 0 };
    rootsOut.push(r0);
    trajectories.push([...rootsOut]);
  } else if (reducedDeg >= 2) {
    // Cauchy radius bound
    let maxCoeff = 0;
    for (let k = 0; k < reducedDeg; k += 1) {
      maxCoeff = Math.max(maxCoeff, Math.abs(monic[k] ?? 0));
    }
    const radius = Math.max(0.5, 1.0 + maxCoeff);
    // Asymmetric deterministic initial estimates around the circle (no Math.random)
    const theta0 = 0.234567891;
    const zCur: Complex[] = [];
    for (let k = 0; k < reducedDeg; k += 1) {
      const ang = (2 * Math.PI * k) / reducedDeg + theta0;
      const rk = radius * (0.45 + 0.15 * ((k + 1) / reducedDeg));
      zCur.push({ re: rk * Math.cos(ang), im: rk * Math.sin(ang) });
    }
    trajectories.push([...rootsOut, ...zCur]);

    for (let iter = 1; iter <= maxIterations; iter += 1) {
      iterations = iter;
      let maxDelta = 0;
      for (let k = 0; k < reducedDeg; k += 1) {
        const zk = zCur[k]!;
        const pz = evaluatePolyComplex(monicPoly, zk);
        let denom: Complex = { re: 1, im: 0 };
        for (let j = 0; j < reducedDeg; j += 1) {
          if (j !== k) {
            denom = cMul(denom, cSub(zk, zCur[j]!));
          }
        }
        if (cAbs(denom) < 1e-30) {
          denom = { re: 1e-12, im: 1e-12 };
        }
        const delta = cDiv(pz, denom);
        const next = cSub(zk, delta);
        zCur[k] = next;
        const dAbs = cAbs(delta);
        if (dAbs > maxDelta) maxDelta = dAbs;
      }
      trajectories.push([...rootsOut, ...zCur]);
      if (maxDelta < 1e-13) {
        let maxRes = 0;
        for (let k = 0; k < reducedDeg; k += 1) {
          maxRes = Math.max(maxRes, cAbs(evaluatePolyComplex(monicPoly, zCur[k]!)));
        }
        if (maxRes < 1e-11) break;
      }
    }
    rootsOut.push(...zCur);
  }

  rootsOut.sort((a, b) => {
    const dr = a.re - b.re;
    if (Math.abs(dr) > 1e-9) return dr;
    return a.im - b.im;
  });

  let maxResidual = 0;
  for (const r of rootsOut) {
    maxResidual = Math.max(maxResidual, cAbs(evaluatePolyComplex(poly, r)));
  }

  const rod = buildRodMatrix(poly, trajectories);
  return {
    polynomial: poly,
    roots: rootsOut,
    maxResidual,
    iterations,
    trajectories,
    rodColumns: rod.columns,
    rodMatrixText: rod.text,
    so4Mapping: mapRootsToSo4Mmio(rootsOut),
    fdtdSources: mapRootsToFdtdSources(rootsOut),
  };
}

export function solveTianYuanEquation(
  lhs: PolyExprAst,
  rhs: PolyExprAst | null,
  source = "",
  span?: SourceSpan,
): TianYuanSolveResult {
  const pLhs = extractPolynomial(lhs, source);
  const poly = rhs === null ? pLhs : addPoly(pLhs, extractPolynomial(rhs, source), -1);
  return solvePolynomialDurandKerner(poly, source, span);
}

export const TIANYUAN_SO4_MMIO_ADDRESSES = [
  MMIO.SO4_OMEGA_XY,
  MMIO.SO4_OMEGA_XZ,
  MMIO.SO4_OMEGA_XW,
  MMIO.SO4_OMEGA_YZ,
  MMIO.SO4_OMEGA_YW,
  MMIO.SO4_OMEGA_ZW,
] as const;
