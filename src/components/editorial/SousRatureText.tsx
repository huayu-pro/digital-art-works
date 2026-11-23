import { useState } from 'react';
import type { SousRaturePair } from '@/data/fragments';
import { useI18n } from '@/i18n';

export interface SousRatureTextProps {
  pair: SousRaturePair;
  align?: 'left' | 'right';
  className?: string;
}

type RatureKey = 'rature-sensitivity' | 'rature-blur' | 'rature-gravity' | 'rature-rings';

/**
 * 德里达“涂抹之下的书写”（SousRatureText）— 五语 + 杂志级流体字阶
 */
export function SousRatureText({
  pair,
  align = 'left',
  className = '',
}: SousRatureTextProps) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const revealed = hovered || pinned;

  const localized = t.editorial.sousRature[pair.id as RatureKey];
  const coordinate = localized?.coordinate ?? pair.coordinate;
  const erasedPrimary = localized?.erasedPrimary ?? pair.erasedZh;
  const finalPrimary = localized?.finalPrimary ?? pair.finalZh;
  const erasedCompanion = localized?.erasedCompanion ?? pair.erasedEn;
  const finalCompanion = localized?.finalCompanion ?? pair.finalEn;

  const companionIsLatin = !/[\u3040-\u30ff\u3400-\u9fff]/.test(finalCompanion);
  const isRight = align === 'right';

  return (
    <div
      data-sous-rature={pair.id}
      data-revealed={revealed}
      data-no-ignite="true"
      role="button"
      tabIndex={0}
      aria-pressed={revealed}
      aria-label={t.editorial.sousRatureAria(finalPrimary, erasedPrimary)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      onClick={() => setPinned((prev) => !prev)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setPinned((prev) => !prev);
        }
      }}
      data-cursor="interactive"
      className={`group relative cursor-pointer py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]/70 ${
        isRight ? 'text-right' : 'text-left'
      } ${className}`}
    >
      <div
        className={`font-hud-mono mb-2.5 flex flex-wrap items-center gap-3 text-[13px] tracking-[0.18em] transition-colors duration-500 ${
          isRight ? 'justify-end' : 'justify-start'
        }`}
      >
        <span className={revealed ? 'text-[#FF441A]' : 'text-[#F2B872]/84'}>
          {coordinate}
        </span>
        <span className="text-[#EDEBE4]/68">
          {revealed ? t.editorial.sousRaturePalimpsest : t.editorial.sousRatureDraft}
        </span>
      </div>

      {/* 主语双层叠写区（20px ~ 26px） */}
      <div className="relative min-h-[3.6rem]">
        <div
          className={`relative transition-all duration-500 ease-out ${
            revealed
              ? 'translate-y-0 opacity-95'
              : 'translate-y-1.5 opacity-[0.16]'
          }`}
        >
          <span className="type-body font-zh-display relative inline-block font-light tracking-[0.06em] text-[#EDEBE4]/90">
            {erasedPrimary}
            <svg
              aria-hidden="true"
              viewBox="0 0 320 18"
              preserveAspectRatio="none"
              className="pointer-events-none absolute top-1/2 left-0 h-[14px] w-full -translate-y-1/2 overflow-visible"
            >
              <path
                d="M -2 10 Q 78 5, 160 10 T 322 8"
                fill="none"
                stroke="#FF441A"
                strokeWidth="0.95"
                strokeLinecap="round"
                style={{
                  strokeDasharray: 340,
                  strokeDashoffset: revealed ? 0 : 285,
                  opacity: revealed ? 0.92 : 0.42,
                  transition:
                    'stroke-dashoffset 680ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease',
                }}
              />
            </svg>
          </span>
        </div>

        <p
          className={`type-body font-zh-display relative mt-1 font-light tracking-[0.08em] text-[var(--ink-primary)] transition-all duration-500 ease-out ${
            revealed
              ? '-translate-y-1.5 opacity-28 blur-[0.4px]'
              : 'translate-y-0 opacity-100'
          }`}
        >
          {finalPrimary}
        </p>
      </div>

      {/* 互文伴生叠写区 */}
      <div className="relative mt-2.5">
        <div
          className={`relative transition-all duration-500 ease-out ${
            revealed ? 'opacity-90' : 'opacity-[0.14]'
          }`}
        >
          <span
            className={`relative inline-block leading-snug text-[#EDEBE4]/82 ${
              companionIsLatin
                ? 'font-zh-body text-[clamp(1.4rem,1.85vw,1.95rem)] italic tracking-[0.02em]'
                : 'font-hand text-[clamp(1.05rem,1.25vw,1.25rem)] tracking-[0.08em]'
            }`}
          >
            {erasedCompanion}
            <svg
              aria-hidden="true"
              viewBox="0 0 320 14"
              preserveAspectRatio="none"
              className="pointer-events-none absolute top-1/2 left-0 h-[12px] w-full -translate-y-1/2 overflow-visible"
            >
              <path
                d="M -2 8 C 85 4, 210 11, 322 6"
                fill="none"
                stroke="#F2B872"
                strokeWidth="0.85"
                strokeLinecap="round"
                style={{
                  strokeDasharray: 340,
                  strokeDashoffset: revealed ? 0 : 290,
                  opacity: revealed ? 0.85 : 0.35,
                  transition:
                    'stroke-dashoffset 740ms cubic-bezier(0.22, 1, 0.36, 1) 60ms, opacity 420ms ease',
                }}
              />
            </svg>
          </span>
        </div>

        <p
          className={`mt-0.5 leading-snug text-[#EDEBE4]/78 transition-all duration-500 ease-out ${
            companionIsLatin
              ? 'font-zh-body text-[clamp(1.42rem,1.9vw,2rem)] italic tracking-[0.02em]'
              : 'font-hand text-[clamp(1.08rem,1.3vw,1.3rem)] tracking-[0.08em]'
          } ${revealed ? '-translate-y-1 opacity-26' : 'translate-y-0 opacity-95'}`}
        >
          {finalCompanion}
        </p>
      </div>
    </div>
  );
}
