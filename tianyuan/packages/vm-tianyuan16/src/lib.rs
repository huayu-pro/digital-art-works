//! TIANYUAN-16 VM, assembler and controlled fault hypervisor.

pub mod assembler;
pub mod cpu;
pub mod disassembler;
pub mod hypervisor;
pub mod isa;

pub use assembler::{assemble, AsmError, AssembledProgram};
pub use cpu::{
    Checkpoint, FaultInfo, Tianyuan16Vm, VmError, ACCESS_FETCH, ACCESS_NONE, ACCESS_READ,
    ACCESS_WRITE, CHECKPOINT_SLOTS, CPSR_FAULT, CPSR_HALT, CPSR_N, CPSR_V, CPSR_Z,
    VM_FULL_STATE_BYTES,
};
pub use disassembler::{disassemble_range, disassemble_word};
pub use hypervisor::{CrackConfig, FaultCode};
pub use isa::{decode, Decoded, DecodeError, Opcode, ALL_OPCODES};
pub use tianyuan_shared_abi::prng::{
    Pcg64, Xoshiro256PlusPlus, PCG64_DEFAULT_STREAM, TIANYUAN_SEED,
};

#[cfg(target_arch = "wasm32")]
mod wasm_exports {
    use wasm_bindgen::prelude::*;

    use crate::assembler::assemble;
    use crate::cpu::{Tianyuan16Vm, VM_FULL_STATE_BYTES};
    use crate::disassembler::disassemble_range;

    fn js_error(error: impl core::fmt::Debug) -> JsValue {
        JsValue::from_str(&format!("{error:?}"))
    }

    /// Boxed WASM owner. RAM, heatmap and fault views are borrowed directly
    /// from this allocation; JavaScript must rebuild typed views if WASM
    /// linear memory is ever allowed to grow (this build does not grow it).
    #[wasm_bindgen]
    pub struct TianyuanVmHandle {
        inner: Box<Tianyuan16Vm>,
        state_scratch: Box<[u8; VM_FULL_STATE_BYTES]>,
    }

    #[wasm_bindgen(js_name = createBootVm)]
    pub fn create_boot_vm() -> Result<TianyuanVmHandle, JsValue> {
        let vm = Tianyuan16Vm::boot().map_err(js_error)?;
        Ok(TianyuanVmHandle {
            inner: Box::new(vm),
            state_scratch: vec![0_u8; VM_FULL_STATE_BYTES].into_boxed_slice().try_into().unwrap(),
        })
    }

    #[wasm_bindgen(js_name = createBlankVm)]
    pub fn create_blank_vm() -> TianyuanVmHandle {
        TianyuanVmHandle {
            inner: Box::new(Tianyuan16Vm::new()),
            state_scratch: vec![0_u8; VM_FULL_STATE_BYTES].into_boxed_slice().try_into().unwrap(),
        }
    }

    #[wasm_bindgen]
    impl TianyuanVmHandle {
        #[wasm_bindgen(js_name = ramPtr)]
        pub fn ram_ptr(&self) -> u32 {
            self.inner.ram.as_ptr() as u32
        }

        #[wasm_bindgen(js_name = regsPtr)]
        pub fn regs_ptr(&self) -> u32 {
            self.inner.regs.as_ptr() as u32
        }

        #[wasm_bindgen(js_name = heatmapPtr)]
        pub fn heatmap_ptr(&self) -> u32 {
            self.inner.access_heatmap.as_ptr() as u32
        }

        #[wasm_bindgen(js_name = faultPtr)]
        pub fn fault_ptr(&self) -> u32 {
            self.inner.fault_bitmap.as_ptr() as u32
        }

        /// Pointer to the host-only Round 12 extended MMIO bank
        /// (`0xF030..0xF04B`, 28 words). Not part of `views().ram`.
        #[wasm_bindgen(js_name = extendedMmioPtr)]
        pub fn extended_mmio_ptr(&self) -> u32 {
            self.inner.extended_mmio.as_ptr() as u32
        }

        #[wasm_bindgen(js_name = extendedMmioWordLength)]
        pub fn extended_mmio_word_length(&self) -> u32 {
            self.inner.extended_mmio.len() as u32
        }

        /// Read a Round 12 extended register, or `-1` when out of window.
        #[wasm_bindgen(js_name = readExtendedWord)]
        pub fn read_extended_word(&self, address: u16) -> i32 {
            self.inner.read_extended_word(address).map_or(-1, i32::from)
        }

        #[wasm_bindgen(js_name = stateScratchPtr)]
        pub fn state_scratch_ptr(&self) -> u32 {
            self.state_scratch.as_ptr() as u32
        }

        #[wasm_bindgen(js_name = stateScratchByteLength)]
        pub fn state_scratch_byte_length(&self) -> u32 {
            VM_FULL_STATE_BYTES as u32
        }

        #[wasm_bindgen(js_name = captureStateToScratch)]
        pub fn capture_state_to_scratch(&mut self) -> Result<u32, JsValue> {
            let written = self
                .inner
                .export_full_state(&mut self.state_scratch[..])
                .map_err(js_error)?;
            Ok(written as u32)
        }

        #[wasm_bindgen(js_name = restoreStateFromScratch)]
        pub fn restore_state_from_scratch(&mut self) -> Result<(), JsValue> {
            self.inner
                .import_full_state(&self.state_scratch[..])
                .map_err(js_error)
        }

        #[wasm_bindgen(js_name = exportStateBytes)]
        pub fn export_state_bytes(&self) -> Result<Vec<u8>, JsValue> {
            let mut out = vec![0_u8; VM_FULL_STATE_BYTES];
            self.inner.export_full_state(&mut out).map_err(js_error)?;
            Ok(out)
        }

        #[wasm_bindgen(js_name = importStateBytes)]
        pub fn import_state_bytes(&mut self, bytes: &[u8]) -> Result<(), JsValue> {
            self.inner.import_full_state(bytes).map_err(js_error)
        }

        #[wasm_bindgen(js_name = wordLength)]
        pub fn word_length(&self) -> u32 {
            self.inner.ram.len() as u32
        }

        #[wasm_bindgen(js_name = stepCycles)]
        pub fn step_cycles(&mut self, n: u32) -> u32 {
            self.inner.step_cycles(n as u64) as u32
        }

        #[wasm_bindgen(js_name = patchWord)]
        pub fn patch_word(&mut self, address: u16, value: u16) -> Result<(), JsValue> {
            self.inner.patch_word(address, value).map_err(js_error)
        }

        #[wasm_bindgen(js_name = triggerIrq)]
        pub fn trigger_irq(&mut self, vector: u8, address: u16, value: u16) -> Result<bool, JsValue> {
            self.inner.trigger_irq(vector, address, value).map_err(js_error)
        }

        #[wasm_bindgen(js_name = injectAsm)]
        pub fn inject_asm(&mut self, address: u16, source: &str) -> Result<usize, JsValue> {
            self.inner.inject_asm(address, source).map_err(js_error)
        }

        #[wasm_bindgen(js_name = disassembleRange)]
        pub fn disassemble_range(&self, address: u16, count: u32) -> String {
            let clamped = count.min(32768) as u16;
            disassemble_range(&self.inner.ram, address, clamped)
        }

        #[wasm_bindgen(js_name = loadBootKernel)]
        pub fn load_boot_kernel(&mut self) -> Result<usize, JsValue> {
            self.inner.load_boot_kernel().map_err(js_error)
        }

        #[wasm_bindgen(js_name = reset)]
        pub fn reset(&mut self) {
            self.inner.reset();
        }

        #[wasm_bindgen(js_name = setPc)]
        pub fn set_pc(&mut self, pc: u16) {
            self.inner.pc = pc & 0x7fff;
            self.inner.resume_from_breakpoint();
        }

        #[wasm_bindgen(js_name = setBreakpoint)]
        pub fn set_breakpoint(&mut self, address: u16) {
            self.inner.set_breakpoint(address);
        }

        #[wasm_bindgen(js_name = clearBreakpoint)]
        pub fn clear_breakpoint(&mut self, address: u16) {
            self.inner.clear_breakpoint(address);
        }

        #[wasm_bindgen(js_name = toggleBreakpoint)]
        pub fn toggle_breakpoint(&mut self, address: u16) -> bool {
            self.inner.toggle_breakpoint(address)
        }

        #[wasm_bindgen(js_name = hasBreakpoint)]
        pub fn has_breakpoint(&self, address: u16) -> bool {
            self.inner.has_breakpoint(address)
        }

        #[wasm_bindgen(js_name = clearAllBreakpoints)]
        pub fn clear_all_breakpoints(&mut self) {
            self.inner.clear_all_breakpoints();
        }

        #[wasm_bindgen(getter, js_name = breakpointCount)]
        pub fn breakpoint_count(&self) -> u32 {
            self.inner.breakpoint_count()
        }

        #[wasm_bindgen(getter, js_name = breakpointHit)]
        pub fn breakpoint_hit(&self) -> i32 {
            self.inner.breakpoint_hit().map_or(-1, |addr| addr as i32)
        }

        #[wasm_bindgen(js_name = resumeFromBreakpoint)]
        pub fn resume_from_breakpoint(&mut self) {
            self.inner.resume_from_breakpoint();
        }

        #[wasm_bindgen(js_name = stepOne)]
        pub fn step_one(&mut self) -> bool {
            self.inner.step_one()
        }

        #[wasm_bindgen(js_name = triggerCrackleFault)]
        pub fn trigger_crackle_fault(&mut self, address: u16) {
            self.inner.trigger_explicit_crackle(address);
        }

        #[wasm_bindgen(js_name = setHostInput)]
        pub fn set_host_input(&mut self, index: usize, value: u16) -> Result<(), JsValue> {
            self.inner.set_host_input(index, value).map_err(js_error)
        }

        #[wasm_bindgen(js_name = saveCheckpoint)]
        pub fn save_checkpoint(&mut self, slot: usize) -> Result<(), JsValue> {
            self.inner.save_checkpoint(slot).map_err(js_error)
        }

        #[wasm_bindgen(js_name = rollbackCheckpoint)]
        pub fn rollback_checkpoint(&mut self, slot: usize) -> Result<(), JsValue> {
            self.inner.rollback_checkpoint(slot).map_err(js_error)
        }

        #[wasm_bindgen(getter)]
        pub fn pc(&self) -> u16 {
            self.inner.pc
        }

        #[wasm_bindgen(getter, js_name = sp)]
        pub fn stack_pointer(&self) -> u16 {
            self.inner.sp()
        }

        #[wasm_bindgen(getter)]
        pub fn cpsr(&self) -> u16 {
            self.inner.cpsr
        }

        #[wasm_bindgen(getter)]
        pub fn cycles(&self) -> u64 {
            self.inner.cycles
        }

        #[wasm_bindgen(getter, js_name = intercalaryReservoir)]
        pub fn intercalary_reservoir(&self) -> f64 {
            self.inner.intercalary_reservoir
        }

        #[wasm_bindgen(js_name = addIntercalaryDrift)]
        pub fn add_intercalary_drift(&mut self, delta: f64) {
            self.inner.add_intercalary_drift(delta);
        }

        #[wasm_bindgen(getter, js_name = faulted)]
        pub fn faulted(&self) -> bool {
            self.inner.is_faulted()
        }

        #[wasm_bindgen(getter, js_name = halted)]
        pub fn halted(&self) -> bool {
            self.inner.is_halted()
        }

        #[wasm_bindgen(getter, js_name = faultCells)]
        pub fn fault_cells(&self) -> u32 {
            self.inner.fault_cells() as u32
        }

        #[wasm_bindgen(getter, js_name = waveEvents)]
        pub fn wave_events(&self) -> u64 {
            self.inner.wave_events()
        }

        #[wasm_bindgen(getter, js_name = measureEvents)]
        pub fn measure_events(&self) -> u64 {
            self.inner.measure_events()
        }

        #[wasm_bindgen(getter, js_name = lastMeasure)]
        pub fn last_measure(&self) -> u16 {
            self.inner.last_measure()
        }

        #[wasm_bindgen(getter, js_name = lastMeasureAddress)]
        pub fn last_measure_address(&self) -> u16 {
            self.inner.last_measure_address()
        }

        #[wasm_bindgen(js_name = ramHashHex)]
        pub fn ram_hash_hex(&self) -> String {
            format!("{:016x}", self.inner.ram_hash())
        }

        #[wasm_bindgen(js_name = faultInfoCode)]
        pub fn fault_info_code(&self) -> u16 {
            self.inner.fault_info().code
        }

        #[wasm_bindgen(js_name = faultInfoAddress)]
        pub fn fault_info_address(&self) -> u16 {
            self.inner.fault_info().fault_address
        }
    }

    /// Deterministic cross-language vector source. The same SplitMix64 seed
    /// expansion and generator transition are implemented in TypeScript.
    #[wasm_bindgen(js_name = xoshiroWords)]
    pub fn xoshiro_words(seed: u64, count: u32) -> Vec<u64> {
        let mut generator = crate::Xoshiro256PlusPlus::from_seed(seed);
        let mut output = Vec::with_capacity(count as usize);
        for _ in 0..count {
            output.push(generator.next_u64());
        }
        output
    }

    /// Deterministic PCG64 cross-language vector source for Born-rule sampling parity.
    #[wasm_bindgen(js_name = pcg64Words)]
    pub fn pcg64_words(seed: u64, count: u32) -> Vec<u64> {
        let mut generator = crate::Pcg64::from_seed(seed as u128, crate::PCG64_DEFAULT_STREAM);
        let mut output = Vec::with_capacity(count as usize);
        for _ in 0..count {
            output.push(generator.next_u64());
        }
        output
    }

    #[wasm_bindgen(js_name = assembleSource)]
    pub fn assemble_source(source: &str) -> Result<Vec<u16>, JsValue> {
        assemble(source)
            .map(|program| program.words)
            .map_err(js_error)
    }

    fn spectrum(values: &[f32; 8]) -> String {
        let fields: Vec<String> = values.iter().map(|value| value.to_string()).collect();
        fields.join(",")
    }

    /// Rust-owned ABI snapshot consumed by the TypeScript runtime-layout test.
    /// This is a cold-path serialization; VM execution never allocates it.
    #[wasm_bindgen(js_name = sharedAbiSnapshot)]
    pub fn shared_abi_snapshot() -> String {
        use tianyuan_shared_abi::memory_map as map;
        use tianyuan_shared_abi::optics as opt;
        use tianyuan_shared_abi::spectra as s;
        format!(
            concat!(
                "{{\"regions\":{{",
                "\"boot\":[{},{}],\"mmio\":[{},{}],\"scratch\":[{},{}],",
                "\"field\":[{},{}],\"heap\":[{},{}],\"stack\":[{},{}],\"ivt\":[{},{}]",
                "}},\"mmio\":{{",
                "\"atten\":{},\"omega\":[{},{},{},{},{},{}],\"slice\":{},",
                "\"scale\":{},\"hbar\":{},\"asemic\":{},\"c\":{},\"damping\":{},",
                "\"polarity\":{},\"driftLo\":{},\"driftHi\":{},",
                "\"inputs\":[{},{},{},{},{},{},{},{}],\"acousticStart\":{},\"acousticEnd\":{}",
                "}},\"spectra\":{{",
                "\"wavelengths\":[{},{},{},{},{},{},{},{}],",
                "\"d65\":[{}],",
                "\"paper\":[{}],\"ink\":[{}],\"cinnabar\":[{}],\"azurite\":[{}],\"gold\":[{}],",
                "\"cie\":[[{}],[{}],[{}]]",
                "}},\"optics\":{{",
                "\"field\":[{},{}],\"cascades\":{},\"sceneCellBytes\":{},\"jfaUniformBytes\":{},",
                "\"rcUniformBytes\":{},\"vmFusionUniformBytes\":{},\"tonemapUniformBytes\":{}",
                "}},\"seed\":\"0x{:016x}\"}}"
            ),
            map::BOOT_START, map::BOOT_END,
            map::MMIO_START, map::MMIO_END,
            map::SCRATCH_START, map::SCRATCH_END,
            map::FIELD_START, map::FIELD_END,
            map::HEAP_START, map::HEAP_END,
            map::STACK_START, map::STACK_END,
            map::IVT_START, map::IVT_END,
            map::OPTICS_CASCADE_ATTEN,
            map::SO4_OMEGA_XY, map::SO4_OMEGA_XZ, map::SO4_OMEGA_XW,
            map::SO4_OMEGA_YZ, map::SO4_OMEGA_YW, map::SO4_OMEGA_ZW,
            map::SO4_W_SLICE, map::SCALE_LOG10, map::TDSE_HBAR_EFF,
            map::ASEMIC_ENTROPY, map::FDTD_WAVE_C, map::FDTD_DAMPING,
            map::POLARITY_INVERT, map::INTERCALARY_DRIFT_LO,
            map::INTERCALARY_DRIFT_HI,
            map::POINTER_X, map::POINTER_Y, map::POINTER_BTN, map::KEY_MASK,
            map::MIC_RMS, map::HEAD_DX, map::HEAD_DY, map::HEAD_DZ,
            map::ACOUSTIC_EXCITATION_START, map::ACOUSTIC_EXCITATION_END,
            s::SPECTRAL_WAVELENGTHS_NM[0], s::SPECTRAL_WAVELENGTHS_NM[1],
            s::SPECTRAL_WAVELENGTHS_NM[2], s::SPECTRAL_WAVELENGTHS_NM[3],
            s::SPECTRAL_WAVELENGTHS_NM[4], s::SPECTRAL_WAVELENGTHS_NM[5],
            s::SPECTRAL_WAVELENGTHS_NM[6], s::SPECTRAL_WAVELENGTHS_NM[7],
            spectrum(&s::D65_ILLUMINANT_8),
            spectrum(&s::XUAN_PAPER), spectrum(&s::PINE_SOOT_INK),
            spectrum(&s::CINNABAR_HGS), spectrum(&s::AZURITE_CUCO3),
            spectrum(&s::GOLD_LEAF_AU),
            spectrum(&s::CIE_1931_XYZ_3X8[0]),
            spectrum(&s::CIE_1931_XYZ_3X8[1]),
            spectrum(&s::CIE_1931_XYZ_3X8[2]),
            opt::OPTICS_FIELD_WIDTH, opt::OPTICS_FIELD_HEIGHT, opt::RC_CASCADE_COUNT,
            core::mem::size_of::<opt::SceneCellOptics>(),
            core::mem::size_of::<opt::JfaUniform>(),
            core::mem::size_of::<opt::RcUniform>(),
            core::mem::size_of::<opt::VmFusionUniform>(),
            core::mem::size_of::<opt::SpectralTonemapUniform>(),
            crate::TIANYUAN_SEED
        )
    }
}

#[cfg(test)]
mod integration_tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn boot_runs_one_million_cycles_and_evolves_hardware() {
        let mut vm = Tianyuan16Vm::boot().expect("boot kernel must assemble");
        assert_eq!(vm.sp(), 0x7eff);
        let so4_before = vm.ram[0x2001..=0x2007].to_vec();
        let acoustic_before = vm.ram[0x2020..=0x202f].to_vec();
        let executed = vm.step_cycles(1_000_000);
        assert_eq!(executed, 1_000_000);
        assert!(!vm.is_faulted(), "boot fault: {:?}", vm.fault_info());
        assert!(vm.intercalary_reservoir > 0.0);
        assert_ne!(&vm.ram[0x2001..=0x2007], &so4_before[..]);
        assert_ne!(&vm.ram[0x2020..=0x202f], &acoustic_before[..]);
        assert!(vm.wave_events() > 0);
        for channel in 0..12 {
            assert_eq!(vm.ram[0x2020 + channel * 2] & 0x0004, 0x0004);
        }
        let patched = decode(vm.ram[0x0201]).expect("self-modified word must remain decodable");
        assert_eq!(patched.opcode, Opcode::Ldi);
        assert_ne!(patched.immediate, 42);
    }

    #[test]
    fn boot_heap_contains_the_inscription() {
        let mut vm = Tianyuan16Vm::boot().unwrap();
        vm.step_cycles(20_000);
        let expected: Vec<u16> = "宋刻本·天元一尺　测圆海镜"
            .encode_utf16()
            .collect();
        assert_eq!(&vm.ram[0x6000..0x6000 + expected.len()], &expected[..]);
    }

    #[test]
    fn six_cycles_budget_has_bounded_cost() {
        let mut vm = Tianyuan16Vm::boot().unwrap();
        let mut samples = [f64::INFINITY; 16];
        for sample in &mut samples {
            let start = Instant::now();
            vm.step_cycles(65_536);
            *sample = start.elapsed().as_secs_f64() * 1000.0;
        }
        // The minimum is the correct estimator for per-block cost: the other tests in this crate run
        // on parallel threads, and preemption can only inflate a wall-clock sample, never deflate it.
        samples.sort_by(f64::total_cmp);
        let best = samples[0];
        assert!(
            best < 1.2,
            "fastest 65,536-cycle block took {best:.4} ms"
        );
    }

    #[test]
    fn divide_by_zero_is_contained_and_rolls_back() {
        let mut vm = Tianyuan16Vm::boot().unwrap();
        vm.step_cycles(1000);
        vm.save_checkpoint(0).unwrap();
        let hash = vm.ram_hash();
        let source = "LDI R1, 7\nLDI R2, 0\nDIV R1, R2\nHALT";
        vm.inject_asm(0x1f00, source).unwrap();
        vm.pc = 0x1f00;
        vm.step_cycles(4);
        assert!(!vm.is_halted(), "fault must stop normal execution");
        assert!(vm.is_faulted());
        assert_ne!(vm.cpsr & CPSR_FAULT, 0);
        assert!(vm.fault_cells() > 16);
        vm.rollback_checkpoint(0).unwrap();
        assert_eq!(vm.ram_hash(), hash);
        assert_eq!(vm.fault_cells(), 0);
        assert_eq!(vm.cpsr & CPSR_FAULT, 0);
    }

    #[test]
    fn infinite_recursion_overflows_stack_without_host_stack_use() {
        let mut vm = Tianyuan16Vm::new();
        let source = "loop:\nCALL loop\nHALT";
        vm.inject_asm(0, source).unwrap();
        vm.reset();
        vm.step_cycles(2000);
        assert!(vm.is_faulted());
        assert_eq!(vm.fault_info().code, FaultCode::StackOverflow as u16);
        assert!(vm.fault_cells() > 32);
    }

    #[test]
    fn read_only_mmio_write_is_trapped_without_partial_mutation() {
        let mut vm = Tianyuan16Vm::new();
        let source = concat!(
            "LDI R1, 1\n",
            "LDI R2, 0x20\n",
            "LDI R3, 8\n",
            "SHL R2, R3\n",
            "LDI R3, 0x0e\n",
            "ADD R2, R3\n",
            "ST R1, [R2+0]\n",
            "HALT"
        );
        vm.inject_asm(0, source).unwrap();
        vm.reset();
        vm.step_cycles(8);
        assert!(vm.is_faulted());
        assert_eq!(vm.fault_info().code, FaultCode::ReadOnlyMmio as u16);
        assert_eq!(vm.ram[0x200e], 0);
    }

    #[test]
    fn malformed_opcode_encoding_is_trapped() {
        let mut vm = Tianyuan16Vm::new();
        vm.ram[0] = 0x0001;
        vm.reset();
        vm.step_cycles(1);
        assert!(vm.is_faulted());
        assert_eq!(vm.fault_info().code, FaultCode::IllegalOpcode as u16);
        assert!(vm.fault_cells() > 16);
    }

    #[test]
    fn checkpoint_slots_validate_bounds_and_empty_slots() {
        let mut vm = Tianyuan16Vm::new();
        assert!(matches!(
            vm.save_checkpoint(4),
            Err(VmError::CheckpointSlotOutOfRange)
        ));
        assert!(matches!(
            vm.rollback_checkpoint(0),
            Err(VmError::CheckpointSlotEmpty)
        ));
        for slot in 0..CHECKPOINT_SLOTS {
            vm.save_checkpoint(slot).unwrap();
            assert!(vm.checkpoint_is_present(slot));
        }
        vm.rollback_checkpoint(3).unwrap();
    }

    #[test]
    fn measure_opcode_tracks_events_address_and_checkpoint_rollback() {
        let mut vm = Tianyuan16Vm::new();
        let source = concat!(
            "LDI R2, 0x40\n",
            "LDI R3, 8\n",
            "SHL R2, R3\n",
            "LDI R3, 0x70\n",
            "ADD R2, R3\n",
            "MEASURE R1, R2\n",
            "HALT"
        );
        vm.inject_asm(0, source).unwrap();
        vm.reset();
        vm.save_checkpoint(0).unwrap();
        assert_eq!(vm.measure_events(), 0);
        vm.step_cycles(16);
        assert!(!vm.is_faulted());
        assert_eq!(vm.measure_events(), 1);
        assert_eq!(vm.last_measure_address(), 0x4070);
        vm.rollback_checkpoint(0).unwrap();
        assert_eq!(vm.measure_events(), 0);
        assert_eq!(vm.last_measure_address(), 0);
    }
}