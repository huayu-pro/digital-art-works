/**
 * 无 WebGL 环境降级基底（Fallback Atmosphere Stage）：
 * - 仅在浏览器禁用或无法创建 WebGL 上下文时由 AtmosphereCanvas 自动挂载
 * - 严格保留 AGENTS.md 双极色板 CSS 变量插值、银盐颗粒与暗角收束美学
 */
export function AmbientStage() {
  return (
    <div
      aria-hidden="true"
      data-stage-mode="css-fallback"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* 1. 基础双极基底渐变：碳黑/冷铁 -> 临界暮蓝 -> 深钴炽焰 */}
      <div
        className="absolute inset-0 transition-[filter] duration-700"
        style={{
          background: `
            radial-gradient(
              115% 88% at 18% 16%,
              var(--accent-cobalt) 0%,
              transparent 58%
            ),
            radial-gradient(
              92% 76% at 84% 78%,
              var(--accent-flame) 0%,
              transparent 56%
            ),
            radial-gradient(
              70% 62% at 62% 28%,
              var(--accent-glow) 0%,
              transparent 62%
            ),
            radial-gradient(
              84% 74% at 24% 86%,
              var(--accent-pine) 0%,
              transparent 60%
            ),
            linear-gradient(162deg, var(--bg-deep) 0%, var(--bg-mid) 54%, var(--bg-deep) 100%)
          `,
        }}
      />

      {/* 2. 丁达尔斜向逆光束 */}
      <div
        className="absolute -inset-[12%]"
        style={{
          opacity: 'var(--tyndall-opacity)',
          background: `
            linear-gradient(
              124deg,
              transparent 16%,
              rgba(242, 184, 114, 0.14) 36%,
              rgba(237, 235, 228, 0.08) 43%,
              transparent 58%,
              rgba(255, 68, 26, 0.12) 74%,
              transparent 88%
            )
          `,
          filter: 'blur(34px)',
        }}
      />

      {/* 3. 程序化银盐胶片颗粒层 */}
      <div
        className="animate-qiwu-grain absolute -inset-6 mix-blend-overlay will-change-transform"
        style={{
          opacity: 'var(--grain-opacity)',
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.85'/%3E%3C/svg%3E")`,
          backgroundSize: '220px 220px',
          backgroundRepeat: 'repeat',
        }}
      />

      {/* 4. 暗角收束与裂解环 */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(
            ellipse at 50% 48%,
            rgba(7, 7, 9, 0) 34%,
            rgba(7, 7, 9, calc(var(--vignette-strength) * 0.56)) 72%,
            rgba(7, 7, 9, var(--vignette-strength)) 100%
          )`,
        }}
      />
    </div>
  );
}
