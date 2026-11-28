请先阅读 `AGENT.md` 并检查 Round 01–03 产出。

【本轮目标】
在 `packages/audio-fdtd` 中构建彻底抛弃传统音频插件的物理声学内核：直接在与屏幕 ASCII 建筑实时同步的二维网格上求解 **2D FDTD 阻尼波动偏微分方程（带 PML 完美匹配吸收边界）**，由 AudioWorklet 线程驱动 Rust WASM SIMD 实时演进，并在双耳拾音坐标直接采样瞬时声压场输出为扬声器的原始 PCM 声波！

【必须创建的精确文件清单】
1. `packages/audio-fdtd/rust/`（独立 Rust WASM SIMD crate，专供 AudioWorklet 使用，禁止依赖任何 DOM/Browser API）：
   - `src/lu12.rs`：严格实现《管子·地员》三分损益十二律吕精确频率生成器（`F0 = 261.6256 Hz`，交替 `×2/3` / `×4/3` 归一化至 `[1, 2)`，扩展 5 个八度 `Float64Array`，并提供古琴拨弦/曾侯乙正鼓与侧鼓“一钟双音”激励脉冲波形发生器）。
   - `src/fdtd_simd.rs`：核心 `FdtdAcousticGrid`（分辨率 `160×80`，三层环形声压平面 `p_prev, p_curr, p_next: [f32; 12800]`，64-byte 对齐，外围 6 格指数增长 **PML 完美匹配阻尼层**）：
     * 使用 `std::arch::wasm32::v128` (`f32x4`) 向量化实现二维蛙跳中心差分主循环：
       $$p_{i,j}^{n+1} = \frac{1}{1 + \frac{\gamma_{i,j}\Delta t}{2}} \left[ 2 p_{i,j}^n - \left(1 - \frac{\gamma_{i,j}\Delta t}{2}\right) p_{i,j}^{n-1} + \lambda^2 \nabla^2_5 p_{i,j}^n \right] + \Delta t^2 S_{i,j}^n$$
     * **强制 CFL 钳制**：每次更新波速 `c`（来自 `TIANYUAN-16` MMIO `0x200B`）严格执行 $\lambda = \min(\lambda_{req}, 0.6929)$；
     * **实时建筑声学边界**：维护 `wall_reflectance: [f32; 12800]`（从 `0x3000..0x5FFF` 建筑墙体零拷贝同步）——硬 ASCII 墙体实施精确 Neumann 刚性反射边界，凿开任意 1~2 格缺口立刻成为真实惠更斯衍射孔径！
     * 双耳采样器：在双耳坐标 $(x_L, y_L), (x_R, y_R)$ 用双线性插值实时读取连续声压，经四阶 Catmull-Rom 上采样（若物理步进为 24kHz → 硬件 48kHz）+ `tanh` 软限幅与 DC-Blocker 高通滤波（20Hz 截止防止直流漂移）输出原始左右声道 PCM！
2. `packages/audio-fdtd/src/fdtdWorklet.ts`：`AudioWorkletProcessor` 实现：
   - 主线程预编译 `WebAssembly.Module` 通过 `postMessage` 传入 Worklet 实例化（规避 Worklet 内无 `fetch` 陷阱）；
   - 通过 `SharedArrayBuffer` 无锁 SPSC RingBuffer 接收来自 `TIANYUAN-16` 的 `0x2020..0x203F` 十二律吕激励事件、墙体掩码差分与双耳监听坐标，同时以 60Hz 将降采样声压场 `p_curr` 写回共享缓冲，供 GPU 渲染肉眼可见的声波干涉图样！
3. `packages/audio-fdtd/src/AcousticEngine.ts`：主线程优雅解锁、生命周期管理与与 `TIANYUAN-16` MMIO 的双向桥接。

【硬性禁止事项】
- 严禁在 `AudioWorklet` 中接入 `ConvolverNode`、`BiquadFilter` 假混响或预录音频样本；所有混响、回声、遮挡衰减与衍射音色变化必须 100% 源自 FDTD 二维波场求解本身！
- 严禁 `process()` 内产生任何 JS/WASM 堆分配。

【自动化验收标准】
1. `cargo test -p audio-fdtd --release` 物理定量断言：
   - **共振模态检验**：构造 `40×30` 密闭硬墙字符腔，注入宽带狄拉克脉冲运行 8,192 步，对采样 PCM 做 FFT，断言前 3 个共振峰频率与二维矩形腔解析解 $f_{m,n} = \frac{c}{2}\sqrt{(m/L_x)^2 + (n/L_y)^2}$ 误差 `< 2.0%`。
   - **凿墙衍射检验**：将声源置于封闭墙左、拾音点置于墙右，测量透射能量 $E_1$；随后删除墙体中央 3 个字符，重测透射能量 $E_2$，断言 $10\log_{10}(E_2/E_1) > 20\text{ dB}$。
   - **CFL 稳定性检验**：故意向 `0x200B` 写入 `0xFFFF` 极端超速值并连续演化 100,000 步，断言无一格出现 `NaN` 或 `|p| > 10.0`。
   - **三分损益频率检验**：验证黄钟与林钟比值精确为 `1.500000`（误差 `< 1e-6`）。
2. SIMD 基准测试：单次 128-sample 音频块计算耗时严格 `< 1.8 ms`。
