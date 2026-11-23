import { useEffect, useId, useRef } from 'react';
import gsap from 'gsap';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import { useMindscapeStore } from '@/store/useMindscapeStore';

export interface MonumentalStencilGateProps {
  glyph: '息' | '裂' | '渡';
  coordinate: string;
  sublabel: string;
  align?: 'left' | 'right';
  className?: string;
}

/**
 * 巨构文字建筑视窗（MonumentalStencilGate）
 * - 在幕间超宽留白折转处以 36vw ~ 46vw 建筑雕塑尺度呈现单字门廊，故意裁切出视口边缘形成构图张力
 * - 巨字本身并非实心填色，而是作为动态 SVG ClipPath 光学镂空蒙版 + 0.5px 空心线框
 * - 笔画内部透出与外部底色相位相反的视觉切片，并随滚轮速率产生微小的 3D 卷轴透视折痕
 */
export function MonumentalStencilGate({
  glyph,
  coordinate,
  sublabel,
  align = 'right',
  className = '',
}: MonumentalStencilGateProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = `qiwu-stencil-clip-${rawId}`;
  const gradBloomId = `qiwu-stencil-bloom-${rawId}`;
  const gradAbyssId = `qiwu-stencil-abyss-${rawId}`;
  const scanPatternId = `qiwu-stencil-scan-${rawId}`;

  const tension = useMindscapeStore((s) => s.tension);
  const perspectiveWrapRef = useRef<HTMLDivElement | null>(null);
  const sliceDriftRef = useRef<SVGGElement | null>(null);

  // 相位反转：外部沉渊偏暗时字腔内炽烈钴蓝琥珀流动；外部炽烈时字腔内反转为冷峻银盐暗房
  const isCounterBloom = tension < 0.54;

  useEffect(() => {
    let smoothTilt = 0;
    let smoothShiftY = 0;
    let slicePhase = 0;

    const reset = () => {
      smoothTilt = 0;
      smoothShiftY = 0;
      if (perspectiveWrapRef.current) {
        perspectiveWrapRef.current.style.transform = '';
      }
      if (sliceDriftRef.current) {
        sliceDriftRef.current.setAttribute('transform', 'translate(0 0)');
      }
    };

    const tick = (_time: number, deltaTime: number) => {
      const wrap = perspectiveWrapRef.current;
      if (!wrap) return;

      if (atmosphereBridge.reducedMotion) {
        if (Math.abs(smoothTilt) > 0.01) reset();
        return;
      }

      const dt = clamp(deltaTime / 1000, 0.004, 0.05);
      const vel = atmosphereBridge.scrollVelocity;

      // 滚轮速率驱动微小的空间折痕透视卷曲感（clamp 在克制的 ±7deg 内）
      const targetTilt = clamp(vel * 4.5, -7.2, 7.2);
      const targetShiftY = clamp(vel * 10, -18, 18);
      const factor = 1 - Math.exp(-7.5 * dt);

      smoothTilt += (targetTilt - smoothTilt) * factor;
      smoothShiftY += (targetShiftY - smoothShiftY) * factor;

      if (Math.abs(smoothTilt) > 0.03 || Math.abs(smoothShiftY) > 0.05) {
        wrap.style.transform = `perspective(1100px) rotateX(${smoothTilt.toFixed(2)}deg) translate3d(0, ${smoothShiftY.toFixed(2)}px, 0)`;
      } else if (wrap.style.transform) {
        wrap.style.transform = '';
      }

      // 镂空内部反相星云切片缓慢漂移
      slicePhase += dt * 0.42;
      if (sliceDriftRef.current) {
        const dx = Math.sin(slicePhase) * 14;
        const dy = Math.cos(slicePhase * 0.72) * 10;
        sliceDriftRef.current.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      reset();
    };
  }, []);

  const isRight = align === 'right';
  const glyphX = isRight ? 360 : 120;

  return (
    <div
      data-monumental-gate={glyph}
      className={`relative w-full overflow-x-clip py-5 select-none sm:py-8 md:py-12 ${className}`}
    >
      {/* 极简建筑坐标铭文 */}
      <div
        className={`relative z-10 flex flex-wrap items-center gap-4 px-[var(--stage-gutter)] ${
          isRight ? 'justify-start' : 'justify-end'
        }`}
      >
        <span className="h-px w-8 bg-[var(--hairline-color)]" aria-hidden="true" />
        <span className="font-hud-mono text-[13px] tracking-[0.2em] text-[#EDEBE4]/74">
          {coordinate}
        </span>
        <span className="font-hand text-[15px] tracking-[0.08em] text-[#F2B872]/86">
          {sublabel}
        </span>
      </div>

      {/* 巨构单字光学镂空门廊（48vw，主动裁切出视口边缘） */}
      <div
        ref={perspectiveWrapRef}
        aria-hidden="true"
        className={`pointer-events-none relative -my-8 flex w-full items-center will-change-transform sm:-my-12 md:-my-14 ${
          isRight ? 'justify-end' : 'justify-start'
        }`}
      >
        <div
          className={`relative w-[clamp(260px,48vw,720px)] ${
            isRight ? '-mr-[10vw] sm:-mr-[8vw]' : '-ml-[10vw] sm:-ml-[8vw]'
          }`}
        >
          <svg
            viewBox="0 0 480 420"
            className="block h-auto w-full overflow-visible"
          >
            <defs>
              <clipPath id={clipId}>
                <text
                  x={glyphX}
                  y="328"
                  textAnchor="middle"
                  className="font-zh-display"
                  style={{
                    fontSize: '360px',
                    fontWeight: 300,
                    letterSpacing: '0em',
                  }}
                >
                  {glyph}
                </text>
              </clipPath>

              {/* 反相切片 A：Charles Lopez 钴蓝 × 炽焰橙红 × 琥珀星云 */}
              <radialGradient id={gradBloomId} cx="42%" cy="46%" r="68%">
                <stop offset="0%" stopColor="#FF441A" stopOpacity="0.92" />
                <stop offset="46%" stopColor="#1238B5" stopOpacity="0.88" />
                <stop offset="82%" stopColor="#F2B872" stopOpacity="0.54" />
                <stop offset="100%" stopColor="#070709" stopOpacity="0.95" />
              </radialGradient>

              {/* 反相切片 B：冷峻银盐碳黑与铁灰 */}
              <linearGradient id={gradAbyssId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#070709" stopOpacity="0.96" />
                <stop offset="55%" stopColor="#141923" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#070709" stopOpacity="0.98" />
              </linearGradient>

              <pattern
                id={scanPatternId}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="8"
                  y2="0"
                  stroke={isCounterBloom ? 'rgba(237,235,228,0.14)' : 'rgba(155,160,171,0.2)'}
                  strokeWidth="0.6"
                />
              </pattern>
            </defs>

            {/* 透过笔画镂空窥见的反相视觉切片 */}
            <g clipPath={`url(#${clipId})`}>
              <rect
                x="-40"
                y="-40"
                width="560"
                height="500"
                fill={isCounterBloom ? `url(#${gradBloomId})` : `url(#${gradAbyssId})`}
              />
              <g ref={sliceDriftRef}>
                <circle
                  cx={isRight ? 260 : 190}
                  cy="170"
                  r="145"
                  fill={isCounterBloom ? '#F2B872' : '#9BA0AB'}
                  fillOpacity={isCounterBloom ? '0.26' : '0.12'}
                />
                <circle
                  cx={isRight ? 340 : 120}
                  cy="280"
                  r="110"
                  fill={isCounterBloom ? '#1238B5' : '#141923'}
                  fillOpacity={isCounterBloom ? '0.52' : '0.45'}
                />
              </g>
              <rect x="-40" y="-40" width="560" height="500" fill={`url(#${scanPatternId})`} />
            </g>

            {/* 极细 0.5px 空心建筑线框轮廓 */}
            <text
              x={glyphX}
              y="328"
              textAnchor="middle"
              fill="none"
              stroke={isCounterBloom ? 'rgba(242, 184, 114, 0.52)' : 'rgba(237, 235, 228, 0.44)'}
              strokeWidth="0.65"
              vectorEffect="non-scaling-stroke"
              className="font-zh-display"
              style={{
                fontSize: '360px',
                fontWeight: 300,
              }}
            >
              {glyph}
            </text>
          </svg>
        </div>
      </div>
    </div>
  );
}
