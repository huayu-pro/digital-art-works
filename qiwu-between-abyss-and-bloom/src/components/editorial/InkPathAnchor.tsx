import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useI18n } from '@/i18n';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { useMindscapeStore } from '@/store/useMindscapeStore';

gsap.registerPlugin(ScrollTrigger);

export type InkAnchorVariant = 'cloud-light' | 'wutong-bird' | 'growth-rings';

interface InkStrokeSpec {
  id: string;
  d: string;
  tone: 'primary' | 'accent' | 'muted';
  opacity: number;
  /** 在 ScrollTrigger 时间轴 (0~1) 中的落笔起点与时长 */
  at: number;
  dur: number;
}

interface InkArtworkMeta {
  code: string;
  zhLabel: string;
  ariaLabel: string;
  alignClass: string;
  viewBox: string;
  focusPoint: { cx: number; cy: number };
  strokes: readonly InkStrokeSpec[];
}

const ARTWORKS: Record<InkAnchorVariant, InkArtworkMeta> = {
  /**
   * 过渡一（第一幕 -> 第二幕）：一束穿透云层的线光
   */
  'cloud-light': {
    code: 'I — II // A SLIT OF DUSK',
    zhLabel: '穿云',
    ariaLabel: '手绘单线插画：一束穿透云层的线光',
    alignClass: 'md:pl-12 lg:pl-20',
    viewBox: '0 0 640 230',
    focusPoint: { cx: 344, cy: 84 },
    strokes: [
      {
        id: 'cloud-upper',
        d: 'M 38 106 C 78 102, 102 82, 144 84 C 174 86, 192 68, 226 68 C 264 68, 286 84, 326 80 C 356 76, 376 62, 414 68 C 454 74, 476 96, 520 98 C 554 100, 580 92, 608 96',
        tone: 'primary',
        opacity: 0.56,
        at: 0.0,
        dur: 0.58,
      },
      {
        id: 'cloud-veil',
        d: 'M 116 118 C 166 112, 206 126, 260 119 C 310 112, 348 104, 400 116 C 444 126, 482 116, 530 114',
        tone: 'muted',
        opacity: 0.36,
        at: 0.14,
        dur: 0.52,
      },
      {
        id: 'ray-main',
        d: 'M 386 14 C 368 54, 348 96, 324 142 C 310 168, 296 190, 280 214',
        tone: 'accent',
        opacity: 0.88,
        at: 0.24,
        dur: 0.54,
      },
      {
        id: 'ray-left',
        d: 'M 358 30 C 340 70, 320 112, 296 156 C 284 176, 272 192, 256 206',
        tone: 'primary',
        opacity: 0.42,
        at: 0.36,
        dur: 0.46,
      },
      {
        id: 'ray-right',
        d: 'M 410 38 C 394 74, 374 114, 352 154 C 340 176, 328 190, 314 204',
        tone: 'primary',
        opacity: 0.38,
        at: 0.42,
        dur: 0.44,
      },
      {
        id: 'light-landing',
        d: 'M 224 212 C 254 205, 286 205, 316 212 C 336 216, 354 214, 372 209',
        tone: 'accent',
        opacity: 0.55,
        at: 0.62,
        dur: 0.36,
      },
    ],
  },

  /**
   * 过渡二（第二幕 -> 第三幕）：一片缓缓坠落又化为飞鸟的梧桐叶脉
   */
  'wutong-bird': {
    code: 'II — III // WEIGHT INTO WING',
    zhLabel: '化羽',
    ariaLabel: '手绘单线插画：一片缓缓坠落又化为飞鸟的梧桐叶脉',
    alignClass: 'md:pr-10 lg:pr-16',
    viewBox: '0 0 640 240',
    focusPoint: { cx: 454, cy: 103 },
    strokes: [
      {
        id: 'leaf-stem-outline',
        d: 'M 106 46 C 122 60, 136 74, 148 92 C 128 96, 108 106, 98 124 C 114 128, 128 134, 134 146 C 124 158, 120 172, 132 184 C 150 176, 164 170, 174 166 C 180 182, 192 194, 210 198 C 216 178, 216 158, 208 142 C 224 136, 238 122, 246 106 C 224 102, 204 98, 192 86 C 178 86, 164 88, 148 92',
        tone: 'primary',
        opacity: 0.64,
        at: 0.0,
        dur: 0.42,
      },
      {
        id: 'leaf-vein-mid',
        d: 'M 148 92 C 166 118, 186 152, 208 192',
        tone: 'accent',
        opacity: 0.72,
        at: 0.12,
        dur: 0.28,
      },
      {
        id: 'leaf-vein-left',
        d: 'M 160 112 C 140 116, 122 120, 106 124 M 174 134 C 158 148, 146 160, 136 176',
        tone: 'muted',
        opacity: 0.48,
        at: 0.18,
        dur: 0.24,
      },
      {
        id: 'leaf-vein-right',
        d: 'M 176 126 C 198 120, 218 114, 238 108',
        tone: 'muted',
        opacity: 0.48,
        at: 0.22,
        dur: 0.22,
      },
      {
        id: 'wind-body-flight',
        d: 'M 210 198 C 258 214, 316 196, 360 156 C 392 128, 426 110, 466 102 C 482 99, 498 96, 514 98',
        tone: 'accent',
        opacity: 0.9,
        at: 0.28,
        dur: 0.44,
      },
      {
        id: 'bird-wing-far',
        d: 'M 424 114 C 402 82, 386 60, 356 44 C 378 74, 396 96, 408 121',
        tone: 'primary',
        opacity: 0.58,
        at: 0.46,
        dur: 0.34,
      },
      {
        id: 'bird-wing-near',
        d: 'M 438 108 C 454 74, 484 48, 526 32 C 500 62, 480 86, 456 104',
        tone: 'primary',
        opacity: 0.78,
        at: 0.52,
        dur: 0.36,
      },
      {
        id: 'bird-tail-feather',
        d: 'M 370 148 C 346 164, 324 172, 298 174 M 382 141 C 362 164, 346 180, 326 190',
        tone: 'muted',
        opacity: 0.45,
        at: 0.6,
        dur: 0.3,
      },
    ],
  },

  /**
   * 过渡三（第三幕 -> 第四幕）：一组同心呼吸年轮弧线
   */
  'growth-rings': {
    code: 'III — IV // UNFINISHED RINGS',
    zhLabel: '年轮',
    ariaLabel: '手绘单线插画：一组同心呼吸年轮弧线',
    alignClass: 'md:px-6',
    viewBox: '0 0 640 230',
    focusPoint: { cx: 320, cy: 116 },
    strokes: [
      {
        id: 'ring-axis-top',
        d: 'M 320 12 C 321 36, 319 64, 320 92',
        tone: 'muted',
        opacity: 0.34,
        at: 0.0,
        dur: 0.34,
      },
      {
        id: 'ring-axis-bottom',
        d: 'M 320 140 C 319 166, 321 192, 320 218',
        tone: 'muted',
        opacity: 0.34,
        at: 0.58,
        dur: 0.36,
      },
      {
        id: 'ring-1',
        d: 'M 300 116 C 300 105, 310 100, 322 101 C 335 102, 342 109, 341 118 C 340 127, 329 132, 316 131',
        tone: 'accent',
        opacity: 0.88,
        at: 0.1,
        dur: 0.4,
      },
      {
        id: 'ring-2',
        d: 'M 268 122 C 266 100, 290 84, 324 85 C 358 86, 376 102, 372 122 C 368 140, 342 149, 308 147',
        tone: 'primary',
        opacity: 0.66,
        at: 0.18,
        dur: 0.46,
      },
      {
        id: 'ring-3',
        d: 'M 224 114 C 228 80, 272 62, 326 64 C 380 66, 418 88, 414 120 C 410 150, 366 168, 304 166 C 272 165, 246 154, 232 138',
        tone: 'primary',
        opacity: 0.52,
        at: 0.28,
        dur: 0.5,
      },
      {
        id: 'ring-4-top',
        d: 'M 168 118 C 174 68, 244 42, 328 44 C 406 46, 466 74, 470 114',
        tone: 'accent',
        opacity: 0.54,
        at: 0.4,
        dur: 0.48,
      },
      {
        id: 'ring-4-bottom',
        d: 'M 464 134 C 446 172, 384 190, 312 188 C 248 186, 198 166, 176 138',
        tone: 'muted',
        opacity: 0.42,
        at: 0.48,
        dur: 0.46,
      },
      {
        id: 'ring-5-whisper',
        d: 'M 108 126 C 122 60, 218 24, 334 26 C 438 28, 514 62, 532 114',
        tone: 'muted',
        opacity: 0.28,
        at: 0.56,
        dur: 0.42,
      },
    ],
  },
};

export interface InkPathAnchorProps {
  variant: InkAnchorVariant;
}

/**
 * 四幕之间的手绘风极简单线艺术锚点 (1px Hairline Hand-drawn SVG Paths)
 * - 严格保留超宽呼吸负空间，无任何卡片框体
 * - 通过 GSAP ScrollTrigger 绑定每条路径的 stroke-dashoffset，随访客滚动一笔一画勾勒
 */
export function InkPathAnchor({ variant }: InkPathAnchorProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pathRefs = useRef<Array<SVGPathElement | null>>([]);
  const dotRef = useRef<SVGCircleElement | null>(null);

  const mode = useMindscapeStore((state) => state.mode);
  const [reducedMotion, setReducedMotion] = useState(
    () => accessibilityAndPerf.getProfile().reducedMotion,
  );
  const artwork = ARTWORKS[variant];
  const anchorCopy = t.gates.anchors[variant];

  useEffect(() => {
    return accessibilityAndPerf.subscribe((profile) => {
      setReducedMotion(profile.reducedMotion);
    });
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const paths = pathRefs.current.filter((p): p is SVGPathElement => p !== null);
    if (paths.length === 0) return;

    let prevProgress = -1;

    const ctx = gsap.context(() => {
      if (reducedMotion) {
        paths.forEach((path) => {
          path.style.strokeDasharray = 'none';
          path.style.strokeDashoffset = '0';
        });
        if (dotRef.current) {
          dotRef.current.style.opacity = '0.9';
        }
        return;
      }

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: container,
          start: 'top 94%',
          end: 'center 52%',
          scrub: 0.75,
          onUpdate: (self) => {
            if (prevProgress < 0) {
              prevProgress = self.progress;
              return;
            }
            const delta = self.progress - prevProgress;
            prevProgress = self.progress;
            if (Math.abs(delta) > 0.0007) {
              ambientAudioEngine.pulseInkGrowthBreath(variant, self.progress, delta);
            }
          },
        },
      });

      paths.forEach((path, idx) => {
        const spec = artwork.strokes[idx];
        const length = Math.max(path.getTotalLength(), 1);
        gsap.set(path, {
          strokeDasharray: length,
          strokeDashoffset: length,
        });

        tl.to(
          path,
          {
            strokeDashoffset: 0,
            duration: spec?.dur ?? 0.5,
            ease: 'none',
          },
          spec?.at ?? idx * 0.1,
        );
      });

      if (dotRef.current) {
        gsap.set(dotRef.current, { opacity: 0, scale: 0.5, transformOrigin: 'center' });
        tl.to(
          dotRef.current,
          {
            opacity: 0.92,
            scale: 1,
            duration: 0.24,
            ease: 'power2.out',
          },
          0.62,
        );
      }
    }, container);

    return () => {
      ctx.revert();
    };
  }, [artwork, reducedMotion, variant]);

  const accentStroke =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const getStrokeColor = (tone: InkStrokeSpec['tone']): string => {
    if (tone === 'accent') return accentStroke;
    if (tone === 'primary') return 'var(--ink-primary)';
    return 'var(--ink-muted)';
  };

  return (
    <aside
      ref={containerRef}
      data-ink-anchor={variant}
      aria-label={anchorCopy.aria}
      className={`relative z-10 flex w-full max-w-none flex-col justify-center px-[var(--stage-gutter)] py-10 sm:py-16 md:py-20 ${
        variant === 'cloud-light'
          ? 'items-start md:pl-[8vw]'
          : variant === 'wutong-bird'
            ? 'items-end md:pr-[8vw]'
            : 'items-center md:pl-[12vw]'
      }`}
    >
      <div className="relative w-full max-w-[min(88vw,860px)]">
        <svg
          viewBox={artwork.viewBox}
          fill="none"
          role="img"
          aria-label={anchorCopy.aria}
          className="h-auto w-full overflow-visible"
        >
          {artwork.strokes.map((stroke, idx) => (
            <path
              key={stroke.id}
              ref={(el) => {
                pathRefs.current[idx] = el;
              }}
              d={stroke.d}
              stroke={getStrokeColor(stroke.tone)}
              strokeWidth={1}
              strokeOpacity={stroke.opacity}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              className="transition-[stroke] duration-700"
            />
          ))}

          {/* 线条凝结处的极微呼吸光点 */}
          <circle
            ref={dotRef}
            cx={artwork.focusPoint.cx}
            cy={artwork.focusPoint.cy}
            r="2.4"
            fill={accentStroke}
            className="animate-qiwu-breathe transition-[fill] duration-700"
          />
        </svg>

        {/* 超宽留白中极克制的单行索引微标（>= 13px，芫荽手写体副注） */}
        <div
          className="mt-4 flex items-center justify-center gap-3 text-center"
          style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.92)' }}
        >
          <span className="h-px w-6 bg-[var(--hairline-color)]" aria-hidden="true" />
          <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/74">
            {anchorCopy.code}
          </span>
          <span className="hidden text-[13px] text-[#EDEBE4]/36 sm:inline">·</span>
          <span className="font-hand hidden text-[15px] tracking-[0.12em] text-[#F2B872]/82 sm:inline">
            {anchorCopy.label}
          </span>
          <span className="h-px w-6 bg-[var(--hairline-color)]" aria-hidden="true" />
        </div>
      </div>
    </aside>
  );
}
