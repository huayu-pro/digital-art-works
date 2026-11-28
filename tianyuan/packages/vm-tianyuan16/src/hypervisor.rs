//! Controlled Ge ware crackle fault interception.
//!
//! Hardware faults never panic. They stop the VM, preserve the architectural
//! state for inspection, and paint a deterministic crack topology seeded from
//! the real faulting address, the current program counter and active stack
//! frames. A checkpoint can restore every piece of state bit-exactly.

use tianyuan_shared_abi::memory_map::{STACK_END, STACK_START};

use crate::cpu::{FaultInfo, Tianyuan16Vm, CPSR_FAULT};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u16)]
pub enum FaultCode {
    DivideByZero = 1,
    StackOverflow = 2,
    IllegalOpcode = 3,
    ReadOnlyMmio = 4,
    FetchOutsideBoot = 5,
    StackUnderflow = 6,
    MemoryRange = 7,
    ExplicitTrap = 0x7fff,
}

#[derive(Clone, Copy, Debug)]
pub struct CrackConfig {
    pub origin_steps: usize,
    pub branch_steps: usize,
}

impl CrackConfig {
    pub const fn standard() -> Self {
        Self {
            origin_steps: 96,
            branch_steps: 16,
        }
    }
}

impl Tianyuan16Vm {
    /// Enter the controlled fault state without unwinding or panicking.
    pub(crate) fn fault(&mut self, code: u16, address: u16, config: CrackConfig) {
        if self.cpsr & CPSR_FAULT != 0 {
            return;
        }
        self.last_fault_state = FaultInfo {
            active: true,
            code,
            fault_address: address,
            pc: self.pc,
            sp: self.regs[15],
        };
        self.cpsr |= CPSR_FAULT;
        self.propagate_crackle(address, config);
    }

    fn next_crack_seed(seed: &mut u64) -> u64 {
        let mut x = *seed;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        *seed = x;
        x
    }

    fn mark(&mut self, address: u16, value: u8) {
        let index = (address & 0x7fff) as usize;
        self.fault_bitmap[index] = value;
    }

    fn mark_crack_path(&mut self, origin: u16, steps: usize, group: u8, seed: u64) {
        let mut state = seed | 1;
        let mut stack = [0_u16; 1024];
        let mut depth = 1_usize;
        let mut marked = 1_usize;
        let start = origin & 0x7fff;
        stack[0] = start;
        self.mark(start, 0x80 | group);

        // Depth-first crack growth with backtracking. Each newly marked cell is
        // cardinally adjacent to the current crack frontier, so the entire
        // trajectory remains connected even when the walk turns around.
        while marked <= steps && depth > 0 {
            let address = stack[depth - 1];
            let x = (address & 0x00ff) as i32;
            let y = ((address >> 8) & 0x007f) as i32;
            let direction_start = (Self::next_crack_seed(&mut state) & 3) as u8;
            let mut advanced = false;
            for turn in 0..4_u8 {
                let direction = (direction_start + turn) & 3;
                let (nx, ny) = match direction {
                    0 => (x + 1, y),
                    1 => (x - 1, y),
                    2 => (x, y + 1),
                    _ => (x, y - 1),
                };
                if !(0..256).contains(&nx) || !(0..128).contains(&ny) {
                    continue;
                }
                let next = ((ny as u16) << 8) | nx as u16;
                if self.fault_bitmap[next as usize] != 0 {
                    continue;
                }
                self.mark(next, 0x40 | group);
                if depth < stack.len() {
                    stack[depth] = next;
                    depth += 1;
                }
                marked += 1;
                advanced = true;
                break;
            }
            if !advanced {
                depth -= 1;
            }
        }
    }

    fn propagate_crackle(&mut self, fault_address: u16, config: CrackConfig) {
        let seed = ((fault_address as u64) << 32)
            ^ ((self.pc as u64) << 16)
            ^ self.regs[15] as u64
            ^ self.cycles;
        self.mark_crack_path(fault_address, config.origin_steps, 1, seed);
        self.mark_crack_path(self.pc, config.branch_steps, 2, seed.rotate_left(17) | 1);
        self.mark_crack_path(
            self.regs[15],
            config.branch_steps,
            3,
            seed.rotate_left(33) | 1,
        );

        // Every occupied hardware-stack word is a real frame cell. Marking the
        // live stack span makes the crackle follow actual stack usage.
        let sp = self.regs[15];
        if (STACK_START..=STACK_END).contains(&sp) {
            for address in sp..=STACK_END {
                if self.fault_bitmap[address as usize] == 0 {
                    self.fault_bitmap[address as usize] = 0x20;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cpu::CPSR_FAULT;

    #[test]
    fn fault_marks_connected_crackle_and_halts() {
        let mut vm = Tianyuan16Vm::new();
        vm.fault(FaultCode::DivideByZero as u16, 0x2000, CrackConfig::standard());
        assert_ne!(vm.cpsr & CPSR_FAULT, 0);
        assert!(vm.fault_cells() > 64);
        let mut frontier = vec![0x2000_usize];
        let mut seen = vec![false; 32768];
        seen[0x2000] = true;
        let mut connected = 0;
        while let Some(address) = frontier.pop() {
            connected += 1;
            let x = address & 0xff;
            let y = address >> 8;
            let neighbours = [
                address.wrapping_sub(1),
                address + 1,
                address.wrapping_sub(256),
                address.wrapping_add(256),
            ];
            for neighbour in neighbours {
                if neighbour >= 32768 || seen[neighbour] {
                    continue;
                }
                let nx = neighbour & 0xff;
                let ny = neighbour >> 8;
                if x.abs_diff(nx) + y.abs_diff(ny) != 1 {
                    continue;
                }
                if vm.fault_bitmap[neighbour] != 0 {
                    seen[neighbour] = true;
                    frontier.push(neighbour);
                }
            }
        }
        assert!(connected > 64);
    }

    #[test]
    fn rollback_restores_every_state_word() {
        let mut vm = Tianyuan16Vm::new();
        vm.regs[1] = 0x1234;
        vm.ram[0x1234] = 0xabcd;
        vm.save_checkpoint(0).unwrap();
        let ram_hash = vm.ram_hash();
        let regs = vm.regs;
        let heatmap = vm.access_heatmap;
        vm.regs[1] = 0x7777;
        vm.ram[0x1234] = 0x0001;
        vm.fault(FaultCode::ExplicitTrap as u16, 0x20, CrackConfig::standard());
        assert!(vm.fault_cells() > 0);
        vm.rollback_checkpoint(0).unwrap();
        assert_eq!(vm.ram_hash(), ram_hash);
        assert_eq!(vm.regs, regs);
        assert_eq!(vm.access_heatmap, heatmap);
        assert_eq!(vm.fault_cells(), 0);
        assert_eq!(vm.cpsr & CPSR_FAULT, 0);
    }
}