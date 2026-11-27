# NOON WITHOUT WEIGHT（《白炽正午》）

> Physical Optics Universe & AudioWorklet Acoustic Sculpture  
> 五重连续物理光学宇宙（`drift ∈ [0.0, 4.0]`）与实时 AudioWorklet 声学雕塑。

**Live Preview / 在线预览：** [https://huayu-pro.github.io/digital-art-works/noon-without-weight/](https://huayu-pro.github.io/digital-art-works/noon-without-weight/)

---

## 核心理念与视觉系统

**《白炽正午 / NOON WITHOUT WEIGHT》** 是一座基于纯 WebGL2 `RGBA16F` 物理管线与自定义声学合成器的数字光学艺术装置，将五重连续光域统一于同一实时物理宇宙之中：

- **6 级 Radiance Cascades 全局光照（GI）**：无噪点实时辐照度级联（`radianceCascades.ts`）。
- **欧拉光流体与 2D 各向同性光波场**：`etherFluid.ts` 负责流体速度与染料平流，`opticalWaveField.ts` 实现严格稳定（Courant 速率 `<= 0.415`）的二维光波传播。
- **JFA 欧几里得符号距离场与光谱光学**：`jfaSdf.ts` 与 `spectralOptics.ts` 提供 6 波长 CIE 柯西色散、Eliasson 三重彩色半影日光阵列及双爱因斯坦环空气透镜（`lensRig.ts`）。
- **《流曦体 / LUMAIA 3.0》3D 晶体字体系统**：100% 原创光学浮雕与晶体字形渲染（`lumaiaEngine.ts` / `glyphRegistry.ts`），零常规可见系统文本，支持大画幅 `2400×3200` 博物馆级 PNG 标本导出（`artworkExporter.ts`）。
- **AudioWorklet 声学雕塑**：`acousticSculpture.ts` 与 `dspWorkletCode.ts` 在独立音频线程中实时合成随光域与手势变化的声景（支持按键 `M` 切换静音/开启）。

---

## 调试与标本路由

启动后可通过 URL 参数直接进入不同视图模式：

- `/` — 五重连续物理光域主舞台
- `/?debug=gi` — 纯 6 级 Radiance Cascades 全局光照辐照度视图
- `/?debug=physics` — 四象限 GPU 流体、染料、光波与 JFA SDF 诊断视图
- `/?specimen=1` — 《流曦体》字形与光学浮雕法线/厚度标本视图
- `/?specimen=1&zoom=hanzi` — 高倍率汉字与光学法线特写视图

---

## 目录结构

```text
noon-without-weight/
├── index.html
├── package.json
├── vite.config.ts
├── scripts/
│   ├── audit-laws.mjs             # 艺术与物理定律自动化审计
│   └── audit-visual.mjs           # Playwright 视觉审计脚本
└── src/
    ├── main.ts                    # 五重光域入口与统一渲染/音频调度
    ├── audio/                     # AudioWorklet 声学雕塑与 DSP 内核
    ├── core/                      # 呼吸时钟、Display-P3 OKLCH 色彩、手势仲裁、物理工具
    ├── gpu/                       # WebGL2 RGBA16F 核心、Radiance Cascades、流体、光波与 JFA SDF
    ├── movements/                 # 连续光域数据（realmsData.ts）、漂移调度与导航
    ├── optics/                    # 透镜组、发光词灯、风动光丝与视网膜余晖
    ├── post/                      # 2400×3200 博物馆级 PNG 导出器
    ├── styles/                    # 舞台样式
    └── typeface/                  # 《流曦体 / LUMAIA 3.0》字库与标本视图
```

---

## 本地开发与审计

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# TypeScript 类型检查
npm run typecheck

# 生产构建（输出至 dist/）
npm run build

# 预览构建产物（127.0.0.1:4173）
npm run preview

# 运行物理与视觉审计
npm run audit:laws
npm run audit:visual
```
