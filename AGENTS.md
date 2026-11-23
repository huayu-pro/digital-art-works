# AGENTS.md — 「栖梧 / QIWU」数字精神装置美学与工程宪章

## 1. 身份与核心概念 (Identity & Concept)
- **个人署名**：栖梧（英文：`QIWU` / `BETWEEN ABYSS & BLOOM`）。
- **核心哲学**：融合「秩序与混沌」「记忆、时间与微光」的二元辩证。不展示功利性简历或学习履历，只作为一座表达理念、情绪张力与美学的数字艺术装置。
- **第 0 秒状态——「临界点 (The Threshold)」**：全局核心物理量 `tension`（范围 `0.0` ~ `1.0`）的初始默认值锁定在 **`0.42`（临界黄昏态）**。网页打开第一秒即呈现“压抑窒息”与“自由热烈”相互渗透、即将破茧的张力平衡。访客拥有双向交互权：
  - **向下沉降 (`tension -> 0.0`)**：坠入深渊秩序——黑白低保真颗粒、失焦、暗角收束、沉重重力、屏息般的静默压迫感。
  - **向上破茧 (`tension -> 1.0`)**：跃入热烈自由——暗角裂解、Charles Lopez 式钴蓝与炽焰橙红碰撞、Darren Yao 式星云微光粒子、丁达尔逆光、失重漂浮。

## 2. 灵感上下文阅读指令
开始任何设计或文案编写前，必须先检索并阅读 `docs/inspiration/` 目录下的所有参考资料：
- 吸收 Brookelynn（黑白颗粒失焦）、Charles Lopez（钴蓝×橙红高饱和撞色）、Darren Yao（剪影与星云粒子）、James Tran / Kimura Hinami / digidiaryarchive / is0film（日光莫奈画布、春花浅淡、山野 CCD、模糊与铭记）、pessimysm（逆光丁达尔、15 棵树与 25 年的时间脉搏）、Yangyang（水彩漩涡与独处）的视觉灵魂。
- 优先从 `docs/inspiration/` 中提炼真实金句，不足部分由模型严格遵循「敏感、克制、辩证、诗意」的语调原创中英双语哲学碎片。

## 3. 色彩系统 (Dual-Pole Palette)
严禁使用常规 SaaS 的紫蓝渐变或廉价赛博霓虹！所有视觉色值锁定以下两极的动态插值：
- **深渊/秩序极 (`0.0`)**：胶片碳黑 `#070709`、银盐灰雾 `#9BA0AB`、冷铁蓝黑 `#141923`
- **热烈/自由极 (`1.0`)**：Charles Lopez 钴蓝 `#1238B5`、炽焰橙红 `#FF441A`、琥珀丁达尔光 `#F2B872`、旧相纸暖白 `#EDEBE4`、东方松烟青 `#2C4035`
- **可读性铁律**：无论着色器如何剧烈撞色，前景文字下方必须通过局部柔和径向遮罩或微弱混合模式保证 WCAG 舒适对比度，绝不能让高饱和色彩吞没明朝文字的锐利度。

## 4. 字体与排版铁律 (Typography & Layout)
- **中文字体**：优先调用 `@hanzi.pro/webfonts-genki-min` 切片 CDN 引入源样/源流系列明体风骨（并预留本地 `cn-font-split` 切片的 `GenRyuMin` 源流明體 / `GenWanMin` 源雲明體 `@font-face` 接口，绝不直接引入 15MB 整包 TTF），以 `'Noto Serif SC', serif` 作为系统回退。
- **西文字体**：哲学展示与诗意斜体使用 `'Cormorant Garamond'` 与 `'Instrument Serif'`；时间刻度、坐标、张力读数使用 `'Space Mono'`（`10px-12px`，`tracking-[0.22em]`）。
- **构图铁律**：保持 40% 以上高级呼吸留白，非对称散点构图。严禁常规顶部 Navbar、严禁常规三列卡片、严禁卡通圆角贴纸、严禁传统 Footer。

## 5. 性能铁律
- WebGL Canvas 与 Matter.js 物理世界必须做好 `devicePixelRatio` 上限控制（`Math.min(window.devicePixelRatio, 2)`）、窗口 `resize` 自适应重建，以及不可见区域 `IntersectionObserver` 休眠降耗。
