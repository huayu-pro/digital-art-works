请先完整阅读仓库根目录的 `AGENT.md`，严格遵守其中全部架构与反降级铁律。

【本轮目标】
搭建完整的 Monorepo 工程底座、跨语言位级 ABI 契约，并完整实现 `TIANYUAN-16` 16-bit 自举裸金属计算机、汇编器/反汇编器、受控“哥窑开片”故障管理器以及至少 180 行的真实自举引导汇编内核。

【必须创建的精确文件清单】
1. 根配置：`package.json`, `pnpm-workspace.yaml`, `turbo.json`, `Cargo.toml`, `tsconfig.base.json`, `eslint.config.mjs`（必须配置 `no-restricted-properties` 严禁 `Math.random`）。
2. `packages/shared-abi/`：
   - `src/memoryMap.ts` 与 `rust/src/memory_map.rs`：严格镜像 `AGENT.md` 第 3.2/3.3 节所有地址段与 MMIO 偏移量。
   - `src/spectra.ts` 与 `rust/src/spectra.rs`：8 波段矿物颜料光谱数组与 CIE 1931 XYZ 3×8 积分矩阵。
   - `src/prng.ts` 与 `rust/src/prng.rs`：确定性 `Xoshiro256++`（TS 与 Rust 输出必须位级 100% 一致，含跨语言测试）。
   - `src/ringBuffer.ts`：基于 `SharedArrayBuffer` + `Atomics` 的零分配无锁 SPSC RingBuffer。
3. `packages/vm-tianyuan16/`（Rust WASM crate + TS 包装）：
   - `src/isa.rs`：完整 32 条定长 16-bit 指令编码解码（含 `ADD, SUB, MUL, DIV, AND, OR, XOR, NOT, SHL, SHR, CMP, LD, ST, LDI, PUSH, POP, MEMCPY, JMP, JZ, JNZ, JLT, CALL, RET, SWI, NOP, HALT, SIN16, COS16, ENTROPY, WAVE_EMIT, MEASURE, TRAP`）。
   - `src/cpu.rs`：`Tianyuan16Vm` 结构体（`#[repr(C, align(16))]`），持有 64KB `ram: [u16; 32768]`、`regs: [u16; 16]`、`cpsr: u16`、`cycles: u64`、`intercalary_reservoir: f64`、`access_heatmap: [u32; 32768]`（低 2 位存 `FETCH=1/READ=2/WRITE=3`，高 30 位存访问帧号）、`fault_bitmap: [u8; 32768]` 与 4 槽硬件检查点快照。
   - `src/hypervisor.rs`：受控“哥窑冰裂纹（Crackle Fault）”故障拦截器——捕获除零、栈溢出（`SP < 0x7C00`）、非法操作码与非法只读 MMIO 写；禁止 `panic!`，而是沿真实错误访问链路与栈帧地址在 `fault_bitmap` 中以拓扑裂纹扩散标记污染单元，并支持单函数 `rollback_checkpoint(slot)` 瞬时恢复干净硬件态。
   - `src/assembler.rs` & `src/disassembler.rs`：支持标号（Label）、常量定义（`.equ`）、数据段（`.dw` / `.str`）、指令编码与逐地址精准反汇编。
   - `asm/boot_kernel.asm`：**≥ 180 行真实可汇编、可运行的 TIANYUAN-16 自举内核程序**：初始化栈指针 `0x7EFF`，在 `0x6000` 写入宋刻本标尺与《测圆海镜》短铭，建立主循环周期性更新 `0x2001..0x2007`（$SO(4)$ 四维角速度与切片呼吸）、按十二律吕节律向 `0x2020..0x202F` 写入声学激励并调用 `WAVE_EMIT`，并将自身主循环某条指令的操作数进行安全自修改演示。
   - `src/lib.rs`：`wasm-bindgen` 导出零拷贝内存指针（直接暴露 `ram_ptr()`, `heatmap_ptr()`, `fault_ptr()` 给 JS `Uint16Array` / `Uint32Array` 视图）、`step_cycles(n)`, `patch_word(addr, val)`, `inject_asm(addr, src)`, `disassemble_range(addr, count)`。
4. `packages/app-instrument/vite.config.ts`：强制配置 COOP/COEP 响应头，验证 `crossOriginIsolated === true`。

【硬性禁止事项】
- 禁止把 `boot_kernel.asm` 的逻辑改写到 TypeScript 中冒充虚拟机运行。
- 禁止 `step_cycles` 内部产生任何 Rust `Vec` / `String` 堆分配。
- 禁止任何指令未实现或落入 `unreachable!()`。

【自动化验收命令与通过标准】
运行 `pnpm run build:wasm && cargo test --workspace --release && pnpm run test:unit && pnpm run typecheck && pnpm run lint`，必须 100% 通过以下断言：
1. 全部 32 条指令单元测试通过；汇编 → 二进制 → 反汇编 → 再汇编双程字节级完全一致。
2. Rust 与 TS 的 `Xoshiro256++` 给定种子 `0x5449414E5955414E` 生成前 10,000 个 `u64` 位级 100% 相等。
3. 加载 `boot_kernel.asm` 连续运行 `1,000,000` 周期：验证 `0x2001..0x2007` 与 `0x2020` 发生预期演化、`intercalary_reservoir > 0`、且平均每 65,536 周期耗时 `< 1.2 ms`。
4. 故障测试：向内核注入除零与无限递归 `CALL` 触发栈溢出，断言虚拟机未崩溃、`CPSR.FAULT == 1`、`fault_bitmap` 出现连续裂纹拓扑，调用 `rollback_checkpoint(0)` 后全部 64KB RAM 哈希恢复至故障前位级一致。
