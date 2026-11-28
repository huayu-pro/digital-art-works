请先阅读 `AGENT.md` 并检查 Round 01 已完成的 `packages/shared-abi` 与 `packages/vm-tianyuan16`。

【本轮目标】
构建 `tools/msdf-pipeline` 与 `packages/gpu-optics` 的前半部核心底座：多时代 MSDF 字符图集生成工具链、8 波段矿物光谱色彩引擎、**香农率失真最优（Rate-Distortion / SSIM）GPU ASCII 量化着色器**、每格独立 **Voronoi/Worley 微观活字 SDF 磨损着色器**，以及 WebGPU 主引擎 + WebGL2 完整降级架构。

【必须创建的精确文件清单】
1. `tools/msdf-pipeline/`：
   - `generate_atlas.ts`：自动化构建脚本，生成 `Texture2DArray` 所需的 6 层 MSDF 图集与 JSON 度量表（Layer 0: `0/1` 二进制及十六进制；Layer 1: 95 可打印 ASCII + 宋刻制表符 `╔═╗║╚╝┌─┐│└┘├┤┬┴┼` + 256 个 `U+2800..U+28FF` 盲文 2×4 亚字符示波器字形；Layer 2: 宋刻宋体核心 512 汉字；Layer 3/4/5: 小篆/金文/甲骨文程序化矢量路径或 TTF-to-MSDF 距离场生成器），绝不允许使用占位方块冒充字形！
   - `extract_moments.ts`：离线对每个目标字符在 `8×16` 像素格上精确光栅化，计算并导出二进制 LUT（`glyph_rd_lut.bin`）：包含每字符 4×4 降采样局部块均值、方差、$G_x/G_y$ 结构张量 3 分量 $(J_{xx}, J_{xy}, J_{yy})$、以及 6 维错落采样向量与香农自信息率代价 $H(k)$。
2. `packages/gpu-optics/`：
   - `src/device.ts`：WebGPU 适配器初始化（可选启用 `timestamp-query` 与 `shader-f16`）、自动降级检测至 WebGL2、以及 VRAM 分配账本追踪器（超 320MB 触发严格告警）。
   - `src/spectral.ts` & `src/shaders/spectral_tonemap.wgsl`：8 波段（380–730nm）光谱辐照度经 CIE 1931 矩阵积分转 Linear Rec.2020 → ACES Filmic → sRGB 完整 WGSL 实现。
   - `src/shaders/rd_ascii_quantize.wgsl`：**率失真最优 ASCII 量化 Compute Shader**（Workgroup `8×8`）：
     * 对连续光学输入纹理的每个 `8×16` 字符单元实时计算局部亮度统计、3×3 Sobel 梯度结构张量与 6 维子采样特征；
     * 结合分层桶索引剪枝（先按平均亮度与主边缘方向角 $\theta$ 缩小至 Top-16 候选字），在候选集内严格求取失真代价最小值：
       $$D(I, G_k) = (1 - \text{SSIM}_{local}(I, G_k)) + \lambda_{edge} \|J_I - J_{G_k}\|_F^2 + \lambda_{rate} H(k)$$
     * 输出最优 `glyph_id`、局部方向角与置信度至 `QuantizedGridBuffer`。
   - `src/shaders/msdf_wear_render.wgsl`：**MSDF 无限缩放 + 活字微观 SDF 磨损片元着色器**：
     * 精确三通道 `median(r,g,b)` 与 `fwidth` 抗锯齿（保证 10,000× 缩放刀锋锐利）；
     * 读取每格 `wear_level ∈ [0,1]` 与 `fracture_seed`：在距离场求解中注入真实形态学剥蚀与晶体解理微裂纹：`sd_worn = sd - wear * (0.18 * fbm3(uv*11.0 + seed) + 0.14 * smoothstep(0.08, 0.0, voronoiEdgeDist(uv*4.5, seed)))`；
     * 支持 MMIO `0x200D` 驱动的平滑“阳刻（生宣墨字）↔ 阴拓（玄漆白拓）”转换，并同步导出反转后的物理二值占空掩码供下游物理与声学求解器消费！
   - `src/webgl2Fallback.ts`：完整等价的 GLSL 300 es 降级管线（保留率失真量化、MSDF 与活字磨损，绝不简陋敷衍）。

【硬性禁止事项】
- 严禁在 `rd_ascii_quantize.wgsl` 中退化为简单的 `clamp(lum * 10, 0, 9)` 查表。
- 严禁在 `msdf_wear_render.wgsl` 中用降低 Alpha 透明度冒充石刻磨损——必须是改变 SDF 零等值面的真实形态学剥蚀与裂纹。
- 所有 WGSL 着色器必须接入 `naga` 静态校验（集成进 `pnpm run lint`），零警告通过。

【自动化验收标准】
1. `pnpm run lint`（含 `naga` 校验所有 `.wgsl`）与 `pnpm run test:unit` 全绿。
2. 编写定量测试对比同一张复杂 3D 几何法线+亮度测试图的还原质量：断言率失真 ASCII 量化器输出的视觉结构相似度（SSIM）比传统 1D 亮度 ASCII 高出 `>= 35%`。
3. 编写光谱单测：验证纯辰砂（`CINNABAR_HGS`）在 D65 白光下经 8 波段积分与 ACES 映射后落入正统朱砂色度坐标（R > 0.65, G < 0.25, B < 0.18）。
4. 离屏基准测试：4K 分辨率下 `rd_ascii_quantize` + `msdf_wear_render` 总 GPU 时间 `< 3.5 ms`。
