# 天元 · TIANYUAN-16

> 一个浏览器原生的、自举的计算 ASCII 纪念碑。
> *A browser-native, self-hosting computational ASCII monument.*

**《天元》** 是一台跑在浏览器里的 16 位计算机：**64 KB 线性地址空间**（32,768 × 16-bit 字）**就是**屏幕上的 `256 × 128` 字符矩阵——内存即显示（*Memory IS Display*）。屏幕上的密集 ASCII 墙体同时就是一台活着的 2D FDTD 声学波动方程的 Neumann 反射边界，其采样压力场直接驱动 AudioWorklet 输出原始 PCM——几何即声学（*Geometry IS Acoustics*）。

---

## 光学与物理内核

| 子系统 | 技术 | 硬指标 |
| :--- | :--- | :--- |
| **TIANYUAN-16 VM** | Rust → WASM（SIMD + Threads），自举 16 位汇编内核 | 65,536 cycles/frame，位级确定性 |
| **Radiance Cascades** | WebGPU / WGSL，4 级级联 + 8 段光谱 | 零时间蒙特卡洛噪声 |
| **8 段光谱色度** | CIE 1931 → Rec.2020 → 亮度保持压缩 → Rec.709 → AgX | 参考矿物反射率常量表 |
| **MLS-MPM 连续介质** | WebGPU compute，131,072 粒子双材料 | 3,000 步质量守恒，0 NaN |
| **2D TDSE 量子演化** | Stockham FFT + Split-Step，256² | 5,000 步 $\|\sum|\psi|^2\Delta A-1\| < 10^{-4}$ |
| **16 通道 NCA** | WebGPU compute，160×90 | 50% 损伤 IoU ≥ 0.82 / 240 步 |
| **2D FDTD 声学** | Rust WASM SIMD + AudioWorklet | CFL $\lambda \le 0.6929$，0 XRuns |
| **五重光学景深** | S0–S4 视差 + CoC | S0/S4 视差比精确 1/400 |
| **四维 $SO(4)$ / Schwarzschild** | 连续尺度重整化 + RK4 | 微 / 介 / 普朗克三尺度耦合 |

---

## Round 15 · 阴阳拓印与流年刻漏

### 1. 阴阳拓印（连续极性反转）

- `MMIO.POLARITY_INVERT (0x200D)` 是**唯一**逻辑真源；渲染器读到的是派生的连续值，插值永不写回 RAM。
- 过渡固定 **750 ms**，`h(t) = t²(3-2t)`；中途再次反转从**当前显示值**重新 Hermite，绝不跳回 0/1。
- **阴阳墨浪**：反转不是全局开关，而是从触发坐标向外席卷的一道**波前**。材质与 JFA 拓扑都沿波前连续翻转，世界里不存在任何 `polarity >= 0.5` 的硬阈值。
- JFA 的种子集保持原始拓扑（实体与其补集的边界相同），只有**有符号距离的符号**按 `d(p) = d · (1 − 2h(p))` 连续缩放，拓扑瞬断被消除在移动的锋面上。

### 2. 流年刻漏（600 帧时序轴）

- `Space` 停时即展开时间轴；`[` / `]` 逐帧（`Shift` 逐 VM cycle）回溯；`V` 打开「古今对照镜」。
- 全部排版进入既有 Editorial 实例批，**不增加任何 DOM 节点**（实测 DOM 23 ≤ 32）。
- 四类真实事件标记（熵 / 声压 / Crackle / Collapse）只在计数器真实变动时出现，绝不按固定时间装饰。

### 3. 统一宇宙快照 V2 与「释卷归真」

- `UniverseSnapshotV2` 捕获同一帧的：VM + 世界 + 连续介质 + NCA + 声学栅格 + 墨（Qi）场 + 五重景深 + 极性过渡 + 确定性输入日志。
- Polyglot **V2** 卷轴（`TY16P2:`）承载完整快照；V1 仍可只读导入。
- 拖放冷启：原子恢复，失败自动回滚，绝不留下半个宇宙。

---

## 目录结构

```text
tianyuan/
├── packages/
│   ├── shared-abi/        # 零依赖二进制 ABI、MMIO 映射、PCG64 / Xoshiro256++
│   ├── vm-tianyuan16/     # Rust WASM 16 位自举 VM（汇编器 / 反汇编器 / Hypervisor）
│   ├── gpu-optics/        # Radiance Cascades、光谱、RD-ASCII、MSDF + Wear、五重景深
│   ├── gpu-physics/       # MLS-MPM、2D FFT TDSE、SO(4) 4D SDF、Schwarzschild RK4
│   ├── gpu-nca/           # 16 通道 NCA compute + 汉字 morph 生成器
│   ├── audio-fdtd/        # Rust WASM SIMD 2D FDTD + AudioWorklet 原始 PCM
│   ├── formal-lang/       # 无类型 λ 演算、宋天元代数、内联 ASM 编译器
│   ├── host-bus/          # URL IRQ 总线、剪贴板熔炉、跨窗口腔体、MediaPipe CV
│   ├── edge-fabric/       # Cloudflare Workers + Durable Objects LWW-CRDT 共享内存
│   └── app-instrument/    # Vite 宿主、四模式科学 HUD、点字作用域、时间轴、归档
├── tools/
│   ├── msdf-pipeline/     # 离线 6 期 MSDF 图集 + 8×16 字形特征矩
│   └── nca-trainer/       # PyTorch 损伤池 NCA 训练与二值权重量化
├── tests/                 # Vitest 单元测试 + Playwright 端到端与浸泡
└── verification/          # 每轮验收报告与原始证据
```

---

## 快速运行

```bash
pnpm install
pnpm run build:wasm      # Rust → wasm32-unknown-unknown（SIMD + Atomics）
pnpm run dev             # http://127.0.0.1:4174
```

### 验收命令

```bash
pnpm run typecheck
pnpm run test:unit
pnpm run lint            # naga WGSL 校验 + ESLint（禁用 Math.random）
pnpm run test:e2e        # Playwright：WebGPU / WebGL2 双后端
pnpm run verify:all      # build:wasm + cargo test + unit + typecheck + lint + ship_gate
```

### 跨源隔离

开发服务器、预览服务器与生产 Cloudflare 头必须同时提供：

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

否则 `SharedArrayBuffer` 与 WASM Threads 不可用。

---

## 部署

Cloudflare Worker（`packages/edge-fabric/wrangler.toml`）同时提供 Durable Object 共享内存与静态资产：

```bash
pnpm --filter @tianyuan/app-instrument build
cd packages/edge-fabric && wrangler deploy
```

---

## 数值与美学纪律

- **零占位符**：没有 `TODO` / `stub` / 伪造数组；每张表都是算出来的。
- **零静默降级**：着色器、WASM SIMD 或数值求解器失败时修根因，绝不把 Radiance Cascades 换成高斯模糊、把 TDSE 换成 Perlin 噪声。
- **确定性**：全仓禁用 `Math.random()`，一切随机性来自 `PCG64` / `Xoshiro256++`，截断余数喂给 `INTERCALARY_DRIFT`。
- **热路径零分配**：`tick()` / `render()` / `AudioWorkletProcessor.process()` 内所有缓冲在初始化时预分配。
- **排版纪律**：半角 ASCII / 制表符 / 盲文 = 1 列，全角汉字与 asemic = 精确 2 列，`1x` 到 `10,000x` MSDF 缩放零亚像素漂移。
- **美学禁令**：零圆角卡片、零投影按钮、零引导弹窗、零 Matrix 绿、零卡通图标。

---

## 许可与出处

- Noto Serif SC / Noto Sans Symbols 2（SIL OFL 1.1）——字形图集由 `tools/msdf-pipeline` 离线烘焙。
- 汉字四体（篆 /  bronze / 甲骨 / 印）字形取自 [hanzi-glyphs-svg](https://github.com/zhouyongh/hanzi-glyphs-svg)，按 SHA-256 校验。
- MSDF 由 `msdfgen` 生成。
