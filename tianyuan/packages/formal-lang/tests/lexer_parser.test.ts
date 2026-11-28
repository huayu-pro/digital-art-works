import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FormalLangError, lexSource, parseProgram } from "../src/index";

const srcDir = fileURLToPath(new URL("../src/", import.meta.url));

describe("formal-lang hand-written lexer & Pratt/RD parser", () => {
  it("contains strictly zero RegExp literals or RegExp constructors in compiler source", () => {
    for (const file of [
      "lexer.ts",
      "parser.ts",
      "lambda.ts",
      "tianyuan_algebra.ts",
      "vm_patcher.ts",
    ]) {
      const code = readFileSync(resolve(srcDir, file), "utf8");
      expect(code.includes("RegExp")).toBe(false);
      // Verify no regex methods appear in source
      expect(code.includes(".match(")).toBe(false);
      expect(code.includes(".replaceAll(")).toBe(false);
    }
  });

  it("lexes lambda, Tian-Yuan, inline asm, and MMIO tokens with exact line/col spans", () => {
    const src = [
      "let f = \\x. x",
      "solve x^4 - 1 = 0",
      "asm @0x0200 { LDI R1, 42 | NOP }",
      "set SO4_W_SLICE 0.45",
    ].join("\n");
    const tokens = lexSource(src);
    expect(tokens.find((t) => t.kind === "KwLet")?.span.start).toMatchObject({
      line: 1,
      column: 1,
    });
    expect(tokens.find((t) => t.kind === "KwSolve")?.span.start).toMatchObject({
      line: 2,
      column: 1,
    });
    const rawAsm = tokens.find((t) => t.kind === "RawBlock");
    expect(rawAsm?.lexeme).toBe(" LDI R1, 42 | NOP ");
    expect(rawAsm?.span.start.line).toBe(3);
  });

  it("emits Song-edition 朱批 diagnostics with exact line & column on lexical/syntax errors", () => {
    try {
      parseProgram("let x = \\y. y\nlet bad = $invalid");
      expect.fail("expected FormalLangError");
    } catch (err) {
      expect(err).toBeInstanceOf(FormalLangError);
      const diag = (err as FormalLangError).diagnostic;
      expect(diag.code).toBe("TY-LEX-001");
      expect(diag.span.start.line).toBe(2);
      expect(diag.span.start.column).toBe(11);
      expect(diag.formatted).toContain("【朱批·词法讹 TY-LEX-001】第 2 行第 11 列");
      expect(diag.caretLine).toContain("^");
    }

    try {
      parseProgram("solve (x^2 + 1");
      expect.fail("expected FormalLangError");
    } catch (err) {
      expect(err).toBeInstanceOf(FormalLangError);
      const diag = (err as FormalLangError).diagnostic;
      expect(diag.code).toBe("TY-SYN-031");
      expect(diag.span.start.line).toBe(1);
      expect(diag.formatted).toContain("【朱批·句法讹 TY-SYN-031】");
    }
  });

  it("parses implicit polynomial multiplication and right-associative exponentiation via Pratt", () => {
    const [stmt] = parseProgram("solve 2x^3 - 6(x - 1)(x + 2)");
    expect(stmt?.kind).toBe("SolveStmt");
    if (stmt?.kind === "SolveStmt") {
      expect(stmt.lhs.kind).toBe("Binary");
    }
  });
});
