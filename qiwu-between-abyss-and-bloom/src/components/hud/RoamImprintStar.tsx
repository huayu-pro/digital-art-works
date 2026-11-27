import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useMindscapeStore } from '@/store/useMindscapeStore';

/**
 * 桌面视口右侧画布边缘的「本次漫游微光星点（RoamImprintStar）」（去方框化 + 五语重构）：
 * - 展开浮签去除生硬矩形边框，改为边缘径向羽化消融的暗房诗笺
 */
export function RoamImprintStar() {
  const { t } = useI18n();
  const roamImprint = useMindscapeStore((state) => state.roamImprint);
  const setTensionLocked = useMindscapeStore((state) => state.setTensionLocked);
  const returnToLiminal = useMindscapeStore((state) => state.returnToLiminal);
  const [pinnedOpen, setPinnedOpen] = useState(false);

  if (!roamImprint) {
    return null;
  }

  const fragment =
    t.fragments[roamImprint.fragmentId] ?? Object.values(t.fragments)[0];
  const starAccent =
    roamImprint.capturedMode === 'BLOOM'
      ? '#FF441A'
      : roamImprint.capturedMode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const handleReturnLiminal = () => {
    setTensionLocked(false);
    returnToLiminal();
    setPinnedOpen(false);
  };

  return (
    <aside
      aria-label={t.hud.imprintStar.aria}
      data-no-ignite="true"
      data-roam-imprint-star="true"
      className="pointer-events-none fixed right-3.5 z-40 hidden -translate-y-1/2 items-center sm:flex md:right-6"
      style={{ top: `${roamImprint.edgeYPercent}%` }}
    >
      <div className="flex flex-row-reverse items-center">
        <button
          type="button"
          data-cursor="interactive"
          aria-expanded={pinnedOpen}
          aria-label={t.hud.imprintStar.buttonAria(roamImprint.sequence, fragment.primary)}
          onClick={() => setPinnedOpen((prev) => !prev)}
          className="peer pointer-events-auto relative flex cursor-pointer flex-col items-center gap-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]"
        >
          <span className="relative flex h-6 w-6 items-center justify-center">
            <span
              className="animate-qiwu-star-pulse absolute inset-0 rounded-full border"
              style={{
                borderColor: `${starAccent}66`,
                boxShadow: `0 0 16px ${starAccent}55`,
              }}
            />
            <svg
              viewBox="0 0 20 20"
              className="relative h-3.5 w-3.5 transition-transform duration-500 hover:rotate-45"
              aria-hidden="true"
            >
              <path
                d="M10 1.5 L11.4 8.6 L18.5 10 L11.4 11.4 L10 18.5 L8.6 11.4 L1.5 10 L8.6 8.6 Z"
                fill={starAccent}
                fillOpacity="0.92"
              />
              <circle cx="10" cy="10" r="1.4" fill="#EDEBE4" />
            </svg>
          </span>

          <span
            className="vertical-rl-sideways font-hud-mono text-[13px] tracking-[0.2em] text-[#EDEBE4]/78 transition-colors duration-300 hover:text-[#F2B872]"
            style={{ textShadow: '0 1px 10px rgba(7, 7, 9, 0.9)' }}
          >
            ✦ {String(roamImprint.sequence).padStart(2, '0')}
          </span>
        </button>

        {/* 无框羽化暗房诗笺（零矩形描边，以径向柔罩悬浮） */}
        <div
          className={`mr-4 w-80 px-6 py-5 text-left backdrop-blur-md transition-all duration-500 ${
            pinnedOpen
              ? 'pointer-events-auto translate-x-0 opacity-100'
              : 'pointer-events-none translate-x-2 opacity-0 peer-hover:pointer-events-auto peer-hover:translate-x-0 peer-hover:opacity-100 hover:pointer-events-auto hover:translate-x-0 hover:opacity-100'
          }`}
          style={{
            background:
              'radial-gradient(ellipse at 54% 48%, rgba(7,7,9,0.94) 0%, rgba(14,18,28,0.82) 64%, rgba(7,7,9,0) 100%)',
            maskImage:
              'radial-gradient(ellipse at 52% 50%, rgba(0,0,0,1) 60%, rgba(0,0,0,0.86) 80%, rgba(0,0,0,0) 100%)',
            WebkitMaskImage:
              'radial-gradient(ellipse at 52% 50%, rgba(0,0,0,1) 60%, rgba(0,0,0,0.86) 80%, rgba(0,0,0,0) 100%)',
          }}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2 pb-2">
            <span
              className="font-hud-mono text-[13px] tracking-[0.16em]"
              style={{ color: starAccent }}
            >
              ✦ {String(roamImprint.sequence).padStart(2, '0')} · {roamImprint.capturedTension.toFixed(2)}
            </span>
            <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/72">
              {roamImprint.stampTime}
            </span>
          </div>

          <p className="font-zh-display text-[17px] leading-relaxed tracking-[0.08em] text-[#EDEBE4]/96">
            {t.common.quoteOpen}
            {fragment.primary}
            {t.common.quoteClose}
          </p>
          <p className="font-hand mt-2 text-[15px] leading-relaxed tracking-[0.03em] text-[#EDEBE4]/76">
            {fragment.companion}
          </p>

          <div className="mt-3.5 flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              data-cursor="interactive"
              onClick={handleReturnLiminal}
              className="font-hud-mono inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.14em] text-[#F2B872] underline decoration-[#F2B872]/45 underline-offset-4 transition-colors hover:text-[#EDEBE4]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t.hud.imprintStar.returnLiminal}</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
