/**
 * Hand-written Recursive-Descent + Pratt parser for `@tianyuan/formal-lang`.
 * Zero regular expressions; preserves exact `SourceSpan` on every AST node.
 */

import {
  FormalLangError,
  createDiagnostic,
  lexSource,
  mergeSpans,
  type SourcePos,
  type SourceSpan,
  type Token,
  type TokenKind,
} from "./lexer.ts";

export type LambdaAst =
  | { readonly kind: "Var"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "Numeral"; readonly value: number; readonly span: SourceSpan }
  | { readonly kind: "Lam"; readonly param: string; readonly body: LambdaAst; readonly span: SourceSpan }
  | { readonly kind: "App"; readonly fn: LambdaAst; readonly arg: LambdaAst; readonly span: SourceSpan }
  | { readonly kind: "Let"; readonly name: string; readonly value: LambdaAst; readonly body: LambdaAst; readonly span: SourceSpan }
  | { readonly kind: "If"; readonly cond: LambdaAst; readonly thenBranch: LambdaAst; readonly elseBranch: LambdaAst; readonly span: SourceSpan };

export type PolyExprAst =
  | { readonly kind: "Const"; readonly value: number; readonly span: SourceSpan }
  | { readonly kind: "Var"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "Neg"; readonly inner: PolyExprAst; readonly span: SourceSpan }
  | {
      readonly kind: "Binary";
      readonly op: "+" | "-" | "*" | "/" | "^";
      readonly left: PolyExprAst;
      readonly right: PolyExprAst;
      readonly span: SourceSpan;
    };

export type StatementAst =
  | {
      readonly kind: "LetDecl";
      readonly name: string;
      readonly value: LambdaAst;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "SolveStmt";
      readonly lhs: PolyExprAst;
      readonly rhs: PolyExprAst | null;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "AsmStmt";
      readonly address: number;
      readonly rawBody: string;
      readonly bodyStart: SourcePos;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "SetMmioStmt";
      readonly register: string;
      readonly valueExpr: PolyExprAst;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "GetMmioStmt";
      readonly register: string;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "MacroDefStmt";
      readonly name: string;
      readonly body: readonly StatementAst[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "MacroRunStmt";
      readonly name: string;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "EvalLambdaStmt";
      readonly expr: LambdaAst;
      readonly span: SourceSpan;
    };

export class Parser {
  private readonly source: string;
  private readonly tokens: readonly Token[];
  private cursor = 0;

  public constructor(source: string, tokens?: readonly Token[]) {
    this.source = source;
    this.tokens = tokens ?? lexSource(source);
  }

  private peek(ahead = 0): Token {
    const idx = Math.min(this.cursor + ahead, this.tokens.length - 1);
    return this.tokens[idx]!;
  }

  private advance(): Token {
    const tok = this.peek();
    if (tok.kind !== "Eof") {
      this.cursor += 1;
    }
    return tok;
  }

  private skipSeparators(includeSemi = true): void {
    while (true) {
      const k = this.peek().kind;
      if (k === "Newline" || (includeSemi && k === "Semi")) {
        this.advance();
      } else {
        break;
      }
    }
  }

  private errorAt(code: string, message: string, span: SourceSpan): never {
    throw new FormalLangError(createDiagnostic(this.source, code, "句法", message, span));
  }

  private expect(kind: TokenKind, code: string, message: string): Token {
    const tok = this.peek();
    if (tok.kind !== kind) {
      this.errorAt(code, `${message}（此处实为 '${tok.lexeme || tok.kind}'）`, tok.span);
    }
    return this.advance();
  }

  private isStatementBoundary(tok: Token): boolean {
    return (
      tok.kind === "Newline" ||
      tok.kind === "Semi" ||
      tok.kind === "RBrace" ||
      tok.kind === "Eof"
    );
  }

  public parseProgram(): StatementAst[] {
    const stmts: StatementAst[] = [];
    this.skipSeparators(true);
    while (this.peek().kind !== "Eof") {
      stmts.push(this.parseStatement());
      const next = this.peek();
      if (!this.isStatementBoundary(next)) {
        this.errorAt(
          "TY-SYN-001",
          `语句末尾存在冗余符号 '${next.lexeme}'`,
          next.span,
        );
      }
      this.skipSeparators(true);
    }
    return stmts;
  }

  public parseStatement(): StatementAst {
    const tok = this.peek();
    switch (tok.kind) {
      case "KwLet":
        return this.parseLetStatement();
      case "KwSolve":
        return this.parseSolveStatement();
      case "KwAsm":
        return this.parseAsmStatement();
      case "KwSet":
        return this.parseSetStatement();
      case "KwGet":
        return this.parseGetStatement();
      case "KwMacro":
        return this.parseMacroStatement();
      case "KwRun":
        return this.parseRunStatement();
      default: {
        const expr = this.parseLambdaExpr();
        return { kind: "EvalLambdaStmt", expr, span: expr.span };
      }
    }
  }

  private parseLetStatement(): StatementAst {
    const kw = this.advance();
    const nameTok = this.expect("Ident", "TY-SYN-002", "let 绑定须指定标识符名");
    const params: Token[] = [];
    while (this.peek().kind === "Ident") {
      params.push(this.advance());
    }
    this.expect("Eq", "TY-SYN-003", "let 绑定缺 '=' 号");
    let value = this.parseLambdaExpr();
    for (let i = params.length - 1; i >= 0; i -= 1) {
      const p = params[i]!;
      value = {
        kind: "Lam",
        param: p.lexeme,
        body: value,
        span: mergeSpans(p.span, value.span),
      };
    }

    if (this.peek().kind === "KwIn") {
      this.advance();
      const body = this.parseLambdaExpr();
      const expr: LambdaAst = {
        kind: "Let",
        name: nameTok.lexeme,
        value,
        body,
        span: mergeSpans(kw.span, body.span),
      };
      return { kind: "EvalLambdaStmt", expr, span: expr.span };
    }

    return {
      kind: "LetDecl",
      name: nameTok.lexeme,
      value,
      span: mergeSpans(kw.span, value.span),
    };
  }

  private parseSolveStatement(): StatementAst {
    const kw = this.advance();
    const lhs = this.parsePolyExpr(0);
    let rhs: PolyExprAst | null = null;
    let endSpan = lhs.span;
    if (this.peek().kind === "Eq") {
      this.advance();
      rhs = this.parsePolyExpr(0);
      endSpan = rhs.span;
    }
    return {
      kind: "SolveStmt",
      lhs,
      rhs,
      span: mergeSpans(kw.span, endSpan),
    };
  }

  private parseAsmStatement(): StatementAst {
    const kw = this.advance();
    this.expect("At", "TY-SYN-004", "asm 指令须以 '@0x地址' 指定烧录基址");
    const addrTok = this.expect("Number", "TY-SYN-005", "asm 基址必须为十六进制或整数常量");
    if (!addrTok.isInteger || addrTok.numValue === undefined) {
      this.errorAt("TY-SYN-005", "asm 地址不可为小数", addrTok.span);
    }
    const address = addrTok.numValue;
    if (address < 0 || address > 0x7fff) {
      this.errorAt("TY-SYN-006", `asm 地址 0x${address.toString(16)} 超出 0x0000..0x7FFF 范围`, addrTok.span);
    }
    this.skipSeparators(false);
    this.expect("LBrace", "TY-SYN-007", "asm 烧录块缺左花括号 '{'");
    const rawTok = this.expect("RawBlock", "TY-SYN-008", "asm 烧录块内部异常");
    const rBrace = this.expect("RBrace", "TY-SYN-009", "asm 烧录块缺闭合右花括号 '}'");
    return {
      kind: "AsmStmt",
      address,
      rawBody: rawTok.lexeme,
      bodyStart: rawTok.span.start,
      span: mergeSpans(kw.span, rBrace.span),
    };
  }

  private parseSetStatement(): StatementAst {
    const kw = this.advance();
    const regTok = this.expect("Ident", "TY-SYN-010", "set 命令须指定 MMIO 寄存器名称");
    const valueExpr = this.parsePolyExpr(0);
    return {
      kind: "SetMmioStmt",
      register: regTok.lexeme,
      valueExpr,
      span: mergeSpans(kw.span, valueExpr.span),
    };
  }

  private parseGetStatement(): StatementAst {
    const kw = this.advance();
    const regTok = this.expect("Ident", "TY-SYN-011", "get 命令须指定 MMIO 寄存器名称");
    return {
      kind: "GetMmioStmt",
      register: regTok.lexeme,
      span: mergeSpans(kw.span, regTok.span),
    };
  }

  private parseMacroStatement(): StatementAst {
    const kw = this.advance();
    const nameTok = this.expect("Ident", "TY-SYN-012", "macro 定义须指定宏名");
    this.skipSeparators(false);
    this.expect("LBrace", "TY-SYN-013", "macro 宏体缺左花括号 '{'");
    const body: StatementAst[] = [];
    this.skipSeparators(true);
    while (this.peek().kind !== "RBrace" && this.peek().kind !== "Eof") {
      body.push(this.parseStatement());
      const next = this.peek();
      if (!this.isStatementBoundary(next)) {
        this.errorAt("TY-SYN-001", `宏体语句末尾存在冗余符号 '${next.lexeme}'`, next.span);
      }
      this.skipSeparators(true);
    }
    const rBrace = this.expect("RBrace", "TY-SYN-014", "macro 宏体缺闭合右花括号 '}'");
    return {
      kind: "MacroDefStmt",
      name: nameTok.lexeme,
      body,
      span: mergeSpans(kw.span, rBrace.span),
    };
  }

  private parseRunStatement(): StatementAst {
    const kw = this.advance();
    const nameTok = this.expect("Ident", "TY-SYN-015", "run 命令须指定宏名");
    return {
      kind: "MacroRunStmt",
      name: nameTok.lexeme,
      span: mergeSpans(kw.span, nameTok.span),
    };
  }

  // =========================================================================
  // Recursive-Descent Lambda Calculus Parser
  // =========================================================================

  public parseLambdaExpr(): LambdaAst {
    const tok = this.peek();
    if (tok.kind === "Lambda") {
      const lamTok = this.advance();
      const params: Token[] = [];
      while (this.peek().kind === "Ident") {
        params.push(this.advance());
      }
      if (params.length === 0) {
        this.errorAt("TY-SYN-020", "λ 抽象缺少形式参数", lamTok.span);
      }
      this.expect("Dot", "TY-SYN-021", "λ 形参表后缺 '.'");
      let body = this.parseLambdaExpr();
      for (let i = params.length - 1; i >= 0; i -= 1) {
        const p = params[i]!;
        body = {
          kind: "Lam",
          param: p.lexeme,
          body,
          span: mergeSpans(i === 0 ? lamTok.span : p.span, body.span),
        };
      }
      return body;
    }

    if (tok.kind === "KwLet") {
      const letTok = this.advance();
      const nameTok = this.expect("Ident", "TY-SYN-022", "局部 let 缺绑定名");
      const params: Token[] = [];
      while (this.peek().kind === "Ident") {
        params.push(this.advance());
      }
      this.expect("Eq", "TY-SYN-023", "局部 let 缺 '=' 号");
      let value = this.parseLambdaExpr();
      for (let i = params.length - 1; i >= 0; i -= 1) {
        const p = params[i]!;
        value = {
          kind: "Lam",
          param: p.lexeme,
          body: value,
          span: mergeSpans(p.span, value.span),
        };
      }
      this.expect("KwIn", "TY-SYN-024", "表达式级 let 缺 'in' 关键字");
      const body = this.parseLambdaExpr();
      return {
        kind: "Let",
        name: nameTok.lexeme,
        value,
        body,
        span: mergeSpans(letTok.span, body.span),
      };
    }

    if (tok.kind === "KwIf") {
      const ifTok = this.advance();
      const cond = this.parseLambdaExpr();
      this.expect("KwThen", "TY-SYN-025", "if 条件表达式缺 'then'");
      const thenBranch = this.parseLambdaExpr();
      this.expect("KwElse", "TY-SYN-026", "if 分支缺 'else'");
      const elseBranch = this.parseLambdaExpr();
      return {
        kind: "If",
        cond,
        thenBranch,
        elseBranch,
        span: mergeSpans(ifTok.span, elseBranch.span),
      };
    }

    return this.parseLambdaApp();
  }

  private canStartLambdaAtom(tok: Token): boolean {
    return (
      tok.kind === "Ident" ||
      tok.kind === "Number" ||
      tok.kind === "LParen" ||
      tok.kind === "Lambda" ||
      tok.kind === "KwLet" ||
      tok.kind === "KwIf"
    );
  }

  private parseLambdaApp(): LambdaAst {
    let expr = this.parseLambdaAtom();
    while (this.canStartLambdaAtom(this.peek())) {
      const next = this.peek();
      if (next.kind === "Lambda" || next.kind === "KwLet" || next.kind === "KwIf") {
        const rhs = this.parseLambdaExpr();
        expr = {
          kind: "App",
          fn: expr,
          arg: rhs,
          span: mergeSpans(expr.span, rhs.span),
        };
        break;
      }
      const arg = this.parseLambdaAtom();
      expr = {
        kind: "App",
        fn: expr,
        arg,
        span: mergeSpans(expr.span, arg.span),
      };
    }
    return expr;
  }

  private parseLambdaAtom(): LambdaAst {
    const tok = this.peek();
    if (tok.kind === "Ident") {
      this.advance();
      return { kind: "Var", name: tok.lexeme, span: tok.span };
    }
    if (tok.kind === "Number") {
      this.advance();
      if (!tok.isInteger || tok.numValue === undefined || tok.numValue < 0) {
        this.errorAt("TY-SYN-027", `λ 邱奇数仅容非负整数，实得 '${tok.lexeme}'`, tok.span);
      }
      return { kind: "Numeral", value: tok.numValue, span: tok.span };
    }
    if (tok.kind === "LParen") {
      const lp = this.advance();
      if (this.peek().kind === "RParen") {
        this.errorAt("TY-SYN-028", "空括号 '()' 非合法 λ 项", mergeSpans(lp.span, this.peek().span));
      }
      const inner = this.parseLambdaExpr();
      const rp = this.expect("RParen", "TY-SYN-029", "括号未闭合，缺 ')'");
      return { ...inner, span: mergeSpans(lp.span, rp.span) };
    }
    this.errorAt("TY-SYN-030", `期望 λ 原子项，实遇 '${tok.lexeme || tok.kind}'`, tok.span);
  }

  // =========================================================================
  // Pratt Expression Parser for Song Tian-Yuan Polynomials & Constant Arithmetic
  // =========================================================================

  public parsePolyExpr(minBp: number): PolyExprAst {
    let left = this.parsePolyPrefix();

    while (true) {
      const tok = this.peek();
      // Implicit multiplication: e.g. `6x^2`, `2(x-1)`, `(x-1)(x+1)`, `x(x-1)`
      if (tok.kind === "Ident" || tok.kind === "LParen") {
        const lBp = 20;
        const rBp = 21;
        if (lBp < minBp) break;
        const right = this.parsePolyExpr(rBp);
        left = {
          kind: "Binary",
          op: "*",
          left,
          right,
          span: mergeSpans(left.span, right.span),
        };
        continue;
      }

      let op: "+" | "-" | "*" | "/" | "^" | null = null;
      let lBp = 0;
      let rBp = 0;
      switch (tok.kind) {
        case "Plus":
          op = "+";
          lBp = 10;
          rBp = 11;
          break;
        case "Minus":
          op = "-";
          lBp = 10;
          rBp = 11;
          break;
        case "Star":
          op = "*";
          lBp = 20;
          rBp = 21;
          break;
        case "Slash":
          op = "/";
          lBp = 20;
          rBp = 21;
          break;
        case "Caret":
          op = "^";
          lBp = 30;
          rBp = 29; // right-associative
          break;
        default:
          break;
      }
      if (op === null || lBp < minBp) break;
      this.advance();
      const right = this.parsePolyExpr(rBp);
      left = {
        kind: "Binary",
        op,
        left,
        right,
        span: mergeSpans(left.span, right.span),
      };
    }

    return left;
  }

  private parsePolyPrefix(): PolyExprAst {
    const tok = this.peek();
    if (tok.kind === "Plus") {
      this.advance();
      return this.parsePolyExpr(25);
    }
    if (tok.kind === "Minus") {
      const minusTok = this.advance();
      const inner = this.parsePolyExpr(25);
      return { kind: "Neg", inner, span: mergeSpans(minusTok.span, inner.span) };
    }
    if (tok.kind === "Number") {
      this.advance();
      return { kind: "Const", value: tok.numValue ?? 0, span: tok.span };
    }
    if (tok.kind === "Ident") {
      this.advance();
      return { kind: "Var", name: tok.lexeme, span: tok.span };
    }
    if (tok.kind === "LParen") {
      const lp = this.advance();
      const inner = this.parsePolyExpr(0);
      const rp = this.expect("RParen", "TY-SYN-031", "多项式括号未闭合，缺 ')'");
      return { ...inner, span: mergeSpans(lp.span, rp.span) };
    }
    this.errorAt("TY-SYN-032", `多项式期望数字、天元 'x' 或 '('，实遇 '${tok.lexeme || tok.kind}'`, tok.span);
  }
}

export function parseProgram(source: string): StatementAst[] {
  return new Parser(source).parseProgram();
}
