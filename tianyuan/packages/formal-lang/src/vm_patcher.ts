/**
 * Inline TIANYUAN-16 Assembler Bridge, Named MMIO Registry, Macro Execution,
 * and Unified Formal-Language Session Controller.
 */

import {
  MMIO,
  encodeQ4_12Signed,
  encodeQ8_8Signed,
  isReadOnlyMmio,
  q4_12ToFloat,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";
import {
  FormalLangError,
  createDiagnostic,
  type SourcePos,
  type SourceSpan,
} from "./lexer.ts";
import {
  DEFAULT_CHURCH_PRELUDE,
  astToDeBruijn,
  evaluateLambdaTerm,
  type DbTerm,
  type LambdaEvalResult,
} from "./lambda.ts";
import { Parser, type StatementAst } from "./parser.ts";
import {
  evaluateConstantExpr,
  formatComplex,
  solveTianYuanEquation,
  type FdtdRootSource,
  type TianYuanSolveResult,
} from "./tianyuan_algebra.ts";

export interface VmPatchTarget {
  views(): { readonly ram: Uint16Array };
  readWord(address: number): number;
  patchWord(address: number, value: number): void;
  injectAsm(address: number, source: string): number;
  disassembleRange(address: number, count: number): string;
}

export type MmioEncoding = "q8_8" | "q4_12" | "u16" | "polarity";

export interface MmioRegisterDescriptor {
  readonly name: string;
  readonly address: number;
  readonly encoding: MmioEncoding;
  readonly readOnly: boolean;
  readonly description: string;
}

export const MMIO_REGISTRY: readonly MmioRegisterDescriptor[] = [
  { name: "OPTICS_CASCADE_ATTEN", address: MMIO.OPTICS_CASCADE_ATTEN, encoding: "q8_8", readOnly: false, description: "光瀑级联衰减 (Q8.8)" },
  { name: "SO4_OMEGA_XY", address: MMIO.SO4_OMEGA_XY, encoding: "q4_12", readOnly: false, description: "四维 XY 旋转角速 (Q4.12)" },
  { name: "SO4_OMEGA_XZ", address: MMIO.SO4_OMEGA_XZ, encoding: "q4_12", readOnly: false, description: "四维 XZ 旋转角速 (Q4.12)" },
  { name: "SO4_OMEGA_XW", address: MMIO.SO4_OMEGA_XW, encoding: "q4_12", readOnly: false, description: "四维 XW 旋转角速 (Q4.12)" },
  { name: "SO4_OMEGA_YZ", address: MMIO.SO4_OMEGA_YZ, encoding: "q4_12", readOnly: false, description: "四维 YZ 旋转角速 (Q4.12)" },
  { name: "SO4_OMEGA_YW", address: MMIO.SO4_OMEGA_YW, encoding: "q4_12", readOnly: false, description: "四维 YW 旋转角速 (Q4.12)" },
  { name: "SO4_OMEGA_ZW", address: MMIO.SO4_OMEGA_ZW, encoding: "q4_12", readOnly: false, description: "四维 ZW 旋转角速 (Q4.12)" },
  { name: "SO4_W_SLICE", address: MMIO.SO4_W_SLICE, encoding: "q4_12", readOnly: false, description: "四维超平面 w 切片 (Q4.12)" },
  { name: "SCALE_LOG10", address: MMIO.SCALE_LOG10, encoding: "q8_8", readOnly: false, description: "十二数量级标度 log10 (Q8.8)" },
  { name: "TDSE_HBAR_EFF", address: MMIO.TDSE_HBAR_EFF, encoding: "q8_8", readOnly: false, description: "量子有效约化普朗克常数 (Q8.8)" },
  { name: "ASEMIC_ENTROPY", address: MMIO.ASEMIC_ENTROPY, encoding: "polarity", readOnly: false, description: "伪文字同构熵 (0..1 / 0..0xFFFF)" },
  { name: "FDTD_WAVE_C", address: MMIO.FDTD_WAVE_C, encoding: "q8_8", readOnly: false, description: "声场波速 c (Q8.8, CFL<=0.6929)" },
  { name: "FDTD_DAMPING", address: MMIO.FDTD_DAMPING, encoding: "q8_8", readOnly: false, description: "声场阻尼系数 gamma (Q8.8)" },
  { name: "POLARITY_INVERT", address: MMIO.POLARITY_INVERT, encoding: "polarity", readOnly: false, description: "阴阳极性翻转 (0=阳纸 1=阴拓)" },
  { name: "INTERCALARY_DRIFT_LO", address: MMIO.INTERCALARY_DRIFT_LO, encoding: "u16", readOnly: true, description: "闰余累积低十六位 (只读)" },
  { name: "INTERCALARY_DRIFT_HI", address: MMIO.INTERCALARY_DRIFT_HI, encoding: "u16", readOnly: true, description: "闰余累积高十六位 (只读)" },
  { name: "POINTER_X", address: MMIO.POINTER_X, encoding: "u16", readOnly: true, description: "指针 X 坐标 (只读)" },
  { name: "POINTER_Y", address: MMIO.POINTER_Y, encoding: "u16", readOnly: true, description: "指针 Y 坐标 (只读)" },
  { name: "POINTER_BTN", address: MMIO.POINTER_BTN, encoding: "u16", readOnly: true, description: "指针按键掩码 (只读)" },
  { name: "KEY_MASK", address: MMIO.KEY_MASK, encoding: "u16", readOnly: true, description: "键盘状态掩码 (只读)" },
  { name: "MIC_RMS", address: MMIO.MIC_RMS, encoding: "u16", readOnly: true, description: "声学拾音均方根 (只读)" },
  { name: "HEAD_DX", address: MMIO.HEAD_DX, encoding: "q8_8", readOnly: true, description: "视差 X 位移 (只读)" },
  { name: "HEAD_DY", address: MMIO.HEAD_DY, encoding: "q8_8", readOnly: true, description: "视差 Y 位移 (只读)" },
  { name: "HEAD_DZ", address: MMIO.HEAD_DZ, encoding: "q8_8", readOnly: true, description: "视差 Z 位移 (只读)" },
  { name: "STRATA_SCROLL_X", address: MMIO.STRATA_SCROLL_X, encoding: "q8_8", readOnly: false, description: "五重景深横向卷轴位移 (Q8.8)" },
  { name: "STRATA_SCROLL_Y", address: MMIO.STRATA_SCROLL_Y, encoding: "q8_8", readOnly: false, description: "五重景深纵向卷轴位移 (Q8.8)" },
  { name: "STRATA_WIND_MM", address: MMIO.STRATA_WIND_MM, encoding: "q8_8", readOnly: false, description: "风场强度 mm (无符号 Q8.8)" },
  { name: "STRATA_PRESET", address: MMIO.STRATA_PRESET, encoding: "u16", readOnly: false, description: "建筑预设编号 0..3" },
];

const MMIO_BY_NAME = new Map<string, MmioRegisterDescriptor>(
  MMIO_REGISTRY.map((d) => [d.name, d]),
);

export function lookupMmioRegister(name: string): MmioRegisterDescriptor | undefined {
  return MMIO_BY_NAME.get(name.toUpperCase());
}

export function encodeMmioValue(desc: MmioRegisterDescriptor, rawValue: number): number {
  switch (desc.encoding) {
    case "q8_8":
      return encodeQ8_8Signed(rawValue);
    case "q4_12":
      return encodeQ4_12Signed(rawValue);
    case "polarity": {
      if (rawValue > 1.0 && Number.isInteger(rawValue)) {
        return rawValue & 0xffff;
      }
      const clamped = Math.max(0.0, Math.min(1.0, rawValue));
      return Math.round(clamped * 0xffff) & 0xffff;
    }
    case "u16":
      return Math.round(rawValue) & 0xffff;
  }
}

export function decodeMmioValue(desc: MmioRegisterDescriptor, word: number): number {
  const w = word & 0xffff;
  switch (desc.encoding) {
    case "q8_8":
      return q8_8ToFloat(w);
    case "q4_12":
      return q4_12ToFloat(w);
    case "polarity":
      return w / 0xffff;
    case "u16":
      return w;
  }
}

const VALID_MNEMONICS = new Set<string>([
  "ADD", "SUB", "MUL", "DIV", "AND", "OR", "XOR", "NOT",
  "SHL", "SHR", "CMP", "LD", "ST", "LDI", "PUSH", "POP",
  "MEMCPY", "JMP", "JZ", "JNZ", "JLT", "CALL", "RET", "SWI",
  "NOP", "HALT", "SIN16", "COS16", "ENTROPY", "WAVE_EMIT", "MEASURE", "TRAP",
]);

function splitAtTopLevelChar(text: string, sepCode: number): string[] {
  const out: string[] = [];
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 34) inQuote = !inQuote;
    else if (!inQuote && c === sepCode) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

function stripSlashComment(line: string): string {
  let inQuote = false;
  for (let i = 0; i < line.length - 1; i += 1) {
    const c = line.charCodeAt(i);
    if (c === 34) inQuote = !inQuote;
    else if (!inQuote && c === 47 && line.charCodeAt(i + 1) === 47) {
      return line.slice(0, i);
    }
  }
  return line;
}

function startsWithAsmStatement(segment: string): boolean {
  const trimmed = segment.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith(".")) return true;
  let i = 0;
  while (i < trimmed.length) {
    const c = trimmed.charCodeAt(i);
    if (c === 32 || c === 9 || c === 58) break;
    i += 1;
  }
  if (i < trimmed.length && trimmed.charCodeAt(i) === 58) {
    return true; // label:
  }
  const head = trimmed.slice(0, i).toUpperCase();
  return VALID_MNEMONICS.has(head);
}

/**
 * Normalize an inline `asm @addr { ... }` body into clean newline-separated lines
 * compatible with `TIANYUAN-16` Rust `assemble()`. Supports newline, `|`, and `;`
 * both as line comments (when followed by prose) and single-line instruction separators
 * (when followed by a valid mnemonic/directive/label).
 */
export function normalizeInlineAsmBody(rawBody: string): string {
  const rawLines = rawBody.split("\n");
  const outLines: string[] = [];
  for (const rawLine of rawLines) {
    const noSlash = stripSlashComment(rawLine);
    const pipeParts = splitAtTopLevelChar(noSlash, 124); // '|'
    for (const part of pipeParts) {
      const semiParts = splitAtTopLevelChar(part, 59); // ';'
      const first = (semiParts[0] ?? "").trim();
      if (first.length > 0) {
        outLines.push(first);
      }
      for (let s = 1; s < semiParts.length; s += 1) {
        const candidate = (semiParts[s] ?? "").trim();
        if (startsWithAsmStatement(candidate)) {
          outLines.push(candidate);
        } else {
          // Rest of this line is an assembly comment
          break;
        }
      }
    }
  }
  return outLines.join("\n");
}

function parseAsmErrorLine(message: string): { readonly lineOffset: number; readonly detail: string } {
  if (message.startsWith("AssemblyFailed(AsmError {")) {
    const lineKey = "line:";
    const msgKey = 'message: "';
    const li = message.indexOf(lineKey);
    const mi = message.indexOf(msgKey);
    let lineOffset = 1;
    let detail = message;
    if (li !== -1) {
      const numStart = li + lineKey.length;
      let numEnd = numStart;
      while (numEnd < message.length && message.charCodeAt(numEnd) !== 44) numEnd += 1;
      const parsed = Number.parseInt(message.slice(numStart, numEnd).trim(), 10);
      if (Number.isFinite(parsed) && parsed >= 1) lineOffset = parsed;
    }
    if (mi !== -1) {
      const start = mi + msgKey.length;
      const end = message.lastIndexOf('"');
      if (end > start) detail = message.slice(start, end);
    }
    return { lineOffset, detail };
  }
  return { lineOffset: 1, detail: message };
}

export interface AsmPatchOutcome {
  readonly address: number;
  readonly wordCount: number;
  readonly words: readonly number[];
  readonly disassembly: string;
}

export function flashInlineAsm(
  target: VmPatchTarget,
  address: number,
  rawBody: string,
  bodyStart: SourcePos,
  span: SourceSpan,
  source: string,
): AsmPatchOutcome {
  const normalized = normalizeInlineAsmBody(rawBody);
  if (normalized.trim().length === 0) {
    throw new FormalLangError(
      createDiagnostic(source, "TY-ASM-001", "金石", "内联汇编块空无指令", span),
    );
  }
  try {
    const wordCount = target.injectAsm(address & 0x7fff, normalized);
    const ram = target.views().ram;
    const words: number[] = [];
    for (let i = 0; i < wordCount; i += 1) {
      words.push(ram[(address + i) & 0x7fff] ?? 0);
    }
    const disassembly = target.disassembleRange(address & 0x7fff, wordCount);
    return { address: address & 0x7fff, wordCount, words, disassembly };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const parsed = parseAsmErrorLine(msg);
    const errLine = bodyStart.line + Math.max(0, parsed.lineOffset - 1);
    const errPos: SourcePos = {
      offset: bodyStart.offset,
      line: errLine,
      column: parsed.lineOffset === 1 ? bodyStart.column : 1,
    };
    throw new FormalLangError(
      createDiagnostic(
        source,
        "TY-ASM-002",
        "金石",
        `TIANYUAN-16 汇编烧录失败：${parsed.detail}`,
        { start: errPos, end: errPos },
      ),
    );
  }
}

export type ExecutionRecord =
  | { readonly kind: "let"; readonly name: string; readonly formatted: string }
  | { readonly kind: "lambda"; readonly result: LambdaEvalResult }
  | { readonly kind: "solve"; readonly result: TianYuanSolveResult }
  | { readonly kind: "asm"; readonly outcome: AsmPatchOutcome }
  | {
      readonly kind: "mmio_set";
      readonly register: string;
      readonly address: number;
      readonly value: number;
      readonly word: number;
    }
  | {
      readonly kind: "mmio_get";
      readonly register: string;
      readonly address: number;
      readonly value: number;
      readonly word: number;
    }
  | { readonly kind: "macro_def"; readonly name: string; readonly count: number }
  | { readonly kind: "macro_run"; readonly name: string; readonly records: readonly ExecutionRecord[] };

export interface SessionHooks {
  readonly vm?: VmPatchTarget;
  readonly onTianYuanSolved?: (result: TianYuanSolveResult) => void;
  readonly onMmioWritten?: (address: number, word: number, register: string) => void;
  readonly onAsmPatched?: (outcome: AsmPatchOutcome) => void;
  readonly onLambdaEvaluated?: (result: LambdaEvalResult) => void;
  readonly onFdtdSources?: (sources: readonly FdtdRootSource[]) => void;
}

export class FormalSession {
  public readonly bindings = new Map<string, DbTerm>(DEFAULT_CHURCH_PRELUDE);
  public readonly macros = new Map<string, readonly StatementAst[]>();
  public readonly localMmio = new Uint16Array(128);
  private readonly hooks: SessionHooks;

  public constructor(hooks: SessionHooks = {}) {
    this.hooks = hooks;
  }

  public execute(source: string): ExecutionRecord[] {
    const stmts = new Parser(source).parseProgram();
    const out: ExecutionRecord[] = [];
    for (const stmt of stmts) {
      out.push(this.execStatement(stmt, source, 0));
    }
    return out;
  }

  private execStatement(
    stmt: StatementAst,
    source: string,
    macroDepth: number,
  ): ExecutionRecord {
    switch (stmt.kind) {
      case "LetDecl": {
        const db = astToDeBruijn(stmt.value, this.bindings);
        this.bindings.set(stmt.name, db);
        return { kind: "let", name: stmt.name, formatted: `${stmt.name} := ${stmt.value.kind}` };
      }
      case "EvalLambdaStmt": {
        const db = astToDeBruijn(stmt.expr, this.bindings);
        const result = evaluateLambdaTerm(db, { source, span: stmt.span });
        this.hooks.onLambdaEvaluated?.(result);
        return { kind: "lambda", result };
      }
      case "SolveStmt": {
        const result = solveTianYuanEquation(stmt.lhs, stmt.rhs, source, stmt.span);
        if (this.hooks.vm !== undefined && result.roots.length > 0) {
          this.hooks.vm.patchWord(MMIO.SO4_W_SLICE, result.so4Mapping.wSliceWord);
          for (let i = 0; i < 6; i += 1) {
            this.hooks.vm.patchWord(
              MMIO.SO4_OMEGA_XY + i,
              result.so4Mapping.omegaWords[i] ?? 0,
            );
          }
        }
        this.hooks.onTianYuanSolved?.(result);
        if (result.fdtdSources.length > 0) {
          this.hooks.onFdtdSources?.(result.fdtdSources);
        }
        return { kind: "solve", result };
      }
      case "AsmStmt": {
        if (this.hooks.vm === undefined) {
          throw new FormalLangError(
            createDiagnostic(source, "TY-ASM-003", "金石", "当前会话未挂载 TIANYUAN-16 虚拟机", stmt.span),
          );
        }
        const outcome = flashInlineAsm(
          this.hooks.vm,
          stmt.address,
          stmt.rawBody,
          stmt.bodyStart,
          stmt.span,
          source,
        );
        this.hooks.onAsmPatched?.(outcome);
        return { kind: "asm", outcome };
      }
      case "SetMmioStmt": {
        const desc = lookupMmioRegister(stmt.register);
        if (desc === undefined) {
          throw new FormalLangError(
            createDiagnostic(
              source,
              "TY-MMIO-001",
              "金石",
              `未知 MMIO 寄存器 '${stmt.register}'`,
              stmt.span,
            ),
          );
        }
        if (desc.readOnly || isReadOnlyMmio(desc.address)) {
          throw new FormalLangError(
            createDiagnostic(
              source,
              "TY-MMIO-002",
              "金石",
              `寄存器 '${desc.name}' (0x${desc.address.toString(16)}) 属只读硬线，禁止写入`,
              stmt.span,
            ),
          );
        }
        const val = evaluateConstantExpr(stmt.valueExpr, source);
        const word = encodeMmioValue(desc, val);
        if (this.hooks.vm !== undefined) {
          this.hooks.vm.patchWord(desc.address, word);
        }
        this.localMmio[(desc.address - 0x2000) & 0x7f] = word;
        this.hooks.onMmioWritten?.(desc.address, word, desc.name);
        return {
          kind: "mmio_set",
          register: desc.name,
          address: desc.address,
          value: decodeMmioValue(desc, word),
          word,
        };
      }
      case "GetMmioStmt": {
        const desc = lookupMmioRegister(stmt.register);
        if (desc === undefined) {
          throw new FormalLangError(
            createDiagnostic(
              source,
              "TY-MMIO-001",
              "金石",
              `未知 MMIO 寄存器 '${stmt.register}'`,
              stmt.span,
            ),
          );
        }
        const word =
          this.hooks.vm !== undefined
            ? this.hooks.vm.readWord(desc.address)
            : (this.localMmio[(desc.address - 0x2000) & 0x7f] ?? 0);
        return {
          kind: "mmio_get",
          register: desc.name,
          address: desc.address,
          value: decodeMmioValue(desc, word),
          word,
        };
      }
      case "MacroDefStmt": {
        this.macros.set(stmt.name, stmt.body);
        return { kind: "macro_def", name: stmt.name, count: stmt.body.length };
      }
      case "MacroRunStmt": {
        if (macroDepth >= 32) {
          throw new FormalLangError(
            createDiagnostic(source, "TY-MAC-002", "金石", `宏 '${stmt.name}' 递归深度超 32 层`, stmt.span),
          );
        }
        const body = this.macros.get(stmt.name);
        if (body === undefined) {
          throw new FormalLangError(
            createDiagnostic(source, "TY-MAC-001", "金石", `未定义之宏 '${stmt.name}'`, stmt.span),
          );
        }
        const records: ExecutionRecord[] = [];
        for (const inner of body) {
          records.push(this.execStatement(inner, source, macroDepth + 1));
        }
        return { kind: "macro_run", name: stmt.name, records };
      }
    }
  }
}

export function formatExecutionSummary(records: readonly ExecutionRecord[]): string[] {
  const lines: string[] = [];
  for (const rec of records) {
    switch (rec.kind) {
      case "let":
        lines.push(`令 ${rec.name} 定`);
        break;
      case "lambda": {
        const r = rec.result;
        const valTag =
          r.churchNumeral !== null
            ? ` = ${r.churchNumeral}`
            : r.churchBoolean !== null
              ? ` = ${r.churchBoolean}`
              : "";
        lines.push(`λ [${r.steps} 步] ${r.formatted}${valTag}`);
        break;
      }
      case "solve": {
        const roots = rec.result.roots.map((z) => formatComplex(z, 5)).join(" , ");
        lines.push(`天元 [${rec.result.iterations} 步 | err=${rec.result.maxResidual.toExponential(1)}] 根: ${roots}`);
        break;
      }
      case "asm":
        lines.push(
          `烧录 @0x${rec.outcome.address.toString(16).padStart(4, "0")} (${rec.outcome.wordCount} 字)`,
        );
        break;
      case "mmio_set":
        lines.push(
          `设 ${rec.register}(0x${rec.address.toString(16)}) <- 0x${rec.word.toString(16).padStart(4, "0")} (${rec.value.toFixed(4)})`,
        );
        break;
      case "mmio_get":
        lines.push(
          `查 ${rec.register}(0x${rec.address.toString(16)}) = 0x${rec.word.toString(16).padStart(4, "0")} (${rec.value.toFixed(4)})`,
        );
        break;
      case "macro_def":
        lines.push(`录宏 ${rec.name} (${rec.count} 式)`);
        break;
      case "macro_run":
        lines.push(`行宏 ${rec.name}:`);
        lines.push(...formatExecutionSummary(rec.records));
        break;
    }
  }
  return lines;
}
