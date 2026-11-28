请先阅读 `AGENT.md` 并检查 Round 01–06 产出。

【本轮目标】
构建 `tools/nca-trainer` 与 `packages/gpu-nca`：实现纯 WGSL 手写矩阵运算的 120 FPS **16 通道自愈神经元胞自动机（Neural Cellular Automata）**，以及基于汉字 IDS 结构树与笔画重心力学优化器的 **徐冰式“语义 ↔ 不可读天书伪字”平滑形态发生引擎**。

【必须创建的精确文件清单】
1. `tools/nca-trainer/`：
   - `train_nca.py`：完整可复现 PyTorch 训练脚本（Mordvintsev et al. Growing + Persistent + Regenerating NCA 架构）：
     * 16 通道状态（4 可见特征通道 + 12 隐藏通讯通道）；
     * Perception：固定 3×3 `Identity / SobelX / SobelY` → 48 通道；
     * Update MLP：`Conv1x1(48 -> 96) + ReLU` → `Conv1x1(96 -> 16)`（最后一层零初始化），总参数 `6,256`；
     * 训练循环强制包含 **Sample Pool 持久态 + 随机半区圆形/矩形损伤破坏（Damage Pool）**，确保学会真实的生物级拓扑自愈；
     * 导出紧凑二进制权重包（`.nca.bin`，每套仅 ~25KB），并直接生成 3 套高质量预训练几何目标权重落盘至 `packages/gpu-nca/weights/`：`song_caisson.nca.bin`（宋代八角莲花藻井）、`stele_lattice.nca.bin`（北宋碑额几何回纹）、`taiji_manifold.nca.bin`（对偶拓扑环面）。
2. `packages/gpu-nca/src/shaders/nca_step.wgsl`：**纯 WGSL 16 通道 NCA 前向推理 Compute Shader**：
   - 在 `160×90` 网格上零外部 ML 库依赖，直接在 GPU Workgroup 共享内存内完成 3×3 感知卷积与 `48->96->16` 两层 $1\times 1$ 推理、随机异步更新掩码（`p=0.5`，由 PCG64 哈希生成）与 Alive Masking（3×3 邻域最大 alpha > 0.1）；
   - 暴露交互损伤接口 `exciseRegion(cx, cy, radius)` 与 `sliceLine(p0, p1)`：用户切掉画面上一半字符藻井或碑纹后，残余组织立刻通过局部神经通讯自主愈合并伴随轻微有机变异疤痕。
3. `packages/gpu-nca/src/asemic/`：**徐冰式 IDS 笔画力学“语义 ↔ 天书伪字”生成器**：
   - `ids_database.ts`：内置 ≥ 500 个核心古典汉字的真实 **IDS 部件结构分解树**（支持 `⿰ 左右`、`⿱ 上下`、`⿲ 左中右`、`⿳ 上中下`、`⿴ 全包围`、`⿵ 上三包`、`⿺ 左下包` 等 10 种合法构字拓扑）及约 180 个独立偏旁部件的矢量轮廓/笔画数/视觉墨量权重数据；
   - `AsemicMorphEngine.ts`：实时响应 `TIANYUAN-16` MMIO `0x2008 (ASEMIC_ENTROPY ∈ [0.0, 1.0])`：
     * 通过位置条件马尔可夫链（严格遵守某部件仅在合法位置出现的字理约束，如 `氵` 绝不出现在右侧、`心` 底部扁平化）采样重组未在 Unicode CJK 收录的新部件组合；
     * **笔画重心力学平衡求解器**：对每个生成伪字的各部件包围盒执行迭代梯度下降，令总笔画墨量重心偏移距几何中心 `< 8%`、部件间保留真实北宋刻本留白呼吸感、总笔画密度与原真字守恒；
     * 动态烘焙矢量轮廓至 GPU MSDF 动态槽位，实现整段《周易》/《墨经》真汉字随滑块或熵值流逝，丝滑异化为令人敬畏却完全无法辨认的北宋雕版“天书”。

【硬性禁止事项】
- 严禁引入 TensorFlow.js / ONNX Runtime 跑 NCA（必须纯手写 WGSL Compute Shader 确保 `< 0.6 ms`）。
- 严禁把随机乱码符号或上下乱叠的两个完整汉字冒充“天书伪字”——必须经过合法 IDS 拓扑校验、去重校验（确保不在标准 CJK 词表内）与视觉重心力学平衡！

【自动化验收标准】
1. **NCA 自愈定量测试**：加载 `song_caisson.nca.bin` 运行至稳态（120 步），将右侧 50% 区域全部清零销毁，再推进 240 步，断言再生后与破坏前稳态特征图的 IoU `>= 0.82`。
2. **NCA 速度基准**：`160×90` 网格单步 WGSL 推理耗时 `< 0.6 ms`。
3. **天书伪字结构质量测试**：连续生成 500 个伪字，断言：0% 命中真实 Unicode CJK 字符集、0% 出现非法位置偏旁（如右侧出现 `氵`）、100% 满足笔画视觉重心偏移 `< 8%`。
