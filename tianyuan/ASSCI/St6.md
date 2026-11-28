请先阅读 `AGENT.md` 并检查 Round 01–05 产出。

【本轮目标】
在 `packages/gpu-physics` 中完成微观尺度（$10^{-3}$）与普朗克底层（$10^{-6}$）的两套高难度 GPU Compute 偏微分物理求解器，并全部直连率失真 ASCII 渲染管线与 `TIANYUAN-16` 虚拟机指令。

【必须创建的精确文件清单】
1. `packages/gpu-physics/src/shaders/mls_mpm.wgsl`：**WebGPU MLS-MPM 连续介质力学引擎（131,072 粒子，Hu et al. SIGGRAPH 2018 完整 4-Pass GPU 并行实现）**：
   - 背景欧拉网格 `128×128`，由于 WGSL 跨平台仅保证整数原子操作，**严格使用定点缩放（`FIXED_SCALE = 65536.0`）的 `atomic<i32>` 原子累加实现零竞争 P2G（Particle-to-Grid）**；
   - 完整实现解析 2×2 奇异值分解 `svd2x2(F)`（用于精确塑性投影与断裂判定）；
   - **双本构材料共存**：
     * 材料 0（**粘弹性非牛顿松烟墨**）：Weakly Compressible Tait 方程 + Cross 剪切变稀模型（局部剪切率 $\dot{\gamma}$ 越大表观粘度越低，完美再现急笔飞白、缓笔拉丝凝聚）；
     * 材料 1（**脆性石刻/哥窑瓷体**）：Fixed Corotated Neo-Hookean 超弹性 + Von Mises / 主拉应力断裂软化准则（应力超限永久破坏弹性形变梯度 $F$，产生真实脆性断口）；
   - 将网格密度、涡度与最大主应力方向导出为纹理，驱动率失真 ASCII 管线渲染出具有真实张力方向的流动墨丝与碎石。
2. `packages/gpu-physics/src/shaders/fft_stockham_2d.wgsl` & `tdse_split_step.wgsl`：**2D GPU Stockham Radix-2 FFT + 含时薛定谔方程（TDSE）求解器**：
   - 在 `256×256` 复数网格 $\psi(x,y,t) = (re, im)$ 上求解 $i\hbar \partial_t \psi = (-\frac{\hbar^2}{2m}\nabla^2 + V(x,y))\psi$（$\hbar$ 读自 MMIO `0x2009`，势能垒 $V(x,y)$ 实时取自当前屏幕 ASCII 建筑墙壁，天然产生量子双缝衍射与势垒隧穿！）；
   - 严格采用 **Split-Step Fourier Method**：实空间半步势能算符 → 水平 256 点 Stockham FFT → 垂直 256 点 Stockham FFT → 动量空间整步动能算符 $e^{-i\hbar (k_x^2+k_y^2)\Delta t/(2m)}$ → 逆向 2D FFT → 实空间半步势能算符；
   - **玻恩定则量子观测坍缩（Born-Rule Measurement Collapse）**：
     * 正常演化时，字符密度映射 $|\psi|^2$，字符倾斜方向与石青/辰砂微光谱色散映射波函数复相位角 $\arg(\psi) \in [-\pi, \pi]$；
     * 当光标点击测量，或 `TIANYUAN-16` 执行 `MEASURE` 指令时，在目标区域内严格按概率分布 $|\psi(x,y)|^2$ 用确定性 PCG64 抽样坍缩中心 $(x_0, y_0)$，施加窄高斯投影算符并执行 GPU 并行归约（Parallel Reduction）严格重归一化总概率至 `1.0`，向四周激发出清晰可见的德布罗意物质波干涉条纹！
3. `packages/gpu-physics/src/ContinuumQuantumController.ts`：统一编排 MLS-MPM 与 TDSE Compute Pass，内建 CFL 稳定守卫与 NaN 熔断自动重置保护。

【硬性禁止事项】
- 严禁在 MLS-MPM 中退化为无应力张量的简单 SPH 或普通质点弹簧。
- 严禁用 `sin/cos` 叠加波纹冒充 2D FFT 含时薛定谔方程；必须真实执行完整正向/逆向 2D FFT 并在动量空间施加动能算符。

【自动化验收标准】
1. **TDSE 幺正性与概率守恒测试**：自由波包碰撞双缝 ASCII 势垒连续演化 `5,000` 步，断言每 500 步的全局积分概率 $\left| \sum_{x,y} |\psi_{x,y}|^2 \Delta A - 1.0 \right| < 10^{-4}$；断言穿过双缝后的远场屏幕出现清晰多级干涉极值条纹。
2. **MLS-MPM 守恒与稳定性测试**：131,072 粒子受高速剪切冲击与坠落碰撞演化 `3,000` 步，断言粒子数 0 丢失、0 NaN、总质量守恒误差 `< 1e-3`。
3. 性能基准：MLS-MPM（131K 粒子）+ TDSE（256×256 2D FFT）单帧联合 GPU 耗时严格 `< 3.8 ms`。
