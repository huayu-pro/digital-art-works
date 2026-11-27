import { useId } from 'react';

interface CalligraphicChapterSealProps {
  /** 卷章标识，如 01 / 02 / 03 / 04 或 栖梧落款 */
  mark: string;
  /** 可选手写体小字旁注 */
  caption?: string;
  accentColor?: string;
  className?: string;
}

/**
 * 分幕与终章手工落款印记（CalligraphicChapterSeal）
 * - 以有机枯笔 SVG 弧线与手工微残朱印替代生硬矩形标签，与 ButTaiwan 活字排印形成呼吸对照
 */
export function CalligraphicChapterSeal({
  mark,
  caption,
  accentColor = '#F2B872',
  className = '',
}: CalligraphicChapterSealProps) {
  const uid = useId().replace(/:/g, '');
  const filterId = `qiwu-seal-ink-${uid}`;

  return (
    <div
      className={`inline-flex items-center gap-3 select-none ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 42"
        fill="none"
        className="h-9 w-14 shrink-0 overflow-visible"
      >
        <defs>
          <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.06"
              numOctaves="2"
              seed="3"
              result="n"
            />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="1.2" />
          </filter>
        </defs>

        {/* 有机不闭合书道圆势（拒绝闭合的东方圆相） */}
        <path
          d="M 10 29 C 5 17, 14 5, 31 6 C 47 7, 57 16, 53 27 C 49 36, 36 39, 23 36"
          stroke={accentColor}
          strokeOpacity="0.68"
          strokeWidth="1.25"
          strokeLinecap="round"
          filter={`url(#${filterId})`}
        />
        <path
          d="M 4 21 C 18 19, 44 18, 61 15"
          stroke={accentColor}
          strokeOpacity="0.26"
          strokeWidth="0.9"
          strokeDasharray="12 4 22 5"
          strokeLinecap="round"
        />
        <text
          x="31"
          y="26.5"
          textAnchor="middle"
          fill="#EDEBE4"
          fillOpacity="0.92"
          style={{
            fontFamily: 'var(--font-hand)',
            fontSize: '15.5px',
            letterSpacing: '0.08em',
          }}
        >
          {mark}
        </text>
      </svg>

      {caption && (
        <span className="font-hand text-[15px] tracking-[0.1em] text-[#EDEBE4]/78">
          {caption}
        </span>
      )}
    </div>
  );
}
