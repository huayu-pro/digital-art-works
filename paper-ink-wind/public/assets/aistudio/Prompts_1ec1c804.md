# prompts.md — 五轮命令级、指令级递进开发脚本

> **使用方式**：确保项目根目录已加载 `Agent.md`。按顺序每次只向 Agent 发送一轮 Prompt；待该轮所有验收命令与视觉/交互核查全部通过后，再发送下一轮。

---

## Round 1：工程骨架、宣纸造物材质、四时天光与四幕瑞士长卷排版

### 执行指令
请严格遵循 `Agent.md` 的全部红线与目录契约，完成第 1 轮基础构建：

#### 1. 目录初始化命令
在终端执行以下 Shell 命令建立标准目录结构：
```bash
mkdir -p paper-wind-poetry/styles paper-wind-poetry/src
cd paper-wind-poetry
```
*(若当前已在目标空目录中，可直接在当前目录创建 `styles/` 与 `src/`，无需重复嵌套目录。)*

#### 2. 创建 `styles/tokens.css`
- 引入 Google Fonts（带 `display=swap` 及优雅本地字体回退）：`IBM Plex Mono`（300/400/500）、`Instrument Serif`（400/italic）与 `Noto Serif SC`（300/400）。
- 定义 `Agent.md` 第 3.1 节规定的全部四套天光变量：`[data-time="dawn"]`、`[data-time="afternoon"]`（设 `:root` 默认）、`[data-time="dusk"]`、`[data-time="moonlight"]`。
- 除表内变量外，补充以下动态 CSS 变量（供后续 JS 实时平滑驱动）：
  - `--backlight: 0;`（`0` 桌面反射光 → `1` 迎光透射态）
  - `--sun-angle: 35deg;`（太阳斜射光带角度）
  - `--light-x: 50%; --light-y: 50%;`（迎光时手电/日光圆斑中心）
  - `--breath-track: 0em;`（正文呼吸字距微调）
  - `--verso-dx: 0px; --verso-dy: 0px;`（纸背视差微错位）
- 定义严格 Z-index 层级常量：`--z-far: 1; --z-verso: 2; --z-main-canvas: 3; --z-paper-grain: 4; --z-editorial: 5; --z-fg-canvas: 6; --z-hud: 10;`。

#### 3. 创建 `styles/paper.css`
- **宣纸底色与迎光过渡**：`body` 使用 `background-color: var(--paper-bg)`，通过 `color-mix(in srgb, var(--paper-bg), var(--paper-lit) calc(var(--backlight) * 100%))` 实现极其柔和的迎光透纸亮化。
- **程序化纸纤维层（`.paper-grain`）**：全屏 `position: fixed; inset: 0; pointer-events: none; z-index: var(--z-paper-grain);`，引用 `index.html` 内的内联 SVG `#xuan-grain` 滤镜，设 `opacity: 0.038; mix-blend-mode: multiply;`（在 `moonlight` 模式下改用 `mix-blend-mode: screen; opacity: 0.03;`）。
- **斜向天光漫射带（`.paper-sheen`）**：极柔和线性渐变光带，角度绑定 `--sun-angle`，明度差不超过 3.5%，营造自然天光掠过纸面的温度。
- **迎光聚光灯与竹帘纹（`.backlight-veil`）**：仅当 `--backlight > 0` 时渐显，围绕 `(--light-x, --light-y)` 形成直径 `55vmax` 的暖白透光圆斑，边缘柔和衰减。
- **纸背透墨层（`#verso-layer`）**：`position: fixed; inset: 0; pointer-events: none; z-index: var(--z-verso);`，应用 `transform: scaleX(-1) translate3d(var(--verso-dx), var(--verso-dy), 0);` 与极轻微 `filter: blur(0.7px);`。常态下 `opacity: 0.055`，当 `--backlight` 升至 `1` 时平滑升至 `0.34`，并使用 `mask-image: radial-gradient(circle 34vmax at var(--light-x) var(--light-y), #000 10%, rgba(0,0,0,0.18) 65%, transparent 100%)` 让纸背隐文随迎光聚光灯局部显影！

#### 4. 创建 `styles/editorial.css`
- **瑞士非对称长卷布局**：全局 `main` 隐藏原生滚动条（仍保留自然滚轮与键盘滚动）以便由右侧 ASCII 风尺承接视觉引导；全页分为四幕（`<section class="act act-1|2|3|4">`），每幕拥有充足的呼吸留白。
- **第一幕（起风 · `min-height: 100svh`）**：非对称网格，主标题落在黄金分割偏左下区（`max-width: 14ch`，大号衬线体 `clamp(2.8rem, 6.2vw, 5.6rem)`，行高 `1.08`），左上角留极简气象元数据区（`WIND · 0.00 m/s · NE`）。
- **第二幕（礁石与狭管）**：
  - 上半段为宽边距单栏诗性导语（带 `.reef` 类）；
  - 下半段为关键的 **双栏狭管结构（`.venturi-stage`）**：左右两个 `.reef.venturi-col` 文本栏，中间精确夹出一个带 `.venturi-gutter` 标记的狭长风道（`gap: clamp(44px, 5vw, 68px)`，桌面端双栏、移动端自动退化为错落单栏）。
  - **词义锚点样式（`.wind-word[data-wind]`）**：不破坏正文阅读流，仅加极克制的 `1px dashed` 底部细线与细微墨色加深；Hover 时底部细线变为 `--accent` 色并轻轻舒展字距。
- **第三幕（风影 · Interactive Imprints）**：左侧占 `42%` 为极简编号目录（`01 远山 / 02 残月 / 03 折浪 / 04 独松`），右侧占 `58%` 为完全留空的纸面风影显影区（`.imprint-stage`，带 `data-imprint-zone`）。
- **第四幕（落款与裁纸）**：极简单行落款与朱砂细框交互印章按钮 `[ 落款 · 裁此一页 ]`（`#btn-capture`）。
- **极简顶栏 HUD（`.hud-top`）**：固定于顶部极细边栏（无背景底色、无边框线），包含：
  - 左：实时风速与风向字符读数（`#hud-wind`）；
  - 中：极简四时天光日晷控件（`#circadian-dial`，含 `dawn / afternoon / dusk / moonlight` 四点及平滑滑块 `○ ── ◐ ── ●`）；
  - 右：`[ ○ 迎光 ]`（`#btn-backlight`）与 `[ 听风 · 静 ]`（`#btn-audio`）。
- **右侧 ASCII 风尺（`#margin-ruler`）**：固定于视口最右缘 `width: 34px`，垂直排列极细等宽字符刻度（`| · · — · · |`）、当前章节编号、移动游标与风向箭头，鼠标悬停可拖拽卷纸。
- **选区与无障碍**：`::selection` 设为极淡点睛色透明层；为 `@media (prefers-reduced-motion: reduce)` 关闭呼吸字距动画。

#### 5. 创建 `index.html`、`src/config.js` 与启动桩 `src/main.js`
- `index.html`：
  - 内联 `<svg width="0" height="0">` 定义 `#xuan-grain`（`feTurbulence type="fractalNoise" baseFrequency="0.78" numOctaves="3"`）。
  - 按 Z 轴顺序挂载三个全屏透明画布：`#canvas-far`（`Z=-2`）、`#canvas-main`（`Z=0`）、`#canvas-fg`（`Z=+1`），均带 `aria-hidden="true"`。
  - 在 `#verso-layer` 内撰写与四幕对应的**纸背镜像隐文**（创作手记、造纸年代虚构注脚、隐藏短句，文字凝练有诗意，杜绝鸡汤和 AI 营销腔）。
  - 在 `<main>` 四幕中撰写极具中文诗性与克制美感的原创实验文案，并在第二幕自然嵌入 5 个词义锚点：`<span class="wind-word" data-wind="gust">疾风</span>`、`rain`（骤雨）、`still`（屏息）、`vortex`（回旋）、`void`（留白）。
  - 引入 `<script type="module" src="./src/main.js"></script>`。
- `src/config.js`：导出不可变配置对象 `CONFIG`，完整包含：
  - 四层 Z 轴的字号、行高、透明度、视差系数；
  - **2D（5 档密度 × 5 档方向）方向字符矩阵** `GLYPH_MATRIX`；
  - 5 套词义风场物理目标参数 `SEMANTIC_PRESETS`；
  - 四套天光配色对应的 Canvas RGB 数组 `THEME_PALETTES`；
  - 物理默认常量（呼吸频率 `BREATH_HZ = 0.18`、迟滞死区 `HYSTERESIS_BAND = 0.03`、湿墨干涸时长 `WET_TO_DRY_SEC = 3.2`）。
- `src/main.js`：实现首轮基础启动——根据浏览器当地时间自动设定 `<html data-time>`，绑定顶部四时切换临时预览与 `L` 键迎光 CSS 变量预览，方便本轮直接肉眼检验纸张材质与排版。

#### 6. 本轮强制验收命令与检查项
执行并输出以下验证结果：
```bash
node --check src/config.js && node --check src/main.js
python3 -m http.server 8080
```
人工/无头自检确认：
1. 浏览器控制台 0 报错、0 缺失资源；
2. 切换 `dawn / afternoon / dusk / moonlight` 四时主题时纸色与墨色温润高级，无任何黑客终端味；
3. 按住 `L` 键时 `#verso-layer` 镜像隐文顺着纸面透光浮现，松手后恢复若隐若现；
4. 第二幕双栏狭管结构视觉清晰、留白克制，右侧 ASCII 风尺不遮挡正文。

---

## Round 2：核心流体数学、光学黑度校准、四层 Z 轴风场与 4 墨阶批渲染引擎

### 执行指令
在 Round 1 基础上，严格遵循 `Agent.md` 的零 GC 分配与防闪烁规范，构建完整的四层纵深 ASCII 风场核心引擎：

#### 1. 创建 `src/noise.js`
- 实现确定性伪随机种子（Mulberry32）与轻量高性能 **2D/3D Simplex Noise**（零外部依赖，支持 `(x, y, t)` 连续时空采样）。
- 实现有限差分无散度旋度采样函数 `sampleCurl(x, y, t, outVec)`：
  - 使用步长 `eps = 0.0015`，计算 `dPsi_dy = (n(x, y+eps, t) - n(x, y-eps, t)) / (2*eps)` 与 `dPsi_dx = (n(x+eps, y, t) - n(x-eps, y, t)) / (2*eps)`；
  - 将结果写入传入的复用缓冲 `outVec`（`outVec[0] = dPsi_dy; outVec[1] = -dPsi_dx;`），**严禁每帧返回新数组**。

#### 2. 创建 `src/glyphCalibrator.js`
- 实现 `calibrateGlyphs(fontFamily, fontSize)`：
  - 启动时在 `document.fonts.ready` 后创建极小离屏 Canvas（`32×32`），实测候选字符的真实像素墨水覆盖面积（Ink Coverage）以及准确等宽单格宽高 `cellW`、`cellH` 与 `aspect = cellW / cellH`。
  - 输出校准后的 5 档密度阈值边界，确保从空纸 `' '` 到浓墨漩涡的视觉灰度均匀平滑。
- 实现 `pickDirectionalGlyph(density, vx, vy, prevLevel, outState)`：
  - **迟滞防抖（Hysteresis）**：依据 `CONFIG.HYSTERESIS_BAND = 0.03`，只有当 `density > upperThreshold + 0.03` 时才升档，`density < lowerThreshold - 0.03` 时才降档；
  - **方向象限映射**：速度模长低于 `0.18` 时归入“涡旋/滞留列（索引 4）”；否则根据 `atan2(vy, vx)` 将方向归一化至 `[0, π)` 并四分扇区映射为：水平（`0`: `-` `=` `≡`）、右上（`1`: `/` `╱` `%`）、竖直（`2`: `:` `|` `‖`）、右下（`3`: `\` `╲` `#`）；
  - 写入 `outState.char` 与 `outState.level`，零临时对象分配。

#### 3. 创建 `src/windEngine.js`
- 封装 `WindEngine` 类，内部**全部采用预分配 TypedArray**（网格尺寸变化时才重分配）：
  - 主层 `Z = 0`（`cols × rows`）：`vx`, `vy`, `density`, `smoothDensity`, `userVx`, `userVy`（`Float32Array`）及 `level`（`Uint8Array`）、`chars`（固定长度 `Array(N)`）；
  - 远景层 `Z = -2`：独立更细密网格（字号 `9.5px`），仅更新缓慢大尺度 Curl Noise（可每 2 帧更新一次进一步降耗，视觉极度悠远沉静）；
  - 近景浮尘层 `Z = +1`：维护固定 `12` 个极稀疏粒子对象池（字符从 `·` `,` `/` `~` `'` 中按出生风向选定），带独立景深系数 `depth ∈ [1.2, 1.8]`，随风飘逸并叠加反向鼠标视差；
- 实现三大核心时间曲线：
  1. **开篇 1.8 秒「起风」渐入曲线**：页面加载前 `1.8s` 从左下角斜向右上角推进显影前沿，由纯洁素纸缓缓生风；
  2. **`0.18Hz` 生命呼吸调制**：`breath = Math.sin(t * Math.PI * 2 * 0.18 + px * 0.00085) * 0.11`，确保全屏常态留白（`' '`）稳定在 `42% ~ 58%` 之间自然吐纳；
  3. **滚动垂直气流注入**：接收平滑后的 `scrollVelocity`，按阻尼系数注入全屏 `vy` 分量，制造滚轮翻页时的空气上升/下沉感。
- 预留清晰扩展钩子接口供 Round 3/4 接入：`setObstacles(obstacles)`、`setInkPhysics(inkPhysics)`、`setSemanticMode(mode)`、`setImprintSampler(fn)`、`setTimeScale(scale)`。

#### 4. 创建 `src/renderer.js`
- 封装 `PaperRenderer` 类，管理 `#canvas-far`、`#canvas-main`、`#canvas-fg` 三个 DPR 适配画布（`dpr = Math.min(window.devicePixelRatio || 1, 2)`）。
- **强制实现 4 墨阶分桶批渲染（Opacity Bucketing）**：
  - 预分配 4 个桶数组（存扁平索引，使用计数器 `bucketCounts[0..3]` 清零复用，零 GC）；
  - `Z = 0` 每帧按 `level (1..4)` 将可见字符归桶，随后仅执行 **4 次** `ctx.fillStyle` 切换，集中调用 `fillText`，彻底消除状态切换瓶颈。
- **景深视差绘制**：
  - `Z = -2` 远景层应用 `0.18x` 平滑光标偏移；
  - `Z = +1` 近景层以 `22px` 字号、`-1.6x` 反向大视差绘制，并施加极轻微柔边阴影模拟光学近焦散景（绝非霓虹发光）；
  - 同步更新 CSS 变量 `--verso-dx` / `--verso-dy`（`-0.05x` 微错位），让 `Z = -1` 纸背透墨层与纸面产生真实的 `0.4mm` 厚度视差。
- **风压微光带**：根据当前平均风速与风向微调 `.paper-sheen` 透明度波动，制造纸面在阵风中极细微鼓动的错觉。

#### 5. 更新 `src/main.js`
- 等待 `document.fonts.ready` 完成字体测量与光学黑度校准后再启动 `RAF` 循环；
- 实现固定上限帧间隔（`dt = Math.min((now - last) / 1000, 0.05)`），并每 10 帧更新一次左上角 `#hud-wind` 的真实风速（`m/s`）与八方位罗盘箭头（`↑ ↗ → ↘ ↓ ↙ ← ↖`）。
- 若检测到 `prefers-reduced-motion: reduce`，仅步进模拟 60 帧预热并渲染一帧静谧极美的构图后停止循环。

#### 6. 本轮强制验收命令与检查项
```bash
node --check src/noise.js src/glyphCalibrator.js src/windEngine.js src/renderer.js src/main.js
python3 -m http.server 8080
```
验收确认：
1. 刷新页面可清晰看到 1.8 秒由左下角吹起的柔和开篇微风，画面留白约占一半且每隔 ~5.5 秒有明显的轻柔吐纳呼吸；
2. 字符按流动方向自然呈现 `/` `\` `-` `|` 织锦纹理，放大仔细观察字符边界**绝无抽搐乱闪**；
3. 缓慢移动鼠标可明确感受到远、纸背、纸面、近景浮尘四层截然不同的空间纵深与视差；
4. 浏览器 DevTools Performance 录屏 5 秒：帧率稳居 60fps（或 120fps），JS Heap 锯齿极小无明显 GC 尖峰。

---

## Round 3：文字礁石软避让、双栏狭管效应（Venturi）与湿/干双态吹墨物理

### 执行指令
本轮打通**排版与流体的物理耦合**以及**宣纸真实干湿墨迹演进**，让文字真正长进风里、让墨水真正渗进纸里：

#### 1. 创建 `src/obstacles.js`
- 实现 `ObstacleField` 类，严禁在 `RAF` 中读取 DOM 几何属性：
  - 仅在初始化、`document.fonts.ready` 与 `ResizeObserver`（外加 `window.resize` 防抖 `150ms`）触发时，测量所有 `.reef` 与 `.venturi-gutter` 元素，将其转换为**文档绝对坐标** `{ left, top, right, bottom, cx, cy, halfW, halfH }` 并缓存。
  - 每帧仅通过传入当前 `scrollY`，以零布局开销计算每个障碍物在当前视口中的实时坐标（提前剔除视口外 `±120px` 的障碍物加速计算）。
- **圆角矩形有向距离场（Soft Rounded-Rect SDF）**：
  - 实现 `evalReefField(px, py, scrollY, outResult)`，对每个视口内 `.reef` 计算平滑距离 `dist` 与单位法向量 `(nx, ny)`（内边距留 `14px` 呼吸缓冲，圆角半径 `26px`）：
    - 当 `dist < 44px` 时，生成顺着文字轮廓的**法向轻推 + 切向绕流偏移**，使风场字符像溪水遇到青石般顺滑贴着文字边缘流过；
    - `obstacleMask = smoothstep(4, 34, dist)`，确保字符在正文上方柔和退让为空白，阅读永远锐利清晰。
- **双栏狭管效应（Venturi Gutter Engine）**：
  - 实现 `evalVenturiGutter(px, py, scrollY, outBoost)`：
    - 当网格点进入 `.venturi-gutter` 狭长通道（含顶部入口漏斗区 `+60px` 与底部出口扩散区 `+80px`）：
      - **入口汇聚**：气流向风道中心轴线收缩；
      - **通道加速**：横向速度抑制（`vx *= 0.28`），沿通道纵向速度显著放大（`vy` 增益系数最高达 `2.25x`），密度阈值上抬使通道内自然浮现笔直紧致的高速字符流（`|` `‖` `¦`）；
      - **出口卷涡**：在风道底端出口左右两侧自动叠加一对相反方向的微涡旋，让冲出两栏之间的气流优雅地向两侧散开翻卷！

#### 2. 创建 `src/inkPhysics.js`
- 实现 `InkPhysics` 类，严格使用与主网格 `cols × rows` 对齐的 `Float32Array` 缓冲：
  - `wet`（当前湿墨量 `0..1.5`）、`wetNext`（双缓冲用于平流）、`wetAge`（湿润存在时长，秒）、`dry`（已渗入纸纤维的干墨量 `0..1`）、`dryEdge`（咖啡环毛细边缘强调度 `0..1`）。
- **双态物理演进 `step(dt, vxBuf, vyBuf, userVxBuf, userVyBuf)`**：
  1. **湿态吹墨平流（0 ~ 3.2s，Semi-Lagrangian Advection）**：
     - 对每一个 `wet > 0.005` 的格子，沿合速度 `(vx + userVx * 2.2, vy + userVy * 2.2)` 反向回溯采样双线性插值，并加入微弱各向异性纤维毛细扩散（横向比纵向略大 `1.12x`，模拟手工抄纸竹帘方向纤维！）；
     - 这样当用户滴下湿墨后立即用鼠标在旁边轻扫，湿墨会被真实**吹出修长分叉的字符飞白枝桠**！
  2. **渗干沉降与咖啡环效应（Capillary Drying & Coffee-Ring Halo）**：
     - 当 `wetAge` 超过 `1.6s` 开始加速向 `dry` 转化，至 `3.2s` 完全转干锁定；
     - 转化瞬间计算当前格子与四邻域 `wet` 的梯度差 `grad`：边缘处（梯度高）向 `dryEdge` 额外沉积 `0.35 * grad`，形成宣纸墨渍外圈略深、中心略淡的真实**咖啡环水痕轮廓**！
  3. **干态锁定与记忆风化**：
     - 一旦进入 `dry` / `dryEdge`，完全不再受风速平流影响（稳稳钉在纸纤维里！），仅以极缓慢速度随时间风化（约 `50~65` 秒自然淡尽，随滚动保留在文档视觉记忆中或可随时清墨）。
- 提供交互注入 API：
  - `dropInk(col, row, radiusCells, strength)`：长按滴墨，中心圆润渗开并向四周施加柔和径向推力；
  - `clearInk()`：供词义 `void`（留白）或清纸使用，快速优雅吹散湿墨并加速干墨淡出。

#### 3. 集成至 `src/windEngine.js`、`src/renderer.js` 与 `src/main.js`
- `windEngine.js`：每帧先更新 `inkPhysics.step(...)`，再结合 `obstacles.evalReefField` 与 `evalVenturiGutter` 计算每格最终速度与表观密度；同时暴露指针基础交互（移动注入鼠标动量 `userVx/userVy` + 按住超过 `180ms` 持续滴落湿墨），并确保**像素坐标到网格坐标的映射严格校正 `cellAspect`**。
- `renderer.js`：在 `Z = 0` 绘制阶段区分呈现：
  - **湿墨字符**：略偏冷青松烟色调、动态随风向呈现修长飞白笔画；
  - **干墨主体与咖啡环边缘**：转为略偏暖的陈墨色调，干墨边缘自然用细腻的 `.` `:` `,` 勾勒出纸纤维晕边，与自由飘动的风场形成惊艳的“静墨 × 动风”双层对比！

#### 4. 本轮强制验收命令与检查项
```bash
node --check src/obstacles.js src/inkPhysics.js src/windEngine.js src/renderer.js src/main.js
python3 -m http.server 8080
```
验收确认：
1. 滚动到第二幕双栏区域：肉眼清晰可见风场贴着文字边缘柔和绕流（正文绝不被遮挡变花），且**两栏中间的狭长缝隙内字符显著加速拉直成利落的竖向疾流，冲出栏底后自然向左右卷出优雅微涡**；
2. 在空白纸面按住鼠标 0.5 秒滴下一团湿墨，立刻松手并用鼠标从一侧迅速拂过：可清晰玩出**“吹墨画”分叉飞白效果**；等待 4 秒干透后再次狂甩鼠标，该墨痕已稳稳沉入纸面纹丝不动，且外缘带有一圈细腻的淡墨晕边；
3. 改变浏览器窗口宽度时，障碍物与狭管边界精准实时贴合，控制台 0 报错。

---

## Round 4：诗意交互奇观——词义引风、风蚀聚字、「风影」画廊、迎光水印与纸缘风尺

### 执行指令
本轮落地整页最具巧思与设计记忆点的 5 大交互奇观，把视觉、文学与物理编织成一个有机整体：

#### 1. 创建 `src/imprints.js`（第三幕「风影」纯算法意象剪影器）
- **严禁依赖外部图片文件**，使用 `64×48` 离屏 Canvas 纯数学绘制 4 幅极具东方现代极简意象的柔和灰度高度图（`Float32Array` 缓存），供第三幕风场实时采样：
  1. `ridge`（01 远山）：三层错落低频山脊线 + 留白山岚；
  2. `moon`（02 残月）：极克制眉月弯弧 + 微弱星尘环晕；
  3. `wave`（03 折浪）：三道大弧度抽象浪脊线，带方向梯度；
  4. `pine`（04 独松）：几笔斜出苍劲的极简悬崖松枝剪影。
- 导出 `sampleImprint(id, u, v)`（`u, v ∈ [0, 1]`，双线性采样）以及平滑切换权重插值，让鼠标悬停第三幕左侧目录项时，右侧 `.imprint-stage` 区域内的风场字符在 `0.6s` 内顺风“吹聚”成形，边缘字符仍在持续轻轻逸散；鼠标移开后 `0.5s` 内整幅意象优雅地被风吹散归于空纸。

#### 2. 创建 `src/interactions.js`
统一编排 6 组高完成度交互，保持极致的阻尼手感：
1. **词义引风（Semantic Wind Triggers）**：
   - 监听所有 `.wind-word[data-wind]` 的 `pointerenter` / `pointerleave`（移动端支持点击切换并自动 5 秒回落）；
   - 将目标预设平滑插值（`lerp 0.045`）进 `windEngine`：
     - `rain`（骤雨）：风向偏转至 `82°` 斜落雨丝，并在 `windEngine` 中加入**屋檐微溅检测**——当高密度雨丝字符落在任意 `.reef` 顶部边缘 `0~10px` 时，向左右激起微小水平溅散字符（`·` `,` `'`）；
     - `still`（屏息）：全局流速平滑阻尼至 `0.05`，呼吸停顿，世界万籁俱寂；
     - `vortex`（回旋）：在当前视口居中注入温柔的双核反旋涡流；
     - `gust`（疾风）：向右上方掀起一阵干脆利落的强阵风，并触发纸面微光波浪；
     - `void`（留白）：以词语坐标为中心向外放出清风拂扫波，清淡周边湿/干墨痕，还纸素白。
2. **标题「风蚀聚字」与选区微澜**：
   - 使用 `IntersectionObserver` 监听各幕主标题（`.act-title`）：首次进入视口时，触发 `700ms` 聚字仪式——在标题对应网格位置向风场短暂注入一阵向心凝墨微粒，同时标题本身由轻微风偏散开态（`letter-spacing +0.18em; filter: blur(1.5px); opacity: 0`）优雅收敛落墨成锐利衬线字；
   - 监听 `document` 的 `selectionchange`：当用户拖选网页正文文字时，读取选区包围盒并在其四周向风场释放一圈极轻柔的微尘扰动。
3. **「迎光透纸」与竹帘水印（Backlight & Watermark）**：
   - 绑定键盘 `L` 键（`keydown`/`keyup`，忽略输入框）与顶部 `[ ○ 迎光 ]` 按钮（支持按住或点击切换锁定）；
   - 以平滑阻尼（`0.09`）驱动 `backlightAlpha ∈ [0, 1]`，实时同步到 CSS `--backlight`、`--light-x`、`--light-y` 及 `renderer.setBacklight(alpha, mouseX, mouseY)`。
4. **四时天光日晷（Circadian Dial）**：
   - 绑定顶部 `#circadian-dial` 四个时段点与连续滑块：点击或拖拽平滑切换 `<html data-time>`、`renderer` 的 Canvas 墨色方案、以及 `--sun-angle`（从晨 `18deg` → 午 `42deg` → 暮 `138deg` → 夜 `210deg`），让太阳光带与浮尘投影方向真实随时间旋转。
5. **右侧 ASCII 纸缘风尺（Margin Ruler）**：
   - 实时根据 `scrollY / maxScroll` 移动游标位置，在风尺上更新当前幕次（`I / II / III / IV`）、实时风向箭头与湿墨活跃度；
   - 支持按住风尺直接上下拖拽，以平滑惯性滚动整卷长纸。
6. **轻量化光标静风环**：
   - 不隐藏原生光标！当鼠标静止超过 `3.0s` 时，在光标周边 `40px` 半径内施加极柔和的呼吸静风退让区，避免字符在阅读视线落点附近喧宾夺主。

#### 3. 升级 `src/renderer.js` 迎光绘制通道
- 当 `backlightAlpha > 0.01` 时，在主画布底层叠加两层极精致的造纸术光学纹理（均以光标为中心按径向光斑加权显现）：
  1. **手工竹帘纹（Laid Lines）**：每隔 2 行绘制极微弱的水平细线字符纹理（`─ ┄ ─`，最高透明度 `0.07 * backlightAlpha`）；
  2. **隐藏宣纸水印（Hidden Watermark）**：在视口黄金位置用极细腻的空心字符点阵织出一枚现代极简几何/文字水印（例如极淡的 `PAPER · WIND · 0.4MM` 篆格构图与圆环水纹），平时完全隐形，唯独**迎光透纸时方才温润显影**！

#### 4. 本轮强制验收命令与检查项
```bash
node --check src/imprints.js src/interactions.js src/windEngine.js src/renderer.js src/main.js
python3 -m http.server 8080
```
验收确认：
1. 鼠标依次掠过第二幕正文中的“疾风 / 骤雨 / 屏息 / 回旋 / 留白”，整个风场物理形态平滑切换；悬停“骤雨”时可见雨丝打在下方文字顶端激起极细腻微溅；
2. 鼠标悬停第三幕四个目录项，右侧空白纸面顺风凝结出远山/残月/折浪/独松的活态字符风影，移开即随风飘散；
3. 按住 `L` 键（或点 `○ 迎光`），移动鼠标如同举纸迎窗对光：手电圆斑照亮竹帘纹、纸背镜像注脚与隐藏水印，质感高级；
4. 拨动顶部四时日晷进入 `moonlight` 月夜模式，整页化作幽静磁青纸与月白银墨，全无廉价赛博黑客感；拖拽右侧 ASCII 风尺可丝滑拉动长卷。

---

## Round 5：物理声场「听风」、慢门刹停与珍藏导出器、移动端手感与最终全链路打磨

### 执行指令
本轮补齐听觉维度、最具仪式感的「带走一纸风痕」导出功能、移动端触控体验与全项目专业级自检打磨：

#### 1. 创建 `src/audioEngine.js`（零外部音频文件 · 纯算法物理声场）
- 封装 `WindAudioEngine` 类，**默认完全静音且不创建 `AudioContext`**，直到用户主动点击 `[ 听风 · 静 ]` 才初始化（严格符合浏览器自动播放策略）：
  1. **风声通道**：用 Paul Kellet 算法在内存生成 3 秒无缝循环的**粉红噪声（Pink Noise）** `AudioBuffer` → 接入 `BiquadFilterNode (type: 'bandpass', Q: 1.85)` → `GainNode`。每帧由物理引擎真实的平均风速 `avgWindSpeed`（含词义预设影响！）经 `setTargetAtTime(..., now, 0.12)` 实时调制中心频率（`170Hz ~ 880Hz`）与极克制音量（`0.002 ~ 0.048`）——当鼠标掠过“屏息”一词时，风声同步归于寂静！
  2. **纸纤维微摩擦声**：高通滤波（`1800Hz`）极微弱白噪声通道，仅在指针于纸面滑动时按移动速度瞬态微抬音量（上限 `0.015`），模拟指尖轻拂宣纸的沙沙感。
  3. **湿墨滴落声**：提供 `triggerInkDrop()`，合成一个持续 `110ms` 的闷润水滴瞬态（正弦波从 `135Hz` 指数滑落至 `58Hz`，叠加短促 `35ms` 低通滤波噪点），音量克制温柔。
- 切换静音时使用 `linearRampToValueAtTime(0, now + 0.3)` 优雅淡出，绝不产生咔哒爆音（Pop/Click），并同步按钮文案为 `[ 听风 · 鸣 ]` / `[ 听风 · 静 ]`。

#### 2. 创建 `src/exporter.js`（800ms 慢门定格 + 装裱级 SVG & 纯文本诗帖导出）
- 实现**慢门定格状态机**：
  - 按下键盘 `Space` 或点击页尾朱砂印章 `[ 落款 · 裁此一页 ]` 时，**严禁直接卡死画面**，而是用 `cubic ease-out` 在 `800ms` 内将 `windEngine.timeScale` 由 `1.0` 丝滑减速至 `0.0`（若正在听风，风声也同步缓慢淡静）；
  - 画面完全定格后，底部中央优雅浮现一条极简纸墨操作栏（`.capture-bar`）：
    - `[ 继续流淌 · Space ]`（800ms 平滑恢复流动）；
    - `[ 复制纯文本诗帖 .TXT ]`（写入剪贴板并给出柔和字样回执 `已拓入剪贴板`，同时提供备用 `.txt` 下载）；
    - `[ 裁取装裱海报 .SVG ]`（一键下载独立高清矢量海报 `paper-wind-YYYYMMDD-HHmm.svg`）。
- **`.TXT` 诗帖生成器**：
  - 将当前定格的主画布字符矩阵（融合干墨痕）裁剪掉多余全空外框，顶部与底部加上极简等宽装裱线、实时日期时间、当时天光时段、风速风向读数与诗题落款。
- **`.SVG` 珍藏海报生成器**：
  - 生成自包含的矢量 SVG（竖版或适配当前视口比例，四周带慷慨的美术馆装裱白边）；
  - 完整还原：当前天光纸底色、极细内框线、若处于迎光态则保留竹帘纹、`Z = -2` 远景字符、`Z = 0` 四墨阶主风场 + 干墨轮廓、`Z = +1` 浮尘层，以及右下角一枚极克制的点睛色坐标印记（时间戳 + 风向矢量 + `0.4MM XUAN PAPER`）。保证在任意浏览器、Figma、Illustrator 中打开都锐利如印刷品。

#### 3. 移动端手感、无障碍与 `src/main.js` 终极收束
- **移动端触控适配**：
  - `touchmove`（`{ passive: true }`）不阻断正常垂直滚动，同时把指尖滑动轨迹转化为柔和的纸面吹风动量；长按（`touchstart` 保持 `>320ms` 且位移 `<8px`）触发滴墨，体验丝滑无冲突；
  - 移动端极简微调 HUD 排布，隐藏过窄屏幕下的非必要装饰刻度，保持干净透气。
- **性能守卫与页面失焦暂停**：
  - 监听 `document.visibilitychange`：标签页切到后台时自动暂停 `RAF` 循环与音频上下文，切回时重置 `lastTime` 防止 `dt` 跳变爆炸，零后台耗电。
- **撰写精炼的 `README.md`**：记录项目美学理念、本地运行命令、全套交互暗语（吹墨、词义引风、双栏狭管、L 键迎光、四时日晷、Space 慢门裁纸）与模块结构。

#### 4. 终极全链路验收命令与红线审计
依次执行以下完整审计命令，并将结果完整汇报：
```bash
# 1. 全量 ES Module 语法体检
node --check src/*.js

# 2. 红线正则静态审计（以下检查结果均应为空或仅命中注释/合法白名单）
grep -rn "Math\.random" src/renderer.js src/glyphCalibrator.js || echo "PASS: No random glyph flicker"
grep -rn "getBoundingClientRect" src/windEngine.js src/renderer.js || echo "PASS: No RAF layout thrashing"
grep -rnE "#00ff|#0f0|tailwind|three\.js|react" index.html styles/ src/ || echo "PASS: Zero AI-cliche & zero bloat"

# 3. 统计总源码体积（保持极致轻巧）
du -sh index.html styles/ src/

# 4. 启动本地静态服务供人工终验
python3 -m http.server 8080
```
人工终验清单（全部打勾方为交付）：
- [ ] 全流程 0 控制台报错、0 外部死链、0 帧率卡顿；
- [ ] 点击 `[ 听风 · 静 ]` 后耳机传出极轻柔随风速呼吸起伏的真实气流声，掠过“屏息”词风声同步静止，滴墨时有温润低频水声；
- [ ] 按 `Space` 观察 800ms 丝滑慢门刹停，导出的 `.SVG` 文件在浏览器新标签页直接打开构图考究、四层墨阶分明，复制的 `.TXT` 诗帖排版工整可分享；
- [ ] 模拟 `prefers-reduced-motion: reduce` 与 375px 移动端视口均优雅可用；
- [ ] 退后一步看整张网页 10 秒：它像一本摆在美术馆窗边、有真实厚度与呼吸感的手工宣纸诗集，**毫无一丝 AI 模板味**。
