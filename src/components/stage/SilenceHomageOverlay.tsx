import { useI18n } from '@/i18n';
import { useMindscapeStore } from '@/store/useMindscapeStore';

/**
 * 约翰·凯奇《4分33秒》静默礼赞负空间手记（SilenceHomageOverlay）— 五语 + ButTaiwan 字族
 */
export function SilenceHomageOverlay() {
  const { t } = useI18n();
  const isDeepSilence = useMindscapeStore((state) => state.isDeepSilence);
  const isNoumenalView = useMindscapeStore((state) => state.isNoumenalView);

  return (
    <aside
      data-silence-homage="true"
      data-silence-active={isDeepSilence ? 'true' : 'false'}
      aria-live="polite"
      aria-hidden={!isDeepSilence}
      className={`pointer-events-none fixed left-[clamp(20px,2.8vw,44px)] z-35 max-w-[min(88vw,620px)] transition-all duration-[1400ms] ease-out select-none ${
        isNoumenalView
          ? 'bottom-[clamp(185px,24vh,260px)]'
          : 'bottom-[clamp(96px,13vh,156px)]'
      } ${isDeepSilence ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'}`}
    >
      <div
        className="relative flex flex-col items-start gap-2.5 px-8 py-7 backdrop-blur-md"
        style={{
          background:
            'radial-gradient(ellipse at 34% 50%, rgba(7, 7, 9, 0.94) 0%, rgba(7, 7, 9, 0.78) 54%, rgba(7, 7, 9, 0) 94%)',
          maskImage:
            'radial-gradient(ellipse at 36% 50%, rgba(0,0,0,1) 52%, rgba(0,0,0,0.82) 74%, rgba(0,0,0,0) 98%)',
          WebkitMaskImage:
            'radial-gradient(ellipse at 36% 50%, rgba(0,0,0,1) 52%, rgba(0,0,0,0.82) 74%, rgba(0,0,0,0) 98%)',
        }}
      >
        <div className="font-hud-mono flex items-center gap-2.5 text-[13px] tracking-[0.18em] text-[#EDEBE4]/78">
          <span className="h-1.5 w-1.5 rounded-full bg-[#EDEBE4]/78" aria-hidden="true" />
          <span>{t.editorial.silenceHomage.eyebrow}</span>
        </div>

        <p className="type-body font-zh-display font-light tracking-[0.1em] text-[#EDEBE4]/96">
          {t.editorial.silenceHomage.primary}
        </p>

        <p className="type-companion-latin font-hand text-[#EDEBE4]/82">
          {t.editorial.silenceHomage.companion}
        </p>

        <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#F2B872]/84">
          {t.editorial.silenceHomage.attribution}
        </span>
      </div>
    </aside>
  );
}
