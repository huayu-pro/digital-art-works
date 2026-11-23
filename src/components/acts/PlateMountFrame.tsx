import type { PlateMountStyle } from '@/data/exhibition';

/**
 * 01 手工毛边撕纸形态（Deckle Edge — 归一化 [0..1] 坐标，供 SVG clipPath 与描边共享）
 */
export const DECKLE_CLIP_PATH_UNIT =
  'M 0.018 0.022 L 0.085 0.011 L 0.162 0.026 L 0.248 0.008 L 0.342 0.019 L 0.436 0.006 L 0.534 0.021 L 0.628 0.009 L 0.722 0.024 L 0.818 0.012 L 0.914 0.025 L 0.982 0.016 ' +
  'L 0.994 0.092 L 0.979 0.178 L 0.992 0.276 L 0.976 0.372 L 0.991 0.468 L 0.980 0.568 L 0.995 0.664 L 0.978 0.762 L 0.991 0.858 L 0.977 0.946 L 0.968 0.984 ' +
  'L 0.892 0.974 L 0.804 0.992 L 0.708 0.978 L 0.612 0.994 L 0.514 0.977 L 0.416 0.991 L 0.318 0.974 L 0.222 0.990 L 0.126 0.976 L 0.036 0.988 L 0.012 0.972 ' +
  'L 0.022 0.884 L 0.008 0.786 L 0.024 0.688 L 0.010 0.590 L 0.023 0.492 L 0.007 0.394 L 0.021 0.296 L 0.009 0.198 L 0.022 0.104 Z';

/**
 * 04 建筑雕塑单侧拱门 + 右下斜切光影棱镜形态（归一化 [0..1] 坐标）
 */
export const ARCH_CLIP_PATH_UNIT =
  'M 0.004 0.996 L 0.004 0.345 C 0.004 0.072, 0.235 0.004, 0.515 0.004 C 0.795 0.004, 0.996 0.088, 0.996 0.365 L 0.996 0.905 L 0.865 0.996 Z';

interface PlateMountFrameProps {
  mountStyle: PlateMountStyle;
  frameMark: string;
  isFocused: boolean;
  hasImprint: boolean;
  isResonantPulse?: boolean;
  isDoubleExposed?: boolean;
}

/**
 * 有机雕塑载体轮廓层（PlateMountFrame — 彻底去方正化重构）：
 * - 01 (film-strip)     -> 手工毛边撕纸轮廓纤维描边（Deckle Edge）
 * - 02 (broken-aperture)-> 流动有机流体孔洞光晕环（Organic Fluid Aperture）
 * - 03 (deckle-archival)-> 彻底无边框水彩晕染（Borderless Watercolor Wash）
 * - 04 (ccd-viewfinder) -> 美术馆雕塑拱门 + 斜切棱镜轮廓线（Architectural Arch）
 */
export function PlateMountFrame({
  mountStyle,
  frameMark,
  isFocused,
  hasImprint,
  isResonantPulse = false,
  isDoubleExposed = false,
}: PlateMountFrameProps) {
  const activeTone = isDoubleExposed
    ? 'rgba(255, 68, 26, 0.82)'
    : isFocused
      ? 'rgba(242, 184, 114, 0.78)'
      : isResonantPulse
        ? 'rgba(242, 184, 114, 0.54)'
        : hasImprint
          ? 'rgba(237, 235, 228, 0.38)'
          : 'rgba(237, 235, 228, 0.22)';

  switch (mountStyle) {
    /**
     * 01 // 手工撕纸毛边（Deckle Edge）
     */
    case 'film-strip': {
      return (
        <div
          aria-hidden="true"
          data-mount-style="deckle-torn-paper"
          className="pointer-events-none absolute inset-0 z-20 select-none"
        >
          <svg
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
          >
            <path
              d={DECKLE_CLIP_PATH_UNIT}
              fill="none"
              stroke={activeTone}
              strokeWidth="1.15"
              strokeDasharray="6 2 18 2.5"
              vectorEffect="non-scaling-stroke"
              className="transition-[stroke] duration-500"
            />
          </svg>

          {/* 自由压跨在撕纸毛边之外的暗房片幅题记 */}
          <span
            className="font-hand absolute -top-3 left-5 text-[14.5px] tracking-[0.12em] transition-colors duration-500"
            style={{
              color: isFocused || isResonantPulse ? '#F2B872' : 'rgba(237, 235, 228, 0.78)',
              textShadow: '0 2px 12px rgba(7, 7, 9, 0.94)',
            }}
          >
            {frameMark}
          </span>
        </div>
      );
    }

    /**
     * 02 // 流动有机孔洞（Organic Fluid Aperture）
     */
    case 'broken-aperture': {
      return (
        <div
          aria-hidden="true"
          data-mount-style="organic-fluid-aperture"
          className="pointer-events-none absolute inset-0 z-20 select-none"
        >
          {/* 外圈极柔和的呼吸流体微光描边（无直线切角） */}
          <div
            className="plate-organic-aperture absolute -inset-1.5 border transition-colors duration-700"
            style={{
              borderColor: isDoubleExposed
                ? 'rgba(255, 68, 26, 0.65)'
                : isFocused
                  ? 'rgba(242, 184, 114, 0.58)'
                  : isResonantPulse
                    ? 'rgba(242, 184, 114, 0.4)'
                    : 'rgba(237, 235, 228, 0.16)',
              boxShadow:
                isFocused || isResonantPulse
                  ? '0 0 38px rgba(18, 56, 181, 0.28), inset 0 0 28px rgba(255, 68, 26, 0.14)'
                  : 'none',
            }}
          />

          {/* 悬浮星尘锚点与手写刻度 */}
          <div className="absolute -top-4 left-8 flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full transition-all duration-500"
              style={{
                backgroundColor: isFocused ? '#FF441A' : '#1238B5',
                boxShadow: isFocused
                  ? '0 0 12px rgba(255, 68, 26, 0.85)'
                  : '0 0 10px rgba(18, 56, 181, 0.7)',
              }}
            />
            <span
              className="font-hand text-[14.5px] tracking-[0.1em]"
              style={{
                color: isFocused || isResonantPulse ? '#F2B872' : 'rgba(237, 235, 228, 0.78)',
                textShadow: '0 2px 12px rgba(7, 7, 9, 0.94)',
              }}
            >
              {frameMark}
            </span>
          </div>
        </div>
      );
    }

    /**
     * 03 // 彻底无边框水彩晕染（Borderless Watercolor Wash）
     * 严禁任何轮廓线或边框！仅在云雾边缘点缀一枚悬浮颜料微点与手札落款
     */
    case 'deckle-archival': {
      return (
        <div
          aria-hidden="true"
          data-mount-style="borderless-watercolor"
          className="pointer-events-none absolute inset-0 z-20 select-none"
        >
          <div className="absolute right-6 bottom-5 flex items-center gap-2">
            <span
              className="animate-qiwu-breathe h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: isFocused || isResonantPulse ? '#F2B872' : '#EDEBE4',
                boxShadow: '0 0 12px rgba(242, 184, 114, 0.72)',
              }}
            />
            <span
              className="font-hand text-[14.5px] tracking-[0.1em]"
              style={{
                color: isFocused || isResonantPulse ? '#F2B872' : 'rgba(237, 235, 228, 0.78)',
                textShadow: '0 2px 14px rgba(7, 7, 9, 0.95)',
              }}
            >
              {frameMark}
            </span>
          </div>
        </div>
      );
    }

    /**
     * 04 // 美术馆建筑拱门 + 斜切光学棱镜（Architectural Arch & Oblique Slice）
     */
    case 'ccd-viewfinder': {
      return (
        <div
          aria-hidden="true"
          data-mount-style="architectural-arch"
          className="pointer-events-none absolute inset-0 z-20 select-none"
        >
          <svg
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
          >
            <path
              d={ARCH_CLIP_PATH_UNIT}
              fill="none"
              stroke={activeTone}
              strokeWidth="1.05"
              vectorEffect="non-scaling-stroke"
              className="transition-[stroke] duration-500"
            />
          </svg>

          <div className="absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap">
            <span
              className="h-2 w-2 rounded-full transition-colors duration-500"
              style={{
                backgroundColor: isFocused ? '#F2B872' : '#2C4035',
                boxShadow: isFocused ? '0 0 10px rgba(242,184,114,0.72)' : 'none',
              }}
            />
            <span
              className="font-hand text-[14.5px] tracking-[0.1em]"
              style={{
                color: isFocused || isResonantPulse ? '#F2B872' : 'rgba(237, 235, 228, 0.78)',
                textShadow: '0 2px 12px rgba(7, 7, 9, 0.94)',
              }}
            >
              {frameMark}
            </span>
          </div>
        </div>
      );
    }
  }
}
