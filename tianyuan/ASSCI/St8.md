请先阅读 `AGENT.md` 并检查 Round 01–07 全部核心引擎产出。

【本轮目标】
构建 `packages/formal-lang` 与 `packages/app-instrument` 的主交互层——以冷峻的科学精密仪器与北宋监本乌丝栏美学，把前七轮全部深层计算能力收束为 `1·观 / 2·度 / 3·析 / 4·衍` 四个极度克制、零视觉垃圾的操作模态，并交付完整可用的形式化演算编译器。

【必须创建的精确文件清单】
1. `packages/app-instrument/src/modes/InstrumentHUD.ts` & `braille_scope.wgsl`：
   - **全部仪器标尺、框线与示波器直接渲染在 GPU 字符矩阵层（严禁堆砌 DOM 组件）**，仅在底部保留单行可聚焦隐形 `<input>` 承接键盘/IME 输入法事件。
   - **Mode 1 [观 · OBSERVE]**（按 `1`）：全屏 0% UI 遮挡，纯场域漫游（鼠标/滚轮控制 12 数量级连续缩放、4D $w$ 切片、MLS-MPM 墨场扰动、TDSE 量子观测坍缩与 FDTD 建筑声学走位）。
   - **Mode 2 [度 · MEASURE]**（按 `2`）：四边浮现 1px 精密经纬游标卡尺，右上/右下角通过 **Braille 盲文字符（`U+2800..U+28FF` 2×4 亚字符光栅）** 在 GPU 内以 60 FPS 实时绘制 4 台微缩示波器：
     1. 局部香农信息熵 $H(X)$ 与率失真代价曲线；
     2. 光标下 MLS-MPM 柯西应力主轴椭圆 / TDSE 波函数 $(\text{Re}\,\psi, \text{Im}\,\psi)$ 实时相位图；
     3. 当前 FDTD 拾音点原始 PCM 时域波形与 8 段频谱柱；
     4. 8 波段可见光（380–730nm）实时光谱能量直方图。
   - **Mode 3 [析 · DISSECT]**（按 `3`）：裸金属指令级手术台：
     * 光标指向屏幕任意 `(x, y)` 自动解析并高亮其 16-bit 线性内存地址 `addr = (y<<8)|x`；
     * 右侧以宋刻本双边乌丝栏展开实时十六进制转储、TIANYUAN-16 反汇编视图、16 个寄存器与 `CPSR` 标志位；
     * **操作级微操工具集**：直接点击翻转任意 1 bit、输入十六进制字实时热修补运行中的内核、设/清硬件执行断点（命中断点自动冻结 CPU）、切换 FDTD 声学壁面凿墙/筑墙笔刷、切换 NCA 组织手术刀（切掉一半观察实时神经再生）、一键触发受控哥窑开片故障与快照回滚。
   - **Mode 4 [衍 · DERIVE]**（按 `4`）：底部平滑升起 8 行高的宋刻本无糖形式化演算终端，直连 `packages/formal-lang`。
2. `packages/formal-lang/`（完整手写编译器，严禁正则硬编码）：
   - `src/lexer.ts` & `src/parser.ts`：完整词法/Pratt+递归下降语法分析器（带精准行列错误 Span 与宋版冷峻朱批诊断）。
   - `src/lambda.ts`：**无类型 λ 演算引擎（Call-by-Value + De Bruijn 索引防变量捕获）**：支持 `let` 绑定、Church 算术、Y 组合子，严格内置最大归约步数熔断（默认 4,096 步防 `(\x.x x)(\x.x x)` 死循环），并将每一步 β-归约语法树实时投影为屏幕上的对称分形 ASCII 结构！
   - `src/tianyuan_algebra.ts`：**宋元“天元术”多项式筹算代数引擎**：解析以天元 `x` 构建的高次多项式方程，以空间筹算矩阵展示系数演化，通过 Durand-Kerner 复数求根算法同步解出全部复根并将根轨迹映射至 4D 流形参数或 FDTD 声源坐标！
   - `src/vm_patcher.ts`：终端直接支持内联 TIANYUAN-16 汇编烧录（`asm @0x0200 { ... }`）、MMIO 命名寄存器读写（`set SO4_W_SLICE 0.45` / `set ASEMIC_ENTROPY 0.85` / `set POLARITY_INVERT 1`）与宏脚本执行。

【硬性禁止事项】
- 禁止在 4 个模态中引入任何现代 UI 组件库（Tailwind 卡片、按钮阴影、SVG 图标库）。
- 禁止把 Braille 示波器写在 React/HTML DOM 里更新 `innerText`。

【自动化验收标准】
1. `packages/formal-lang` 单测 100% 通过：
   - λ 演算正确归约 `(\f.\x. f (f x)) (\n.\f.\x. f (n f x))` 与 Y 组合子计算 `5! = 120`；输入 Ω 组合子 `(\x. x x)(\x. x x)` 在 4,096 步精准熔断报错不卡死；
   - 天元多项式求解 $x^4 - 1 = 0$ 与 $x^3 - 6x^2 + 11x - 6 = 0$，全部实根/复根精度误差 `< 1e-6`；
   - 内联汇编指令直接热修补运行中的 `TIANYUAN-16` 内存并验证下一帧生效。
2. 4 模态切换与 Braille 60 FPS 示波器全开时，主文档 DOM 节点总数断言 `<= 32`，帧耗时增幅 `< 0.5 ms`。
