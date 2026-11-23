import {
  useEffect,
  useId,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import gsap from 'gsap';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import {
  atmosphereBridge,
  clearLiquidActivity,
  reportLiquidActivity,
} from '@/lib/atmosphereBridge';
import { clamp, lerp } from '@/lib/math';

export interface LiquidTypographyProps {
  children: ReactNode;
  className?: string;
  /** 'ink' 偏向水中墨迹柔缓波动；'mirage' 偏向热浪光影微颤 */
  variant?: 'ink' | 'mirage';
  /** SVG feDisplacementMap 位移强度上限（静止时严格归 0 且摘除滤镜以保印刷锐度） */
  maxScale?: number;
  /** 指针快速掠过时的激发灵敏度 */
  hoverSensitivity?: number;
  /** tension 剧烈跳变时的激发灵敏度 */
  tensionSensitivity?: number;
  /** 滤镜随机种子，确保标题与标语拥有各自独立的水波肌理 */
  seed?: number;
}

/**
 * SVG 动态水墨 / 光浪文字（LiquidTypography）
 * - 内置独立 SVG `<defs><filter>`（`feTurbulence` + `feDisplacementMap`）
 * - 静止态：`scale = 0` 且彻底解除 DOM `style.filter` 挂载，保持明朝字体绝对的印刷锐利度
 * - 激发态：快起柔落（短起浪 + 丝绸回澄），同步上报扰动强度至 atmosphereBridge 驱动低通丝绸气流与泛音颤动
 * - 降级守卫：动态响应 prefers-reduced-motion 与低帧率档位，降级时自动摘除滤镜保锐度
 */
export function LiquidTypography({
  children,
  className = '',
  variant = 'ink',
  maxScale = 13,
  hoverSensitivity = 0.85,
  tensionSensitivity = 0.78,
  seed = 7,
}: LiquidTypographyProps) {
  const rawId = useId();
  const filterId = `qiwu-liquid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const targetRef = useRef<HTMLDivElement | null>(null);
  const turbRef = useRef<SVGFETurbulenceElement | null>(null);
  const dispRef = useRef<SVGFEDisplacementMapElement | null>(null);

  const stateRef = useRef({
    energy: 0,
    displayScale: 0,
    phase: seed * 1.13,
    filterAttached: false,
    allowFilter: accessibilityAndPerf.getProfile().allowLiquidFilter,
    focusX: 0.5,
    prevTension: atmosphereBridge.tension,
    prevShockAge: atmosphereBridge.shockwaveAge,
    lastPointerX: 0,
    lastPointerY: 0,
    lastPointerMs: 0,
    hasPointerSample: false,
  });

  useEffect(() => {
    const st = stateRef.current;
    st.prevTension = atmosphereBridge.tension;
    st.prevShockAge = atmosphereBridge.shockwaveAge;

    const detachFilter = () => {
      st.energy = 0;
      st.displayScale = 0;
      if (dispRef.current) {
        dispRef.current.setAttribute('scale', '0');
      }
      if (targetRef.current) {
        targetRef.current.style.filter = '';
        targetRef.current.dataset.liquidActive = 'false';
        targetRef.current.dataset.liquidScale = '0.00';
      }
      st.filterAttached = false;
      clearLiquidActivity(filterId);
    };

    const unsubscribePerf = accessibilityAndPerf.subscribe((profile) => {
      st.allowFilter = profile.allowLiquidFilter;
      if (!st.allowFilter && (st.filterAttached || st.energy > 0)) {
        detachFilter();
      }
    });

    const tick = (_time: number, deltaTime: number) => {
      const dt = clamp(deltaTime / 1000, 0.004, 0.05);
      const targetEl = targetRef.current;
      const turbEl = turbRef.current;
      const dispEl = dispRef.current;
      if (!targetEl || !turbEl || !dispEl) return;

      if (!st.allowFilter) {
        if (st.filterAttached) {
          detachFilter();
        }
        return;
      }

      // 1. 感知全局 tension 剧烈跳变与破茧冲击波，触发克制墨浪 / 热浪共振
      const liveTension = atmosphereBridge.tension;
      const dTension = Math.abs(liveTension - st.prevTension);
      st.prevTension = liveTension;

      const tensionRate = dTension / dt;
      if (tensionRate > 0.24) {
        const jumpImpulse = clamp((tensionRate - 0.22) * 0.19 * tensionSensitivity, 0, 0.78);
        st.energy = Math.max(st.energy, jumpImpulse);
      }

      const shockAge = atmosphereBridge.shockwaveAge;
      if (st.prevShockAge < 0 && shockAge >= 0) {
        st.energy = Math.max(st.energy, clamp(0.76 * tensionSensitivity, 0, 0.82));
        st.focusX = atmosphereBridge.shockwaveOriginX;
      }
      st.prevShockAge = shockAge;

      // 2. 快起柔落包络：快速起浪（26.0），柔和回澄如静水（3.8 能量衰减 + 5.6 柔落追踪）
      st.energy *= Math.exp(-3.8 * dt);
      if (st.energy < 0.004) st.energy = 0;

      const targetScale = clamp(st.energy, 0, 0.84) * maxScale;
      const responseRate = targetScale > st.displayScale ? 26.0 : 5.6;
      const factor = 1 - Math.exp(-responseRate * dt);
      st.displayScale += (targetScale - st.displayScale) * factor;

      // 3. 静止归零守卫：低于阈值即彻底卸下 SVG 滤镜并归零声景上报
      if (st.displayScale < 0.06 && st.energy < 0.006) {
        st.displayScale = 0;
        if (st.filterAttached) {
          detachFilter();
        } else {
          clearLiquidActivity(filterId);
        }
        return;
      }

      // 4. 活跃水墨 / 光浪态：直接操作 SVG 属性，零 React 重渲染，并向跨模态桥接上报扰动强度
      if (!st.filterAttached) {
        targetEl.style.filter = `url(#${filterId})`;
        targetEl.dataset.liquidActive = 'true';
        st.filterAttached = true;
      }

      st.phase += dt * lerp(1.85, 3.65, liveTension);

      // 克制宽波长东方水墨/热浪频段，避免细笔划锯齿撕裂
      const baseFx =
        variant === 'ink'
          ? lerp(0.009, 0.0155, liveTension)
          : lerp(0.0115, 0.0185, liveTension);
      const baseFy =
        variant === 'ink'
          ? lerp(0.025, 0.041, liveTension)
          : lerp(0.032, 0.052, liveTension);

      const waveFx = baseFx + Math.sin(st.phase * 0.9) * 0.0028;
      const waveFy = baseFy + Math.cos(st.phase * 1.15) * 0.0048;

      turbEl.setAttribute('baseFrequency', `${waveFx.toFixed(4)} ${waveFy.toFixed(4)}`);
      dispEl.setAttribute('scale', st.displayScale.toFixed(2));
      targetEl.dataset.liquidScale = st.displayScale.toFixed(2);

      const normDisturbance = clamp(st.displayScale / Math.max(maxScale * 0.84, 1), 0, 1);
      reportLiquidActivity(filterId, normDisturbance, st.focusX);
    };

    gsap.ticker.add(tick);
    return () => {
      unsubscribePerf();
      gsap.ticker.remove(tick);
      detachFilter();
    };
  }, [filterId, maxScale, tensionSensitivity, variant]);

  const handlePointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    const st = stateRef.current;
    if (!st.allowFilter) return;
    st.lastPointerX = event.clientX;
    st.lastPointerY = event.clientY;
    st.lastPointerMs = performance.now();
    st.hasPointerSample = true;
    st.focusX = clamp(event.clientX / Math.max(window.innerWidth, 1), 0, 1);
    // 轻触字缘泛起极微不可察的墨涟漪
    st.energy = Math.max(st.energy, clamp(0.2 * hoverSensitivity, 0, 0.34));
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const st = stateRef.current;
    if (!st.allowFilter) return;
    const now = performance.now();
    atmosphereBridge.lastPointerMoveMs = now;
    st.focusX = clamp(event.clientX / Math.max(window.innerWidth, 1), 0, 1);

    if (!st.hasPointerSample) {
      st.lastPointerX = event.clientX;
      st.lastPointerY = event.clientY;
      st.lastPointerMs = now;
      st.hasPointerSample = true;
      return;
    }

    const dt = Math.max((now - st.lastPointerMs) / 1000, 0.008);
    const dist = Math.hypot(event.clientX - st.lastPointerX, event.clientY - st.lastPointerY);
    st.lastPointerX = event.clientX;
    st.lastPointerY = event.clientY;
    st.lastPointerMs = now;

    const speedPxPerSec = dist / dt;
    if (speedPxPerSec > 145) {
      const impulse = clamp(((speedPxPerSec - 125) / 1650) * hoverSensitivity, 0.14, 0.82);
      st.energy = Math.max(st.energy, impulse);
    }
  };

  const handlePointerLeave = () => {
    stateRef.current.hasPointerSample = false;
  };

  const initialFreq = variant === 'ink' ? '0.0115 0.0320' : '0.0145 0.0410';

  return (
    <div
      className={`relative ${className}`}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {/* 不可见但始终存活的 SVG 滤镜定义（严禁 display:none 以防跨浏览器失效） */}
      <svg
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none fixed top-0 left-0 h-0 w-0 overflow-hidden"
      >
        <defs>
          <filter
            id={filterId}
            x="-28%"
            y="-24%"
            width="156%"
            height="148%"
            filterUnits="objectBoundingBox"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              ref={turbRef}
              type="fractalNoise"
              baseFrequency={initialFreq}
              numOctaves={2}
              seed={seed}
              result="qiwuNoise"
            />
            <feDisplacementMap
              ref={dispRef}
              in="SourceGraphic"
              in2="qiwuNoise"
              scale={0}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* 承载排版内容的滤镜目标容器：静止态 filter 严格为空 */}
      <div
        ref={targetRef}
        data-liquid-typography={variant}
        data-liquid-active="false"
        data-liquid-scale="0.00"
      >
        {children}
      </div>
    </div>
  );
}
