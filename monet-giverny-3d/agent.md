# AGENT EXECUTION PLAYBOOK: MONET GIVERNY PIXEL-ACCURATE 3D OIL PAINTING WORLD

你是一名资深图形学工程师与技术美术（TA）。你的任务是在本目录构建一个 **WebGL2 + Three.js 实时渲染的莫奈吉维尼完整花园 3D 世界**。

本地 `./references/raw/` 中存放了用户提供的莫奈高清原作。你**严禁凭空编造色彩和笔触**，必须通过自动化脚本从原画中提取真实颜料色域、笔触样本与亚麻画布肌理，并通过自动化浏览器截图对比原画完成闭环调优。

---

## 全局执行铁律（违背任意一条即视为任务失败）

1. **禁止跳过 Gate**：必须严格按 `Phase 0` 至 `Phase 5` 顺序推进；每个 Phase 结束必须执行对应的 Gate 命令行校验，全部通过后才能进入下一阶段。
2. **禁止占位符与偷懒降级**：严禁写 `// TODO`、`MeshStandardMaterial` 默认塑料光照、纯黑阴影（`#000000`）、单 Pass 高斯模糊假装油画，或用纯色块敷衍建筑与植物。
3. **强制原画驱动**：所有时期色卡、3D 调色 LUT、笔触贴图图集、亚麻画布纹理必须由脚本从 `./references/raw/` 实际提取生成并落盘，严禁硬编码拍脑袋的 RGB。
4. **WebGL 零容错**：任何 Shader 编译警告/报错、Three.js 报错或 `console.error` 必须立即修复，不得忽略。

---

## Phase 0：环境初始化与工具链自检

按顺序执行以下命令初始化工程（如系统缺少 Python 环境，则改用 Node.js 与 `sharp` 实现等价的图像处理逻辑）：

```bash
# 1. 初始化 Vite + TypeScript + Three.js 工程
npm init -y
npm pkg set type="module"
npm install three
npm install -D vite typescript @types/three playwright

# 2. 安装 Chromium 用于自动化视觉截图与 WebGL 验收
npx playwright install chromium

# 3. 建立原画逆向分析 Python 环境
python3 -m venv .venv
source .venv/bin/activate
pip install pillow numpy scikit-learn opencv-python-headless scipy

# 4. 创建标准目录结构
mkdir -p references/raw references/classified \
  scripts artifacts/renders artifacts/comparisons \
  public/assets/extracted/{luts,brushes,canvas} \
  src/{config,textures,shaders,world,systems,post}
```

### Gate 0 验收
运行以下命令，确认 `./references/raw/` 中至少存在 1 张原画文件，且 Node 与 Python 依赖检查退出码均为 `0`：

```bash
ls -la references/raw/
node -v
.venv/bin/python -c "import cv2, sklearn, PIL, scipy; print('ENV_OK')"
```

---

## Phase 1：原画逆向工程流水线（提取莫奈绘画 DNA）

### 操作 1.1：原画视觉审阅与分类建档
1. 遍历读取 `./references/raw/` 下的每一张图片，逐张查看画面内容。
2. 生成 `./references/manifest.json`，为每张原画标注以下字段：
   - `filename`：原文件名。
   - `zone`：归属区域（`water_bridge` 日本桥水园 / `water_lilies` 睡莲特写 / `clos_normand` 诺曼底花圃与花径 / `house` 莫奈故居 / `willows` 垂柳 / `other`）。
   - `era`：归属光影时期（`morning_1899` / `summer_1900` / `sunset_orangerie` / `late_1918`）。
   - `focal_elements`：画面核心视觉元素与构图机位特征（如桥拱画面占比、水面占比、主花色分布）。
   - `is_benchmark`：从核心视角中各选出 1 张最典型的原画标记为 `true`，作为 Phase 4 的像素级比对基准图。

### 操作 1.2：编写并运行原画 DNA 提取脚本 `scripts/extract_monet_dna.py`
编写 Python 脚本读取 `manifest.json` 与全部原画，输出以下 4 类生产资产至 `public/assets/extracted/`：

1. **时期真实颜料色卡与 CIE-LAB 统计（`palettes.json`）**：
   - 将每个时期的原画转换到 **CIE-LAB 色彩空间**，使用 `MiniBatchKMeans`（$k = 12$）聚类提取主色调，并按明度 $L^*$ 分组输出：
     - `shadow_colors`（最低 $20\%$ 明度簇，验证其色相偏蓝紫/青绿，剔除任何纯黑噪点）
     - `midtone_colors`（$20\%$ 至 $75\%$ 明度簇）
     - `highlight_colors`（最高 $25\%$ 明度簇）
     - `lab_mean` 与 `lab_std`（3 维向量，用于后期色彩对齐检验）
   - 同步按 `zone` 提取水体、植被、桥木、花朵、故居墙面的真实平均色与色偏方差。
2. **莫奈真实颜料色域 3D LUT（`luts/{era}.png`，尺寸 $1024 \times 32$ 展开的 $32^3$ RGB LUT）**：
   - 构建 $32 \times 32 \times 32$ 恒等色立方体，将每个 RGB 采样点转换至 CIE-LAB，使用**软色域映射（Soft Gamut Projection + Reinhard LAB Pull）**向该时期所有原画的真实颜料 LAB 分布收敛（混合系数 $0.65$，保留动态范围同时锁死莫奈真实颜料色域，彻底消除数码荧光色）。
3. **真实原画笔触图集（`brushes/monet_brush_atlas.png` 与 `brushes/monet_brush_bump.png`，尺寸 $1024 \times 1024$，$4 \times 4$ 网格共 16 种笔触）**：
   - 使用结构张量（Sobel 梯度一致性）在原画的高频纹理区自动定位清晰的单向笔触区域（水面横向短刷、柳叶纵向拖笔、花朵厚涂点彩、天空干刷）。
   - 提取亮度与高频细节合成 Alpha 遮罩（保留真实猪鬃分叉边缘）与灰度高度/厚度图（用于片元着色器计算厚涂颜料斜射高光 Impasto Specular），并与程序化软边蒙版融合确保四周完全透明无方框硬边。
4. **原画真实亚麻画布肌理（`canvas/linen_weave.png` 与 `canvas/linen_normal.png`，$512 \times 512$ 无缝平铺）**：
   - 对原画平坦色块区做二维 FFT 带通滤波提取亚麻布经纬高频编织纹，通过镜像/泊松融合生成无缝平铺纹理与切线空间法线图。

执行提取命令：

```bash
.venv/bin/python scripts/extract_monet_dna.py
```

### Gate 1 验收
运行以下命令确认所有提取资产均已生成且非空，同时在控制台打印各时期 `shadow_colors` 的 Hex 值，确认不存在纯黑或纯灰：

```bash
ls -lh public/assets/extracted/palettes.json \
  public/assets/extracted/luts/*.png \
  public/assets/extracted/brushes/monet_brush_atlas.png \
  public/assets/extracted/brushes/monet_brush_bump.png \
  public/assets/extracted/canvas/linen_weave.png \
  public/assets/extracted/canvas/linen_normal.png
```

---

## Phase 2：纯油画 WebGL2 核心渲染管线

严禁直接套用 `EffectComposer` 黑盒导致深度缓冲丢失。请在 `src/post/PainterlyPipeline.ts` 中使用原生 `THREE.WebGLRenderTarget`（附 `THREE.DepthTexture`、`THREE.HalfFloatType`）搭建多 Pass 自定义渲染管线，并编写以下核心 Shader：

### 1. 立体笔触与法线传递着色器（`src/shaders/painterlySplat.glsl.ts`）
- 面向所有花海、树冠、柳条、紫藤、草地、灌木的 `InstancedMesh`（支持 $60{,}000$ 至 $120{,}000$ 实例）。
- **顶点着色器强制要求**：
  - 读取实例属性 `aClusterNormal`（从所属树冠/花丛簇几何中心指向该笔触的球面平滑法线），严禁使用面片自身平面法线。
  - 读取 `aBrushIndex`（$0$ 至 $15$）映射到 `monet_brush_atlas.png` 对应格子；读取 `aStrokeSeed` 驱动自然微风摇曳（风场由世界坐标与时间 Simplex 噪点驱动）。
  - 笔触朝向采用**半公告板（Cylindrical / Soft View-Aligned）**与生长流向混合，确保 $360^\circ$ 旋转视角时不出现纸片翻面穿帮。
- **片元着色器强制要求**：
  - 使用 `alphaTest` 与柔化边缘采样真实笔触图集。
  - **印象派色彩分割（Broken Color）**：基于 `aStrokeSeed` 在 HSV/LAB 空间注入 $\pm 6\%$ 色相抖动与 $\pm 8\%$ 明度抖动；根据 $\mathbf{N}_{\text{cluster}} \cdot \mathbf{L}_{\text{sun}}$ 在当前时期的 `shadow_colors`（冷青/钴紫）与 `highlight_colors`（暖黄/钛白）之间做非线性插值。
  - **厚涂反光（Impasto）**：采样 `monet_brush_bump.png` 计算局部梯度法线，叠加微弱的掠射角颜料脊线高光。

### 2. 建筑与硬表面油画着色器（`src/shaders/painterlySurface.glsl.ts`）
- 用于莫奈粉红故居、日本桥木梁、石阶与地形。
- **禁止平滑多边形表面**：在世界空间三平面映射（Triplanar Mapping）中叠加 `monet_brush_atlas` 的低频笔触色块扰动、阴影蓝紫化与边缘微弱手绘笔触抖动，让木桥与粉红墙面同样呈现油画宽刷与刮刀质感。

### 3. 莫奈《睡莲》实时平面反射水面着色器（`src/shaders/monetWater.glsl.ts`）
- **Pass 0（Planar Reflection Pass）**：维护独立的半分辨率 `WebGLRenderTarget` 与镜像相机（关于 $Y = 0$ 平面反射，带斜裁剪平面 `clipPlane` 防止水下物体穿帮），每帧实时渲染天空、日本桥、紫藤与垂柳倒影。
- **水面片元着色器**：
  - 将反射 UV 按莫奈画水笔法拆分为两层扰动：**纵向低频波纹拉丝**（拉长柳树与桥影）叠加**横向各向异性短笔触色块噪声**（模仿横向宽笔点刷水面波光）。
  - 根据水深与菲涅尔角混合池底暗青绿/泥沙透射色、实时倒影与天空流云亮斑。
  - 结合睡莲叶遮罩图（Water Mask RT 或 SDF），在每片睡莲叶边缘绘制 $8\text{ cm}$ 至 $15\text{ cm}$ 的柔和靛蓝绿贴水阴影环。

### 4. 多 Pass 后处理油画融合管线（`src/post/PainterlyPipeline.ts`）
严格按以下顺序执行 4 个全屏 Pass：
- **Pass 1（Scene HDR + Depth Pass）**：渲染完整 3D 世界至 `rtScene`（附 `DepthTexture`）。
- **Pass 2（Structure Tensor + Blur Pass）**：用 Sobel 算子计算 `rtScene` 局部结构张量 $(E, F, G)$，经可分离高斯平滑（$\sigma = 2.0$）输出主导边缘方向角 $\theta$ 与各向异性强度 $A$ 至 `rtTensor`。
- **Pass 3（Depth-Adaptive 8-Sector Anisotropic Kuwahara Pass）**：
  - 采样 `rtScene`、`rtTensor` 与线性化深度值 `linearDepth`。
  - 沿结构方向 $\theta$ 拉伸 8 个多项式加权扇区核，计算均值与方差并按平滑权重输出油画笔触融合结果。
  - **防浴帘效应与前景保真约束**：根据深度动态缩放滤波半径——近景（$0\text{ m}$ 至 $14\text{ m}$）缩放 $0.45\times$ 保留花瓣、百叶窗与桥栏精致笔触；中远景（$18\text{ m}$ 以上）缩放 $1.15\times$ 形成写意大笔触。
- **Pass 4（Monet Pigment 3D LUT + Canvas Impasto Finish）**：
  - 使用当前时期的 `luts/{era}.png`（时期切换时对新旧两张 3D LUT 做实时 `mix` 插值）进行真实莫奈颜料色域映射。
  - 叠加低强度 `linen_weave.png` 与 `linen_normal.png`（受主光方向微弱凹凸打光），最后输出柔和 Filmic Tone Mapping。

### Gate 2 验收
先搭建最小测试场景（1 簇立体笔触树 + 1 块实时反射水面 + 油画天空穹顶），执行以下命令确认零类型/打包错误、浏览器控制台零报错且 WebGL2 Shader 全部编译通过，并截图 `artifacts/renders/gate2_shader_test.png` 目视确认效果：

```bash
npx tsc --noEmit && npm run build
```

---

## Phase 3：吉维尼完整花园世界构建（精确米制坐标）

所有坐标常量与连续地形函数 `getTerrainHeight(x, z)` 统一定义在 `src/config/worldLayout.ts`（$1\text{ unit} = 1\text{ m}$，总范围 $X \in [-65, 65]$，$Z \in [-55, 65]$）。透视相机默认 $\text{FOV} = 40^\circ$（模拟画师中焦人眼透视，严禁使用 $75^\circ$ 广角畸变）。

### 区域构建清单（严禁漏建、严禁悬空与穿模）

1. **北区：水园与睡莲池（$Z \in [-46, 4]$，水面标高 $Y = 0.0$）**：
   - **有机弯月形池岸**：东西长约 $44\text{ m}$，南北宽约 $24\text{ m}$，中心位于 $(0, 0, -20)$，水深平滑渐变自 $0\text{ m}$ 至 $-1.4\text{ m}$。
   - **绿色日本桥**：中心 $(0, 0, -24)$，东西走向，跨度 $7.6\text{ m}$，桥宽 $1.85\text{ m}$，拱顶 $Y = 1.25\text{ m}$；包含弧形主梁、木踏板、双层曲线扶手、竖栅栏、4 组弧形木质紫藤花架，垂挂密集的淡紫、蓝紫与乳白色立体笔触紫藤花串。
   - **有机睡莲群落**：$900$ 至 $1{,}200$ 片带 V 形缺口的睡莲叶与 $140$ 至 $180$ 朵多层立体花瓣睡莲。**构图铁律**：必须聚集成 6 至 8 块横向延展的“莲岛”，池塘中央与日本桥下必须留出清晰的 S 形开阔水道展示天空与桥的倒影。
   - **5 棵巨型垂柳与水岸植被**：用 `CatmullRomCurve3` 生成倾斜树干与二级弧形垂枝，挂载海量纵向笔触柳帘（末梢垂至 $Y = 0.08\text{ m}$ 轻拂水面）；岸边布设蓝紫百子莲、黄花鸢尾、芦苇与翠竹。
2. **中区：林荫过渡小径（$Z \in [2, 14]$）**：
   - 微弯青石板小径，两侧密植绣球、高大玫瑰灌木与树篱，实现从诺曼底花圃到水园“先抑后扬”的视觉遮挡与自然步行过渡。
3. **南区：诺曼底花圃与莫奈故居（$Z \in [12, 56]$）**：
   - **莫奈故居**：中心 $(0, 0, 50)$，朝向 $-Z$；宽 $26\text{ m} \times$ 进深 $8.5\text{ m} \times$ 檐高 $6.8\text{ m}$（双坡屋脊高 $9.8\text{ m}$）；粉红灰泥油画外墙、石板双坡屋顶与老虎窗、两层对称翠绿木百叶窗（开合角度微错落）、双侧石阶入口、爬墙绿藤与窗台花箱。
   - **中央玫瑰花径（Grande Allée）**：$X \in [-2.4, 2.4]$，$Z \in [14, 44]$；暖灰砾石路面、向外蔓延溢出路沿的橙红色旱金莲，以及沿途每 $5.0\text{ m}$ 一座共 6 座深绿铁艺抛物线拱门（跨度 $4.8\text{ m}$，顶高 $3.8\text{ m}$），缠绕粉红、珊瑚红与奶油白攀援月季。
   - **对称立体花境**：$X \in [-26, -3]$ 与 $[3, 26]$，$Z \in [16, 44]$；按高度阶梯种植（前景 $0.4\text{ m}$ 旱金莲与三色堇 $\to$ 中景 $1.0\text{ m}$ 成片蓝紫鸢尾花海与虞美人 $\to$ 后景 $2.2\text{ m}$ 向日葵、蜀葵与果树）。
4. **360° 远景闭合林带与油画天空穹顶**：
   - 四周边缘用多层低饱和度远景树墙完全闭合地平线，配合印象派高度/距离双重指数大气透视雾（融合进当前时期地平线霞光），任何视角均严禁露出世界空边。

### 5 大原作精确机位定义（统一写入 `src/config/worldLayout.ts`）

| 机位编号 | 对应画作主题 | 相机位置 $(x, y, z)$ | 目标注视点 $(x, y, z)$ | 默认时期 |
| :--- | :--- | :--- | :--- | :--- |
| `cam1` | 《睡莲池与日本桥》（1899） | `(0.0, 1.9, -6.0)` | `(0.0, 1.6, -24.0)` | `morning_1899` |
| `cam2` | 《吉维尼艺术家花园》（1900） | `(-1.2, 1.6, 20.0)` | `(0.8, 2.5, 48.0)` | `summer_1900` |
| `cam3` | 《垂柳与睡莲》（橘园暮色） | `(11.0, 1.3, -15.0)` | `(-4.0, 0.4, -22.0)` | `sunset_orangerie` |
| `cam4` | 《玫瑰拱门漫步》 | `(0.0, 1.65, 30.0)` | `(0.0, 2.1, 48.0)` | `summer_1900` |
| `cam5` | 《吉维尼全景鸟瞰》 | `(38.0, 28.0, 36.0)` | `(0.0, 0.0, 4.0)` | `summer_1900` |

### Gate 3 验收
执行以下命令确保编译零错误，且场景总 Draw Calls 小于 $120$（通过静态几何合并与 `InstancedMesh` 实现）：

```bash
npx tsc --noEmit && npm run build
```

---

## Phase 4：自动化像素级视觉对齐与闭环自迭代（核心阶段）

### 操作 4.1：编写自动化截图与指标采集脚本 `scripts/visual_verify.mjs`（Playwright）
- 自动启动 Vite Dev Server，打开无头 Chromium（启用 WebGL 渲染，视口 $1280 \times 720$）。
- 监听 `pageerror` 与 `console.error`，一旦出现任何报错立即以非零状态码退出。
- 通过暴露在 `window.__MONET_APP__` 的测试接口，依次切换并等待 20 帧渲染稳定后截取以下 7 张高清画面至 `artifacts/renders/`：
  1. `cam1_bridge_morning.png`（`cam1` + `morning_1899`）
  2. `cam2_path_summer.png`（`cam2` + `summer_1900`）
  3. `cam3_willows_sunset.png`（`cam3` + `sunset_orangerie`）
  4. `cam1_bridge_late.png`（`cam1` + `late_1918`）
  5. `cam4_arches.png`（`cam4` + `summer_1900`）
  6. `cam5_aerial.png`（`cam5` + `summer_1900`）
  7. `debug_raw_vs_final.png`（左半屏关闭后处理 / 右半屏完整油画成片分屏对比）
- 输出性能与状态报告至 `artifacts/perf_metrics.json`（含 Draw Calls、Triangles、Instanced 总数、Shader 报错数）。

### 操作 4.2：编写原画量化比对与拼接脚本 `scripts/compare_to_monet.py`
- 将 `cam1_bridge_morning`、`cam2_path_summer`、`cam3_willows_sunset`、`cam1_bridge_late` 分别与 `manifest.json` 中对应的 `is_benchmark: true` 原画并排拼接（左：莫奈真迹，右：3D 实时渲染），输出至 `artifacts/comparisons/round_{N}_*.png`。
- 计算并打印 4 项量化美学指标：
  1. **纯黑死阴影比例**：CIE-LAB 中 $L^* < 8$ 的像素占比，必须满足 $< 1.5\%$。
  2. **色彩分布匹配度**：渲染图与对应原画在 CIE-LAB 空间的 3 通道直方图巴氏相关性（Bhattacharyya Correlation），目标 $\ge 0.72$，或平均色差 $\Delta E_{\text{mean}} < 18$。
  3. **数码过饱和检测**：HSV 饱和度 $S > 0.92$ 的刺眼像素占比，必须满足 $< 2.0\%$。
  4. **笔触纹理频谱能量**：高频拉普拉斯方差检查，防止 Kuwahara 半径过大导致画面糊成一团，或过小保留 3D 多边形硬边。

### 操作 4.3：强制 3 轮自主视觉审查与精修闭环
依次执行第 1 轮对比：

```bash
node scripts/visual_verify.mjs && .venv/bin/python scripts/compare_to_monet.py --round 1
```

**强制审查动作**：你必须逐张打开并亲自查看 `artifacts/comparisons/round_1_*.png`，以美术指导的严苛标准列出视觉缺陷清单（例如桥拱弧度偏差、睡莲遮挡水面倒影、紫藤颜色发荧光、远景雾气偏灰、近景 Kuwahara 糊掉窗框、草地出现塑料片感等），随后直接修改对应的 Shader 参数、笔触密度、坐标构图或 LUT 混合权重，再运行第 2 轮与第 3 轮：

```bash
node scripts/visual_verify.mjs && .venv/bin/python scripts/compare_to_monet.py --round 2
node scripts/visual_verify.mjs && .venv/bin/python scripts/compare_to_monet.py --round 3
```

### Gate 4 验收
- 至少完成 **3 轮**对比迭代；
- 零控制台/WebGL 报错，Draw Calls $< 120$；
- 4 项量化指标全部达标；
- 所有核心机位并排对比图在构图比例、冷暖阴影、水面笔触与油画厚涂感上均高度逼近对应原画。

---

## Phase 5：沉浸式交互、画廊 UI 与交付

### 1. 双模式游览（`src/systems/cameraRig.ts`）
- **大师原画机位巡礼**：支持一键平滑运镜（$2.2\text{ s}$ 缓动）切换 5 大精确机位，配合典雅衬线体画作标题与年份浮现，到达后支持鼠标微调视角。
- **画中自由漫游**：WASD / 方向键平滑步行与鼠标拖拽环顾；严格贴合 `getTerrainHeight(x, z)`，含池塘与故居防穿模碰撞，并**允许从桥头沿弧面走上日本桥拱顶俯瞰睡莲池**。

### 2. 极简画廊 UI 与 TA 调试面板（`src/systems/uiOverlay.ts`）
- 默认界面保持极简克制：仅左下角低调毛玻璃浮条（4 大莫奈时期 $2.5\text{ s}$ 平滑切换、5 大原作机位、漫游/巡礼模式切换）。
- 按 **`H` 键**呼出技术美术调试面板：支持切换渲染通道视图（`Raw 3D` / `Brush Splats` / `Structure Tensor` / `Kuwahara` / `Final Monet`），实时调节 Kuwahara 半径、3D LUT 强度、亚麻画布肌理强度、微风速度，以及笔触密度画质档位（低/中/高）。

### 3. 最终回归验收命令

```bash
npx tsc --noEmit
npm run build
node scripts/visual_verify.mjs
```

确认全部命令退出码为 `0` 后，向用户输出最终交付报告，包含：
1. 项目启动命令（`npm run dev`）；
2. `manifest.json` 的原画分类摘要；
3. 3 轮视觉对比调优的量化指标变化表与最终对比图路径（`artifacts/comparisons/`）。