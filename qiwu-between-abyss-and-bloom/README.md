# 栖梧 / QIWU — BETWEEN ABYSS & BLOOM

> 在窒息与热烈之间呼吸。融合秩序与混沌、记忆与微光的数字精神装置。  
> *Breathing between suffocation and radiance — a digital spiritual installation exploring order, chaos, memory, and glimmer.*

**Live Preview / 在线预览：** [https://huayu-pro.github.io/digital-art-works/qiwu-between-abyss-and-bloom/](https://huayu-pro.github.io/digital-art-works/qiwu-between-abyss-and-bloom/)

> 旧域名 [`wrenlin.email`](https://wrenlin.email) 由独立的 HTTPS 重定向站（[`wrenlin-redirect`](https://github.com/huayu-pro/wrenlin-redirect)）跳转至上述地址。

---

## 核心理念 / Concept

**「栖梧 / QIWU」** 不是一份功利性的简历或作品集，而是一座表达情绪张力与时间辩证的数字精神装置。

全局核心物理量 `tension`（范围 `0.0` ~ `1.0`）在页面开启的第 0 秒锁定于 **`0.42`（临界黄昏态 / The Threshold）**——在“压抑窒息”与“自由热烈”相互渗透的平衡点上，访客拥有双向交互权：

- **向下沉降 (`tension -> 0.0` · 深渊 / Abyss)**：胶片碳黑 `#070709`、银盐灰雾 `#9BA0AB`、冷铁蓝黑 `#141923`。黑白低保真颗粒、失焦、暗角收束、沉重重力与屏息般的静默压迫感。
- **向上破茧 (`tension -> 1.0` · 绽放 / Bloom)**：钴蓝 `#1238B5`、炽焰橙红 `#FF441A`、琥珀丁达尔光 `#F2B872`、旧相纸暖白 `#EDEBE4`、东方松烟青 `#2C4035`。暗角裂解、星云微光、逆光丁达尔与失重漂浮。

---

## 装置结构 / Architecture

全幅无边框四幕剧结构（`src/App.tsx`）：

1. **第一幕 · 临界点 (`HeroThreshold`)**：在 `0.42` 的黄昏张力中唤醒装置，支持长按呼吸（`useHoldToBreathe`）与实时声景（`ambientAudioEngine`）。
2. **第二幕 · 记忆底片 (`MemoryPlates`)**：暗房显影、敏感度擦拭（`SensitivityWipeCard`）与时间残影。
3. **第三幕 · 意识沙盘 (`ConsciousnessSandbox`)**：基于 `matter-js` 的交互式物理场、碎金修补（`kintsugiFracture`）与游移轨迹。
4. **第四幕 · 时间脉搏 (`TwentyFiveYearsPulse`)**：`15` 棵树与 `25` 年的时间刻度、动态印章雕刻（`ProceduralSealCarver`）与收束归档。

贯穿全场的视觉与交互系统：

- **WebGL / GLSL 舞台**：`AtmosphereCanvas`、`RaymarchedMonolith`、`reactionDiffusionPass`，随 `tension` 实时插值色彩、颗粒与光影。
- **五语国际诗学**：支持 `zh-Hans`（简体中文）、`zh-Hant`（繁體中文）、`ja`（日本語）、`en`（English）、`fr`（Français）切换与呼吸感转场。
- **字体切片系统**：通过 `scripts/build-buttaiwan-fonts.py` 生成的本地 `unicode-range` WOFF2 切片（源流明體 `GenRyuMin2`、源石黑體 `GenSekiGothic2`、源雲明體 `GenWanMin2`、芫荽 `Iansui`），兼顾明朝体风骨与首屏加载性能。

---

## 技术栈 / Tech Stack

- **Framework**: React 19 + TypeScript + Vite 6
- **Styling**: Tailwind CSS v4 + CSS Custom Properties
- **Motion & Scroll**: GSAP + Lenis
- **Physics & Graphics**: Matter.js + Custom WebGL / GLSL Shaders + Web Audio API
- **State & i18n**: Zustand + Custom 5-locale Dictionary (`zh-Hans`, `zh-Hant`, `ja`, `en`, `fr`)

---

## 本地开发 / Development

使用 `pnpm` 管理依赖与构建：

```bash
# 安装依赖
pnpm install

# 启动本地开发服务器
pnpm dev

# 类型检查
pnpm typecheck

# 生产构建（输出至 dist/）
pnpm build

# 本地预览构建产物
pnpm preview
```

---

## 部署 / Deployment

本项目作为 `digital-art-works` 合集的子项目部署：合集根目录的 [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) 在推送到 `main` 分支后，于 `qiwu-between-abyss-and-bloom` 目录内执行 `pnpm install --frozen-lockfile && pnpm build`，并将产物发布至 GitHub Pages 子路径 `./qiwu-between-abyss-and-bloom/`。`vite.config.ts` 使用 `base: './'` 以保证资源在子路径下可正确解析。

> 旧的独立仓库与 `public/CNAME`（`wrenlin.email`）已随合集合并移除。由于 Name.com 自带的 URL 转发仅支持 HTTP，该域名现改为指向 GitHub Pages IP，由一个极小的 HTTPS 重定向站 [`wrenlin-redirect`](https://github.com/huayu-pro/wrenlin-redirect) 跳转到上面的地址。
