import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { CalligraphicHeroMark } from '@/components/editorial/CalligraphicHeroMark';
import { LiquidTypography } from '@/components/editorial/LiquidTypography';
import {
  InterlinearGloss,
  MarginaliaRail,
} from '@/components/editorial/MarginaliaCommentary';
import { QuantumGazeFragment } from '@/components/editorial/QuantumGazeFragment';
import { SousRatureText } from '@/components/editorial/SousRatureText';
import { NoumenalArchitectNote } from '@/components/stage/NoumenalBlueprintOverlay';
import { RaymarchedMonolith } from '@/components/stage/RaymarchedMonolith';
import {
  INTERLINEAR_GLOSSES,
  MARGINALIA_NOTES,
  SOUS_RATURE_PAIRS,
} from '@/data/fragments';
import { useI18n } from '@/i18n';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { resolveChronosProfile, type ChronosProfile } from '@/lib/chronosResonance';
import { useMindscapeStore } from '@/store/useMindscapeStore';

/**
 * 第一幕 · 临界之境（Hero: 100svh 全出血对角张力重构）
 * - 废除居中窄框感：主舞台 94vw~100vw，定制手写艺术字图腾（88px~184px）+ 边缘裁切巨幅背景衬字
 * - 杂志级流体字阶 + 五语自适应竖/横排 + ButTaiwan 源流/源云/芫荽/源石全字族
 */
export function HeroThreshold() {
  const { locale, t } = useI18n();
  const tension = useMindscapeStore((state) => state.tension);
  const mode = useMindscapeStore((state) => state.mode);
  const holdPhase = useMindscapeStore((state) => state.holdPhase);
  const isTensionLocked = useMindscapeStore((state) => state.isTensionLocked);
  const isDriftingToLiminal = useMindscapeStore((state) => state.isDriftingToLiminal);
  const hasTraversedExtremes = useMindscapeStore((state) => state.hasTraversedExtremes);
  const residuePole = useMindscapeStore((state) => state.residuePole);

  const [chronos, setChronos] = useState<ChronosProfile>(() => atmosphereBridge.chronos);

  const titleDriftRef = useRef<HTMLDivElement | null>(null);
  const monolithDriftRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncChronos = () => {
      const next = resolveChronosProfile();
      atmosphereBridge.chronos = next;
      setChronos(next);
    };
    syncChronos();
    const timer = window.setInterval(syncChronos, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let smoothDrift = 0;
    let smoothRefractX = 0;
    let smoothRefractY = 0;

    const resetTransforms = () => {
      smoothDrift = 0;
      smoothRefractX = 0;
      smoothRefractY = 0;
      if (titleDriftRef.current) titleDriftRef.current.style.transform = '';
      if (monolithDriftRef.current) monolithDriftRef.current.style.transform = '';
    };

    const tick = (_time: number, deltaTime: number) => {
      if (atmosphereBridge.reducedMotion) {
        if (
          Math.abs(smoothDrift) > 0.01 ||
          Math.abs(smoothRefractX) > 0.01 ||
          Math.abs(smoothRefractY) > 0.01
        ) {
          resetTransforms();
        }
        return;
      }

      const dt = Math.min(deltaTime / 1000, 0.05);
      const isDesktop = window.innerWidth >= 768;
      const actLocal = atmosphereBridge.actIndex === 0 ? atmosphereBridge.actLocalProgress : 1;

      const targetDrift = isDesktop ? actLocal * -30 : 0;
      const targetRx = isDesktop ? (atmosphereBridge.mouseX - 0.5) * 12 : 0;
      const targetRy = isDesktop
        ? (atmosphereBridge.mouseY - 0.5) * 9 + actLocal * 14 + atmosphereBridge.scrollVelocity * 6
        : 0;

      const lerpFactor = 1 - Math.exp(-8.0 * dt);
      smoothDrift += (targetDrift - smoothDrift) * lerpFactor;
      smoothRefractX += (targetRx - smoothRefractX) * lerpFactor;
      smoothRefractY += (targetRy - smoothRefractY) * lerpFactor;

      if (titleDriftRef.current) {
        titleDriftRef.current.style.transform =
          Math.abs(smoothDrift) > 0.05
            ? `translate3d(0, ${smoothDrift.toFixed(2)}px, 0)`
            : '';
      }

      if (monolithDriftRef.current) {
        monolithDriftRef.current.style.transform = `translate3d(${smoothRefractX.toFixed(2)}px, ${smoothRefractY.toFixed(2)}px, 0)`;
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      resetTransforms();
    };
  }, []);

  const isCharging = holdPhase === 'charging';
  const isIgnited = holdPhase === 'ignited';
  const isEastAsian = locale === 'zh-Hans' || locale === 'zh-Hant' || locale === 'ja';
  const chronosCopy = t.chronos.epochs[chronos.epoch];

  // 依据心境与是否踏入极区选取本地化诗句
  const whisperId =
    mode === 'ABYSS'
      ? 'qiwu-sink-weight'
      : mode === 'BLOOM'
        ? 'qiwu-unclasp-gravity'
        : hasTraversedExtremes
          ? 'qiwu-dusk-aftermath'
          : 'qiwu-dusk-042';
  const whisper =
    t.fragments[whisperId] ??
    t.fragments['qiwu-dusk-042'] ??
    Object.values(t.fragments)[0];

  const accentColor =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const isLiminalExposure = tension >= 0.34 && tension <= 0.52;
  const silverStateKey = isLiminalExposure
    ? hasTraversedExtremes
      ? 'TRACED'
      : 'UNFIXED'
    : tension < 0.34
      ? 'SUBMERGED'
      : 'RADIANT';

  const residueMeridianNote =
    residuePole !== 'NONE' ? t.act1.residueMeridian[residuePole] : '';

  const modeFootnote =
    mode === 'LIMINAL' && hasTraversedExtremes
      ? t.act1.modeFootnotes.aftermath
      : `${tension.toFixed(2)} // ${
          mode === 'ABYSS'
            ? t.act1.modeFootnotes.abyss
            : mode === 'BLOOM'
              ? t.act1.modeFootnotes.bloom
              : t.act1.modeFootnotes.liminal
        }`;

  const rightCoordMode =
    mode === 'ABYSS'
      ? t.act1.rightCoordModes.abyss
      : mode === 'BLOOM'
        ? t.act1.rightCoordModes.bloom
        : hasTraversedExtremes
          ? t.act1.rightCoordModes.aftermath
          : t.act1.rightCoordModes.liminal;

  const bottomPrompt = isCharging
    ? t.act1.bottomPrompts.charging
    : isIgnited
      ? isTensionLocked
        ? {
            primary: t.act1.bottomPrompts.ignitedLocked.primary,
            sub: t.act1.bottomPrompts.ignitedLocked.sub(tension.toFixed(2)),
          }
        : {
            primary: t.act1.bottomPrompts.ignited.primary,
            sub: t.act1.bottomPrompts.ignited.sub(tension.toFixed(2)),
          }
      : isDriftingToLiminal
        ? {
            primary: t.act1.bottomPrompts.drifting.primary,
            sub: t.act1.bottomPrompts.drifting.sub(tension.toFixed(2)),
          }
        : t.act1.bottomPrompts.idle;

  const bleedGlyph = locale === 'zh-Hans' ? '栖' : locale === 'zh-Hant' || locale === 'ja' ? '棲' : 'Q';

  return (
    <section
      id="act-threshold"
      data-act-index={0}
      aria-label={t.act1.ariaLabel}
      className="relative flex min-h-[100svh] w-full max-w-none flex-col justify-between overflow-x-clip px-[var(--stage-gutter)] pt-24 pb-24 sm:pt-28 sm:pb-20 md:pt-24 md:pb-16"
    >
      {/* 全出血边缘裁切巨幅背景衬字（主动溢出左右视口边界，彻底打破居中窄框感） */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -left-[6vw] z-0 select-none opacity-[0.045] transition-opacity duration-700"
      >
        <span className="font-zh-display block text-[clamp(18rem,44vw,42rem)] leading-[0.82] font-light text-[#EDEBE4]">
          {bleedGlyph}
        </span>
      </div>

      {/* 右缘裁切巨幅光影斜笔（与左上主标形成对角全幅张力） */}
      <svg
        aria-hidden="true"
        viewBox="0 0 600 900"
        fill="none"
        className="pointer-events-none absolute top-0 -right-[8vw] z-0 hidden h-full w-[38vw] opacity-25 md:block"
      >
        <path
          d="M 560 -40 C 420 220, 260 440, 120 940"
          stroke={accentColor}
          strokeOpacity="0.34"
          strokeWidth="1"
        />
        <path
          d="M 620 90 C 440 310, 310 520, 200 940"
          stroke="#EDEBE4"
          strokeOpacity="0.14"
          strokeWidth="0.75"
          strokeDasharray="10 14"
        />
      </svg>

      {/* 策展式错位坐标 A：左上负空间非对称坐标组 + Chronos 昼夜天文潮汐读数 */}
      <div
        data-curatorial-coord="top-left"
        data-chronos-epoch={chronos.epoch}
        className="pointer-events-none relative z-10 flex flex-col items-start gap-1.5 pt-2 sm:pl-12 lg:pl-14"
        style={{ textShadow: '0 2px 16px rgba(7, 7, 9, 0.92)' }}
      >
        <div className="font-hud-mono flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] tracking-[0.18em] text-[#EDEBE4]/88">
          <span>{t.act1.eyebrow}</span>
          <span className="text-[#F2B872]/90">
            {chronosCopy.solarCode} · {chronos.localTimeStr}
          </span>
        </div>
        <div className="font-hud-mono flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] tracking-[0.16em] text-[#EDEBE4]/74">
          <span>
            {tension.toFixed(2)} · {t.common.modes[mode].shortTag}
          </span>
          <span className="hidden text-[#F2B872]/86 sm:inline">
            {t.act1.silverPrefix} // {t.act1.silverStates[silverStateKey]}
          </span>
          <span className="hidden text-[#EDEBE4]/72 md:inline">
            {chronosCopy.epochLabel} ({chronos.solarAltitudeLabel})
          </span>
        </div>

        <NoumenalArchitectNote fig="FIG.01" className="mt-3" />
      </div>

      {/* 策展式错位坐标 C：左下负空间对角平衡铭文 + 芫荽手札潮汐语 */}
      <div
        aria-hidden="true"
        data-curatorial-coord="bottom-left"
        className="pointer-events-none absolute bottom-6 left-[var(--stage-gutter)] z-10 hidden max-w-[44vw] flex-col items-start gap-1 sm:pl-12 lg:pl-14 md:flex"
        style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.92)' }}
      >
        <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/72">
          {t.act1.meridianBase}
          {residueMeridianNote}
        </span>
        <span className="font-hand text-[16px] tracking-[0.06em] text-[#F2B872]/86">
          {t.act1.chronosPrefix} · {chronosCopy.epochLabel} — {chronosCopy.whisper}
        </span>
      </div>

      {/* 主舞台：全幅 94vw~100vw 对角张力构图 */}
      <div className="relative z-10 my-auto grid w-full grid-cols-1 items-center gap-8 py-4 sm:pl-11 md:grid-cols-12 md:gap-5 md:py-2 lg:pl-14">
        {/* 左上核心区：定制手写艺术字图腾（88px~184px）+ 大气诗意副标 + 芫荽手写批注 */}
        <div
          ref={titleDriftRef}
          className="flex flex-col items-start gap-5 md:col-span-5 md:col-start-1 md:-mt-14 will-change-transform"
        >
          <div className="scrim-editorial flex flex-col items-start gap-5">
            <LiquidTypography
              variant="ink"
              maxScale={12}
              hoverSensitivity={0.82}
              tensionSensitivity={0.75}
              seed={11}
              className="-ml-2 p-1"
            >
              <CalligraphicHeroMark mode={mode} tension={tension} />
            </LiquidTypography>

            {/* 副标与左翼手写批注（东亚语境呈舒展竖/横韵律，拉丁语境自然杂志横排） */}
            <div
              className={`flex items-start gap-5 ${
                isEastAsian ? 'flex-row' : 'flex-col'
              }`}
            >
              <span
                className={`block transition-colors duration-700 ${
                  isEastAsian ? 'mt-1.5 h-24 w-px sm:h-28' : 'h-px w-20'
                }`}
                style={{ backgroundColor: `${accentColor}88` }}
                aria-hidden="true"
              />
              <div className="flex flex-col gap-3">
                <p className="type-subtitle font-zh-display font-light tracking-[0.14em] text-[#EDEBE4]/95">
                  {t.act1.verticalSubtitle}
                </p>
                <p className="type-hand font-hand max-w-xl text-[#EDEBE4]/80">
                  {t.act1.leftWingNote}
                </p>
              </div>
              {isEastAsian && (
                <InterlinearGloss
                  gloss={INTERLINEAR_GLOSSES['hero-threshold']}
                  className="hidden pt-1 xl:inline-flex"
                />
              )}
            </div>
          </div>

          {/* 清晰策展注脚（去狭框限制，全宽舒展） */}
          <div
            className="flex flex-col gap-2 pl-0.5"
            style={{ textShadow: '0 2px 12px rgba(7, 7, 9, 0.92)' }}
          >
            <div className="flex items-center gap-3">
              <span
                className="h-px w-8 transition-colors duration-500"
                style={{ backgroundColor: `${accentColor}aa` }}
                aria-hidden="true"
              />
              <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/86">
                {modeFootnote}
              </span>
            </div>
            <p className="scrim-editorial font-hand hidden max-w-xl text-[16px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]/78 lg:block">
              {chronosCopy.whisper}
            </p>
          </div>
        </div>

        {/* 中央光学雕塑锚点：「栖梧之核 / The Liminal Stone」（体量放大至 360~420px） */}
        <div
          ref={monolithDriftRef}
          className="relative mx-auto flex w-full items-center justify-center md:col-span-3 md:col-start-6 md:-mt-4 will-change-transform"
        >
          <RaymarchedMonolith className="h-[280px] w-[280px] sm:h-[340px] sm:w-[340px] lg:h-[400px] lg:w-[400px]" />
        </div>

        {/* 右下对角沉降区：杂志级大幅宣言诗句 + 凝视悖论抵抗 + 涂抹之下的书写 */}
        <div className="relative flex flex-col items-start md:col-span-4 md:col-start-9 md:-mt-12 md:pr-6 md:pb-24 lg:pr-10">
          <div className="mb-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span
              className="font-hud-mono text-[13px] tracking-[0.18em] transition-colors duration-500"
              style={{
                color: mode === 'BLOOM' ? '#F2B872' : accentColor,
                textShadow: '0 2px 14px rgba(7, 7, 9, 0.92)',
              }}
            >
              {rightCoordMode}
            </span>
            <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/72">
              // {chronosCopy.epochSub}
            </span>
          </div>

          <div className="relative w-full">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-8 -inset-y-6 rounded-full transition-opacity duration-500"
              style={{
                opacity: Math.max(0.24, Math.min(1, (tension - 0.32) / 0.56)),
                background:
                  'radial-gradient(ellipse at 48% 52%, rgba(7, 7, 9, 0.84) 0%, rgba(14, 19, 35, 0.62) 48%, rgba(7, 7, 9, 0) 82%)',
                filter: 'blur(14px)',
              }}
            />

            <LiquidTypography
              variant="mirage"
              maxScale={8.5}
              hoverSensitivity={0.78}
              tensionSensitivity={0.72}
              seed={29}
              className="-m-2 p-2"
            >
              <p
                className="optical-lens-difference font-zh-display relative leading-[1.12] font-light tracking-[0.025em] text-[#EDEBE4]"
                style={{
                  fontSize: 'calc(clamp(1.85rem, 2.95vw, 3.25rem) * var(--scale-heading-lang))',
                }}
              >
                {t.act1.heroStatementLines[0]}
                <br />
                {t.act1.heroStatementLines[1]}
              </p>
            </LiquidTypography>

            <p className="type-companion-latin font-hand mt-2 text-[#F2B872]/86">
              {t.act1.heroStatementCompanion}
            </p>
          </div>

          <span
            className="my-3.5 block h-px transition-all duration-700"
            style={{
              backgroundColor: accentColor,
              width: isIgnited ? '7.5rem' : isCharging ? '2.8rem' : '4.5rem',
            }}
            aria-hidden="true"
          />

          <div className="scrim-editorial w-full">
            <QuantumGazeFragment
              id="hero-gaze-paradox"
              coordinateCode={t.act1.gazeParadox.coord}
              zh={whisper.primary}
              en={whisper.companion}
              stillnessPoemZh={t.act1.gazeParadox.stillnessPrimary}
              stillnessPoemEn={t.act1.gazeParadox.stillnessCompanion}
            />
          </div>

          <div className="scrim-editorial mt-4 w-full">
            <SousRatureText pair={SOUS_RATURE_PAIRS['rature-sensitivity']} />
          </div>

          <NoumenalArchitectNote fig="FIG.02" align="right" className="mt-5 self-end" />
        </div>
      </div>

      {/* 第一幕反向视差眉批 */}
      <MarginaliaRail note={MARGINALIA_NOTES[0]} />

      {/* 底部中心展墙级呼吸铭文 */}
      <div className="relative z-10 flex flex-col items-center justify-center gap-2.5 pb-1 text-center">
        <div className="scrim-editorial flex flex-col items-center gap-1">
          <p
            className="font-zh-display text-[17px] tracking-[0.18em] transition-colors duration-300 sm:text-[18px]"
            style={{
              color: isIgnited
                ? '#FF441A'
                : isCharging
                  ? '#F2B872'
                  : 'var(--ink-primary)',
            }}
          >
            {bottomPrompt.primary}
          </p>
          <p className="font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/76">
            {bottomPrompt.sub}
          </p>
        </div>

        <span
          className="relative mt-1 block h-8 w-px overflow-hidden bg-[var(--hairline-color)]"
          aria-hidden="true"
        >
          <span
            className="animate-qiwu-descent absolute inset-x-0 top-0 h-full"
            style={{ backgroundColor: accentColor }}
          />
        </span>
      </div>
    </section>
  );
}
