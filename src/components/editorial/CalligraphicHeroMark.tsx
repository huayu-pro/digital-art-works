import { useId } from 'react';
import { useI18n } from '@/i18n';
import type { MindscapeMode } from '@/store/useMindscapeStore';

interface CalligraphicHeroMarkProps {
  mode: MindscapeMode;
  tension: number;
  className?: string;
}

/**
 * 第一幕核心手写艺术字图腾（CalligraphicHeroMark）
 * - 融合定制枯笔飞白 SVG 书道运笔路径、宣纸微洇滤镜（feTurbulence + feDisplacementMap）、
 *   以及 GenRyuMin2 / Iansui 骨感字形，实现“手写灵性 × 雕塑活字”的画廊首屏气场
 * - 随五语自动切换专属题署：
 *   zh-Hans: 栖梧 / zh-Hant: 棲梧 / ja: 棲梧 (+ せいご 芫荽振假名) / en & fr: Qiwu 书道艺术签体
 * - 视觉字高严格对齐 clamp(5.5rem, 11.5vw, 11.5rem)（88px ~ 184px）
 */
export function CalligraphicHeroMark({
  mode,
  tension,
  className = '',
}: CalligraphicHeroMarkProps) {
  const { locale, t } = useI18n();
  const uid = useId().replace(/:/g, '');
  const inkFilterId = `qiwu-xuan-ink-${uid}`;
  const brushGradId = `qiwu-brush-grad-${uid}`;
  const accentStrokeId = `qiwu-accent-stroke-${uid}`;

  const isLatin = locale === 'en' || locale === 'fr';
  const isJa = locale === 'ja';
  const mainGlyph =
    locale === 'zh-Hans'
      ? '栖梧'
      : locale === 'zh-Hant' || locale === 'ja'
        ? '棲梧'
        : 'Qiwu';

  const brushAccent =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const glowStrength = Math.max(0.18, Math.min(0.62, 0.22 + tension * 0.4));

  return (
    <div
      data-calligraphic-hero="true"
      data-locale={locale}
      className={`relative inline-flex flex-col items-start select-none ${className}`}
    >
      {/* 隐藏但可访问的真实 H1 语义文本（配合视觉艺术字共享无障碍语义） */}
      <h1 className="sr-only">
        {t.common.brandName} — {t.common.brandTagline}
      </h1>

      {/* 手写艺术字 SVG 舞台：宣纸微洇滤镜 + 枯笔飞白运笔弧 + 笔顺缓绘 */}
      <div
        className="relative overflow-visible"
        style={{
          height: isLatin
            ? 'clamp(5.8rem, 11.8vw, 11.8rem)'
            : 'clamp(6.2rem, 12.6vw, 12.4rem)',
        }}
      >
        <svg
          viewBox={isLatin ? '0 0 640 220' : '0 0 540 230'}
          fill="none"
          role="img"
          aria-label={mainGlyph}
          className="h-full w-auto overflow-visible"
          style={{
            filter: `drop-shadow(0 18px 46px rgba(7, 7, 9, 0.72)) drop-shadow(0 0 ${Math.round(
              24 + tension * 26,
            )}px ${brushAccent}${Math.round(glowStrength * 95)
              .toString(16)
              .padStart(2, '0')})`,
          }}
        >
          <defs>
            {/* 宣纸纤维微洇墨滤镜：极克制低幅扰动，赋予笔画手工宣纸渗墨质感而不损清晰度 */}
            <filter
              id={inkFilterId}
              x="-8%"
              y="-12%"
              width="116%"
              height="124%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.032 0.058"
                numOctaves="2"
                seed="7"
                result="paperNoise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="paperNoise"
                scale="1.55"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>

            <linearGradient id={brushGradId} x1="0%" y1="8%" x2="100%" y2="94%">
              <stop offset="0%" stopColor="#F5F3EC" />
              <stop offset="56%" stopColor="#EDEBE4" />
              <stop offset="100%" stopColor={mode === 'ABYSS' ? '#B9BEC9' : '#F2D6B1'} />
            </linearGradient>

            <linearGradient id={accentStrokeId} x1="0%" y1="0%" x2="100%" y2="25%">
              <stop offset="0%" stopColor={brushAccent} stopOpacity="0.1" />
              <stop offset="38%" stopColor={brushAccent} stopOpacity="0.72" />
              <stop offset="82%" stopColor="#EDEBE4" stopOpacity="0.46" />
              <stop offset="100%" stopColor={brushAccent} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* 第一笔：横掠长空的枯笔飞白墨弧（营造破茧舒展的非对称书道势能） */}
          <path
            d={
              isLatin
                ? 'M -28 168 C 92 152, 232 138, 396 156 C 488 166, 566 154, 658 134'
                : 'M -34 186 C 72 174, 196 156, 344 176 C 424 187, 488 175, 566 154'
            }
            stroke={`url(#${accentStrokeId})`}
            strokeWidth="2.4"
            strokeLinecap="round"
            filter={`url(#${inkFilterId})`}
            className="qiwu-brush-draw"
          />

          {/* 第二笔：细微枯笔飞白副丝，呼应梧桐枝桠张力 */}
          <path
            d={
              isLatin
                ? 'M 14 177 C 148 168, 294 158, 456 171 C 522 176, 578 166, 622 152'
                : 'M 18 197 C 122 184, 240 176, 378 189 C 436 194, 484 188, 526 176'
            }
            stroke={brushAccent}
            strokeOpacity="0.28"
            strokeWidth="1.05"
            strokeDasharray="18 5 42 7 12 4"
            strokeLinecap="round"
            className="qiwu-brush-draw-delayed"
          />

          {/* 第三笔：左上斜落引笔（如宣纸起笔落墨） */}
          <path
            d="M 10 38 C 22 24, 48 16, 86 18"
            stroke={brushAccent}
            strokeOpacity="0.52"
            strokeWidth="1.4"
            strokeLinecap="round"
            className="qiwu-brush-draw-delayed"
          />

          {/* 日语专属：芫荽手写体振假名（せいご） */}
          {isJa && (
            <text
              x="22"
              y="26"
              fill="#F2B872"
              fillOpacity="0.86"
              style={{
                fontFamily: "var(--font-hand)",
                fontSize: '20px',
                letterSpacing: '0.58em',
              }}
            >
              せいご
            </text>
          )}

          {/* 核心图腾大字：宣纸洇墨描边起笔 -> 温润纸白墨色充盈 */}
          <g filter={`url(#${inkFilterId})`}>
            {/* 极轻底层水墨晕染外影 */}
            <text
              x={isLatin ? '4' : '-4'}
              y={isLatin ? '156' : '168'}
              fill={brushAccent}
              fillOpacity="0.14"
              style={{
                fontFamily: isLatin ? 'var(--font-hand)' : 'var(--font-display)',
                fontSize: isLatin ? '176px' : '174px',
                fontWeight: isLatin ? 400 : 300,
                letterSpacing: isLatin ? '0.02em' : '0.1em',
                fontStyle: isLatin ? 'italic' : 'normal',
                transform: isLatin ? 'skewX(-5deg)' : undefined,
                transformOrigin: 'left bottom',
              }}
            >
              {mainGlyph}
            </text>

            {/* 笔顺描边缓绘层 */}
            <text
              x={isLatin ? '2' : '-6'}
              y={isLatin ? '154' : '166'}
              fill="none"
              stroke="#EDEBE4"
              strokeOpacity="0.72"
              strokeWidth="1.15"
              className="qiwu-glyph-outline"
              style={{
                fontFamily: isLatin ? 'var(--font-hand)' : 'var(--font-display)',
                fontSize: isLatin ? '176px' : '174px',
                fontWeight: isLatin ? 400 : 300,
                letterSpacing: isLatin ? '0.02em' : '0.1em',
                fontStyle: isLatin ? 'italic' : 'normal',
                transform: isLatin ? 'skewX(-5deg)' : undefined,
                transformOrigin: 'left bottom',
              }}
            >
              {mainGlyph}
            </text>

            {/* 主体墨色填充层 */}
            <text
              x={isLatin ? '2' : '-6'}
              y={isLatin ? '154' : '166'}
              fill={`url(#${brushGradId})`}
              className="qiwu-glyph-fill"
              style={{
                fontFamily: isLatin ? 'var(--font-hand)' : 'var(--font-display)',
                fontSize: isLatin ? '176px' : '174px',
                fontWeight: isLatin ? 400 : 300,
                letterSpacing: isLatin ? '0.02em' : '0.1em',
                fontStyle: isLatin ? 'italic' : 'normal',
                transform: isLatin ? 'skewX(-5deg)' : undefined,
                transformOrigin: 'left bottom',
              }}
            >
              {mainGlyph}
            </text>
          </g>

          {/* 落款朱砂微印（破除方框，以手工切角残边微印停驻在末笔肩部） */}
          <g
            transform={isLatin ? 'translate(546, 56) rotate(-4)' : 'translate(418, 42) rotate(3)'}
            filter={`url(#${inkFilterId})`}
          >
            <path
              d="M 4 2 L 32 3 L 34 33 L 2 31 Z"
              fill="rgba(255, 68, 26, 0.12)"
              stroke="#FF441A"
              strokeOpacity="0.78"
              strokeWidth="1.2"
              strokeDasharray="24 2 18 1.5 34"
            />
            <text
              x="18"
              y="22.5"
              textAnchor="middle"
              fill="#FF441A"
              fillOpacity="0.92"
              style={{
                fontFamily: 'var(--font-hand)',
                fontSize: '15px',
                letterSpacing: '0.04em',
              }}
            >
              {locale === 'zh-Hans' ? '栖' : '棲'}
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}
