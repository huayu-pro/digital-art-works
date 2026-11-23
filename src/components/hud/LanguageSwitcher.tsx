import { LOCALE_OPTIONS, useI18n } from '@/i18n';
import { useMindscapeStore } from '@/store/useMindscapeStore';

/**
 * 极简悬浮五语切换器（LanguageSwitcher）
 * - 零矩形外框、零胶囊底板，仅以空气感文字刻度 `简 · 繁 · 日 · EN · FR` 悬浮于视口右上方
 * - 激活语种自带细微光点锚点与发丝底线，字号严格 >= 13px，默态不透明度 >= 0.70
 */
export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const mode = useMindscapeStore((state) => state.mode);

  const activeAccent =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#EDEBE4'
        : '#F2B872';

  return (
    <div
      role="group"
      aria-label={t.hud.languageSwitcherAria}
      data-language-switcher="true"
      data-no-ignite="true"
      className="scrim-floating inline-flex items-center gap-1.5 sm:gap-2"
    >
      {LOCALE_OPTIONS.map((option, idx) => {
        const isActive = locale === option.code;
        return (
          <span key={option.code} className="inline-flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              data-cursor="interactive"
              data-locale-option={option.code}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                setLocale(option.code);
              }}
              aria-pressed={isActive}
              aria-label={option.nativeName}
              title={option.nativeName}
              className="group relative inline-flex cursor-pointer items-center gap-1 py-0.5 font-hud-mono text-[13px] tracking-[0.12em] transition-all duration-300 focus:outline-none focus-visible:text-[#F2B872]"
              style={{
                color: isActive ? '#EDEBE4' : 'rgba(237, 235, 228, 0.72)',
                textShadow: '0 2px 12px rgba(7, 7, 9, 0.92)',
              }}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: activeAccent,
                    boxShadow: `0 0 8px ${activeAccent}`,
                  }}
                />
              )}
              <span
                className={
                  isActive
                    ? 'font-medium text-[#EDEBE4]'
                    : 'transition-colors duration-300 group-hover:text-[#EDEBE4]'
                }
              >
                {option.shortLabel}
              </span>
              {/* 激活态发丝微光底线 */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-0 -bottom-0.5 left-0 h-px transition-opacity duration-300"
                style={{
                  opacity: isActive ? 0.92 : 0,
                  background: `linear-gradient(90deg, transparent 0%, ${activeAccent} 50%, transparent 100%)`,
                }}
              />
            </button>
            {idx < LOCALE_OPTIONS.length - 1 && (
              <span
                aria-hidden="true"
                className="select-none text-[13px] text-[#EDEBE4]/28"
              >
                ·
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}
