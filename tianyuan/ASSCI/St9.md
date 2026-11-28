请先阅读 `AGENT.md` 并检查 Round 01–08 产出。

【本轮目标】
在 `packages/host-bus`、`packages/perception` 与 `packages/edge-fabric` 中，把这座计算圣殿突破单窗口与单机的物理局限：打通浏览器宿主协议总线、多窗口连续声学与光学拼接、100% 本地端侧具身感知，以及 Cloudflare Edge 分布式共享内存段。

【必须创建的精确文件清单】
1. `packages/host-bus/`：
   - `src/urlRegisterBus.ts`：**URL 地址栏寄存器总线与硬中断（IRQ）**：250ms 严格节流使用 `history.replaceState` 同步精简状态（`#PC:004F|S:0.00|A:00|I:0`）；监听 `hashchange`，用户在地址栏直接修改寄存器值或输入 `#IRQ:0x200D=FFFF` 回车，立即触发 `TIANYUAN-16` 硬件中断写内存（绝不污染浏览器后退历史或触发限流异常）。
   - `src/clipboardForge.ts`：**剪贴板物理注入器**：监听 `paste`，计算外部任意粘贴文本/代码的香农熵与字节分布，映射为 TDSE 势垒场 $V(x,y)$ 或安全写入 `0x6000` 典籍堆；监听 `copy`，除导出工整 UTF-8 字符区块外，真实累加被复制区域格子的 `wear_level`（每拓印一次，原石碑便磨损一分）。
   - `src/multiWindowCavity.ts`：**跨操作系统多窗口连续物理与声学腔体引擎**：
     * 基于 `BroadcastChannel('tianyuan_cavity_v1')` + `localStorage` 100ms 心跳 Bully 选主协议，持续采集各窗口物理桌面绝对矩形 `GlobalRect`（自动扣除浏览器顶栏高度 `outerHeight - innerHeight`）；
     * 当 2~4 个窗口并排摆放且相邻边界距离 `< 120px` 时，动态交换边界条带数据：**左窗口 FDTD 声波抵达右边界时，边界声压与法向速度经通道实时注入右窗口左边界，实现真实声波跨越操作系统桌面间隙从左窗传到右窗耳朵里！** 同时同步跨窗 Radiance Cascades 边缘辐照度与 `TIANYUAN-16` 共享内存视图。
2. `packages/perception/`（全部运行于独立 Web Worker，100% 离线隐私安全）：
   - `src/kooimaHeadTrack.ts`：加载本地 `@mediapipe/tasks-vision` `FaceLandmarker`（WebGPU Delegate, 30Hz），经三轴独立 **One-Euro Filter (`minCutoff=1.0, beta=0.05`)** 滤波后插值至 60Hz，严格实现 **Robert Kooima 广义离轴透视投影矩阵**覆写 3D/4D 相机视锥体（偏头即真实绕过前景字符廊柱窥视深处空间），并将平滑偏移写入 MMIO `0x2015..0x2017`。
   - `src/micFdtdInjector.ts`：捕获麦克风原始音频流，实时将环境真实人声/敲击声压 PCM（经安全限幅与高通防回授自激滤波！）作为物理激励源项 $S(x,y,t)$ 直接注入当前 ASCII 建筑平面图的 2D FDTD 波动方程，令访客的声音真实在字符走廊里产生建筑衍射与驻波回响！
3. `packages/edge-fabric/`（Cloudflare Workers + Durable Objects）：
   - `wrangler.toml` & `src/ShardDurableObject.ts`：基于空间分片托管 `TIANYUAN-16` 的 **`0x6000..0x7BFF` 7K Words 全球分布式共享内存段**（LWW-Register 字节级 CRDT 持久化至 Durable Object SQLite，记录每个内存字的最后写入时间戳与累积磨损度）；
   - `src/binaryProtocol.ts`：**16-Byte 极致紧凑二进制 WebSocket 帧协议**（同步在线观测点坐标十字标与共享内存增量写操作，零 JSON 序列化）；
   - `src/EdgeSyncClient.ts`：指数退避重连 + 离线/无后端环境下 100% 静默回退至本地持久化 `IndexedDB` 模式，零未捕获报错。

【硬性禁止事项】
- 禁止摄像头或麦克风在未获用户显式指令触发前自动请求权限；拒绝权限或无硬件时必须 100% 静默优雅降级。
- 禁止用麦克风输入未经防啸叫抑制直接回送扬声器（必须实现增益门限与窄带回授抑制）。

【自动化验收标准】
1. **双窗口跨桌面 FDTD 声波传递测试**（通过模拟两个 `BroadcastChannel` 端点单元测试）：左窗触发声波脉冲，断言右窗在物理理论延迟 $\Delta t = \Delta x / c$（误差 `< 5%`）处准确接收到跨界衍射波前能量。
2. **CRDT 收敛性测试**：模拟 50 个并发客户端乱序修改 `0x6000..0x7BFF` 的 500 个随机字，网络分区恢复合并后，断言所有客户端的 14KB 共享内存段 SHA-256 哈希 100% 收敛一致。
3. 开启 MediaPipe 离轴投影 + 麦克风 FDTD 注入时，主渲染线程帧率稳居 `>= 50 FPS`。
