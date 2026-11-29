# 千里江山图 · 活态数字手卷（QIANLI JIANGSHAN HANDSCROLL）

> 北宋王希孟《千里江山图》真迹六重物理纵深、二阶流体云岚、岸界反射活水与非遗真声稀韵数字手卷特展。

**Live Preview / 在线预览：** [https://huayu-pro.github.io/digital-art-works/qianli-jiangshan-handscroll/](https://huayu-pro.github.io/digital-art-works/qianli-jiangshan-handscroll/)

---

## 核心理念与视觉系统

**《千里江山图 · 活态数字手卷》** 是一座基于纯 WebGL2 + Three.js 的数字长卷装置，将北宋王希孟青绿山水真迹重构为一个可横向漫游的活态物理世界：

- **六重物理纵深剧场（`SixPlaneTheater`）**：按由远及近的严格顺序分层渲染山脊、云岚、江水与近景植被，构筑原画的空间纵深。
- **二阶流体云岚与波动江水**：`FluidEngineBFECC`（BFECC 无反馈环对流）驱动山间云雾飘移，`WaterWaveFBO` 以二维 Neumann 波动方程模拟岸界反射活水。
- **结构张量与 LIC 墨骨提取**：`StructureTensorPass` 与 `AutoSemanticAnalyzer` 从原画中自动分析笔触走向与语义分区，驱动程序化细节渲染。
- **程序化北宋山水笔法体系**：`TileWorker`（基于 Comlink 的离屏 Worker）实时生成披麻皴、石青石绿厚彩、界画重檐亭阁、十字亭长桥与松针丹枫等原画笔法元素，并以 `VirtualTileManager` 做瓦片级虚拟化加载。
- **100% 古法书法字体栈**：全局锁定 `Ma Shan Zheng` / `Zhi Mang Xing` / `Liu Jian Mao Cao` / `Long Cang` 书法字体，零现代无衬线字体、零可见英文/数字杂字 UI（见 `scripts/audit-calligraphy-purity.mjs` 静态门禁）。
- **真声稀韵声景**：`SongSoundscapeEngine` 联动独立线程 `AudioWorklet`（`song-acoustic-processor.js`）实时合成随观览行为变化的留白声景，零节奏型循环音乐。
- **千人千印 · 行为画像**：`KineticEntropyTracker` 与 `ColophonSealSystem` 依据观览节奏与停留行为生成独一无二的卷尾钤印画像。
- **留此一尺 · 藏书票导出**：`KeepsakeExporter` 支持将当前观览画面导出为高精度数字藏书票标本。

---

## 目录结构

```text
qianli-jiangshan-handscroll/
├── index.html
├── package.json
├── vite.config.ts
├── scripts/
│   └── audit-calligraphy-purity.mjs   # 古法书法与零杂字静态门禁审计
├── public/
│   └── worklets/
│       └── song-acoustic-processor.js # AudioWorklet 声学处理器
└── src/
    ├── main.ts                 # 引擎入口与渲染/音频调度
    ├── audio/                  # SongSoundscapeEngine 声景合成
    ├── config/                 # 策展数据与色彩空间配置
    ├── core/                   # 渲染图、虚拟瓦片管理、性能调控、6DOF 相机等核心模块
    ├── scene/                  # 六重纵深剧场、程序化山水世界、引首书法层等场景模块
    ├── simulation/             # BFECC 流体、波场、结构张量等物理模拟
    ├── shaders/                # GLSL：流体、水面、主合成、3D 世界着色器
    └── types/                  # GLSL 类型声明
```

---

## 本地开发与审计

```bash
npm install
npm run dev          # 本地开发服务器
npm run build        # 生产构建
npm run lint         # TypeScript 类型校验 (tsc --noEmit)
npm run test         # 核心算法单元测试
npm run audit:fonts  # 古法书法与零杂字静态门禁审计
```

## 技术栈

TypeScript · Three.js · WebGL2 · Vite · Tailwind CSS v4 · Comlink（Worker 通信）
