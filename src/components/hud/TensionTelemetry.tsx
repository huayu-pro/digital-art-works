import { type MouseEvent } from 'react';
import { Volume2, VolumeX, Wind } from 'lucide-react';
import { useI18n } from '@/i18n';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { breathSensorEngine } from '@/lib/breathSensorEngine';
import { useMindscapeStore } from '@/store/useMindscapeStore';
import { LanguageSwitcher } from './LanguageSwitcher';

/**
 * 右上角无框悬浮遥测刻度、五语切换器、声景/呼吸/本体剖面触发器（去方框化重构）：
 * - 彻底剥离厚重矩形边框盒子，改为无框空气感悬浮文字刻度 + 微光点锚点与细微发丝下划线
 * - 全面接入五语 i18n，所有可读字号严守 >= 13px，默态不透明度 >= 0.72
 */
export function TensionTelemetry() {
  const { t } = useI18n();
  const tension = useMindscapeStore((state) => state.tension);
  const mode = useMindscapeStore((state) => state.mode);
  const residuePole = useMindscapeStore((state) => state.residuePole);
  const soundEnabled = useMindscapeStore((state) => state.soundEnabled);
  const setSoundEnabled = useMindscapeStore((state) => state.setSoundEnabled);
  const isNoumenalView = useMindscapeStore((state) => state.isNoumenalView);
  const toggleNoumenalView = useMindscapeStore((state) => state.toggleNoumenalView);
  const gazePhase = useMindscapeStore((state) => state.gazePhase);
  const breathMode = useMindscapeStore((state) => state.breathMode);
  const breathPhase = useMindscapeStore((state) => state.breathPhase);
  const isDeepSilence = useMindscapeStore((state) => state.isDeepSilence);
  const breathError = useMindscapeStore((state) => state.breathError);

  const chronos = atmosphereBridge.chronos;
  const chronosCopy = t.chronos.epochs[chronos.epoch];

  const localizedModeFull =
    mode === 'LIMINAL' && residuePole !== 'NONE'
      ? t.common.liminalResidueLabels[residuePole]
      : t.common.modes[mode].fullLabel;
  const localizedShortTag = t.common.modes[mode].shortTag;

  const handleToggleSound = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    if (soundEnabled) {
      ambientAudioEngine.disable();
      setSoundEnabled(false);
    } else {
      const started = ambientAudioEngine.enable(tension);
      setSoundEnabled(started);
    }
  };

  const handleToggleBreath = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    breathSensorEngine.openConsentPrompt();
  };

  const handleEnableMic = async (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    await breathSensorEngine.enableMicrophone();
  };

  const handleEnableSpace = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    breathSensorEngine.enableSpaceSubstitute();
  };

  const breathStatusTag =
    breathPhase === 'inhaling'
      ? t.hud.breath.tags.inhale
      : breathPhase === 'exhaling'
        ? t.hud.breath.tags.exhale
        : isDeepSilence
          ? t.hud.breath.tags.silence
          : breathMode === 'mic-active'
            ? t.hud.breath.tags.sensing
            : breathMode === 'space-active'
              ? t.hud.breath.tags.space
              : breathMode === 'prompting'
                ? t.hud.breath.tags.consent
                : t.hud.breath.tags.dormant;

  const isBreathActive = breathMode === 'mic-active' || breathMode === 'space-active';
  const breathErrorText = breathError ? t.hud.breath.errors[breathError] : null;

  const formattedTension = tension.toFixed(2);
  const statusColor =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  return (
    <div
      data-no-ignite="true"
      className="pointer-events-auto fixed top-[clamp(20px,2.8vw,44px)] right-[clamp(20px,2.8vw,44px)] z-40 flex max-w-[calc(100vw-138px)] flex-col items-end gap-2 sm:max-w-none"
    >
      {/* 主无框悬浮遥测条 + 五语切换器 */}
      <div
        data-tension-telemetry-bar="true"
        className="scrim-floating flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 py-0.5 sm:gap-x-4"
        title={localizedModeFull}
        style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.94)' }}
      >
        {/* 五语无框刻度切换器：简 · 繁 · 日 · EN · FR */}
        <LanguageSwitcher />

        <span
          className="hidden h-3 w-px bg-[#EDEBE4]/22 sm:inline-block"
          aria-hidden="true"
        />

        {/* 实时张力读数 */}
        <div className="font-hud-mono flex items-center gap-1.5 text-[13px] tracking-[0.1em] text-[#EDEBE4] sm:gap-2 sm:tracking-[0.16em]">
          <span
            className="animate-qiwu-breathe inline-block h-1.5 w-1.5 rounded-full transition-colors duration-500"
            style={{
              backgroundColor: statusColor,
              boxShadow: `0 0 10px ${statusColor}`,
            }}
            aria-hidden="true"
          />
          <span className="font-medium text-[#EDEBE4]">{formattedTension}</span>
          <span className="hidden text-[#EDEBE4]/38 sm:inline">/</span>
          <span
            className="transition-colors duration-500"
            style={{ color: mode === 'BLOOM' ? '#F2B872' : statusColor }}
          >
            {localizedShortTag}
          </span>
        </div>

        <span
          className="hidden h-3 w-px bg-[#EDEBE4]/22 sm:inline-block"
          aria-hidden="true"
        />

        {/* 无框声景开关 */}
        <button
          type="button"
          data-cursor="interactive"
          onClick={handleToggleSound}
          aria-pressed={soundEnabled}
          aria-label={soundEnabled ? t.hud.sound.disableAria : t.hud.sound.enableAria}
          className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.08em] transition-colors duration-300 hover:text-[#EDEBE4] sm:tracking-[0.14em]"
          style={{
            color: soundEnabled ? '#F2B872' : 'rgba(237, 235, 228, 0.78)',
          }}
        >
          {soundEnabled ? (
            <Volume2 className="h-3.5 w-3.5 text-[#F2B872]" strokeWidth={1.5} />
          ) : (
            <VolumeX className="h-3.5 w-3.5 text-[#EDEBE4]/65" strokeWidth={1.5} />
          )}
          <span className="hidden md:inline">
            {soundEnabled ? t.hud.sound.awake : t.hud.sound.silent}
          </span>
        </button>

        <span
          className="hidden h-3 w-px bg-[#EDEBE4]/22 sm:inline-block"
          aria-hidden="true"
        />

        {/* 无框具身呼吸感知 */}
        <button
          type="button"
          data-breath-trigger="true"
          data-breath-mode={breathMode}
          data-cursor="interactive"
          onClick={handleToggleBreath}
          aria-pressed={isBreathActive}
          aria-expanded={breathMode === 'prompting'}
          aria-label={isBreathActive ? t.hud.breath.disableAria : t.hud.breath.enableAria}
          title={t.hud.breath.title}
          className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.08em] transition-colors duration-300 hover:text-[#EDEBE4] sm:tracking-[0.14em]"
          style={{
            color:
              breathPhase === 'exhaling'
                ? '#FF441A'
                : isDeepSilence
                  ? '#EDEBE4'
                  : isBreathActive
                    ? '#F2B872'
                    : breathMode === 'prompting'
                      ? '#EDEBE4'
                      : 'rgba(237, 235, 228, 0.78)',
          }}
        >
          <Wind
            className="h-3.5 w-3.5 transition-colors duration-300"
            style={{ color: isBreathActive ? '#F2B872' : 'rgba(237, 235, 228, 0.65)' }}
            strokeWidth={1.5}
          />
          <span className="hidden sm:inline">
            {t.hud.breath.prefix} · {breathStatusTag}
          </span>
        </button>

        <span
          className="hidden h-3 w-px bg-[#EDEBE4]/22 sm:inline-block"
          aria-hidden="true"
        />

        {/* 康德式“本体剖面视界” 建筑剖面准星触发器 ⌖（快捷键 X / Shift+B） */}
        <button
          type="button"
          data-noumenal-trigger="true"
          data-cursor="interactive"
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            toggleNoumenalView();
          }}
          aria-pressed={isNoumenalView}
          aria-label={isNoumenalView ? t.hud.noumenal.exitAria : t.hud.noumenal.enterAria}
          title={t.hud.noumenal.title}
          className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.08em] transition-colors duration-300 hover:text-[#EDEBE4] sm:tracking-[0.14em]"
          style={{
            color: isNoumenalView ? '#FF441A' : 'rgba(237, 235, 228, 0.76)',
          }}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
            className="h-[13px] w-[13px] shrink-0"
          >
            <circle cx="6" cy="6" r="3.6" stroke="currentColor" strokeWidth="1" />
            <line x1="6" y1="0.5" x2="6" y2="11.5" stroke="currentColor" strokeWidth="1" />
            <line x1="0.5" y1="6" x2="11.5" y2="6" stroke="currentColor" strokeWidth="1" />
          </svg>
          {isNoumenalView && (
            <span className="text-[13px] text-[#FF441A]">{t.hud.noumenal.badge}</span>
          )}
        </button>
      </div>

      {/* 发丝底线微光装饰 */}
      <span
        aria-hidden="true"
        className="hidden h-px w-64 sm:block"
        style={{
          background: `linear-gradient(270deg, ${statusColor}66 0%, rgba(237,235,228,0.16) 55%, transparent 100%)`,
        }}
      />

      {/* 心境完整注脚 + Chronos 本地真实时辰天文刻度 + 现象学凝视相位（>= 13px） */}
      <div
        className="font-hud-mono hidden items-center gap-2.5 text-[13px] tracking-[0.14em] text-[#EDEBE4]/82 md:flex"
        style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.94)' }}
      >
        <span>{localizedModeFull}</span>
        <span className="text-[#EDEBE4]/38">·</span>
        <span className="text-[#F2B872]/88">
          {chronosCopy.solarCode} ({chronosCopy.epochLabel})
        </span>
        {gazePhase !== 'neutral' && (
          <>
            <span className="text-[#EDEBE4]/38">·</span>
            <span
              style={{
                color: gazePhase === 'agitated' ? '#FF441A' : '#F2B872',
              }}
            >
              {gazePhase === 'agitated' ? t.hud.gaze.dispersion : t.hud.gaze.still}
            </span>
          </>
        )}
      </div>

      {/* 无框状态微注：展示空格替身引导或授权回退说明 */}
      {breathMode !== 'prompting' && (breathErrorText || isBreathActive) && (
        <div
          data-breath-hint="true"
          className="font-hud-mono hidden items-center gap-2 text-[13px] tracking-[0.12em] text-[#EDEBE4]/78 sm:flex"
          style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.94)' }}
        >
          <span>
            {breathErrorText
              ? breathErrorText
              : breathMode === 'space-active'
                ? t.hud.breath.spaceHint
                : t.hud.breath.micHint}
          </span>
        </div>
      )}

      {/* 极简半透明无框隐私微提示（边缘羽化消融） */}
      {breathMode === 'prompting' && (
        <div
          role="region"
          aria-label={t.hud.breath.consentAria}
          data-breath-consent="true"
          className="relative mt-1 flex w-[min(90vw,480px)] flex-col items-end gap-3 px-6 py-5 text-right backdrop-blur-md sm:px-7 sm:py-6"
          style={{
            background:
              'radial-gradient(ellipse at 65% 48%, rgba(7, 7, 9, 0.96) 0%, rgba(14, 18, 28, 0.84) 58%, rgba(7, 7, 9, 0) 96%)',
            maskImage:
              'radial-gradient(ellipse at 62% 50%, rgba(0,0,0,1) 56%, rgba(0,0,0,0.85) 76%, rgba(0,0,0,0) 99%)',
            WebkitMaskImage:
              'radial-gradient(ellipse at 62% 50%, rgba(0,0,0,1) 56%, rgba(0,0,0,0.85) 76%, rgba(0,0,0,0) 99%)',
          }}
        >
          <span
            aria-hidden="true"
            className="h-px w-full bg-gradient-to-l from-[#F2B872]/55 via-[#EDEBE4]/20 to-transparent"
          />
          <p className="font-zh-body text-[14.5px] leading-[1.7] tracking-[0.04em] text-[#EDEBE4]/94">
            {t.hud.breath.consentBody}
          </p>
          <p className="font-hud-mono text-[13px] tracking-[0.12em] text-[#EDEBE4]/72">
            {t.hud.breath.consentSub}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 pt-1">
            <button
              type="button"
              data-breath-enable-mic="true"
              data-cursor="interactive"
              onClick={(e) => void handleEnableMic(e)}
              className="font-hud-mono cursor-pointer text-[13px] tracking-[0.14em] text-[#F2B872] underline decoration-[#F2B872]/45 underline-offset-4 transition-colors hover:text-[#EDEBE4]"
            >
              {t.hud.breath.enableMic}
            </button>
            <button
              type="button"
              data-breath-enable-space="true"
              data-cursor="interactive"
              onClick={handleEnableSpace}
              className="font-hud-mono cursor-pointer text-[13px] tracking-[0.14em] text-[#EDEBE4]/82 transition-colors hover:text-[#F2B872]"
            >
              {t.hud.breath.enableSpace}
            </button>
            <button
              type="button"
              data-breath-dismiss="true"
              data-cursor="interactive"
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                breathSensorEngine.closeConsentPrompt();
              }}
              className="font-hud-mono cursor-pointer text-[13px] tracking-[0.14em] text-[#9BA0AB] transition-colors hover:text-[#EDEBE4]"
            >
              {t.hud.breath.dismiss}
            </button>
          </div>
          <span
            aria-hidden="true"
            className="h-px w-3/4 bg-gradient-to-l from-[#EDEBE4]/22 via-[#EDEBE4]/10 to-transparent"
          />
        </div>
      )}
    </div>
  );
}
