# 溺眠：第零重昏迷（DROWNED SLEEP）

> 一场零外部依赖、零构建步骤（Zero-Build）的静态单页交互数字艺术装置。  
> 模拟「睡眠瘫痪（鬼压床）× 虚假醒来（False Awakening）× 高烧谵妄清醒梦」的超现实感官体验。

- **Cloudflare Pages 在线部署**：[https://drowned-sleep.pages.dev](https://drowned-sleep.pages.dev)

---

## 核心特性

- **零依赖、零构建、离线可运行**：纯原生 HTML5 / WebGL 2 / Canvas 2D / Web Audio API 手写实现，无任何第三方库或打包工具，支持直接双击 `index.html`（`file://` 协议）运行。
- **真 3D SDF 光线步进与大画幅胶片暗房光学**：
  - WebGL 2 多 Pass 渲染管线（HDR 离屏缓冲 + Ping-Pong 流体平流与视网膜残影弥散）。
  - 9-Tap 泊松椭圆散景、浦肯野视杆细胞冷暗移（Purkinje Shift）、Double-X 银盐乳剂颗粒、12 步体积光柱与自适应 60fps 品质调控。
- **64 字原创「溺瞳流体」字库（零系统字体）**：
  - 全画布区不使用任何系统字体、`@font-face` 或矢量路径绘字；所有汉字均由 `19×17` 浮点密度矩阵手工雕刻，经由 GPU 平滑与域扭曲以液态焦散、闭眼残影与水下烟丝形态涌现。
- **肉身感官与临床压抑交互**：
  - **起雾与擦拭**：玻璃呼吸冷凝起雾，滑动指尖擦拭融雾并留下短暂掌心余温与霜疤。
  - **溺水与憋气**：随淹没水位上升，长按 `Space`（或双指按住上滑）憋气对抗下沉，释放产生上浮气泡群。
  - **撕裂眼睑与时间裂隙**：拖拽撕开闭合眼睑触发虚假醒来；深层梦境中出现由 240 槽过去快照环缓冲驱动的自主幽灵分身，隔液态中缝与此刻指尖相触。
  - **物理触觉剧场**：打捞三件材质各异的水下遗物（不同阻力与声学反馈）、拨动 5 根 18 节点水下宿命琴弦、叩击黑海听取随次数衰竭的隔海回声。
  - **现实渗透与暗房标本**：拖拽窗口产生黑海水箱倾斜晃动，同步真实地球儒略日月相与昼夜节律；触发 `Shift + S` 或长按暗环完成 1.4s 湿版暗房快门曝光，导出 `1600px` 宽边银盐摄影标本（含零字体 `19×17` 浮雕拓片铭文）。
- **纯原生 Web Audio 声景**：无 `AudioWorklet`（避免 `file://` CORS 限制），实时合成羊水胎心、谢泼德下坠音、人声共振峰合唱、6.5s 玻璃琴混响、Karplus-Strong 水下拨弦与 16s 崩解磁带循环。

---

## 目录结构

```text
.
├── index.html                 # 极简宿主外壳：双层全屏 HiDPI Canvas + 默认折叠的暗房导览抽屉
├── Agent.md / AGENTS.md       # 项目艺术铁律与技术架构约束文档
├── src/
│   ├── dream-core.js          # [1] 全局状态总线 window.SOMNUS、统一光学色板、反弹性物理数学、事件总线
│   ├── temporal-schism.js     # [2] 时间裂隙、240 槽历史环缓冲、自主幽灵分身（Doppelganger）引擎
│   ├── somatic-drowning.js    # [3] 呼吸冷凝起雾、真实淹没水位线、肺部残氧与憋气对抗
│   ├── reality-bleed.js       # [4] 零权限窗口水箱晃动、真实地球月相/昼夜同步、手迹化石
│   ├── psyche-erosion.js      # [5] 意志脱耦双层光标滞后、不可逆情感耗竭、掌心虚假余温与霜疤
│   ├── tactile-abyss.js       # [6] 三遗物材质力学、5 根 18 节点水下琴弦、隔海回叩与回声衰竭
│   ├── diegetic-guidance.js   # [7] 7 维探索追踪、潜意识唤词调度与通感光标力学遥测
│   ├── glyph-sculptor.js      # [8] 64 字 19×17 原创字库蓝图 + 二行残阙 + RGBA 双通道裂脑显字
│   ├── shaders-fluid.js       # [9] GPU Ping-Pong 流体平流、残影弥散、倾斜重力冷凝雾珠 GLSL
│   ├── shaders-world.js       # [10] 真 3D SDF 光线步进圣殿 + 大画幅胶片光学暗房后期 GLSL
│   ├── webgl-engine.js        # [11] WebGL 2 多 Pass 渲染管线、FBO 管理与自适应帧率调控
│   ├── overlay-canvas.js      # [12] 2,500 缕水下黑丝烟雾、逆流黑珍珠雨、手迹化石与慢门残影
│   ├── interactions.js        # [13] 七级零冲突手势仲裁与交互控制器
│   ├── audio-engine.js        # [14] 纯原生 Web Audio 物理与心理声景合成器
│   ├── dream-archive.js       # [15] 暗房湿版银盐摄影标本导出仪式（1600px 拓片合成）
│   └── meta-paranoia.js       # [16] 32×32 动态眨眼/充血 Favicon 与切屏标题窥视
└── tools/
    └── audit.js               # 零依赖自动化红线审计哨兵
```

---

## 本地运行与验收

### 本地运行

直接用现代浏览器打开 `index.html`，或启动任意静态文件服务器：

```bash
python3 -m http.server 8080
```

右上角提供默认折叠的「暗房导览」抽屉，可用于快速切换梦层（L1–L4）、触发月泪/虚假醒来/沉底状态或采集暗房标本。

### 自动化红线审计

项目内置零依赖红线审计脚本，用于校验 0 桩函数、64 字 `19×17` 字库完整性及全部艺术/技术约束：

```bash
node tools/audit.js --ultimate
```

---

## 部署

已托管至 Cloudflare Pages：

- **Production URL**：[https://drowned-sleep.pages.dev](https://drowned-sleep.pages.dev)
