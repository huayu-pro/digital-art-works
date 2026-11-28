请先阅读 `AGENT.md` 并检查 Round 01–02 的产出。

【本轮目标】
在 `packages/gpu-optics` 中完整实现新一代实时无噪全局光照算法 **Radiance Cascades（4 级联 8 波段光谱传输）**，并将 `TIANYUAN-16` 的实时 64KB 内存字、指令指针 `PC` 执行热力图与“哥窑冰裂纹”故障拓扑无缝熔铸进同一套实时全局光照 ASCII 画面中。

【必须创建的精确文件清单】
1. `packages/gpu-optics/src/shaders/jfa_sdf.wgsl`：**Jump Flooding Algorithm (JFA) 实时 2D/2.5D 屏幕空间有向距离场生成器** —— 每帧根据 `TIANYUAN-16` 的 `0x3000..0x5FFF` 建筑墙体位图在 `O(log N)` 次 Pass 内精确构建全局欧氏距离场 `SceneSdfTex`，使射线步进耗时降低一个数量级。
2. `packages/gpu-optics/src/shaders/radiance_cascades.wgsl`：**4 级联 8 波段光谱 Radiance Cascades Compute Shader**：
   - 严格遵循 Alexander Sannikov 空间-角度分辨率折中定理：
     * Cascade 0：`probeSpacing = 2px`, `angularDirs = 4`, 射线区间 `[0, r0]`
     * Cascade 1：`probeSpacing = 4px`, `angularDirs = 16`, 射线区间 `[r0, r1]`
     * Cascade 2：`probeSpacing = 8px`, `angularDirs = 64`, 射线区间 `[r1, r2]`
     * Cascade 3：`probeSpacing = 16px`, `angularDirs = 256`, 射线区间 `[r2, r3]`
   - 每条射线沿 `SceneSdfTex` 执行精确球面追踪，命中带光谱发射率或上一帧间接漫反射的 ASCII 墙面（Multi-Bounce Feedback Buffer，能量守恒反照率严格 `< 0.85` 防过曝发散！），收集 8 波段光谱辐照度；
   - 实现自顶向下（`c = 3 -> 2 -> 1 -> 0`）的无漏光双线性空间-角度合并（Bilinear Cascade Merging），消除 Penumbra 环状伪影；
   - 接入 MMIO `0x2000` 实时控制光学衰减系数，接入 MMIO `0x200D` 支持“阴拓模式”下的凹凸物理光学反转（原本发光字转为吸光暗洞，原本虚空转为漫反射墨体）。
3. `packages/gpu-optics/src/shaders/vm_optics_fusion.wgsl`：**内存即界面融合着色器**：
   - 零拷贝读取 `TIANYUAN-16` 上传的 `ram[32768]`、`access_heatmap[32768]` 与 `fault_bitmap[32768]`；
   - 在屏幕物理网格上精准渲染运行中的机器字解码字符，并将刚被 `FETCH` 的 `PC` 坐标、刚被 `WRITE` 的 MMIO 寄存器以精确的辰砂（HgS）和泥金（Au）光谱发射源身份**真实注入 Pass 1 光谱发射缓冲**——这意味着 **CPU 的指令指针 `PC` 本身就是一盏在字符建筑走廊间游走的真实全局光照物理光源，会在相邻的松烟墨碑文上投下多弹射红光溢色与真实软阴影**！
   - 将 `fault_bitmap` 中被拦截的哥窑冰裂纹故障单元渲染为高对比度脆裂光学缝隙。
4. `packages/gpu-optics/src/OpticsPipeline.ts`：完整编排 JFA → Radiance Cascades → Spectral Tonemap → Rate-Distortion ASCII → VM Fusion → MSDF Wear → Xuan Paper 后处理全链路，接入 `timestamp-query` 逐 Pass 耗时遥测。

【硬性禁止事项】
- 禁止用高斯模糊、Mipmap Bloom 或单弹射阴影贴图冒充 Radiance Cascades。
- 禁止引入随机蒙特卡洛路径追踪导致静态画面噪点闪烁。
- 禁止多弹射反馈环路反照率总和 >= 1.0 导致白屏发散。

【自动化验收标准】
1. 静态画面稳定性测试：锁定 `TIANYUAN-16` 时钟不动，连续渲染 20 帧 Radiance Cascades，断言第 19 帧与第 20 帧像素差值方差严格等于 `0.0`。
2. 间接漫反射溢色测试：在暗室场景中仅点亮一段辰砂（HgS）字符灯柱，在其正对面 4 格外的松烟墨墙面与侧面廊柱采样，断言红通道光谱能量显著高于蓝绿通道（物理红光溢色成立）。
3. 性能基准：4K 视口下整个 `OpticsPipeline`（含 JFA + 4 级联 RC + 率失真 ASCII + MSDF 磨损）总 GPU 耗时 `< 6.5 ms`。
