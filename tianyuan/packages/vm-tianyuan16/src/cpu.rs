use std::f64::consts::TAU;

use tianyuan_shared_abi::memory_map::{
    ADDRESS_MASK, ADDRESS_SPACE_WORDS, ACOUSTIC_EXCITATION_START, ACOUSTIC_CHANNELS,
    BOOT_END, IVT_START, R12_EXT_MMIO_WORDS, STACK_END, STACK_START,
};
use tianyuan_shared_abi::prng::{Xoshiro256PlusPlus, TIANYUAN_SEED};

use crate::assembler::{assemble, AsmError};
use crate::hypervisor::{CrackConfig, FaultCode};
use crate::isa::{decode, DecodeError, Decoded, Opcode};

pub const CPSR_Z: u16 = 1 << 0;
pub const CPSR_N: u16 = 1 << 1;
pub const CPSR_C: u16 = 1 << 2;
pub const CPSR_V: u16 = 1 << 3;
pub const CPSR_FAULT: u16 = tianyuan_shared_abi::memory_map::CPSR_FAULT;
pub const CPSR_HALT: u16 = tianyuan_shared_abi::memory_map::CPSR_HALT;

pub const ACCESS_NONE: u32 = 0;
pub const ACCESS_FETCH: u32 = 1;
pub const ACCESS_READ: u32 = 2;
pub const ACCESS_WRITE: u32 = 3;
pub const ACCESS_KIND_MASK: u32 = 0x3;
pub const ACCESS_FRAME_SHIFT: u32 = 2;
pub const ACCESS_FRAME_MASK: u32 = 0x3fff_ffff;

pub const CHECKPOINT_SLOTS: usize = 4;
pub const TRIG_TABLE_POINTS: usize = 2048;
pub const VM_FULL_STATE_HEADER_BYTES: usize = 256;
pub const VM_FULL_STATE_MAGIC: [u8; 4] = *b"TYVM";
pub const VM_FULL_STATE_VERSION: u32 = 1;
pub const VM_FULL_STATE_BYTES: usize = VM_FULL_STATE_HEADER_BYTES
    + ADDRESS_SPACE_WORDS * 2
    + ADDRESS_SPACE_WORDS
    + ADDRESS_SPACE_WORDS * 4
    + (ADDRESS_SPACE_WORDS / 8);
const Q30: f64 = 1_073_741_824.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FaultInfo {
    pub active: bool,
    pub code: u16,
    pub fault_address: u16,
    pub pc: u16,
    pub sp: u16,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Checkpoint {
    ram: Box<[u16; ADDRESS_SPACE_WORDS]>,
    heatmap: Box<[u32; ADDRESS_SPACE_WORDS]>,
    fault_bitmap: Box<[u8; ADDRESS_SPACE_WORDS]>,
    regs: [u16; 16],
    pc: u16,
    cpsr: u16,
    cycles: u64,
    intercalary_reservoir_bits: u64,
    entropy_state: [u64; 4],
    last_fault: FaultInfo,
    wave_events: u64,
    measure_events: u64,
    last_measure: u16,
    last_measure_address: u16,
}

impl Checkpoint {
    fn empty() -> Self {
        Self {
            ram: Box::new([0; ADDRESS_SPACE_WORDS]),
            heatmap: Box::new([0; ADDRESS_SPACE_WORDS]),
            fault_bitmap: Box::new([0; ADDRESS_SPACE_WORDS]),
            regs: [0; 16],
            pc: 0,
            cpsr: 0,
            cycles: 0,
            intercalary_reservoir_bits: 0,
            entropy_state: [0; 4],
            last_fault: FaultInfo::default(),
            wave_events: 0,
            measure_events: 0,
            last_measure: 0,
            last_measure_address: 0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum VmError {
    CheckpointSlotOutOfRange,
    CheckpointSlotEmpty,
    AddressOutOfRange,
    ProgramTooLarge,
    InvalidStateBuffer,
    AssemblyFailed(AsmError),
}

/// TIANYUAN-16 CPU and its entire hardware state.
///
/// The struct is 16-byte aligned for cross-language mirroring. Memory views
/// are exposed separately by address, so no host-side struct offset parsing is
/// required by JavaScript.
#[repr(C, align(16))]
pub struct Tianyuan16Vm {
    pub ram: [u16; ADDRESS_SPACE_WORDS],
    pub regs: [u16; 16],
    pub cpsr: u16,
    pub cycles: u64,
    pub intercalary_reservoir: f64,
    pub access_heatmap: [u32; ADDRESS_SPACE_WORDS],
    pub fault_bitmap: [u8; ADDRESS_SPACE_WORDS],
    pub pc: u16,
    checkpoints: [Option<Box<Checkpoint>>; CHECKPOINT_SLOTS],
    entropy: Xoshiro256PlusPlus,
    pub(crate) last_fault_state: FaultInfo,
    sine_table: Box<[i32; TRIG_TABLE_POINTS]>,
    cosine_table: Box<[i32; TRIG_TABLE_POINTS]>,
    host_inputs: [u16; 8],
    wave_events: u64,
    measure_events: u64,
    last_measure: u16,
    last_measure_address: u16,
    last_bus_address: u16,
    breakpoint_bitmap: [u8; ADDRESS_SPACE_WORDS / 8],
    breakpoints_active: u32,
    breakpoint_hit: Option<u16>,
    breakpoint_bypass_pc: Option<u16>,
    /// Round 12 host-only extended MMIO bank (`0xF030..0xF04B`). Deliberately
    /// separate from `ram`: never aliases the 64 KiB address space and is not
    /// part of `export_full_state`.
    pub extended_mmio: [u16; R12_EXT_MMIO_WORDS],
}

impl Default for Tianyuan16Vm {
    fn default() -> Self {
        Self::new()
    }
}

impl Tianyuan16Vm {
    pub fn new() -> Self {
        let mut sine_table = Box::new([0_i32; TRIG_TABLE_POINTS]);
        let mut cosine_table = Box::new([0_i32; TRIG_TABLE_POINTS]);
        for (index, value) in sine_table.iter_mut().enumerate() {
            let angle = TAU * (index as f64) / (TRIG_TABLE_POINTS as f64);
            *value = (angle.sin() * Q30) as i32;
        }
        for (index, value) in cosine_table.iter_mut().enumerate() {
            let angle = TAU * (index as f64) / (TRIG_TABLE_POINTS as f64);
            *value = (angle.cos() * Q30) as i32;
        }

        let mut vm = Self {
            ram: [0; ADDRESS_SPACE_WORDS],
            regs: [0; 16],
            cpsr: CPSR_HALT,
            cycles: 0,
            intercalary_reservoir: 0.0,
            access_heatmap: [ACCESS_NONE; ADDRESS_SPACE_WORDS],
            fault_bitmap: [0; ADDRESS_SPACE_WORDS],
            pc: 0,
            checkpoints: [None, None, None, None],
            entropy: Xoshiro256PlusPlus::from_seed(TIANYUAN_SEED),
            last_fault_state: FaultInfo::default(),
            sine_table,
            cosine_table,
            host_inputs: [0; 8],
            wave_events: 0,
            measure_events: 0,
            last_measure: 0,
            last_measure_address: 0,
            last_bus_address: 0,
            breakpoint_bitmap: [0; ADDRESS_SPACE_WORDS / 8],
            breakpoints_active: 0,
            breakpoint_hit: None,
            breakpoint_bypass_pc: None,
            extended_mmio: [0; R12_EXT_MMIO_WORDS],
        };
        vm.reset();
        vm
    }

    /// Create a VM, assemble the embedded boot kernel, load it at address zero,
    /// and arm execution from the reset vector.
    pub fn boot() -> Result<Self, VmError> {
        let mut vm = Self::new();
        vm.load_boot_kernel()?;
        Ok(vm)
    }

    pub const fn boot_source() -> &'static str {
        include_str!("../asm/boot_kernel.asm")
    }

    pub fn load_boot_kernel(&mut self) -> Result<usize, VmError> {
        let program = assemble(Self::boot_source()).map_err(VmError::AssemblyFailed)?;
        self.load_program(0, &program.words)
    }

    pub fn load_program(&mut self, address: u16, words: &[u16]) -> Result<usize, VmError> {
        let start = (address & ADDRESS_MASK) as usize;
        let end = start
            .checked_add(words.len())
            .filter(|end| *end <= ADDRESS_SPACE_WORDS)
            .ok_or(VmError::ProgramTooLarge)?;
        self.ram[start..end].copy_from_slice(words);
        self.reset();
        Ok(words.len())
    }

    /// Restore architectural state while preserving loaded RAM and host input.
    pub fn reset(&mut self) {
        self.regs = [0; 16];
        self.regs[15] = STACK_END;
        self.pc = 0;
        self.cpsr = 0;
        self.cycles = 0;
        self.intercalary_reservoir = 0.0;
        self.access_heatmap = [ACCESS_NONE; ADDRESS_SPACE_WORDS];
        self.fault_bitmap = [0; ADDRESS_SPACE_WORDS];
        self.entropy = Xoshiro256PlusPlus::from_seed(TIANYUAN_SEED);
        self.last_fault_state = FaultInfo::default();
        self.wave_events = 0;
        self.measure_events = 0;
        self.last_measure = 0;
        self.last_measure_address = 0;
        self.last_bus_address = 0;
        self.breakpoint_hit = None;
        self.breakpoint_bypass_pc = None;
        self.checkpoints = [None, None, None, None];
    }

    pub fn with_boot_kernel(self) -> Result<Self, VmError> {
        let mut vm = self;
        vm.load_boot_kernel()?;
        Ok(vm)
    }

    #[inline]
    pub fn sp(&self) -> u16 {
        self.regs[15]
    }

    #[inline]
    pub fn is_faulted(&self) -> bool {
        self.cpsr & CPSR_FAULT != 0
    }

    #[inline]
    pub fn is_halted(&self) -> bool {
        self.cpsr & CPSR_HALT != 0
    }

    pub fn fault_info(&self) -> FaultInfo {
        self.last_fault_state
    }

    pub fn wave_events(&self) -> u64 {
        self.wave_events
    }

    pub fn measure_events(&self) -> u64 {
        self.measure_events
    }

    pub fn last_measure(&self) -> u16 {
        self.last_measure
    }

    pub fn last_measure_address(&self) -> u16 {
        self.last_measure_address
    }

    pub fn set_host_input(&mut self, index: usize, value: u16) -> Result<(), VmError> {
        let slot = self.host_inputs.get_mut(index).ok_or(VmError::AddressOutOfRange)?;
        *slot = value;
        self.ram[tianyuan_shared_abi::memory_map::POINTER_X as usize + index] = value;
        Ok(())
    }

    /// Mirror live read-only MMIO reservoirs and host inputs into RAM for zero-copy GPU reads.
    pub fn sync_read_only_mmio_to_ram(&mut self) {
        let scaled = self.reservoir_scaled();
        let lo = scaled as u16;
        let high = (scaled >> 16) as u16;
        let overflow = if scaled > u32::MAX as u64 { 0x8000 } else { 0 };
        self.ram[tianyuan_shared_abi::memory_map::INTERCALARY_DRIFT_LO as usize] = lo;
        self.ram[tianyuan_shared_abi::memory_map::INTERCALARY_DRIFT_HI as usize] = high | overflow;
        for (index, value) in self.host_inputs.iter().enumerate() {
            self.ram[tianyuan_shared_abi::memory_map::POINTER_X as usize + index] = *value;
        }
    }

    /// Accumulate external non-integer residuals (e.g. VSOP87 tropical-year intercalary drift)
    /// into the global `INTERCALARY_DRIFT` reservoir and mirror immediately to MMIO 0x200E..0x200F.
    pub fn add_intercalary_drift(&mut self, delta: f64) {
        if delta.is_finite() && delta > 0.0 {
            self.intercalary_reservoir += delta;
            self.sync_read_only_mmio_to_ram();
        }
    }

    #[inline]
    fn register(&self, index: u8) -> u16 {
        self.regs[(index & 0x0f) as usize]
    }

    #[inline]
    fn set_register(&mut self, index: u8, value: u16) {
        self.regs[(index & 0x0f) as usize] = value;
    }

    #[inline]
    fn touch(&mut self, address: u16, kind: u32) {
        let slot = (address & ADDRESS_MASK) as usize;
        let frame = (self.cycles as u32) & ACCESS_FRAME_MASK;
        self.access_heatmap[slot] = (frame << ACCESS_FRAME_SHIFT) | kind;
    }

    fn set_logic_flags(&mut self, result: u16) {
        self.cpsr &= CPSR_FAULT | CPSR_HALT;
        if result == 0 {
            self.cpsr |= CPSR_Z;
        }
        if result & 0x8000 != 0 {
            self.cpsr |= CPSR_N;
        }
    }

    fn set_arithmetic_flags(&mut self, result: u16, carry: bool, overflow: bool) {
        self.cpsr &= CPSR_FAULT | CPSR_HALT;
        if result == 0 {
            self.cpsr |= CPSR_Z;
        }
        if result & 0x8000 != 0 {
            self.cpsr |= CPSR_N;
        }
        if carry {
            self.cpsr |= CPSR_C;
        }
        if overflow {
            self.cpsr |= CPSR_V;
        }
    }

    fn read_word(&mut self, address: u16) -> Result<u16, FaultCode> {
        let address = address & ADDRESS_MASK;
        self.last_bus_address = address;
        self.touch(address, ACCESS_READ);
        if address == tianyuan_shared_abi::memory_map::INTERCALARY_DRIFT_LO {
            let scaled = self.reservoir_scaled();
            return Ok(scaled as u16);
        }
        if address == tianyuan_shared_abi::memory_map::INTERCALARY_DRIFT_HI {
            let scaled = self.reservoir_scaled();
            let high = (scaled >> 16) as u16;
            let overflow = if scaled > u32::MAX as u64 { 0x8000 } else { 0 };
            return Ok(high | overflow);
        }
        if (tianyuan_shared_abi::memory_map::POINTER_X
            ..=tianyuan_shared_abi::memory_map::HEAD_DZ)
            .contains(&address)
        {
            let index = (address - tianyuan_shared_abi::memory_map::POINTER_X) as usize;
            return Ok(self.host_inputs[index]);
        }
        Ok(self.ram[address as usize])
    }

    fn reservoir_scaled(&self) -> u64 {
        if !self.intercalary_reservoir.is_finite() || self.intercalary_reservoir <= 0.0 {
            return 0;
        }
        let scaled = self.intercalary_reservoir * 65_536.0;
        if scaled >= u64::MAX as f64 {
            u64::MAX
        } else {
            scaled as u64
        }
    }

    fn write_word(&mut self, address: u16, value: u16) -> Result<(), FaultCode> {
        let address = address & ADDRESS_MASK;
        self.last_bus_address = address;
        self.touch(address, ACCESS_WRITE);
        if tianyuan_shared_abi::memory_map::is_read_only_mmio(address) {
            return Err(FaultCode::ReadOnlyMmio);
        }
        self.ram[address as usize] = value;
        Ok(())
    }

    fn push_word(&mut self, value: u16) -> Result<(), FaultCode> {
        let next_sp = self.regs[15].wrapping_sub(1);
        if next_sp < STACK_START || next_sp > STACK_END {
            return Err(FaultCode::StackOverflow);
        }
        self.regs[15] = next_sp;
        self.write_word(next_sp, value)
    }

    fn pop_word(&mut self) -> Result<u16, FaultCode> {
        if self.regs[15] >= STACK_END {
            return Err(FaultCode::StackUnderflow);
        }
        let next_sp = self.regs[15].wrapping_add(1);
        if next_sp > STACK_END {
            return Err(FaultCode::StackUnderflow);
        }
        let value = self.read_word(self.regs[15])?;
        self.regs[15] = next_sp;
        Ok(value)
    }

    fn branch_to(&mut self, target: i32) -> Result<(), FaultCode> {
        if !(0..=BOOT_END as i32).contains(&target) {
            return Err(FaultCode::FetchOutsideBoot);
        }
        self.pc = target as u16;
        Ok(())
    }

    fn relative_target(current_pc: u16, offset: i16) -> i32 {
        current_pc as i32 + 1 + offset as i32
    }

    fn trigger_fault(&mut self, code: FaultCode, address: u16) {
        self.fault(code as u16, address, CrackConfig::standard());
    }

    fn fail_decode(&mut self, address: u16) {
        self.trigger_fault(FaultCode::IllegalOpcode, address);
    }

    fn trig(&mut self, angle: u16, use_cosine: bool) -> i16 {
        let index = (angle as usize) >> 5;
        let fraction = (angle & 0x1f) as i64;
        let next = (index + 1) & (TRIG_TABLE_POINTS - 1);
        let table = if use_cosine {
            &self.cosine_table
        } else {
            &self.sine_table
        };
        let a = table[index] as i64;
        let b = table[next] as i64;
        let interpolated = ((a * (32 - fraction)) + (b * fraction)) >> 5;
        let rounded = (interpolated + (1 << 14)) >> 15;
        let clamped = rounded.clamp(i16::MIN as i64, i16::MAX as i64);
        self.intercalary_reservoir +=
            (interpolated as f64 / 32_768.0 - clamped as f64).abs();
        clamped as i16
    }

    fn execute_memcpy(&mut self, decoded: Decoded) -> Result<(), FaultCode> {
        let source = self.register(decoded.rs);
        let destination = self.register(decoded.rd);
        let count = self.register(decoded.aux) as usize;
        if count == 0 {
            return Ok(());
        }
        let source_end = source as usize + count;
        let destination_end = destination as usize + count;
        if source_end > ADDRESS_SPACE_WORDS || destination_end > ADDRESS_SPACE_WORDS {
            return Err(FaultCode::MemoryRange);
        }
        for address in destination..destination_end as u16 {
            if tianyuan_shared_abi::memory_map::is_read_only_mmio(address) {
                self.last_bus_address = address;
                return Err(FaultCode::ReadOnlyMmio);
            }
        }

        let backwards = destination > source && (destination as usize) < source_end;
        for step in 0..count {
            let offset = if backwards { count - 1 - step } else { step };
            let address = (source as usize + offset) as u16;
            let value = match self.read_word(address) {
                Ok(value) => value,
                Err(code) => return Err(code),
            };
            match self.write_word((destination as usize + offset) as u16, value) {
                Ok(()) => {}
                Err(code) => return Err(code),
            }
        }
        Ok(())
    }

    fn execute_wave_emit(&mut self, channel: u8) -> Result<(), FaultCode> {
        if (channel as usize) >= ACOUSTIC_CHANNELS {
            return Err(FaultCode::IllegalOpcode);
        }
        let control_address = ACOUSTIC_EXCITATION_START + (channel as u16) * 2;
        let position_address = control_address + 1;
        let control = self.read_word(control_address)?;
        let position = self.read_word(position_address)?;
        let instrument = (control >> 12) & 0x0f;
        let lu_index = (control >> 6) & 0x3f;
        let octave = (control >> 3) & 0x07;
        let trigger = (control >> 2) & 0x01;
        let velocity = control & 0x03;
        if trigger == 0 {
            return Ok(());
        }
        let x = (position & 0x00ff) as f64;
        let y = (position >> 8) as f64;
        let harmonic = (lu_index as f64 + 1.0) / 64.0;
        let octave_scale = (1_u32 << (octave as u32 & 0x07)) as f64;
        let spatial_phase = (x * 256.0 + y) / 65_536.0;
        let phase = (harmonic * octave_scale + spatial_phase).fract();
        let excitation = ((instrument + 1) as f64 / 16.0) * (velocity + 1) as f64 / 4.0;
        self.intercalary_reservoir += phase * excitation;
        self.wave_events = self.wave_events.wrapping_add(1);
        Ok(())
    }

    fn execute_swi(&mut self, code: u16) -> Result<(), FaultCode> {
        if code >= 0x0100 {
            self.regs[0] = code;
            return Ok(());
        }
        let vector_address = IVT_START + code;
        let target = self.ram[vector_address as usize];
        if target == 0 {
            self.regs[0] = code;
            return Ok(());
        }
        let return_pc = self.pc;
        self.push_word(return_pc)?;
        self.branch_to(target as i32)
    }

    /// Execute one instruction. Returns whether architectural progress was made.
    pub fn step(&mut self) -> bool {
        if self.is_halted() || self.is_faulted() {
            return false;
        }
        self.cycles = self.cycles.wrapping_add(1);
        let instruction_pc = self.pc;
        if instruction_pc > BOOT_END {
            self.trigger_fault(FaultCode::FetchOutsideBoot, instruction_pc);
            return false;
        }
        self.touch(instruction_pc, ACCESS_FETCH);
        let word = self.ram[instruction_pc as usize];
        self.pc = instruction_pc.wrapping_add(1);

        let decoded = match decode(word) {
            Ok(decoded) => decoded,
            Err(DecodeError::ReservedEncoding) => {
                self.fail_decode(instruction_pc);
                return false;
            }
        };

        let result = self.execute_decoded(decoded, instruction_pc);
        if let Err(code) = result {
            let address = match code {
                FaultCode::StackOverflow => self.regs[15].wrapping_sub(1),
                FaultCode::StackUnderflow => self.regs[15],
                FaultCode::ReadOnlyMmio | FaultCode::MemoryRange => self.last_bus_address,
                _ => instruction_pc,
            };
            self.trigger_fault(code, address);
            return false;
        }
        true
    }

    fn execute_decoded(&mut self, decoded: Decoded, instruction_pc: u16) -> Result<(), FaultCode> {
        match decoded.opcode {
            Opcode::Add => {
                let a = self.register(decoded.rd);
                let b = self.register(decoded.rs);
                let wide = a as u32 + b as u32;
                let result = wide as u16;
                let overflow = ((a ^ result) & (b ^ result) & 0x8000) != 0;
                self.set_register(decoded.rd, result);
                self.set_arithmetic_flags(result, wide > 0xffff, overflow);
            }
            Opcode::Sub => {
                let a = self.register(decoded.rd);
                let b = self.register(decoded.rs);
                let result = a.wrapping_sub(b);
                let overflow = ((a ^ b) & (a ^ result) & 0x8000) != 0;
                self.set_register(decoded.rd, result);
                self.set_arithmetic_flags(result, a >= b, overflow);
            }
            Opcode::Mul => {
                let result = self.register(decoded.rd).wrapping_mul(self.register(decoded.rs));
                self.set_register(decoded.rd, result);
                self.set_arithmetic_flags(result, false, false);
            }
            Opcode::Div => {
                let divisor = self.register(decoded.rs);
                if divisor == 0 {
                    return Err(FaultCode::DivideByZero);
                }
                let dividend = self.register(decoded.rd);
                let quotient = dividend / divisor;
                let remainder = dividend % divisor;
                self.set_register(decoded.rd, quotient);
                self.set_arithmetic_flags(quotient, false, false);
                self.intercalary_reservoir += remainder as f64 / divisor as f64;
            }
            Opcode::And => {
                let result = self.register(decoded.rd) & self.register(decoded.rs);
                self.set_register(decoded.rd, result);
                self.set_logic_flags(result);
            }
            Opcode::Or => {
                let result = self.register(decoded.rd) | self.register(decoded.rs);
                self.set_register(decoded.rd, result);
                self.set_logic_flags(result);
            }
            Opcode::Xor => {
                let result = self.register(decoded.rd) ^ self.register(decoded.rs);
                self.set_register(decoded.rd, result);
                self.set_logic_flags(result);
            }
            Opcode::Not => {
                let result = !self.register(decoded.rd);
                self.set_register(decoded.rd, result);
                self.set_logic_flags(result);
            }
            Opcode::Shl => {
                let amount = self.register(decoded.rs) & 0x0f;
                let value = self.register(decoded.rd);
                let result = value.wrapping_shl(amount as u32);
                let carry = amount != 0 && ((value >> (16 - amount)) & 1) != 0;
                self.set_register(decoded.rd, result);
                self.set_arithmetic_flags(result, carry, false);
            }
            Opcode::Shr => {
                let amount = self.register(decoded.rs) & 0x0f;
                let value = self.register(decoded.rd);
                let result = value.wrapping_shr(amount as u32);
                let carry = amount != 0 && ((value >> (amount - 1)) & 1) != 0;
                self.set_register(decoded.rd, result);
                self.set_arithmetic_flags(result, carry, false);
            }
            Opcode::Cmp => {
                let a = self.register(decoded.rd);
                let b = self.register(decoded.rs);
                let result = a.wrapping_sub(b);
                let overflow = ((a ^ b) & (a ^ result) & 0x8000) != 0;
                self.set_arithmetic_flags(result, a >= b, overflow);
            }
            Opcode::Ld => {
                let offset = ((decoded.aux << 5) as i8) >> 5;
                let base = self.register(decoded.rs);
                let address = base.wrapping_add(offset as i16 as u16) & ADDRESS_MASK;
                let value = self.read_word(address)?;
                self.set_register(decoded.rd, value);
            }
            Opcode::St => {
                let offset = ((decoded.aux << 5) as i8) >> 5;
                let base = self.register(decoded.rs);
                let address = base.wrapping_add(offset as i16 as u16) & ADDRESS_MASK;
                let value = self.register(decoded.rd);
                self.write_word(address, value)?;
            }
            Opcode::Ldi => {
                self.set_register(decoded.rd, decoded.immediate as u16);
            }
            Opcode::Push => {
                let value = self.register(decoded.rd);
                self.push_word(value)?;
            }
            Opcode::Pop => {
                let value = self.pop_word()?;
                self.set_register(decoded.rd, value);
            }
            Opcode::Memcpy => {
                self.execute_memcpy(decoded)?;
            }
            Opcode::Jmp => {
                self.branch_to(Self::relative_target(instruction_pc, decoded.immediate))?;
            }
            Opcode::Jz => {
                if self.cpsr & CPSR_Z != 0 {
                    self.branch_to(Self::relative_target(instruction_pc, decoded.immediate))?;
                }
            }
            Opcode::Jnz => {
                if self.cpsr & CPSR_Z == 0 {
                    self.branch_to(Self::relative_target(instruction_pc, decoded.immediate))?;
                }
            }
            Opcode::Jlt => {
                let negative = self.cpsr & CPSR_N != 0;
                let overflow = self.cpsr & CPSR_V != 0;
                if negative != overflow {
                    self.branch_to(Self::relative_target(instruction_pc, decoded.immediate))?;
                }
            }
            Opcode::Call => {
                let return_pc = self.pc;
                let target = Self::relative_target(instruction_pc, decoded.immediate);
                if !(0..=BOOT_END as i32).contains(&target) {
                    return Err(FaultCode::FetchOutsideBoot);
                }
                self.push_word(return_pc)?;
                self.pc = target as u16;
            }
            Opcode::Ret => {
                let target = self.pop_word()?;
                self.branch_to(target as i32)?;
            }
            Opcode::Swi => {
                self.execute_swi(decoded.immediate as u16)?;
            }
            Opcode::Nop => {}
            Opcode::Halt => {
                self.cpsr |= CPSR_HALT;
            }
            Opcode::Sin16 => {
                let angle = self.register(decoded.rs);
                let value = self.trig(angle, false);
                self.set_register(decoded.rd, value as u16);
            }
            Opcode::Cos16 => {
                let angle = self.register(decoded.rs);
                let value = self.trig(angle, true);
                self.set_register(decoded.rd, value as u16);
            }
            Opcode::Entropy => {
                let value = self.entropy.next_u16();
                self.set_register(decoded.rd, value);
            }
            Opcode::WaveEmit => {
                self.execute_wave_emit(decoded.rd)?;
            }
            Opcode::Measure => {
                let address = self.register(decoded.rs) & ADDRESS_MASK;
                let value = (self.access_heatmap[address as usize] & 0xffff) as u16;
                self.last_measure = value;
                self.last_measure_address = address;
                self.measure_events = self.measure_events.wrapping_add(1);
                self.set_register(decoded.rd, value);
            }
            Opcode::Trap => {
                let code = 0x8000 | (decoded.immediate as u16 & 0x07ff);
                self.fault(code, instruction_pc, CrackConfig::standard());
            }
        }
        Ok(())
    }

    /// Run at most `cycle_budget` instructions. Stops on fault, HALT, or armed hardware breakpoint.
    /// This path performs no heap allocation.
    pub fn step_cycles(&mut self, cycle_budget: u64) -> u64 {
        if self.is_halted() || self.is_faulted() || self.breakpoint_hit.is_some() {
            return 0;
        }
        let mut executed = 0_u64;
        if self.breakpoints_active == 0 {
            while executed < cycle_budget {
                if self.is_halted() || self.is_faulted() {
                    break;
                }
                if !self.step() {
                    break;
                }
                executed += 1;
            }
        } else {
            while executed < cycle_budget {
                if self.is_halted() || self.is_faulted() {
                    break;
                }
                let pc = self.pc & ADDRESS_MASK;
                if self.has_breakpoint(pc) {
                    if self.breakpoint_bypass_pc == Some(pc) {
                        self.breakpoint_bypass_pc = None;
                    } else {
                        self.breakpoint_hit = Some(pc);
                        break;
                    }
                } else {
                    self.breakpoint_bypass_pc = None;
                }
                if !self.step() {
                    break;
                }
                executed += 1;
            }
        }
        self.sync_read_only_mmio_to_ram();
        executed
    }

    #[inline]
    pub fn has_breakpoint(&self, address: u16) -> bool {
        let addr = (address & ADDRESS_MASK) as usize;
        (self.breakpoint_bitmap[addr >> 3] & (1 << (addr & 7))) != 0
    }

    pub fn set_breakpoint(&mut self, address: u16) {
        let addr = (address & ADDRESS_MASK) as usize;
        let mask = 1_u8 << (addr & 7);
        if (self.breakpoint_bitmap[addr >> 3] & mask) == 0 {
            self.breakpoint_bitmap[addr >> 3] |= mask;
            self.breakpoints_active = self.breakpoints_active.saturating_add(1);
        }
    }

    pub fn clear_breakpoint(&mut self, address: u16) {
        let addr_u16 = address & ADDRESS_MASK;
        let addr = addr_u16 as usize;
        let mask = 1_u8 << (addr & 7);
        if (self.breakpoint_bitmap[addr >> 3] & mask) != 0 {
            self.breakpoint_bitmap[addr >> 3] &= !mask;
            self.breakpoints_active = self.breakpoints_active.saturating_sub(1);
        }
        if self.breakpoint_hit == Some(addr_u16) {
            self.breakpoint_hit = None;
        }
        if self.breakpoint_bypass_pc == Some(addr_u16) {
            self.breakpoint_bypass_pc = None;
        }
    }

    pub fn toggle_breakpoint(&mut self, address: u16) -> bool {
        if self.has_breakpoint(address) {
            self.clear_breakpoint(address);
            false
        } else {
            self.set_breakpoint(address);
            true
        }
    }

    pub fn clear_all_breakpoints(&mut self) {
        self.breakpoint_bitmap.fill(0);
        self.breakpoints_active = 0;
        self.breakpoint_hit = None;
        self.breakpoint_bypass_pc = None;
    }

    pub fn breakpoint_count(&self) -> u32 {
        self.breakpoints_active
    }

    pub fn breakpoint_hit(&self) -> Option<u16> {
        self.breakpoint_hit
    }

    pub fn resume_from_breakpoint(&mut self) {
        if let Some(hit_pc) = self.breakpoint_hit.take() {
            self.breakpoint_bypass_pc = Some(hit_pc);
        }
    }

    pub fn step_one(&mut self) -> bool {
        if self.is_halted() || self.is_faulted() {
            return false;
        }
        self.breakpoint_hit = None;
        self.breakpoint_bypass_pc = None;
        let ok = self.step();
        if self.breakpoints_active != 0 && self.has_breakpoint(self.pc & ADDRESS_MASK) {
            self.breakpoint_hit = Some(self.pc & ADDRESS_MASK);
        }
        self.sync_read_only_mmio_to_ram();
        ok
    }

    pub fn trigger_explicit_crackle(&mut self, address: u16) {
        self.fault(FaultCode::ExplicitTrap as u16, address & ADDRESS_MASK, CrackConfig::standard());
    }

    pub fn save_checkpoint(&mut self, slot: usize) -> Result<(), VmError> {
        if slot >= CHECKPOINT_SLOTS {
            return Err(VmError::CheckpointSlotOutOfRange);
        }
        let mut checkpoint = match self.checkpoints[slot].take() {
            Some(existing) => existing,
            None => Box::new(Checkpoint::empty()),
        };
        checkpoint.ram.copy_from_slice(&self.ram);
        checkpoint.heatmap.copy_from_slice(&self.access_heatmap);
        checkpoint.fault_bitmap.copy_from_slice(&self.fault_bitmap);
        checkpoint.regs = self.regs;
        checkpoint.pc = self.pc;
        checkpoint.cpsr = self.cpsr;
        checkpoint.cycles = self.cycles;
        checkpoint.intercalary_reservoir_bits = self.intercalary_reservoir.to_bits();
        checkpoint.entropy_state = self.entropy.state();
        checkpoint.last_fault = self.last_fault_state;
        checkpoint.wave_events = self.wave_events;
        checkpoint.measure_events = self.measure_events;
        checkpoint.last_measure = self.last_measure;
        checkpoint.last_measure_address = self.last_measure_address;
        self.checkpoints[slot] = Some(checkpoint);
        Ok(())
    }

    pub fn rollback_checkpoint(&mut self, slot: usize) -> Result<(), VmError> {
        if slot >= CHECKPOINT_SLOTS {
            return Err(VmError::CheckpointSlotOutOfRange);
        }
        let checkpoint = self.checkpoints[slot].take().ok_or(VmError::CheckpointSlotEmpty)?;
        self.ram.copy_from_slice(&checkpoint.ram[..]);
        self.access_heatmap.copy_from_slice(&checkpoint.heatmap[..]);
        self.fault_bitmap.copy_from_slice(&checkpoint.fault_bitmap[..]);
        self.regs = checkpoint.regs;
        self.pc = checkpoint.pc;
        self.cpsr = checkpoint.cpsr;
        self.cycles = checkpoint.cycles;
        self.intercalary_reservoir = f64::from_bits(checkpoint.intercalary_reservoir_bits);
        self.entropy = Xoshiro256PlusPlus::restore(checkpoint.entropy_state);
        self.last_fault_state = checkpoint.last_fault;
        self.wave_events = checkpoint.wave_events;
        self.measure_events = checkpoint.measure_events;
        self.last_measure = checkpoint.last_measure;
        self.last_measure_address = checkpoint.last_measure_address;
        self.breakpoint_hit = None;
        self.breakpoint_bypass_pc = None;
        self.checkpoints[slot] = Some(checkpoint);
        Ok(())
    }

    pub fn checkpoint_is_present(&self, slot: usize) -> bool {
        self.checkpoints.get(slot).is_some_and(Option::is_some)
    }

    pub fn ram_hash(&self) -> u64 {
        let mut hash = 0xcbf2_9ce4_8422_2325_u64;
        for word in self.ram {
            hash ^= word as u64;
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
        hash
    }

    pub fn fault_cells(&self) -> usize {
        self.fault_bitmap.iter().filter(|cell| **cell != 0).count()
    }

    pub fn inject_asm(&mut self, address: u16, source: &str) -> Result<usize, VmError> {
        let program = assemble(source).map_err(VmError::AssemblyFailed)?;
        let start = (address & ADDRESS_MASK) as usize;
        let end = start
            .checked_add(program.words.len())
            .filter(|end| *end <= ADDRESS_SPACE_WORDS)
            .ok_or(VmError::ProgramTooLarge)?;
        self.ram[start..end].copy_from_slice(&program.words);
        Ok(program.words.len())
    }

    pub fn patch_word(&mut self, address: u16, value: u16) -> Result<(), VmError> {
        // Route the Round 12 extended window before the 15-bit mask so a raw
        // `0xF030` never aliases onto `0x7030` (epigraphy heap).
        if tianyuan_shared_abi::memory_map::is_r12_extended_mmio(address) {
            let index = tianyuan_shared_abi::memory_map::r12_extended_index(address);
            self.extended_mmio[index] = value;
            return Ok(());
        }
        let address = address & ADDRESS_MASK;
        self.write_word(address, value)
            .map_err(|_| VmError::AddressOutOfRange)
    }

    /// Read a Round 12 extended register, or `None` when `address` is outside
    /// the `0xF030..0xF04B` window. Never consult this in the VM hot path.
    pub fn read_extended_word(&self, address: u16) -> Option<u16> {
        let index = tianyuan_shared_abi::memory_map::r12_extended_index(address);
        self.extended_mmio.get(index).copied()
    }

    /// Trigger a host-initiated hardware interrupt (IRQ):
    /// writes `value` into `address` (rejecting read-only MMIO), lights up the access
    /// heatmap, and if `IVT_START + vector` holds a valid boot-region handler, pushes PC
    /// and vectors execution there. Returns whether an IVT handler was entered.
    pub fn trigger_irq(&mut self, vector: u8, address: u16, value: u16) -> Result<bool, VmError> {
        let addr = address & ADDRESS_MASK;
        self.write_word(addr, value)
            .map_err(|_| VmError::AddressOutOfRange)?;
        let ivt_addr = IVT_START + (vector as u16);
        let handler = self.ram[ivt_addr as usize];
        if handler != 0 && handler <= BOOT_END && !self.is_faulted() && !self.is_halted() {
            let return_pc = self.pc;
            if self.push_word(return_pc).is_ok() {
                self.pc = handler;
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Export complete deterministic architectural state into a caller-provided fixed buffer
    /// (`VM_FULL_STATE_BYTES` = 233,728 bytes) with zero heap allocations.
    pub fn export_full_state(&self, out: &mut [u8]) -> Result<usize, VmError> {
        if out.len() < VM_FULL_STATE_BYTES {
            return Err(VmError::InvalidStateBuffer);
        }
        let header = &mut out[..VM_FULL_STATE_HEADER_BYTES];
        header.fill(0);
        header[0..4].copy_from_slice(&VM_FULL_STATE_MAGIC);
        header[4..8].copy_from_slice(&VM_FULL_STATE_VERSION.to_le_bytes());
        header[8..10].copy_from_slice(&self.pc.to_le_bytes());
        header[10..12].copy_from_slice(&self.cpsr.to_le_bytes());
        header[12..16].copy_from_slice(&self.breakpoints_active.to_le_bytes());
        header[16..24].copy_from_slice(&self.cycles.to_le_bytes());
        header[24..32].copy_from_slice(&self.intercalary_reservoir.to_bits().to_le_bytes());
        let entropy_words = self.entropy.state();
        for (i, w) in entropy_words.iter().enumerate() {
            let off = 32 + i * 8;
            header[off..off + 8].copy_from_slice(&w.to_le_bytes());
        }
        for (i, r) in self.regs.iter().enumerate() {
            let off = 64 + i * 2;
            header[off..off + 2].copy_from_slice(&r.to_le_bytes());
        }
        for (i, inp) in self.host_inputs.iter().enumerate() {
            let off = 96 + i * 2;
            header[off..off + 2].copy_from_slice(&inp.to_le_bytes());
        }
        header[112..120].copy_from_slice(&self.wave_events.to_le_bytes());
        header[120..128].copy_from_slice(&self.measure_events.to_le_bytes());
        header[128..130].copy_from_slice(&self.last_measure.to_le_bytes());
        header[130..132].copy_from_slice(&self.last_measure_address.to_le_bytes());
        header[132..134].copy_from_slice(&self.last_bus_address.to_le_bytes());
        header[134] = u8::from(self.last_fault_state.active);
        header[136..138].copy_from_slice(&self.last_fault_state.code.to_le_bytes());
        header[138..140].copy_from_slice(&self.last_fault_state.fault_address.to_le_bytes());
        header[140..142].copy_from_slice(&self.last_fault_state.pc.to_le_bytes());
        header[142..144].copy_from_slice(&self.last_fault_state.sp.to_le_bytes());
        let hit_i32 = self.breakpoint_hit.map_or(-1_i32, |a| a as i32);
        let bypass_i32 = self.breakpoint_bypass_pc.map_or(-1_i32, |a| a as i32);
        header[144..148].copy_from_slice(&hit_i32.to_le_bytes());
        header[148..152].copy_from_slice(&bypass_i32.to_le_bytes());

        let mut cursor = VM_FULL_STATE_HEADER_BYTES;
        for &word in &self.ram {
            out[cursor..cursor + 2].copy_from_slice(&word.to_le_bytes());
            cursor += 2;
        }
        out[cursor..cursor + ADDRESS_SPACE_WORDS].copy_from_slice(&self.fault_bitmap);
        cursor += ADDRESS_SPACE_WORDS;
        for &heat in &self.access_heatmap {
            out[cursor..cursor + 4].copy_from_slice(&heat.to_le_bytes());
            cursor += 4;
        }
        let bp_len = ADDRESS_SPACE_WORDS / 8;
        out[cursor..cursor + bp_len].copy_from_slice(&self.breakpoint_bitmap);
        cursor += bp_len;
        Ok(cursor)
    }

    /// Restore complete deterministic architectural state from a `VM_FULL_STATE_BYTES` buffer.
    pub fn import_full_state(&mut self, src: &[u8]) -> Result<(), VmError> {
        if src.len() < VM_FULL_STATE_BYTES {
            return Err(VmError::InvalidStateBuffer);
        }
        let header = &src[..VM_FULL_STATE_HEADER_BYTES];
        if header[0..4] != VM_FULL_STATE_MAGIC {
            return Err(VmError::InvalidStateBuffer);
        }
        let version = u32::from_le_bytes([header[4], header[5], header[6], header[7]]);
        if version != VM_FULL_STATE_VERSION {
            return Err(VmError::InvalidStateBuffer);
        }
        let reservoir_bits = u64::from_le_bytes(header[24..32].try_into().unwrap());
        let reservoir = f64::from_bits(reservoir_bits);
        if !reservoir.is_finite() {
            return Err(VmError::InvalidStateBuffer);
        }

        self.pc = u16::from_le_bytes([header[8], header[9]]) & ADDRESS_MASK;
        self.cpsr = u16::from_le_bytes([header[10], header[11]]);
        self.cycles = u64::from_le_bytes(header[16..24].try_into().unwrap());
        self.intercalary_reservoir = reservoir;

        let mut entropy_words = [0_u64; 4];
        for (i, slot) in entropy_words.iter_mut().enumerate() {
            let off = 32 + i * 8;
            *slot = u64::from_le_bytes(header[off..off + 8].try_into().unwrap());
        }
        self.entropy = Xoshiro256PlusPlus::restore(entropy_words);

        for (i, r) in self.regs.iter_mut().enumerate() {
            let off = 64 + i * 2;
            *r = u16::from_le_bytes([header[off], header[off + 1]]);
        }
        for (i, inp) in self.host_inputs.iter_mut().enumerate() {
            let off = 96 + i * 2;
            *inp = u16::from_le_bytes([header[off], header[off + 1]]);
        }
        self.wave_events = u64::from_le_bytes(header[112..120].try_into().unwrap());
        self.measure_events = u64::from_le_bytes(header[120..128].try_into().unwrap());
        self.last_measure = u16::from_le_bytes([header[128], header[129]]);
        self.last_measure_address = u16::from_le_bytes([header[130], header[131]]);
        self.last_bus_address = u16::from_le_bytes([header[132], header[133]]);
        self.last_fault_state = FaultInfo {
            active: header[134] != 0,
            code: u16::from_le_bytes([header[136], header[137]]),
            fault_address: u16::from_le_bytes([header[138], header[139]]),
            pc: u16::from_le_bytes([header[140], header[141]]),
            sp: u16::from_le_bytes([header[142], header[143]]),
        };
        let hit_i32 = i32::from_le_bytes(header[144..148].try_into().unwrap());
        let bypass_i32 = i32::from_le_bytes(header[148..152].try_into().unwrap());
        self.breakpoint_hit = if (0..ADDRESS_SPACE_WORDS as i32).contains(&hit_i32) {
            Some(hit_i32 as u16)
        } else {
            None
        };
        self.breakpoint_bypass_pc = if (0..ADDRESS_SPACE_WORDS as i32).contains(&bypass_i32) {
            Some(bypass_i32 as u16)
        } else {
            None
        };

        let mut cursor = VM_FULL_STATE_HEADER_BYTES;
        for word in &mut self.ram {
            *word = u16::from_le_bytes([src[cursor], src[cursor + 1]]);
            cursor += 2;
        }
        self.fault_bitmap.copy_from_slice(&src[cursor..cursor + ADDRESS_SPACE_WORDS]);
        cursor += ADDRESS_SPACE_WORDS;
        for heat in &mut self.access_heatmap {
            *heat = u32::from_le_bytes([
                src[cursor],
                src[cursor + 1],
                src[cursor + 2],
                src[cursor + 3],
            ]);
            cursor += 4;
        }
        let bp_len = ADDRESS_SPACE_WORDS / 8;
        self.breakpoint_bitmap.copy_from_slice(&src[cursor..cursor + bp_len]);
        self.breakpoints_active = self
            .breakpoint_bitmap
            .iter()
            .map(|b| b.count_ones())
            .sum();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::isa::{encode_branch, encode_ldi, encode_register};

    fn vm_with(words: &[u16]) -> Tianyuan16Vm {
        let mut vm = Tianyuan16Vm::new();
        vm.load_program(0, words).unwrap();
        vm.reset();
        vm
    }

    #[test]
    fn flags_and_arithmetic_wrap() {
        let mut vm = vm_with(&[
            encode_ldi(1, 100),
            encode_ldi(2, 100),
            encode_register(Opcode::Add, 1, 2, 0),
            encode_register(Opcode::Cmp, 1, 1, 0),
            (Opcode::Halt.as_bits() << 11),
        ]);
        vm.step_cycles(5);
        assert_eq!(vm.regs[1], 200);
        assert_eq!(vm.cpsr & CPSR_Z, CPSR_Z);
        assert_eq!(vm.cpsr & CPSR_FAULT, 0);
    }

    #[test]
    fn every_opcode_executes_without_panic() {
        let words: [u16; 32] = [
            encode_register(Opcode::Add, 1, 2, 0),
            encode_register(Opcode::Sub, 1, 2, 0),
            encode_register(Opcode::Mul, 1, 2, 0),
            encode_register(Opcode::Div, 1, 2, 0),
            encode_register(Opcode::And, 1, 2, 0),
            encode_register(Opcode::Or, 1, 2, 0),
            encode_register(Opcode::Xor, 1, 2, 0),
            encode_register(Opcode::Not, 1, 0, 0),
            encode_register(Opcode::Shl, 1, 2, 0),
            encode_register(Opcode::Shr, 1, 2, 0),
            encode_register(Opcode::Cmp, 1, 2, 0),
            encode_register(Opcode::Ld, 1, 2, 0),
            encode_register(Opcode::St, 1, 2, 0),
            encode_ldi(1, 42),
            encode_register(Opcode::Push, 1, 0, 0),
            encode_register(Opcode::Pop, 1, 0, 0),
            encode_register(Opcode::Memcpy, 1, 2, 0),
            encode_branch(Opcode::Jmp, 0),
            encode_branch(Opcode::Jz, 0),
            encode_branch(Opcode::Jnz, 0),
            encode_branch(Opcode::Jlt, 0),
            encode_branch(Opcode::Call, 0),
            (Opcode::Ret.as_bits() << 11),
            encode_branch(Opcode::Swi, 10),
            (Opcode::Nop.as_bits() << 11),
            (Opcode::Halt.as_bits() << 11),
            encode_register(Opcode::Sin16, 1, 2, 0),
            encode_register(Opcode::Cos16, 1, 2, 0),
            encode_register(Opcode::Entropy, 1, 0, 0),
            a_wave(),
            encode_register(Opcode::Measure, 1, 2, 0),
            encode_branch(Opcode::Trap, 7),
        ];
        for (index, word) in words.iter().enumerate() {
            if (word >> 11) == Opcode::Trap.as_bits() {
                let mut vm = vm_with(&[*word]);
                let _ = vm.step();
                assert!(vm.is_faulted(), "TRAP must enter the controlled fault state");
                continue;
            }
            let mut vm = vm_with(&[*word]);
            vm.regs[2] = 1;
            vm.regs[15] = STACK_END - 1;
            vm.ram[(STACK_END - 1) as usize] = 0;
            let _ = vm.step();
            assert!(!vm.is_faulted(), "opcode {} faulted", index);
        }
    }

    fn a_wave() -> u16 {
        crate::isa::encode_wave_emit(0)
    }

    #[test]
    fn hardware_breakpoints_freeze_step_and_resume() {
        let mut vm = vm_with(&[
            encode_ldi(1, 10),
            encode_ldi(2, 20),
            encode_register(Opcode::Add, 1, 2, 0),
            encode_ldi(3, 99),
            (Opcode::Halt.as_bits() << 11),
        ]);
        vm.set_breakpoint(2);
        assert!(vm.has_breakpoint(2));
        let executed = vm.step_cycles(16);
        assert_eq!(executed, 2);
        assert_eq!(vm.pc, 2);
        assert_eq!(vm.breakpoint_hit(), Some(2));
        assert_eq!(vm.regs[1], 10);

        // Further step_cycles stays frozen until resumed or stepped.
        assert_eq!(vm.step_cycles(16), 0);
        assert_eq!(vm.pc, 2);

        // Single-step executes instruction at PC=2 and advances to PC=3.
        assert!(vm.step_one());
        assert_eq!(vm.pc, 3);
        assert_eq!(vm.regs[1], 30);

        // Re-arm at PC=3 and test resume bypass.
        vm.set_breakpoint(3);
        assert_eq!(vm.step_cycles(16), 0);
        assert_eq!(vm.breakpoint_hit(), Some(3));
        vm.resume_from_breakpoint();
        let rest = vm.step_cycles(16);
        assert_eq!(rest, 2);
        assert_eq!(vm.regs[3], 99);
        assert!(vm.is_halted());
    }

    #[test]
    fn explicit_crackle_fault_is_contained_and_restorable() {
        let mut vm = Tianyuan16Vm::boot().unwrap();
        vm.save_checkpoint(0).unwrap();
        let before = vm.ram_hash();
        vm.trigger_explicit_crackle(0x4050);
        assert!(vm.is_faulted());
        assert!(vm.fault_cells() > 64);
        vm.rollback_checkpoint(0).unwrap();
        assert!(!vm.is_faulted());
        assert_eq!(vm.fault_cells(), 0);
        assert_eq!(vm.ram_hash(), before);
    }

    #[test]
    fn trigger_irq_writes_memory_and_protects_read_only_mmio() {
        let mut vm = Tianyuan16Vm::boot().unwrap();
        let entered = vm
            .trigger_irq(0x0d, tianyuan_shared_abi::memory_map::POLARITY_INVERT, 0xffff)
            .unwrap();
        assert!(!entered);
        assert_eq!(
            vm.ram[tianyuan_shared_abi::memory_map::POLARITY_INVERT as usize],
            0xffff
        );
        // Read-only MMIO must be rejected without mutating memory.
        assert!(vm
            .trigger_irq(0x00, tianyuan_shared_abi::memory_map::HEAD_DX, 0x1234)
            .is_err());
        assert_eq!(
            vm.ram[tianyuan_shared_abi::memory_map::HEAD_DX as usize],
            0
        );
    }

    #[test]
    fn export_and_import_full_state_is_bit_exact() {
        let mut vm_a = Tianyuan16Vm::boot().unwrap();
        vm_a.step_cycles(40_000);
        vm_a.patch_word(0x200d, 0xffff).unwrap();
        vm_a.patch_word(0x3640, 0x0000).unwrap();
        vm_a.add_intercalary_drift(0.123456789);
        vm_a.set_breakpoint(0x0010);

        let mut buf = vec![0_u8; VM_FULL_STATE_BYTES];
        let written = vm_a.export_full_state(&mut buf).unwrap();
        assert_eq!(written, VM_FULL_STATE_BYTES);

        // Advance control VM 120 frames worth of cycles
        for _ in 0..120 {
            vm_a.step_cycles(2048);
        }

        // Restore into a completely fresh blank VM and advance identically
        let mut vm_b = Tianyuan16Vm::new();
        vm_b.import_full_state(&buf).unwrap();
        assert!(vm_b.has_breakpoint(0x0010));
        for _ in 0..120 {
            vm_b.step_cycles(2048);
        }

        assert_eq!(vm_a.ram, vm_b.ram);
        assert_eq!(vm_a.regs, vm_b.regs);
        assert_eq!(vm_a.pc, vm_b.pc);
        assert_eq!(vm_a.cpsr, vm_b.cpsr);
        assert_eq!(vm_a.cycles, vm_b.cycles);
        assert_eq!(
            vm_a.intercalary_reservoir.to_bits(),
            vm_b.intercalary_reservoir.to_bits()
        );
        assert_eq!(vm_a.entropy.state(), vm_b.entropy.state());
        assert_eq!(vm_a.access_heatmap, vm_b.access_heatmap);
        assert_eq!(vm_a.fault_bitmap, vm_b.fault_bitmap);
    }
}