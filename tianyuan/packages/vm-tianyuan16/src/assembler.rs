use core::fmt;
use std::collections::HashMap;

use crate::isa::{
    encode_branch, encode_direct, encode_ldi, encode_memcpy, encode_register, encode_wave_emit,
    Opcode, BRANCH_MAX, BRANCH_MIN, LDI_MAX,
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AsmError {
    pub line: usize,
    pub message: String,
}

impl AsmError {
    fn new(line: usize, message: impl Into<String>) -> Self {
        Self {
            line,
            message: message.into(),
        }
    }
}

impl fmt::Display for AsmError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "line {}: {}", self.line, self.message)
    }
}

impl std::error::Error for AsmError {}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AssembledProgram {
    pub words: Vec<u16>,
    pub origin: u16,
    pub symbols: Vec<(String, u16)>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Symbol {
    Value(u16),
}

#[derive(Clone, Debug)]
struct SourceLine {
    number: usize,
    text: String,
}

fn strip_comment(line: &str) -> &str {
    let semicolon = line.find(';').unwrap_or(line.len());
    let slash = line.find("//").unwrap_or(line.len());
    &line[..semicolon.min(slash)]
}

fn split_operands(text: &str) -> Vec<&str> {
    let mut result = Vec::new();
    let mut depth = 0_i32;
    let mut quote = false;
    let mut start = 0;
    for (index, ch) in text.char_indices() {
        match ch {
            '"' => quote = !quote,
            '[' if !quote => depth += 1,
            ']' if !quote => depth -= 1,
            ',' if !quote && depth == 0 => {
                result.push(text[start..index].trim());
                start = index + 1;
            }
            _ => {}
        }
    }
    let tail = text[start..].trim();
    if !tail.is_empty() {
        result.push(tail);
    }
    result
}

fn symbol_name(text: &str) -> bool {
    let mut chars = text.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphabetic() || first == '_' || first == '.') {
        return false;
    }
    chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '.')
}

struct Parser<'a> {
    symbols: &'a HashMap<String, Symbol>,
    line: usize,
    pc: u32,
}

impl<'a> Parser<'a> {
    fn error(&self, message: impl Into<String>) -> AsmError {
        AsmError::new(self.line, message)
    }

    fn value(&self, expression: &str) -> Result<i64, AsmError> {
        let text = expression.trim();
        if text.is_empty() {
            return Err(self.error("empty expression"));
        }
        let mut value = 0_i64;
        let mut sign = 1_i64;
        let mut term_start = 0;
        let bytes = text.as_bytes();
        let mut index = 0;
        while index <= bytes.len() {
            let at_split = index == bytes.len()
                || ((bytes[index] == b'+' || bytes[index] == b'-') && index > term_start);
            if at_split {
                let term = text[term_start..index].trim();
                if term.is_empty() {
                    return Err(self.error("missing expression term"));
                }
                value += sign * self.primary(term)?;
                if index < bytes.len() {
                    sign = if bytes[index] == b'-' { -1 } else { 1 };
                }
                term_start = index + 1;
            }
            index += 1;
        }
        Ok(value)
    }

    fn primary(&self, text: &str) -> Result<i64, AsmError> {
        if let Some(hex) = text.strip_prefix("0x").or_else(|| text.strip_prefix("0X")) {
            return i64::from_str_radix(hex, 16).map_err(|_| self.error("invalid hex literal"));
        }
        if text == "." || text == "$" {
            return Ok(self.pc as i64);
        }
        if let Ok(value) = text.parse::<i64>() {
            return Ok(value);
        }
        if symbol_name(text) {
            return match self.symbols.get(text) {
                Some(Symbol::Value(value)) => Ok(*value as i64),
                None => Err(self.error(format!("unknown symbol '{text}'"))),
            };
        }
        Err(self.error(format!("invalid expression '{text}'")))
    }

    fn register(&self, text: &str) -> Result<u8, AsmError> {
        let trimmed = text.trim();
        let prefix = trimmed
            .strip_prefix('R')
            .or_else(|| trimmed.strip_prefix('r'))
            .ok_or_else(|| self.error(format!("expected register, got '{trimmed}'")))?;
        let index: u8 = prefix
            .parse()
            .map_err(|_| self.error(format!("invalid register '{trimmed}'")))?;
        if index > 15 {
            return Err(self.error(format!("register R{index} out of range")));
        }
        Ok(index)
    }

    fn immediate(&self, text: &str, minimum: i64, maximum: i64) -> Result<i64, AsmError> {
        let value = self.value(text)?;
        if value < minimum || value > maximum {
            return Err(self.error(format!(
                "immediate {value} outside [{minimum}, {maximum}]"
            )));
        }
        Ok(value)
    }

    fn memory_operand(&self, text: &str) -> Result<(u8, i8), AsmError> {
        let trimmed = text.trim();
        let inner = trimmed
            .strip_prefix('[')
            .and_then(|value| value.strip_suffix(']'))
            .ok_or_else(|| self.error("memory operand must be [Rs+offset]"))?;
        let mut split_at = None;
        for (index, ch) in inner.char_indices().skip(1) {
            if ch == '+' || ch == '-' {
                split_at = Some(index);
                break;
            }
        }
        let (register_text, offset_text) = match split_at {
            Some(index) => (&inner[..index], &inner[index..]),
            None => (inner, "0"),
        };
        let register = self.register(register_text)?;
        let offset = self.immediate(offset_text, -4, 3)? as i8;
        Ok((register, offset))
    }

    fn encode_operands(
        &self,
        mnemonic: &str,
        operands: &[&str],
    ) -> Result<u16, AsmError> {
        let opcode = match mnemonic {
            "ADD" => Opcode::Add,
            "SUB" => Opcode::Sub,
            "MUL" => Opcode::Mul,
            "DIV" => Opcode::Div,
            "AND" => Opcode::And,
            "OR" => Opcode::Or,
            "XOR" => Opcode::Xor,
            "NOT" => Opcode::Not,
            "SHL" => Opcode::Shl,
            "SHR" => Opcode::Shr,
            "CMP" => Opcode::Cmp,
            "LD" => Opcode::Ld,
            "ST" => Opcode::St,
            "LDI" => Opcode::Ldi,
            "PUSH" => Opcode::Push,
            "POP" => Opcode::Pop,
            "MEMCPY" => Opcode::Memcpy,
            "JMP" => Opcode::Jmp,
            "JZ" => Opcode::Jz,
            "JNZ" => Opcode::Jnz,
            "JLT" => Opcode::Jlt,
            "CALL" => Opcode::Call,
            "RET" => Opcode::Ret,
            "SWI" => Opcode::Swi,
            "NOP" => Opcode::Nop,
            "HALT" => Opcode::Halt,
            "SIN16" => Opcode::Sin16,
            "COS16" => Opcode::Cos16,
            "ENTROPY" => Opcode::Entropy,
            "WAVE_EMIT" => Opcode::WaveEmit,
            "MEASURE" => Opcode::Measure,
            "TRAP" => Opcode::Trap,
            _ => return Err(self.error(format!("unknown mnemonic '{mnemonic}'"))),
        };

        let expect = |count: usize| -> Result<(), AsmError> {
            if operands.len() == count {
                Ok(())
            } else {
                Err(self.error(format!(
                    "{} expects {count} operand(s), got {}",
                    opcode.mnemonic(),
                    operands.len()
                )))
            }
        };

        match opcode {
            Opcode::Add
            | Opcode::Sub
            | Opcode::Mul
            | Opcode::Div
            | Opcode::And
            | Opcode::Or
            | Opcode::Xor
            | Opcode::Shl
            | Opcode::Shr
            | Opcode::Cmp
            | Opcode::Sin16
            | Opcode::Cos16
            | Opcode::Measure => {
                expect(2)?;
                Ok(encode_register(
                    opcode,
                    self.register(operands[0])?,
                    self.register(operands[1])?,
                    0,
                ))
            }
            Opcode::Not | Opcode::Push | Opcode::Pop | Opcode::Entropy => {
                expect(1)?;
                Ok(encode_register(opcode, self.register(operands[0])?, 0, 0))
            }
            Opcode::Ld | Opcode::St => {
                expect(2)?;
                let (base, offset) = self.memory_operand(operands[1])?;
                Ok(encode_register(
                    opcode,
                    self.register(operands[0])?,
                    base,
                    offset as u8 & 0x07,
                ))
            }
            Opcode::Ldi => {
                expect(2)?;
                let register = self.register(operands[0])?;
                let value = self.immediate(operands[1], 0, LDI_MAX as i64)? as u16;
                Ok(encode_ldi(register, value))
            }
            Opcode::Memcpy => {
                expect(3)?;
                let dst = self.register(operands[0])?;
                let src = self.register(operands[1])?;
                let count = self.register(operands[2])?;
                if count > 7 {
                    return Err(self.error("MEMCPY count register must be R0..R7"));
                }
                Ok(encode_memcpy(dst, src, count))
            }
            Opcode::Jmp | Opcode::Jz | Opcode::Jnz | Opcode::Jlt | Opcode::Call => {
                expect(1)?;
                let target = self.value(operands[0])?;
                let relative = target - (self.pc as i64 + 1);
                if relative < BRANCH_MIN as i64 || relative > BRANCH_MAX as i64 {
                    return Err(self.error(format!(
                        "branch target displacement {relative} outside [{BRANCH_MIN}, {BRANCH_MAX}]"
                    )));
                }
                Ok(encode_branch(opcode, relative as i16))
            }
            Opcode::Swi | Opcode::Trap => {
                expect(1)?;
                let value = self.immediate(operands[0], 0, 0x07ff)? as u16;
                Ok(encode_direct(opcode, value))
            }
            Opcode::Ret | Opcode::Nop | Opcode::Halt => {
                expect(0)?;
                Ok(opcode.as_bits() << 11)
            }
            Opcode::WaveEmit => {
                expect(1)?;
                let channel = self.immediate(operands[0], 0, 15)? as u8;
                Ok(encode_wave_emit(channel))
            }
        }
    }
}

fn decode_string_literal(token: &str) -> Result<String, String> {
    let body = token
        .strip_prefix('"')
        .and_then(|value| value.strip_suffix('"'))
        .ok_or_else(|| "string literal must be quoted".to_string())?;
    let mut output = String::new();
    let mut chars = body.chars();
    while let Some(ch) = chars.next() {
        if ch != '\\' {
            output.push(ch);
            continue;
        }
        match chars.next() {
            Some('n') => output.push('\n'),
            Some('r') => output.push('\r'),
            Some('t') => output.push('\t'),
            Some('\\') => output.push('\\'),
            Some('"') => output.push('"'),
            Some('0') => output.push('\0'),
            Some('x') => {
                let hi = chars.next().ok_or("truncated \\x escape")?;
                let lo = chars.next().ok_or("truncated \\x escape")?;
                let digits = [hi, lo].iter().collect::<String>();
                let value = u8::from_str_radix(&digits, 16).map_err(|_| "invalid \\x escape")?;
                output.push(value as char);
            }
            Some(other) => return Err(format!("unknown escape \\{other}")),
            None => return Err("truncated escape".to_string()),
        }
    }
    Ok(output)
}

struct PreparedLine<'a> {
    label: Option<&'a str>,
    body: &'a str,
}

fn prepare_line(text: &str) -> PreparedLine<'_> {
    let trimmed = text.trim();
    if let Some(colon) = trimmed.find(':') {
        let candidate = trimmed[..colon].trim();
        if symbol_name(candidate) {
            return PreparedLine {
                label: Some(candidate),
                body: trimmed[colon + 1..].trim(),
            };
        }
    }
    PreparedLine {
        label: None,
        body: trimmed,
    }
}

pub fn assemble(source: &str) -> Result<AssembledProgram, AsmError> {
    let lines: Vec<SourceLine> = source
        .lines()
        .enumerate()
        .map(|(index, raw)| SourceLine {
            number: index + 1,
            text: strip_comment(raw).trim().to_string(),
        })
        .filter(|line| !line.text.is_empty())
        .collect();

    let mut symbols: HashMap<String, Symbol> = HashMap::new();
    let mut pc = 0_u32;
    let mut max_pc = 0_u32;

    for line in &lines {
        let prepared = prepare_line(&line.text);
        if let Some(label) = prepared.label {
            if symbols.contains_key(label) {
                return Err(AsmError::new(line.number, format!("duplicate symbol '{label}'")));
            }
            if pc > u16::MAX as u32 {
                return Err(AsmError::new(line.number, "address exceeds 16 bits"));
            }
            symbols.insert(label.to_string(), Symbol::Value(pc as u16));
        }
        let body = prepared.body;
        if body.is_empty() {
            continue;
        }
        if body.starts_with('.') {
            let (directive, rest) = body
                .split_once(char::is_whitespace)
                .map_or((body, ""), |(a, b)| (a, b.trim()));
            match directive.to_ascii_lowercase().as_str() {
                ".org" => {
                    let parser = Parser {
                        symbols: &symbols,
                        line: line.number,
                        pc,
                    };
                    let value = parser.immediate(rest, 0, 0x7fff)?;
                    pc = value as u32;
                }
                ".equ" => {
                    let Some((name, expression)) = rest.split_once(',') else {
                        return Err(AsmError::new(line.number, ".equ requires NAME, expression"));
                    };
                    let name = name.trim();
                    if !symbol_name(name) {
                        return Err(AsmError::new(line.number, "invalid .equ symbol name"));
                    }
                    if symbols.contains_key(name) {
                        return Err(AsmError::new(line.number, format!("duplicate symbol '{name}'")));
                    }
                    let parser = Parser {
                        symbols: &symbols,
                        line: line.number,
                        pc,
                    };
                    let value = parser.immediate(expression.trim(), i16::MIN as i64, u16::MAX as i64)?;
                    symbols.insert(name.to_string(), Symbol::Value(value as u16));
                }
                ".dw" => {
                    let operands = split_operands(rest);
                    if operands.is_empty() {
                        return Err(AsmError::new(line.number, ".dw requires values"));
                    }
                    pc = pc
                        .checked_add(operands.len() as u32)
                        .ok_or_else(|| AsmError::new(line.number, "address overflow"))?;
                }
                ".str" => {
                    let literal = decode_string_literal(rest)
                        .map_err(|message| AsmError::new(line.number, message))?;
                    let words = literal.encode_utf16().count() + 1;
                    pc = pc
                        .checked_add(words as u32)
                        .ok_or_else(|| AsmError::new(line.number, "address overflow"))?;
                }
                other => {
                    return Err(AsmError::new(
                        line.number,
                        format!("unknown directive '{other}'"),
                    ));
                }
            }
        } else {
            pc = pc
                .checked_add(1)
                .ok_or_else(|| AsmError::new(line.number, "address overflow"))?;
        }
        if pc > 32768 {
            return Err(AsmError::new(line.number, "program exceeds 32K words"));
        }
        max_pc = max_pc.max(pc);
    }

    if max_pc == 0 {
        return Err(AsmError::new(0, "source contains no words"));
    }

    let mut image = vec![0_u16; max_pc as usize];
    let mut pc = 0_u32;
    for line in &lines {
        let prepared = prepare_line(&line.text);
        let body = prepared.body;
        if body.is_empty() {
            continue;
        }
        if body.starts_with('.') {
            let (directive, rest) = body
                .split_once(char::is_whitespace)
                .map_or((body, ""), |(a, b)| (a, b.trim()));
            match directive.to_ascii_lowercase().as_str() {
                ".org" => {
                    let parser = Parser {
                        symbols: &symbols,
                        line: line.number,
                        pc,
                    };
                    pc = parser.immediate(rest, 0, 0x7fff)? as u32;
                }
                ".equ" => {}
                ".dw" => {
                    let operands = split_operands(rest);
                    for operand in operands {
                        let parser = Parser {
                            symbols: &symbols,
                            line: line.number,
                            pc,
                        };
                        let value = parser.immediate(operand, i16::MIN as i64, u16::MAX as i64)?;
                        let index = pc as usize;
                        let slot = image
                            .get_mut(index)
                            .ok_or_else(|| AsmError::new(line.number, "write outside image"))?;
                        *slot = value as u16;
                        pc += 1;
                    }
                }
                ".str" => {
                    let literal = decode_string_literal(rest)
                        .map_err(|message| AsmError::new(line.number, message))?;
                    for unit in literal.encode_utf16() {
                        let index = pc as usize;
                        let slot = image
                            .get_mut(index)
                            .ok_or_else(|| AsmError::new(line.number, "write outside image"))?;
                        *slot = unit;
                        pc += 1;
                    }
                    let index = pc as usize;
                    let slot = image
                        .get_mut(index)
                        .ok_or_else(|| AsmError::new(line.number, "write outside image"))?;
                    *slot = 0;
                    pc += 1;
                }
                _ => {}
            }
        } else {
            let (mnemonic, rest) = body
                .split_once(char::is_whitespace)
                .map_or((body, ""), |(a, b)| (a, b.trim()));
            let parser = Parser {
                symbols: &symbols,
                line: line.number,
                pc,
            };
            let operands = split_operands(rest);
            let word = parser.encode_operands(&mnemonic.to_ascii_uppercase(), &operands)?;
            let index = pc as usize;
            let slot = image
                .get_mut(index)
                .ok_or_else(|| AsmError::new(line.number, "write outside image"))?;
            *slot = word;
            pc += 1;
        }
    }

    let mut sorted_symbols: Vec<(String, u16)> = symbols
        .into_iter()
        .filter_map(|(name, Symbol::Value(value))| Some((name, value)))
        .collect();
    sorted_symbols.sort_by(|a, b| a.0.cmp(&b.0));

    Ok(AssembledProgram {
        words: image,
        origin: 0,
        symbols: sorted_symbols,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_constants_and_data_are_resolved() {
        let source = r#"
            .equ COUNT, 3
            .org 0x10
        start:
            LDI R1, COUNT
            ADD R1, R2
            JMP start
            .org 0x20
        message:
            .str "天元"
            .dw message, 0x1234
        "#;
        let program = assemble(source).unwrap();
        assert_eq!(program.words.len(), 0x20 + 5);
        assert_eq!(program.words[0x10], encode_ldi(1, 3));
        assert_eq!(
            program.words[0x12],
            encode_branch(Opcode::Jmp, 0x10 - 0x13)
        );
        assert_eq!(u32::from(program.words[0x20]), '天' as u32);
        assert_eq!(u32::from(program.words[0x21]), '元' as u32);
        assert_eq!(program.words[0x22], 0);
        assert_eq!(program.words[0x23], 0x20);
        assert_eq!(program.words[0x24], 0x1234);
    }

    #[test]
    fn errors_are_structured() {
        let error = assemble("BOGUS R1, R2").unwrap_err();
        assert_eq!(error.line, 1);
        assert!(error.message.contains("unknown mnemonic"));
    }

    #[test]
    fn branch_range_is_checked() {
        let error = assemble(".org 0\nJMP 0x7fff").unwrap_err();
        assert!(error.message.contains("displacement"));
    }
}