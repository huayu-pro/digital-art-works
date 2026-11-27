# Agent.md — 《溺眠：第零重昏迷》（DROWNED SLEEP）总约束宪法

## 1. 项目本质与不可妥协的艺术铁律
本项目是一个**零外部依赖、零构建步骤（Zero-Build）、静态单页交互数字艺术装置**。它不是实用网站，不是暗黑风产品页，而是一场模拟「睡眠瘫痪（鬼压床）× 虚假醒来（False Awakening）× 高烧谵妄清醒梦」的极端压抑、极度梦幻、疯癫诡谲的超现实交互体验。

### 绝对红线（违反任意一条，任务即判失败，必须立刻重写）
1. **绝对零现有字体**：严禁使用任何系统字体、`@font-face`、Google Fonts、CSS `font-family`、画布区可见 HTML 文本节点（仅允许用户显式授权的右上角默认折叠式暗房导览抽屉 `<aside id="somnus-guide-root">`）。**严禁在任何离屏 Canvas（包括导出的暗房银盐标本画布）上偷偷调用 `ctx.fillText()` 或 `ctx.strokeText()` 来采样或绘制字形！**
2. **禁止僵硬矢量画字**：严禁使用 SVG `<path>` 或 `ctx.lineTo()` 直接把汉字线条“画”在屏幕上。所有汉字必须通过 `src/glyph-sculptor.js` 中手工雕刻的 `19×17`（19 行 × 17 列）浮点密度蓝图，经由 GPU 平滑与域扭曲（或银盐相纸浮雕拓片逐像素印制），以**液态焦散折射、闭眼视网膜残影（GPU 流体融化）、水下旋度烟丝、湿版暗房拓片**物理/光学现象涌现。
3. **禁止一切工业/石膏/UI/赛博同质化元素与系统弹窗**：
   - 严禁石膏、混凝土、砖墙质感；严禁纯黑 `#000000` / 纯白 `#FFFFFF`；严禁赛博霓虹紫/蓝绿发光；
   - 严禁圆角卡片、毛玻璃面板、按钮、导航栏、滚动条、弹窗提示、阿拉伯数字读数（0-9）；
   - 严禁请求任何破坏沉浸的浏览器系统权限或弹窗（`getUserMedia` / `requestPermission` / `alert` / `confirm` / `prompt`）；
   - 严禁任何 UI 弹性缓动（Spring / Bounce / Elastic）。一切运动必须具备**高粘滞水银惯性、窒息阻力与沉重重力衰减**。
4. **严禁偷懒与降级**：严禁使用 `// ...省略`、`// 前略`、`TODO:` 占位符；严禁将真 3D 光线步进降级为简单 2D 渐变圆；严禁将 GPU Ping-Pong 流体缓冲降级为普通 Canvas 透明清屏；严禁开启 `preserveDrawingBuffer: true` 损耗性能（须使用帧末同步捕获）；严禁加载任何外部图片、音频或第三方 JS 库（Three.js/p5.js 等一律禁用，必须全原生手写炫技）；严禁在 `file://` 环境下调用会触发 CORS 报错的 `AudioWorklet`。

## 2. 规范目录架构（零构建、支持 `file://` 直接双击运行）
严禁使用 ES Module `import/export`（避免本地 `file://` 双击触发 CORS 报错）。所有运行时模块采用严格 IIFE 封装，统一挂载与通讯于全局命名空间 `window.SOMNUS`，并由 `index.html` 按严格依赖顺序以经典 `<script defer>` 加载：

```text
/
├── Agent.md                  # 本总约束宪法
├── AGENTS.md                 # 与 Agent.md 字节完全一致的多 Agent 兼容宪法镜像
├── index.html                # 极简宿主外壳：2 层全屏 HiDPI Canvas（#gl-dream + #overlay-canvas）+ 按序加载 16 个 src/*.js
├── src/
│   ├── dream-core.js         # [1] 全局状态总线 window.SOMNUS、统一光学色板、反弹性物理数学、GPU 探针、事件总线、localStorage 宿命记忆
│   ├── temporal-schism.js    # [2] Stage 6 时间裂隙、240 槽固定步长过去快照环缓冲、自主幽灵分身（Doppelganger）AI 与隔缝指尖相触引擎
│   ├── somatic-drowning.js   # [3] 肉身感官沉浸层：呼吸冷凝起雾镜像、真实溺水水位线、肺部残氧、Space 憋气对抗与上浮气泡群
│   ├── reality-bleed.js      # [4] Stage 12 现实渗透引擎：零权限桌面窗口水箱加速度计、真实地球儒略日月相与昼夜失温同步、溺亡手迹化石
│   ├── psyche-erosion.js     # [5] Stage 14 临床压抑心理学引擎：意志脱耦双层光标滞后、不可逆情感耗竭、掌心虚假余温与失温霜疤
│   ├── tactile-abyss.js      # [6] 阶段 9/14 物理触觉交互剧场：三遗物材质分化力学、5 根 18 节点水下宿命琴弦、隔海回叩与回声衰竭
│   ├── diegetic-guidance.js  # [7] 阶段 10/11 现象学零 UI 隐性引导：7 维探索追踪、一次性潜意识本能唤词调度、动态形态化通感光标力学遥测
│   ├── glyph-sculptor.js     # [8] 64 字原创「溺瞳流体」19×17 雕塑蓝图（100% 诗库闭合）+ 二行残阙异步对仗/逐字水蚀/16% 羊皮纸叠擦残骨 + RGBA 双通道裂脑显字
│   ├── shaders-fluid.js      # [9] GPU Ping-Pong 流体平流 / 视网膜残影弥散 / 旋涡搅动 / 遗物打捞上升涡迹 / 银泪慢门雾迹 / 半分辨率倾斜重力冷凝雾珠与掌心融雾霜疤 GLSL 着色器源码
│   ├── shaders-world.js      # [10] 真 3D SDF 光线步进圣殿 HDR+Depth (`worldFrag`) / 大画幅胶片光学暗房后期 (`darkroomFrag`: 9-Tap 泊松椭圆散景、浦肯野冷暗移、Double-X 银盐乳剂、掌心余温与冷霜)
│   ├── webgl-engine.js       # [11] WebGL 2 多 Pass 渲染管线（Ping-Pong FBO 管理、HDR 离屏缓冲、暗房光学 Uniform 同步、60fps 主循环与帧末零黑屏同步捕获）
│   ├── overlay-canvas.js     # [12] 2,500 缕水下黑丝烟雾、逆流黑珍珠雨、手迹化石、触觉剧场叠画、Woodman 1/4s 慢门幽灵残影、无数字月相与暗房光圈印记、意志脱耦双层光标
│   ├── interactions.js       # [13] 七级零冲突手势仲裁与疯癫交互控制器（重置暗环/暗房光圈长按与 Shift+S/抓拉遗物/擦冷凝雾/撕眼睑与虚假醒来/划拨琴弦/月泪与隔海回叩/憋气与失语等）
│   ├── audio-engine.js       # [14] 纯原生零 AudioWorklet Web Audio API（羊水胎心、谢泼德下坠、人声共振峰合唱、6.5s 玻璃琴混响、Karplus-Strong 水下拨弦、16s 巴辛斯基崩解循环、水箱晃水、湿版快门与材质分化临床声效）
│   ├── dream-archive.js      # [15] Stage 12 零现有字体「暗房湿版银盐摄影标本」导出仪式（1.4s 湿版快门曝光 + 1600px 宽边银盐相纸与 19×17 浮雕拓片铭文合成）
│   └── meta-paranoia.js      # [16] 打破第四面墙：32×32 动态眨眼/充血 Favicon 绘制 + 切屏窥视标题篡改 + 切回抓包事件
└── tools/
    └── audit.js              # 开发期自动化红线审计哨兵（零第三方依赖，不被 index.html 加载）
```

## 3. 统一光学色板（`SOMNUS.PALETTE`）
WebGL 2 着色器与 Canvas 2D 必须严格共享以下 9 个高烧梦魇色温（另允许渗水孤灯垂死暖灰余烬使用骨纸/锈褐过渡色 `#9A7B64`，掌心虚假余温脆弱暖琥珀玫瑰晕使用过渡色 `#9C7863` 且最大不透明度 `<= 0.26`，暗房湿版银盐相纸外框使用深炭底色 `#090B0F`，以及浦肯野冷暗移下眼睑内侧细密充血保留深血红 `#8A0C15` / `#6B0A12`），禁止私自引入色板外高饱和赛博色或纯黑/纯白：

| 语义键名 | Hex | 归一化 RGB (`0..1`) | 光学用途 |
| :--- | :--- | :--- | :--- |
| `abyss` | `#05070B` | `[0.0196, 0.0275, 0.0431]` | 第零重深渊基底 |
| `indigoMist` | `#121622` | `[0.0706, 0.0863, 0.1333]` | 午夜绀蓝暗雾 |
| `slateVeil` | `#3B3E4D` | `[0.2314, 0.2431, 0.3020]` | 铅灰冷翳 |
| `boneParchment` | `#C9C2B4` | `[0.7882, 0.7608, 0.7059]` | 褪色骨纸 / 月光灰白 |
| `rustOchre` | `#7B5D4B` | `[0.4824, 0.3647, 0.2941]` | 干涸锈褐 / 高烧陈旧感 |
| `clotCrimson` | `#7A0B14` | `[0.4784, 0.0431, 0.0784]` | 凝血深红（静脉瘀血 / 眼睑血底） |
| `arterialVein` | `#B8121E` | `[0.7216, 0.0706, 0.1176]` | 鲜动脉血红（充血丝脉 / 裂隙血晕） |
| `drownedTeal` | `#20323B` | `[0.1255, 0.1961, 0.2314]` | 羊水深青 / 水下暗部 |
| `mercuryFog` | `#8FA3AE` | `[0.5608, 0.6392, 0.6824]` | 水银冷雾 / 焦散高光 |

## 4. 冻结接口契约（`window.SOMNUS`）
- **物理数学库 `SOMNUS.MATH`**：仅提供 `damp(current, target, lambda, dt)`、`dampAngle`、`smoothstep`、`smootherstep`、`gravityCollapse`、`viscousSettle`、`expDecay`、`clamp`、`clamp01`、`lerp`、`mix`、`remap`、`fract`。严禁新增任何 Spring / Bounce / Elastic 函数。
- **状态总线 `SOMNUS.state`**：包含视口与 `maxDpr <= 1.75`、GPU 能力快照 `gpu`（`RGBA16F -> RGBA32F -> RGBA8` 降级策略）、生理周期（呼吸/胎心/眼睑）、梦层与宿命记忆、`falseAwakening`、`pointer`、相机/Dolly-Zoom/`cameraYaw`（`±0.14 rad` 颈部视差）/`cameraPitch`（`±0.09 rad` 颈部视差）/`bodySway`（`{ x, y, roll }` 呼吸浮沉）/`inversion`、`moonTearY`（`0.0 ~ 1.0` 白月液态银泪垂落进度）与 `moonTear`（`{ active, phase, elapsed, y, stretch, alpha, splash, timer, count }`）、`flashback`、`vortex`、12 槽预分配 `ripples`、`glyph`（含 `dualMix` / `leftText` / `rightText`）、`audio`、`paranoia`，以及 Stage 6 / Stage 8 / Stage 9 / Stage 10 / Stage 11 / Stage 12 契约：
  - `schismIntensity`（`0.0 ~ 1.0`：Layer 1~2 为 `0.0`，Layer 3 浮现 `0.22` 前兆，Layer 4+ 在 8 秒内缓慢且不可逆地爬升至 `1.0`）
  - `seamX`（`0.45 ~ 0.55`：随深海呼吸极慢漂移的液态中缝归一化 X 坐标）
  - `pastSnapshot`（`{ time, breathValue, eyelidOpen, heartbeatPulse, dollyZoom, cameraRoll, cameraYaw, cameraPitch, moonTearY, cursorX, cursorY, gazeX, gazeY, heartbeatGlow, delaySeconds, ... }`：真实时间环缓冲插值历史态）
  - `doppelganger`（`{ active, autonomy, x, y, vx, vy, targetX, targetY, touchCharge, touching, touchBurst, behaviorMode, ... }`：右半屏自主幽灵分身独立人格状态）
  - 阶段 8 肉身感官沉浸层契约：`condensationAvg`（`0.0 ~ 1.0` 当前玻璃平均起雾厚度）、`wipeActivity`（`0.0 ~ 1.0` 擦雾摩擦强度）、`submersionLevel`（`0.0 ~ 1.0` 真实淹没水位高度）、`oxygenLevel`（`0.0 ~ 1.0` 肺部残氧量）、`holdingBreath`（`bool` 是否按住 `Space` 憋气对抗下沉）、`breathBursts`（水下换气/呛水产生的上浮气泡群数组）
  - 阶段 9 物理触觉交互剧场契约：`hoverTarget`（`'relic' | 'string' | 'reset' | 'audioWire' | 'archive' | null`）、`tactile`（`{ relicDragActive, relicType, relicTension, relicPullX, relicPullY, relicPullVx, relicPullVy, relicFluidInject, activeRelicCount, stringExcitation, avgWaterlog, knockCount, pendingEchoes }`）与语义事件 `RELIC_GRAB`、`RELIC_SLIP`、`STRING_PLUCK`、`ABYSS_KNOCK`、`ABYSS_ECHO`、`GLYPH_WHISPER`
  - 阶段 10/11 现象学零 UI 引导契约：`activeGestureMode`、`discoveredInteractions`（`{ wipeFog, pryEyelid, holdBreath, pullRelic, pluckString, echoKnock, deepDream }`）、`guidance`（`{ activeCueKey, activeCueChar, cueX, cueY, cueAlpha, discoveredCount, cursor, constellation }`）与语义事件 `DISCOVERY_UNLOCK`
  - 阶段 11 剧场整体调律与「寂静沉底」：`opening`（15s 四幕肉身唤醒状态）、`quietFloorProgress`（`0.0 ~ 1.0`）、`quietFloor`（`{ active, progress, surrenderSeconds, elapsed, shatterFlash, shatterTimer, graceTimer, verseStage, count }`）、`pacing`（`{ cueWeight, relicHighlight, ambientDust, maxFog, climaxLock }`）与语义事件 `OPENING_BEAT`、`QUIET_FLOOR`
  - 阶段 12 现实渗透、崩解回声与暗房标本：`tankTilt`（`-1.0 ~ 1.0` 窗口拖拽驱动的黑海水箱倾斜角）、`tankSloshVel`（高粘滞过阻尼晃动角速度，绝无弹性弹跳）、`realMoonPhase`（`0.0 ~ 1.0` 真实地球今晚月相周期）、`circadianNight`（`0.0 ~ 1.0` 本地深夜程度）、`gestureFossils`（最多 12 条本局与 `localStorage` 沉底手迹轨迹化石）、`archiveUnlocked`（`bool` 暗房标本静默解锁状态）、`shutterFlash`（`0.0 ~ 1.0` 湿版暗房快门曝光进度）、`captureRequested`（`bool` WebGL 帧末同步捕获标志位）与语义事件 `FOSSIL_HOVER`、`DISINTEGRATION_ECHO`、`ARCHIVE_SHUTTER`、`ARCHIVE_CAPTURED`
  - 阶段 13 摄影与暗房光学契约：`focusDepth`（`0.0 ~ 1.0` 当前真实摄影焦平面，含呼吸微起伏）、`targetFocusDepth`（`0.0 ~ 1.0` 交互意图驱动平滑拉焦目标）、`irisExposure`（`0.45 ~ 1.65` 带 `2.4s` 暗适应滞后的视网膜瞳孔实时曝光）、`purkinjeFactor`（`0.0 ~ 1.0` 浦肯野视杆细胞冷暗移强度）
  - 阶段 14 临床压抑心理学契约：`griefEntropy`（`0.0 ~ 1.0` 不可逆情感耗竭度）、`somaticCursor`（`{ x, y, vx, vy }` 受精神运动性迟滞拖累的沉重肉身手坐标）、`volitionalTension`（`0.0 ~ 1.0` 意念与肉身撕裂张力）、`bodyWarmth`（`1.0 -> 0.0` 掌心残存有限体温池）、`palmWarmthIntensity`（`0.0 ~ 1.0` 掌心虚假余温传导强度）、`knockCount`（本局黑海叩击次数）、`echoExhaustion`（`0.0 ~ 1.0` 深渊回声衰竭度）与临床语义事件 `warmthFaded`、`lanternDrowned`、`pendulumStalled`、`letterTorn`、`echoExhausted`、`pendulumToll`、`palmWarmthStart`
  - 阶段 15 空间诗学与声学真空契约：64 字 `19×17` 原创字库、9 组 `2.3s` 非对称停顿二行残阙、`+2.4s` 诗眼末字水蚀滞留、`16% / 6.0s` 羊皮纸叠擦残骨、声学 `2.4s / -42dB / 36Hz` 窒息真空静默调度（`28s` 冷却）与语义事件 `POETIC_EYE_SOLO`、`APNEA_VACUUM`
  - 阶段 16 终极优化与美术馆封箱契约：全局四级视觉权重仲裁器 `visualWeights`（`{ tier1Climax, tier2Optical, tier3Somatic, tier4Detail, fogCap, ambientDust, cueWeight, fossilWeight, relicWeight }`，保障 ≥65% 阴雨负空间与 Tier 1 高潮自动退让）、`webgl-engine.js` 零感知 `AdaptiveQualityGovernor`（EMA 监控帧耗：`<48fps` 持续 `1.8s` 柔降 `sceneFBO` 至 `0.82x`/`0.68x` 且体积光 `12 -> 8` 步，`>=58fps` 持续 `3.5s` 自动恢复）、全设备液压阻尼 `wheel` 归一化与双指按住上滑憋气/捏合变焦、哲学级 `Escape` 键「无处可逃的叹息」（`EVENTS.ESCAPE_SIGH` + 血丝眼睑微颤 + 深水叹息 + 轮替 `醒 已 无 岸` / `深 眠 无 尽`）、32×32 Favicon 浦肯野冷暗移与寂静安息同步、馆藏级 1600px 湿版标本（含双轨心电/临床失温曲线与实时二行残阙拓印）
- **无 UI 导演调试暗门**：仅在 `window.SOMNUS` 上暴露控制台函数 `window.SOMNUS.debugSetLayer(n, instant)`、`window.SOMNUS.debugSetSubmersion(v)`、`window.SOMNUS.debugTriggerQuietFloor(instant)`、`window.SOMNUS.debugCapturePlate()`，严禁在页面渲染任何可见按钮或提示文字。
- **原创字库尺寸契约**：`src/glyph-sculptor.js` 解除桩状态后，每个汉字的雕塑密度矩阵必须严格为 **19 行 × 17 列**，且仅允许出现 `.` `:` `+` `#` 四种合法密度符。Stage 6 启用 RGBA 双通道并行打包（`R`/`B` 承载左屏此刻诗行平滑/骨芯，`G`/`A` 承载右屏过去或分身回应诗行平滑/骨芯，零额外纹理）。

## 5. 强制自动化验收门禁（Stage 1 ~ Stage 16）
1. **每次交付前，必须执行 `node tools/audit.js` 且退出码为 `0` 方可视为通过。**
2. **终极交付前，必须执行 `node tools/audit.js --final` 与 `node tools/audit.js --ultimate` 且退出码均为 `0`（要求 0 个残留桩、0 个 `AudioWorklet` / 外链 / 现有字体 / 系统权限弹窗违规，且全部 Stage 1 ~ 16 技术护卫在位）。**
3. **字库解除桩状态后，任何不满足 19 行 × 17 列或混入非法字符的字形定义将被 `tools/audit.js` 立即拦截。**
