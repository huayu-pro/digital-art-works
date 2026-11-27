# Monet · Le Jardin de Giverny (3D Oil Painting World)

> 基于 WebGL2 与 Three.js 构建的莫奈吉维尼花园 3D 印象派油画世界，从真实莫奈画作中提取色彩光谱与光影年代，以程序化笔触飞溅（Painterly Splat）与油画后处理管线重构可漫游的立体花园。

**Live Preview / 在线预览：** [https://huayu-pro.github.io/digital-art-works/monet-giverny-3d/](https://huayu-pro.github.io/digital-art-works/monet-giverny-3d/)

---

## 核心特性

- **四重画作年代光照（Era Lighting）**：
  - `morning_1899` — **晨雾水园（1899）**：清晨薄雾、柔和低角度日光与冷暖交织的睡莲池倒影。
  - `summer_1900` — **盛夏正午（1900）**：高饱和日光、浓密睡莲池与吉维尼花园繁茂植被。
  - `sunset_orangerie` — **橘园日落**：晚霞余晖与橙紫渐变天空、金色水面散射。
  - `late_1918` — **晚期笔触（1918）**：莫奈晚期更具表现力与张力的色温与笔触氛围。
- **自定义印象派着色器管线**：
  - 自定义天空穹顶（`monetSky.glsl.ts`）、动态水面倒影与涟漪（`monetWater.glsl.ts`）、油画表面（`painterlySurface.glsl.ts`）、粒子/笔触飞溅（`painterlySplat.glsl.ts`）及油画后期滤镜（`painterlyPost.glsl.ts` / `PainterlyPipeline.ts`）。
- **双模式漫游系统（`CameraRig`）**：
  - **巡游模式（Tour）**：预设机位之间 2.2s 平滑过渡，支持鼠标拖拽微调视角。
  - **步行模式（Walk）**：第一人称视角（眼高 1.65m）沿花园小径、日本桥（`japaneseBridge.ts`）与莫奈故居花径（`monetHouseAndAlley.ts`）自由漫步，带地形高度贴合与池塘/房屋碰撞边界。

---

## 目录结构

```text
monet-giverny-3d/
├── index.html
├── package.json
├── vite.config.ts
├── public/                        # 提取的莫奈画作调色板等静态资源
├── scripts/                       # 辅助脚本
└── src/
    ├── main.ts                    # 场景入口与主渲染循环
    ├── config/
    │   ├── eras.ts                # 1899/1900/橘园/1918 四年代光照与调色板配置
    │   └── worldLayout.ts         # 机位预设、地形高度、池塘与建筑边界
    ├── post/
    │   └── PainterlyPipeline.ts   # 印象派油画后处理渲染管线
    ├── shaders/                   # 天空、水面、表面、笔触飞溅与后处理 GLSL
    ├── systems/
    │   ├── cameraRig.ts           # 巡游 / 第一人称步行双模式相机控制
    │   ├── splatBuilder.ts        # 程序化油画笔触飞溅构建器
    │   └── uiOverlay.ts           # 年代切换与交互浮层
    ├── textures/
    │   └── extractedAssets.ts     # 画作色彩与纹理提取加载
    └── world/                     # 花园植被、日本桥、莫奈故居、地形与水体
```

---

## 技术栈

- **3D Engine**: Three.js (`^0.187.0`) + WebGL2
- **Language & Build**: TypeScript + Vite (`vite.config.ts`)

---

## 本地开发

```bash
# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 类型检查与生产构建（输出至 dist/）
npm run build

# 预览构建产物
npm run preview
```
