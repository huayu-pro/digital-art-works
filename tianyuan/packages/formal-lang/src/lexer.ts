/**
 * Hand-written zero-regex scanner and Song-edition 朱批 diagnostic formatter
 * for `@tianyuan/formal-lang`.
 */

export interface SourcePos {
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

export interface SourceSpan {
  readonly start: SourcePos;
  readonly end: SourcePos;
}

export type DiagnosticPhase = "词法" | "句法" | "演算" | "天元" | "金石";

export interface FormalDiagnostic {
  readonly code: string;
  readonly phase: DiagnosticPhase;
  readonly message: string;
  readonly span: SourceSpan;
  readonly sourceLine: string;
  readonly caretLine: string;
  readonly formatted: string;
}

export class FormalLangError extends Error {
  public readonly diagnostic: FormalDiagnostic;

  public constructor(diagnostic: FormalDiagnostic) {
    super(diagnostic.formatted);
    this.name = "FormalLangError";
    this.diagnostic = diagnostic;
  }
}

export function makePos(offset: number, line: number, column: number): SourcePos {
  return { offset, line, column };
}

export function makeSpan(start: SourcePos, end: SourcePos): SourceSpan {
  return { start, end };
}

export function mergeSpans(a: SourceSpan, b: SourceSpan): SourceSpan {
  return { start: a.start, end: b.end };
}

function extractLine(source: string, lineNumber: number): string {
  let currentLine = 1;
  let lineStart = 0;
  const len = source.length;
  for (let i = 0; i < len; i += 1) {
    if (currentLine === lineNumber) {
      let lineEnd = source.indexOf("\n", lineStart);
      if (lineEnd === -1) lineEnd = len;
      if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 13) {
        lineEnd -= 1;
      }
      return source.slice(lineStart, lineEnd);
    }
    if (source.charCodeAt(i) === 10) {
      currentLine += 1;
      lineStart = i + 1;
    }
  }
  return lineStart <= len ? source.slice(lineStart) : "";
}

export function createDiagnostic(
  source: string,
  code: string,
  phase: DiagnosticPhase,
  message: string,
  span: SourceSpan,
): FormalDiagnostic {
  const line = Math.max(1, span.start.line);
  const col = Math.max(1, span.start.column);
  const sourceLine = extractLine(source, line);
  const width =
    span.end.line === span.start.line
      ? Math.max(1, span.end.column - span.start.column)
      : Math.max(1, sourceLine.length - col + 1);
  const lineNumStr = String(line);
  const padSpaces = " ".repeat(col - 1);
  const carets = width <= 1 ? "^" : "^" + "~".repeat(Math.min(width - 1, 32));
  const caretLine = `${" ".repeat(lineNumStr.length)} | ${padSpaces}${carets}`;
  const formatted = [
    `【朱批·${phase}讹 ${code}】第 ${line} 行第 ${col} 列：${message}`,
    `${lineNumStr} | ${sourceLine}`,
    caretLine,
  ].join("\n");
  return {
    code,
    phase,
    message,
    span,
    sourceLine,
    caretLine,
    formatted,
  };
}

export type TokenKind =
  | "KwLet"
  | "KwIn"
  | "KwIf"
  | "KwThen"
  | "KwElse"
  | "KwSolve"
  | "KwAsm"
  | "KwSet"
  | "KwGet"
  | "KwMacro"
  | "KwRun"
  | "Ident"
  | "Number"
  | "String"
  | "Lambda"
  | "Dot"
  | "Comma"
  | "Colon"
  | "Semi"
  | "At"
  | "LParen"
  | "RParen"
  | "LBrace"
  | "RBrace"
  | "LBracket"
  | "RBracket"
  | "Plus"
  | "Minus"
  | "Star"
  | "Slash"
  | "Caret"
  | "Eq"
  | "Arrow"
  | "RawBlock"
  | "Newline"
  | "Eof";

export interface Token {
  readonly kind: TokenKind;
  readonly lexeme: string;
  readonly span: SourceSpan;
  readonly numValue?: number;
  readonly isInteger?: boolean;
  readonly isHex?: boolean;
}

const KEYWORDS = new Map<string, TokenKind>([
  ["let", "KwLet"],
  ["令", "KwLet"],
  ["in", "KwIn"],
  ["if", "KwIf"],
  ["then", "KwThen"],
  ["else", "KwElse"],
  ["solve", "KwSolve"],
  ["tianyuan", "KwSolve"],
  ["天元", "KwSolve"],
  ["解", "KwSolve"],
  ["asm", "KwAsm"],
  ["金石", "KwAsm"],
  ["set", "KwSet"],
  ["设", "KwSet"],
  ["get", "KwGet"],
  ["macro", "KwMacro"],
  ["录", "KwMacro"],
  ["run", "KwRun"],
]);

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isHexDigit(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
  );
}

function isBinaryDigit(code: number): boolean {
  return code === 48 || code === 49;
}

function isIdentStart(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 || // '_'
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf)
  );
}

function isIdentContinue(code: number): boolean {
  return isIdentStart(code) || isAsciiDigit(code) || code === 39; // allow prime x'
}

function isHorizontalSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 13 || code === 0x3000;
}

export class Lexer {
  private readonly source: string;
  private offset = 0;
  private line = 1;
  private column = 1;
  private expectAsmBrace = false;

  public constructor(source: string) {
    this.source = source;
  }

  private pos(): SourcePos {
    return { offset: this.offset, line: this.line, column: this.column };
  }

  private peek(ahead = 0): number {
    const idx = this.offset + ahead;
    return idx < this.source.length ? this.source.charCodeAt(idx) : -1;
  }

  private advance(): number {
    if (this.offset >= this.source.length) return -1;
    const ch = this.source.charCodeAt(this.offset);
    this.offset += 1;
    if (ch === 10) {
      this.line += 1;
      this.column = 1;
    } else {
      this.column += 1;
    }
    return ch;
  }

  private error(code: string, message: string, start: SourcePos, end = this.pos()): never {
    throw new FormalLangError(createDiagnostic(this.source, code, "词法", message, { start, end }));
  }

  private skipCommentLine(): void {
    while (this.offset < this.source.length) {
      const ch = this.peek();
      if (ch === 10) break;
      this.advance();
    }
  }

  private scanRawAsmBlock(tokens: Token[]): void {
    const start = this.pos();
    let depth = 1;
    let inString = false;
    let escaped = false;
    while (this.offset < this.source.length) {
      const ch = this.peek();
      if (inString) {
        this.advance();
        if (escaped) {
          escaped = false;
        } else if (ch === 92) {
          escaped = true;
        } else if (ch === 34) {
          inString = false;
        }
        continue;
      }
      if (ch === 34) {
        inString = true;
        this.advance();
        continue;
      }
      if (ch === 123) {
        depth += 1;
        this.advance();
        continue;
      }
      if (ch === 125) {
        depth -= 1;
        if (depth === 0) {
          const end = this.pos();
          tokens.push({
            kind: "RawBlock",
            lexeme: this.source.slice(start.offset, end.offset),
            span: { start, end },
          });
          const rStart = this.pos();
          this.advance();
          const rEnd = this.pos();
          tokens.push({
            kind: "RBrace",
            lexeme: "}",
            span: { start: rStart, end: rEnd },
          });
          return;
        }
        this.advance();
        continue;
      }
      this.advance();
    }
    this.error("TY-LEX-004", "内联汇编块缺少闭合右花括号 '}'", start);
  }

  private scanNumber(start: SourcePos): Token {
    const first = this.advance();
    if (first === 48) {
      const next = this.peek();
      if (next === 120 || next === 88) {
        // 0x hex
        this.advance();
        const digitsStart = this.offset;
        while (true) {
          const c = this.peek();
          if (isHexDigit(c)) {
            this.advance();
          } else if (c === 95) {
            this.advance();
          } else {
            break;
          }
        }
        const end = this.pos();
        const raw = this.source.slice(digitsStart, end.offset).split("_").join("");
        if (raw.length === 0) {
          this.error("TY-LEX-002", "十六进制字面量 '0x' 后缺有效数字", start, end);
        }
        const num = Number.parseInt(raw, 16);
        return {
          kind: "Number",
          lexeme: this.source.slice(start.offset, end.offset),
          span: { start, end },
          numValue: num,
          isInteger: true,
          isHex: true,
        };
      }
      if (next === 98 || next === 66) {
        // 0b binary
        this.advance();
        const digitsStart = this.offset;
        while (true) {
          const c = this.peek();
          if (isBinaryDigit(c)) {
            this.advance();
          } else if (c === 95) {
            this.advance();
          } else {
            break;
          }
        }
        const end = this.pos();
        const raw = this.source.slice(digitsStart, end.offset).split("_").join("");
        if (raw.length === 0) {
          this.error("TY-LEX-002", "二进制字面量 '0b' 后缺有效比特", start, end);
        }
        const num = Number.parseInt(raw, 2);
        return {
          kind: "Number",
          lexeme: this.source.slice(start.offset, end.offset),
          span: { start, end },
          numValue: num,
          isInteger: true,
          isHex: false,
        };
      }
    }

    let isFloat = false;
    while (isAsciiDigit(this.peek())) {
      this.advance();
    }
    if (this.peek() === 46 && isAsciiDigit(this.peek(1))) {
      isFloat = true;
      this.advance();
      while (isAsciiDigit(this.peek())) {
        this.advance();
      }
    }
    const expCh = this.peek();
    if (expCh === 101 || expCh === 69) {
      const signOrDigit = this.peek(1);
      const afterSign = this.peek(2);
      const validExp =
        isAsciiDigit(signOrDigit) ||
        ((signOrDigit === 43 || signOrDigit === 45) && isAsciiDigit(afterSign));
      if (validExp) {
        isFloat = true;
        this.advance();
        if (this.peek() === 43 || this.peek() === 45) this.advance();
        while (isAsciiDigit(this.peek())) {
          this.advance();
        }
      }
    }
    const end = this.pos();
    const lexeme = this.source.slice(start.offset, end.offset);
    const numValue = Number(lexeme);
    if (!Number.isFinite(numValue)) {
      this.error("TY-LEX-003", `数值 '${lexeme}' 超出有限数域`, start, end);
    }
    return {
      kind: "Number",
      lexeme,
      span: { start, end },
      numValue,
      isInteger: !isFloat,
      isHex: false,
    };
  }

  private scanString(start: SourcePos): Token {
    this.advance(); // '"'
    let out = "";
    while (this.offset < this.source.length) {
      const ch = this.advance();
      if (ch === 34) {
        return {
          kind: "String",
          lexeme: out,
          span: { start, end: this.pos() },
        };
      }
      if (ch === 92) {
        const esc = this.advance();
        if (esc === -1) break;
        if (esc === 110) out += "\n";
        else if (esc === 114) out += "\r";
        else if (esc === 116) out += "\t";
        else if (esc === 34) out += '"';
        else if (esc === 92) out += "\\";
        else out += String.fromCharCode(esc);
      } else {
        out += String.fromCharCode(ch);
      }
    }
    this.error("TY-LEX-005", "字串常量未闭合", start);
  }

  public tokenize(): Token[] {
    const tokens: Token[] = [];
    while (this.offset < this.source.length) {
      const ch = this.peek();
      if (isHorizontalSpace(ch)) {
        this.advance();
        continue;
      }
      if (ch === 10) {
        const start = this.pos();
        this.advance();
        const end = this.pos();
        this.expectAsmBrace = false;
        tokens.push({ kind: "Newline", lexeme: "\n", span: { start, end } });
        continue;
      }
      if (ch === 47 && this.peek(1) === 47) {
        this.skipCommentLine();
        continue;
      }
      if (ch === 45 && this.peek(1) === 45) {
        this.skipCommentLine();
        continue;
      }
      if (ch === 35) {
        this.skipCommentLine();
        continue;
      }

      const start = this.pos();

      if (isAsciiDigit(ch)) {
        tokens.push(this.scanNumber(start));
        continue;
      }

      if (isIdentStart(ch)) {
        this.advance();
        while (isIdentContinue(this.peek())) {
          this.advance();
        }
        const end = this.pos();
        const lexeme = this.source.slice(start.offset, end.offset);
        const kind = KEYWORDS.get(lexeme) ?? "Ident";
        if (kind === "KwAsm") {
          this.expectAsmBrace = true;
        }
        tokens.push({ kind, lexeme, span: { start, end } });
        continue;
      }

      if (ch === 34) {
        tokens.push(this.scanString(start));
        continue;
      }

      if (ch === 92 || ch === 0x03bb) {
        this.advance();
        tokens.push({
          kind: "Lambda",
          lexeme: String.fromCharCode(ch),
          span: { start, end: this.pos() },
        });
        continue;
      }

      if (ch === 45 && this.peek(1) === 62) {
        this.advance();
        this.advance();
        tokens.push({ kind: "Arrow", lexeme: "->", span: { start, end: this.pos() } });
        continue;
      }

      this.advance();
      const end = this.pos();
      const single = String.fromCharCode(ch);
      switch (ch) {
        case 46:
          tokens.push({ kind: "Dot", lexeme: single, span: { start, end } });
          break;
        case 44:
          tokens.push({ kind: "Comma", lexeme: single, span: { start, end } });
          break;
        case 58:
          tokens.push({ kind: "Colon", lexeme: single, span: { start, end } });
          break;
        case 59:
          this.expectAsmBrace = false;
          tokens.push({ kind: "Semi", lexeme: single, span: { start, end } });
          break;
        case 64:
          tokens.push({ kind: "At", lexeme: single, span: { start, end } });
          break;
        case 40:
          tokens.push({ kind: "LParen", lexeme: single, span: { start, end } });
          break;
        case 41:
          tokens.push({ kind: "RParen", lexeme: single, span: { start, end } });
          break;
        case 123:
          tokens.push({ kind: "LBrace", lexeme: single, span: { start, end } });
          if (this.expectAsmBrace) {
            this.expectAsmBrace = false;
            this.scanRawAsmBlock(tokens);
          }
          break;
        case 125:
          tokens.push({ kind: "RBrace", lexeme: single, span: { start, end } });
          break;
        case 91:
          tokens.push({ kind: "LBracket", lexeme: single, span: { start, end } });
          break;
        case 93:
          tokens.push({ kind: "RBracket", lexeme: single, span: { start, end } });
          break;
        case 43:
          tokens.push({ kind: "Plus", lexeme: single, span: { start, end } });
          break;
        case 45:
          tokens.push({ kind: "Minus", lexeme: single, span: { start, end } });
          break;
        case 42:
          tokens.push({ kind: "Star", lexeme: single, span: { start, end } });
          break;
        case 47:
          tokens.push({ kind: "Slash", lexeme: single, span: { start, end } });
          break;
        case 94:
          tokens.push({ kind: "Caret", lexeme: single, span: { start, end } });
          break;
        case 61:
          tokens.push({ kind: "Eq", lexeme: single, span: { start, end } });
          break;
        default:
          this.error("TY-LEX-001", `非法字符 '${single}'，非本院算筹所容`, start, end);
      }
    }

    const eofPos = this.pos();
    tokens.push({ kind: "Eof", lexeme: "", span: { start: eofPos, end: eofPos } });
    return tokens;
  }
}

export function lexSource(source: string): Token[] {
  return new Lexer(source).tokenize();
}
