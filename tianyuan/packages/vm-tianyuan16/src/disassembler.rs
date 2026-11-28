use core::fmt::Write;

use crate::isa::{decode, DecodeError, Decoded, Opcode};

fn format_register(register: u8) -> String {
    format!("R{register}")
}

fn format_decoded(decoded: Decoded, pc: u16) -> String {
    match decoded.opcode {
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
        | Opcode::Measure => format!(
            "{} {}, {}",
            decoded.opcode,
            format_register(decoded.rd),
            format_register(decoded.rs)
        ),
        Opcode::Not | Opcode::Push | Opcode::Pop | Opcode::Entropy => {
            format!("{} {}", decoded.opcode, format_register(decoded.rd))
        }
        Opcode::Ld | Opcode::St => {
            let sign = if decoded.immediate < 0 { '-' } else { '+' };
            format!(
                "{} {}, [R{}{}{}]",
                decoded.opcode,
                format_register(decoded.rd),
                decoded.rs,
                sign,
                decoded.immediate.unsigned_abs()
            )
        }
        Opcode::Ldi => format!(
            "LDI {}, 0x{:02x}",
            format_register(decoded.rd),
            decoded.immediate
        ),
        Opcode::Memcpy => format!(
            "MEMCPY {}, {}, {}",
            format_register(decoded.rd),
            format_register(decoded.rs),
            format_register(decoded.aux)
        ),
        Opcode::Jmp | Opcode::Jz | Opcode::Jnz | Opcode::Jlt | Opcode::Call => {
            let target = pc as i32 + 1 + decoded.immediate as i32;
            format!("{} {}", decoded.opcode, target)
        }
        Opcode::Swi | Opcode::Trap => {
            format!("{} {}", decoded.opcode, decoded.immediate)
        }
        Opcode::Ret | Opcode::Nop | Opcode::Halt => decoded.opcode.to_string(),
        Opcode::WaveEmit => format!("WAVE_EMIT {}", decoded.rd),
    }
}

/// Format one instruction word at a given program counter. Reserved encodings
/// are emitted as raw `.dw` words so every byte remains reproducible.
pub fn disassemble_word(word: u16, pc: u16) -> String {
    match decode(word) {
        Ok(decoded) => format_decoded(decoded, pc),
        Err(DecodeError::ReservedEncoding) => format!(".dw 0x{word:04x}"),
    }
}

/// Disassemble a contiguous range. Every emitted line starts with an address
/// comment for exact provenance; assemblers ignore that comment.
pub fn disassemble_range(ram: &[u16], address: u16, count: u16) -> String {
    let mut output = String::new();
    let start = (address & 0x7fff) as usize;
    let end = start.saturating_add(count as usize).min(ram.len());
    if start >= end {
        return output;
    }
    let _ = writeln!(output, ".org 0x{start:04x}");
    for index in start..end {
        let pc = index as u16;
        let word = ram.get(index).copied().unwrap_or(0);
        let _ = writeln!(
            output,
            "    {} ; @0x{:04x} = 0x{:04x}",
            disassemble_word(word, pc),
            pc,
            word
        );
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::assembler::assemble;
    use crate::isa::{
        encode_branch, encode_direct, encode_ldi, encode_memcpy, encode_register,
        encode_wave_emit, ALL_OPCODES,
    };

    #[test]
    fn every_opcode_disassembles_and_reassembles() {
        for opcode in ALL_OPCODES {
            let word = match opcode {
                Opcode::Ldi => encode_ldi(15, 0x7f),
                Opcode::Jmp
                | Opcode::Jz
                | Opcode::Jnz
                | Opcode::Jlt
                | Opcode::Call => encode_branch(opcode, -3),
                Opcode::Swi | Opcode::Trap => encode_direct(opcode, 300),
                Opcode::WaveEmit => encode_wave_emit(15),
                Opcode::Memcpy => encode_memcpy(1, 2, 3),
                Opcode::Ret | Opcode::Nop | Opcode::Halt => opcode.as_bits() << 11,
                Opcode::Not | Opcode::Push | Opcode::Pop | Opcode::Entropy => {
                    encode_register(opcode, 15, 0, 0)
                }
                Opcode::Ld | Opcode::St => encode_register(opcode, 1, 2, 0x5),
                _ => encode_register(opcode, 1, 2, 0),
            };
            let source = disassemble_range(&[word], 0, 1);
            let program = assemble(&source).expect("disassembly must assemble");
            assert_eq!(program.words, vec![word], "failed for {opcode}");
        }
    }

    #[test]
    fn kernel_round_trips_byte_exactly() {
        let program = assemble(crate::cpu::Tianyuan16Vm::boot_source()).unwrap();
        let text = disassemble_range(&program.words, 0, program.words.len() as u16);
        let again = match assemble(&text) {
            Ok(program) => program,
            Err(error) => {
                let lines: Vec<&str> = text.lines().collect();
                let start = error.line.saturating_sub(4);
                let end = (error.line + 3).min(lines.len());
                panic!(
                    "{error}\n{}",
                    lines[start..end].join("\n")
                );
            }
        };
        assert_eq!(again.words, program.words);
    }

    #[test]
    fn reserved_words_are_preserved() {
        let words = [0x0001_u16, 0x17ff, 0x4d2a];
        let text = disassemble_range(&words, 0, words.len() as u16);
        let again = assemble(&text).unwrap();
        assert_eq!(again.words, words);
    }
}