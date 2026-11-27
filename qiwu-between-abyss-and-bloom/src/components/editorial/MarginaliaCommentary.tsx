import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import type { InterlinearGlossSpec, MarginaliaNoteSpec } from '@/data/fragments';
import { useI18n } from '@/i18n';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';

export interface InterlinearGlossProps {
  gloss: InterlinearGlossSpec;
  className?: string;
}

type GlossKey =
  | 'hero-threshold'
  | 'plates-clarity'
  | 'plates-ledger'
  | 'sandbox-gravity'
  | 'rings-unfinished'
  | 'colophon-seal';

type MarginaliaKey =
  | 'marginalia-act-1'
  | 'marginalia-act-2'
  | 'marginalia-act-3'
  | 'marginalia-act-4';

/**
 * 宋版书「双行夹注」（InterlinearGloss）— 芫荽手写体 Iansui + 五语自适应排印
 * - 东亚语境保留古典双行竖排夹注；英法语境转为纤雅横排括号手札，严守 >= 13px 底线
 */
export function InterlinearGloss({ gloss, className = '' }: InterlinearGlossProps) {
  const { locale, t } = useI18n();
  const isEastAsian = locale === 'zh-Hans' || locale === 'zh-Hant' || locale === 'ja';
  const localized = t.editorial.glosses[gloss.id as GlossKey];
  const rightLine = localized?.rightLine ?? gloss.rightLine;
  const leftLine = localized?.leftLine ?? gloss.leftLine;

  return (
    <aside
      data-interlinear-gloss={gloss.id}
      aria-label={t.editorial.glossAria(rightLine, leftLine)}
      className={`group inline-flex items-stretch gap-1.5 align-middle text-[#EDEBE4]/74 transition-opacity duration-500 hover:text-[#EDEBE4]/96 ${className}`}
    >
      <svg
        width="8"
        height="100%"
        viewBox="0 0 8 64"
        preserveAspectRatio="none"
        className="h-auto w-2 shrink-0 self-stretch text-[#F2B872]/60 transition-colors duration-500 group-hover:text-[#F2B872]/92"
        aria-hidden="true"
      >
        <path
          d="M 7 1 L 2 4 L 2 28 L 0.5 32 L 2 36 L 2 60 L 7 63"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.8"
        />
      </svg>

      <div
        className={`font-hand flex flex-col justify-center gap-1 py-0.5 text-[14px] leading-[1.45] ${
          isEastAsian
            ? 'vertical-rl max-h-[10.5rem] tracking-[0.14em]'
            : 'max-w-[240px] tracking-[0.03em]'
        }`}
      >
        <span>{rightLine}</span>
        <span className="text-[#F2B872]/86">{leftLine}</span>
      </div>

      <svg
        width="8"
        height="100%"
        viewBox="0 0 8 64"
        preserveAspectRatio="none"
        className="h-auto w-2 shrink-0 self-stretch text-[#F2B872]/60 transition-colors duration-500 group-hover:text-[#F2B872]/92"
        aria-hidden="true"
      >
        <path
          d="M 1 1 L 6 4 L 6 28 L 7.5 32 L 6 36 L 6 60 L 1 63"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.8"
        />
      </svg>
    </aside>
  );
}

export interface MarginaliaRailProps {
  note: MarginaliaNoteSpec;
  className?: string;
}

/**
 * 宋版书「反向视差眉批」（MarginaliaRail）— 芫荽手写体 + 五语适配 + 无窄框
 */
export function MarginaliaRail({ note, className = '' }: MarginaliaRailProps) {
  const { t } = useI18n();
  const railRef = useRef<HTMLDivElement | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const localized = t.editorial.marginalia[note.id as MarginaliaKey];
  const code = localized?.code ?? note.romanCode;
  const primary = localized?.primary ?? note.zh;
  const companion = localized?.companion ?? note.en;

  useEffect(() => {
    let smoothOffset = 0;

    const reset = () => {
      smoothOffset = 0;
      if (railRef.current) {
        railRef.current.style.transform = '';
      }
    };

    const tick = (_time: number, deltaTime: number) => {
      const el = railRef.current;
      if (!el) return;

      if (atmosphereBridge.reducedMotion || window.innerWidth < 1280) {
        if (Math.abs(smoothOffset) > 0.01) reset();
        return;
      }

      const parent = el.parentElement;
      if (!parent) return;

      const rect = parent.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const centerRatio = clamp((rect.top + rect.height * 0.5 - vh * 0.5) / vh, -1.2, 1.2);
      const targetOffset = note.side === 'right' ? centerRatio * -54 : centerRatio * 42;

      const dt = clamp(deltaTime / 1000, 0.004, 0.05);
      smoothOffset += (targetOffset - smoothOffset) * (1 - Math.exp(-8.0 * dt));

      if (Math.abs(smoothOffset) > 0.1) {
        el.style.transform = `translate3d(0, ${smoothOffset.toFixed(2)}px, 0)`;
      } else if (el.style.transform) {
        el.style.transform = '';
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      reset();
    };
  }, [note.side]);

  const isVermilion = note.tone === 'vermilion';
  const accentStroke = isVermilion ? 'rgba(255, 68, 26, 0.58)' : 'rgba(155, 160, 171, 0.5)';
  const accentText = isVermilion ? 'text-[#FF441A]' : 'text-[#EDEBE4]/74';

  return (
    <div
      ref={railRef}
      data-marginalia-rail={note.id}
      data-no-ignite="true"
      aria-label={t.editorial.marginaliaAria(primary)}
      className={`relative z-20 mt-4 flex flex-col will-change-transform ${
        note.side === 'right' ? 'items-end pr-2 md:pr-44' : 'items-start sm:pl-12 lg:pl-14'
      } ${className}`}
    >
      <button
        type="button"
        data-cursor="interactive"
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen((prev) => !prev)}
        className={`font-hud-mono inline-flex cursor-pointer items-center gap-2 border-b border-[var(--hairline-color)] pb-1 text-[13px] tracking-[0.16em] transition-colors hover:text-[#F2B872] ${accentText}`}
      >
        <span
          className="inline-block h-2 w-2 rotate-45 border border-current"
          aria-hidden="true"
        />
        <span>{mobileOpen ? t.editorial.marginaliaMobileClose : code}</span>
      </button>

      {mobileOpen && (
        <div
          className={`mt-2.5 max-w-md py-2.5 backdrop-blur-md ${
            note.side === 'right'
              ? 'border-r pr-4 text-right'
              : 'border-l pl-4 text-left'
          }`}
          style={{
            borderColor: accentStroke,
            background:
              note.side === 'right'
                ? 'linear-gradient(270deg, rgba(7,7,9,0.84) 0%, rgba(7,7,9,0.42) 78%, rgba(7,7,9,0) 100%)'
                : 'linear-gradient(90deg, rgba(7,7,9,0.84) 0%, rgba(7,7,9,0.42) 78%, rgba(7,7,9,0) 100%)',
          }}
        >
          <p className="font-hand text-[15.5px] leading-relaxed tracking-[0.05em] text-[#EDEBE4]/92">
            {primary}
          </p>
          <p className="font-zh-body mt-1 text-[16px] italic leading-snug text-[#EDEBE4]/76">
            {companion}
          </p>
        </div>
      )}
    </div>
  );
}
