//! TIANYUAN-16 fixed-width instruction encoding.
//!
//! Every instruction is exactly one 16-bit word. The high five bits identify
//! one of 32 operations; the low eleven bits have an opcode-specific layout:
//!
//! * register form: `[op:5 | rd:4 | rs:4 | aux:3]`
//! * immediate form: `[op:5 | rd:4 | imm:7]` (`LDI`)
//! * branch form: `[op:5 | signed offset:11]` relative to the next PC
//! * direct form: `[op:5 | payload:11]` (`SWI`, `TRAP`)
//!
//! All register fields address R0..R15. Reserved payload bits are validated,
//! so malformed encodings are trapped instead of silently executed.

use core::fmt;

pub const INSTRUCTION_BITS: u32 = 16;
pub const OPCODE_SHIFT: u32 = 11;
pub const OPCODE_MASK: u16 = 0x1f;
pub const PAYLOAD_MASK: u16 = 0x07ff;
pub const BRANCH_MIN: i16 = -1024;
pub const BRANCH_MAX: i16 = 1023;
pub const LDI_MAX: u16 = 0x7f;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Opcode {
    Add = 0x00,
    Sub = 0x01,
    Mul = 0x02,
    Div = 0x03,
    And = 0x04,
    Or = 0x05,
    Xor = 0x06,
    Not = 0x07,
    Shl = 0x08,
    Shr = 0x09,
    Cmp = 0x0a,
    Ld = 0x0b,
    St = 0x0c,
    Ldi = 0x0d,
    Push = 0x0e,
    Pop = 0x0f,
    Memcpy = 0x10,
    Jmp = 0x11,
    Jz = 0x12,
    Jnz = 0x13,
    Jlt = 0x14,
    Call = 0x15,
    Ret = 0x16,
    Swi = 0x17,
    Nop = 0x18,
    Halt = 0x19,
    Sin16 = 0x1a,
    Cos16 = 0x1b,
    Entropy = 0x1c,
    WaveEmit = 0x1d,
    Measure = 0x1e,
    Trap = 0x1f,
}

pub const ALL_OPCODES: [Opcode; 32] = [
    Opcode::Add,
    Opcode::Sub,
    Opcode::Mul,
    Opcode::Div,
    Opcode::And,
    Opcode::Or,
    Opcode::Xor,
    Opcode::Not,
    Opcode::Shl,
    Opcode::Shr,
    Opcode::Cmp,
    Opcode::Ld,
    Opcode::St,
    Opcode::Ldi,
    Opcode::Push,
    Opcode::Pop,
    Opcode::Memcpy,
    Opcode::Jmp,
    Opcode::Jz,
    Opcode::Jnz,
    Opcode::Jlt,
    Opcode::Call,
    Opcode::Ret,
    Opcode::Swi,
    Opcode::Nop,
    Opcode::Halt,
    Opcode::Sin16,
    Opcode::Cos16,
    Opcode::Entropy,
    Opcode::WaveEmit,
    Opcode::Measure,
    Opcode::Trap,
];

impl Opcode {
    #[inline]
    pub const fn from_bits(bits: u16) -> Self {
        match bits & OPCODE_MASK {
            0x00 => Self::Add,
            0x01 => Self::Sub,
            0x02 => Self::Mul,
            0x03 => Self::Div,
            0x04 => Self::And,
            0x05 => Self::Or,
            0x06 => Self::Xor,
            0x07 => Self::Not,
            0x08 => Self::Shl,
            0x09 => Self::Shr,
            0x0a => Self::Cmp,
            0x0b => Self::Ld,
            0x0c => Self::St,
            0x0d => Self::Ldi,
            0x0e => Self::Push,
            0x0f => Self::Pop,
            0x10 => Self::Memcpy,
            0x11 => Self::Jmp,
            0x12 => Self::Jz,
            0x13 => Self::Jnz,
            0x14 => Self::Jlt,
            0x15 => Self::Call,
            0x16 => Self::Ret,
            0x17 => Self::Swi,
            0x18 => Self::Nop,
            0x19 => Self::Halt,
            0x1a => Self::Sin16,
            0x1b => Self::Cos16,
            0x1c => Self::Entropy,
            0x1d => Self::WaveEmit,
            0x1e => Self::Measure,
            _ => Self::Trap,
        }
    }

    #[inline]
    pub const fn as_bits(self) -> u16 {
        self as u16
    }

    pub const fn mnemonic(self) -> &'static str {
        match self {
            Self::Add => "ADD",
            Self::Sub => "SUB",
            Self::Mul => "MUL",
            Self::Div => "DIV",
            Self::And => "AND",
            Self::Or => "OR",
            Self::Xor => "XOR",
            Self::Not => "NOT",
            Self::Shl => "SHL",
            Self::Shr => "SHR",
            Self::Cmp => "CMP",
            Self::Ld => "LD",
            Self::St => "ST",
            Self::Ldi => "LDI",
            Self::Push => "PUSH",
            Self::Pop => "POP",
            Self::Memcpy => "MEMCPY",
            Self::Jmp => "JMP",
            Self::Jz => "JZ",
            Self::Jnz => "JNZ",
            Self::Jlt => "JLT",
            Self::Call => "CALL",
            Self::Ret => "RET",
            Self::Swi => "SWI",
            Self::Nop => "NOP",
            Self::Halt => "HALT",
            Self::Sin16 => "SIN16",
            Self::Cos16 => "COS16",
            Self::Entropy => "ENTROPY",
            Self::WaveEmit => "WAVE_EMIT",
            Self::Measure => "MEASURE",
            Self::Trap => "TRAP",
        }
    }
}

impl fmt::Display for Opcode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.mnemonic())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecodeError {
    ReservedEncoding,
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("reserved instruction encoding")
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Decoded {
    pub opcode: Opcode,
    pub rd: u8,
    pub rs: u8,
    pub aux: u8,
    /// Signed branch displacement, immediate (LDI/SWI/TRAP), or channel.
    pub immediate: i16,
}

#[inline]
pub const fn encode_register(opcode: Opcode, rd: u8, rs: u8, aux: u8) -> u16 {
    ((opcode.as_bits()) << OPCODE_SHIFT)
        | (((rd as u16) & 0x0f) << 7)
        | (((rs as u16) & 0x0f) << 3)
        | ((aux as u16) & 0x07)
}

#[inline]
pub const fn encode_ldi(rd: u8, immediate: u16) -> u16 {
    (Opcode::Ldi.as_bits() << OPCODE_SHIFT)
        | (((rd as u16) & 0x0f) << 7)
        | (immediate & LDI_MAX)
}

#[inline]
pub const fn encode_branch(opcode: Opcode, offset: i16) -> u16 {
    (opcode.as_bits() << OPCODE_SHIFT) | ((offset as u16) & PAYLOAD_MASK)
}

#[inline]
pub const fn encode_direct(opcode: Opcode, payload: u16) -> u16 {
    (opcode.as_bits() << OPCODE_SHIFT) | (payload & PAYLOAD_MASK)
}

#[inline]
pub const fn encode_wave_emit(channel: u8) -> u16 {
    (Opcode::WaveEmit.as_bits() << OPCODE_SHIFT) | (((channel as u16) & 0x0f) << 7)
}

#[inline]
pub const fn encode_memcpy(rd: u8, rs: u8, count_register: u8) -> u16 {
    (Opcode::Memcpy.as_bits() << OPCODE_SHIFT)
        | (((rd as u16) & 0x0f) << 7)
        | (((rs as u16) & 0x0f) << 3)
        | ((count_register as u16) & 0x07)
}

#[inline]
const fn sign_extend_11(value: u16) -> i16 {
    let shifted = (value & PAYLOAD_MASK) << 5;
    (shifted as i16) >> 5
}

#[inline]
const fn sign_extend_3(value: u16) -> i16 {
    let shifted = (value & 0x0007) << 13;
    (shifted as i16) >> 13
}

#[inline]
const fn payload_is_zero(word: u16) -> bool {
    (word & PAYLOAD_MASK) == 0
}

/// Decode one instruction word without any memory access.
pub fn decode(word: u16) -> Result<Decoded, DecodeError> {
    let opcode = Opcode::from_bits(word >> OPCODE_SHIFT);
    let rd = ((word >> 7) & 0x0f) as u8;
    let rs = ((word >> 3) & 0x0f) as u8;
    let aux = (word & 0x07) as u8;
    let payload = word & PAYLOAD_MASK;

    let invalid_aux = aux != 0;
    let invalid = match opcode {
        Opcode::Add
        | Opcode::Sub
        | Opcode::Mul
        | Opcode::Div
        | Opcode::And
        | Opcode::Or
        | Opcode::Xor
        | Opcode::Cmp
        | Opcode::Shl
        | Opcode::Shr
        | Opcode::Sin16
        | Opcode::Cos16
        | Opcode::Measure => invalid_aux,
        Opcode::Not => invalid_aux || ((word >> 3) & 0x0f) != 0,
        Opcode::Ld | Opcode::St | Opcode::Ldi | Opcode::Memcpy => false,
        Opcode::Push | Opcode::Pop => invalid_aux || ((word >> 3) & 0x0f) != 0,
        Opcode::Jmp
        | Opcode::Jz
        | Opcode::Jnz
        | Opcode::Jlt
        | Opcode::Call
        | Opcode::Swi
        | Opcode::Trap => false,
        Opcode::Ret | Opcode::Nop | Opcode::Halt => !payload_is_zero(word),
        Opcode::Entropy => invalid_aux || ((word >> 3) & 0x0f) != 0,
        Opcode::WaveEmit => (word & 0x007f) != 0 || (word >> 11) != Opcode::WaveEmit.as_bits(),
    };
    if invalid {
        return Err(DecodeError::ReservedEncoding);
    }

    let immediate = match opcode {
        Opcode::Ldi => (payload & LDI_MAX) as i16,
        Opcode::Jmp
        | Opcode::Jz
        | Opcode::Jnz
        | Opcode::Jlt
        | Opcode::Call => sign_extend_11(payload),
        Opcode::Swi | Opcode::Trap => payload as i16,
        Opcode::WaveEmit => ((payload >> 7) & 0x0f) as i16,
        Opcode::Ld | Opcode::St => sign_extend_3(payload),
        _ => 0,
    };

    Ok(Decoded {
        opcode,
        rd,
        rs,
        aux,
        immediate,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opcode_table_has_exactly_32_unique_entries() {
        assert_eq!(ALL_OPCODES.len(), 32);
        for (index, opcode) in ALL_OPCODES.iter().enumerate() {
            assert_eq!(opcode.as_bits(), index as u16);
            assert_eq!(Opcode::from_bits(index as u16), *opcode);
        }
    }

    #[test]
    fn every_opcode_round_trips_through_an_encoded_instruction() {
        for (index, opcode) in ALL_OPCODES.iter().enumerate() {
            let word = match opcode {
                Opcode::Ldi => encode_ldi(5, 0x55),
                Opcode::Jmp
                | Opcode::Jz
                | Opcode::Jnz
                | Opcode::Jlt
                | Opcode::Call => encode_branch(*opcode, -77),
                Opcode::Swi | Opcode::Trap => encode_direct(*opcode, 123),
                Opcode::WaveEmit => encode_wave_emit(9),
                Opcode::Memcpy => encode_memcpy(1, 2, 3),
                Opcode::Push | Opcode::Pop | Opcode::Not | Opcode::Entropy => {
                    encode_register(*opcode, 4, 0, 0)
                }
                Opcode::Ret | Opcode::Nop | Opcode::Halt => (index as u16) << OPCODE_SHIFT,
                Opcode::Ld | Opcode::St => encode_register(*opcode, 4, 6, 3),
                _ => encode_register(*opcode, 4, 6, 0),
            };
            let decoded = decode(word).expect("canonical instruction must decode");
            assert_eq!(decoded.opcode, *opcode);
        }
    }

    #[test]
    fn branch_offsets_are_signed_eleven_bit() {
        assert_eq!(decode(encode_branch(Opcode::Jmp, -1024)).unwrap().immediate, -1024);
        assert_eq!(decode(encode_branch(Opcode::Jmp, 1023)).unwrap().immediate, 1023);
        assert_eq!(decode(encode_branch(Opcode::Jmp, -1)).unwrap().immediate, -1);
    }

    #[test]
    fn reserved_bits_are_rejected() {
        let malformed = [
            encode_register(Opcode::Add, 1, 2, 1),
            encode_register(Opcode::Not, 1, 2, 0),
            encode_register(Opcode::Ret, 0, 0, 1),
            (Opcode::Halt.as_bits() << OPCODE_SHIFT) | 1,
            encode_wave_emit(2) | 1,
        ];
        for word in malformed {
            assert!(decode(word).is_err(), "expected rejection of {word:#06x}");
        }
    }
}