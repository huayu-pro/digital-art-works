# Digital Art Works — 数字艺术与 WebGL 交互装置合集

本仓库为个人数字艺术、WebGL2 物理光学与交互精神装置作品合集（Monorepo），收录 7 件独立作品，并完整保留了各子项目的 Git 提交历史。

**合集导航页（GitHub Pages）：** [https://huayu-pro.github.io/digital-art-works/](https://huayu-pro.github.io/digital-art-works/)

---

## 作品索引

| 目录 | 作品名称 | 技术栈 | 核心特点 | 在线预览 |
| :--- | :--- | :--- | :--- | :--- |
| [`paper-ink-wind/`](./paper-ink-wind/README.md) | **宣纸上的风场**<br>*Paper, Ink & Wind* | 原生 JS (ES Modules), Canvas 2D, Web Audio, Vite | 19 米六段《千里江山图》纯 ASCII 活态长卷，四层三维风场、四时天光与篆刻钤印 | [GitHub Pages](https://huayu-pro.github.io/digital-art-works/paper-ink-wind/) |
| [`monet-giverny-3d/`](./monet-giverny-3d/README.md) | **莫奈 · 吉维尼花园 3D**<br>*Monet · Le Jardin de Giverny* | TypeScript, Three.js, WebGL2, Vite | 从莫奈画作提取四年代色彩光谱，程序化油画笔触飞溅与双模式花园漫游 | [GitHub Pages](https://huayu-pro.github.io/digital-art-works/monet-giverny-3d/) |
| [`qianli-jiangshan-handscroll/`](./qianli-jiangshan-handscroll/README.md) | **千里江山图 · 活态数字手卷**<br>*Qianli Jiangshan Handscroll* | TypeScript, Three.js, WebGL2, Comlink, Vite | 北宋王希孟真迹六重物理纵深剧场、BFECC 流体云岚、岸界波动活水与古法书法零杂字门禁 | [GitHub Pages](https://huayu-pro.github.io/digital-art-works/qianli-jiangshan-handscroll/) |
| [`qiwu-between-abyss-and-bloom/`](./qiwu-between-abyss-and-bloom/README.md) | **栖梧 / QIWU**<br>*Between Abyss & Bloom* | React 19, TypeScript, GLSL, Matter.js, GSAP, Lenis, Vite | 全局张力场 `tension` 驱动的四幕剧数字精神装置，支持五语诗学与暗房显影 | [GitHub Pages](https://huayu-pro.github.io/digital-art-works/qiwu-between-abyss-and-bloom/) |
| [`drowned-sleep/`](./drowned-sleep/README.md) | **溺眠：第零重昏迷**<br>*DROWNED SLEEP* | 原生 JS, WebGL2, Canvas 2D, Web Audio API | 零依赖零构建单页装置，3D SDF 光线步进、64 字原创「溺瞳流体」字库与暗房标本导出 | [drowned-sleep.pages.dev](https://drowned-sleep.pages.dev) |
| [`noon-without-weight/`](./noon-without-weight/README.md) | **白炽正午**<br>*NOON WITHOUT WEIGHT* | TypeScript, WebGL2 (`RGBA16F`), AudioWorklet, Vite | 五重连续物理光学宇宙、6 级 Radiance Cascades GI、《流曦体》晶体字库与声学雕塑 | [GitHub Pages](https://huayu-pro.github.io/digital-art-works/noon-without-weight/) |
| [`tianyuan/`](./tianyuan/README.md) | **天元 · TIANYUAN-16**<br>*TIANYUAN-16* | TypeScript, Rust→WASM, WebGPU/WGSL, AudioWorklet, Cloudflare Workers | 64 KB 内存即显示的自举 16 位计算机；FDTD 声学、MLS-MPM、TDSE 量子演化、16 通道 NCA、五重景深、阴阳拓印与流年刻漏 | `tianyuan-edge-fabric.wjm694694.workers.dev` |

---

## 快速运行

每个子项目均为独立的工程单元，可进入对应目录单独运行或预览：

### 1. `monet-giverny-3d`
```bash
cd monet-giverny-3d
npm install
npm run dev
```

### 2. `qianli-jiangshan-handscroll`
```bash
cd qianli-jiangshan-handscroll
npm install
npm run dev
```

### 3. `tianyuan`（天元）

```bash
cd tianyuan
pnpm install
pnpm run build:wasm
pnpm run dev
```

### 4. `qiwu-between-abyss-and-bloom`
```bash
cd qiwu-between-abyss-and-bloom
pnpm install
pnpm dev
```

### 5. `drowned-sleep`（零构建）
```bash
cd drowned-sleep
python3 -m http.server 8080
# 或直接用浏览器打开 drowned-sleep/index.html
```

### 6. `noon-without-weight`
```bash
cd noon-without-weight
npm install
npm run dev
```

### 7. `paper-ink-wind`（宣纸上的风场）
```bash
cd paper-ink-wind
npm install
npm run dev     # http://localhost:3000
npm test        # 18 项物理 / ASCII / 导出校验
```

---

## 说明

- 各子项目的详细设计理念、目录结构、交互方式与审计脚本请查阅对应子目录下的 `README.md`。
- 本合集通过 `git subtree` 合并，所有子项目的历史提交记录均可在 Git 日志中完整追溯。
