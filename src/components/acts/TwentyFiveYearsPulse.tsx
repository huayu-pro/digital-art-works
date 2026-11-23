import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Compass } from 'lucide-react';
import { ArchivalColophon } from '@/components/acts/ArchivalColophon';
import { SensitivityWipeCard } from '@/components/acts/SensitivityWipeCard';
import { AleatoricPoemStele } from '@/components/editorial/AleatoricPoemStele';
import { CalligraphicChapterSeal } from '@/components/editorial/CalligraphicChapterSeal';
import {
  InterlinearGloss,
  MarginaliaRail,
} from '@/components/editorial/MarginaliaCommentary';
import { QuantumGazeFragment } from '@/components/editorial/QuantumGazeFragment';
import { SousRatureText } from '@/components/editorial/SousRatureText';
import { NoumenalArchitectNote } from '@/components/stage/NoumenalBlueprintOverlay';
import {
  HIDDEN_RING_WHISPERS,
  RECONCILIATION_FOLIOS,
  TREE_SEASONS,
  type HiddenRingWhisperSpec,
  type SeasonPulseItem,
} from '@/data/exhibition';
import {
  INTERLINEAR_GLOSSES,
  MARGINALIA_NOTES,
  SOUS_RATURE_PAIRS,
} from '@/data/fragments';
import { useI18n } from '@/i18n';
import { useInViewSleep } from '@/hooks/useInViewSleep';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import {
  buildFifteenTrees,
  buildFloatingMotes,
  renderFifteenTreesScene,
} from '@/lib/fifteenTreesEngine';
import { clamp, lerp } from '@/lib/math';
import { visitorConstellation } from '@/lib/visitorConstellation';
import { useMindscapeStore } from '@/store/useMindscapeStore';

interface TwentyFiveYearsPulseProps {
  onReturnTop: () => void;
}

function getSeasonIndexForYear(year: number): number {
  if (year < 7) return 0;
  if (year < 13) return 1;
  if (year < 19) return 2;
  return 3;
}

function polarPt(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeOpenRingArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  sweepDeg: number,
): string {
  const clampedSweep = clamp(sweepDeg, 12, 345);
  const start = polarPt(cx, cy, r, startDeg);
  const end = polarPt(cx, cy, r, startDeg + clampedSweep);
  const largeArc = clampedSweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * 无框悬浮廿五载季节光影日晷罗盘（彻底剥离旧矩形边框盒子）
 */
function SeasonalLightCompass({
  yearValue,
  season,
  activeWhisper,
  onSelectNodeYear,
}: {
  yearValue: number;
  season: SeasonPulseItem;
  activeWhisper: HiddenRingWhisperSpec | null;
  onSelectNodeYear: (year: number) => void;
}) {
  const { t } = useI18n();
  const seasonCopy = t.act4.seasons[season.id];
  const whisperCopy = activeWhisper
    ? t.act4.whispers[activeWhisper.year as 3 | 8 | 14 | 19 | 24]
    : null;

  const progress = clamp((yearValue - 1) / 24, 0, 1);
  const outerRot = -90 + progress * 270;
  const midRot = 45 - progress * 210;
  const innerRot = 160 + progress * 310;

  const outerSweep =
    season.id === 'winter'
      ? 215
      : season.id === 'spring'
        ? 255
        : season.id === 'summer'
          ? 295
          : 245;

  const continuousSolarDeg = lerp(23, 74, Math.sin(progress * Math.PI * 0.92 + 0.15));
  const beamAngleDeg = -145 + continuousSolarDeg * 1.15;
  const beamOrigin = polarPt(84, 84, 58, beamAngleDeg);
  const beamTarget = polarPt(84, 84, 18, beamAngleDeg + 180);

  return (
    <aside
      data-seasonal-compass="true"
      aria-label={t.act4.compass.aria}
      className="scrim-editorial flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8"
    >
      {/* 中心几何天文/年轮开合日晷 SVG（无方框，直接悬浮） */}
      <div className="relative flex shrink-0 items-center justify-center">
        <svg
          width="168"
          height="168"
          viewBox="0 0 168 168"
          className="overflow-visible"
          aria-hidden="true"
        >
          {Array.from({ length: 24 }).map((_, idx) => {
            const deg = idx * 15;
            const isCardinal = idx % 6 === 0;
            const p1 = polarPt(84, 84, isCardinal ? 66 : 70, deg);
            const p2 = polarPt(84, 84, 74, deg);
            return (
              <line
                key={idx}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={isCardinal ? season.accentHex : 'rgba(237, 235, 228, 0.24)'}
                strokeWidth={isCardinal ? 1.1 : 0.65}
              />
            );
          })}

          <path
            d={describeOpenRingArc(84, 84, 58, outerRot, outerSweep)}
            fill="none"
            stroke={season.accentHex}
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeOpacity="0.9"
            className="transition-[stroke] duration-500"
          />

          <path
            d={describeOpenRingArc(84, 84, 44, midRot, 240)}
            fill="none"
            stroke="rgba(237, 235, 228, 0.44)"
            strokeWidth="0.9"
            strokeDasharray="3 5"
          />

          <path
            d={describeOpenRingArc(84, 84, 29, innerRot, 210)}
            fill="none"
            stroke={season.accentHex}
            strokeWidth="0.95"
            strokeOpacity="0.65"
          />

          {HIDDEN_RING_WHISPERS.map((w) => {
            const nodeDeg = -90 + ((w.year - 1) / 24) * 330;
            const pt = polarPt(84, 84, 58, nodeDeg);
            const isCurrentNode = activeWhisper?.year === w.year;
            return (
              <circle
                key={w.year}
                cx={pt.x}
                cy={pt.y}
                r={isCurrentNode ? 3.6 : 2}
                fill={isCurrentNode ? '#FF441A' : '#F2B872'}
                fillOpacity={isCurrentNode ? 1 : 0.68}
              />
            );
          })}

          <line
            x1={beamOrigin.x}
            y1={beamOrigin.y}
            x2={beamTarget.x}
            y2={beamTarget.y}
            stroke="#F2B872"
            strokeWidth="0.95"
            strokeDasharray="2 3"
            strokeOpacity="0.82"
          />
          <circle cx={beamOrigin.x} cy={beamOrigin.y} r="2.8" fill={season.accentHex} />
          <circle cx="84" cy="84" r="2.2" fill="#EDEBE4" />
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/80">
            Y{String(Math.round(yearValue)).padStart(2, '0')}
          </span>
        </div>
      </div>

      {/* 右侧无框节气刻度与隐秘年轮低语 */}
      <div className="flex flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <div className="flex items-center gap-2">
            <Compass
              className="h-3.5 w-3.5 transition-colors duration-500"
              style={{ color: season.accentHex }}
              strokeWidth={1.5}
            />
            <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/86">
              {t.act4.compass.title}
            </span>
          </div>
          <span
            className="font-hud-mono text-[13px] tracking-[0.14em]"
            style={{ color: season.accentHex }}
          >
            {Math.round(continuousSolarDeg)}° {t.act4.compass.incidenceSuffix}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#F2B872]/92">
            {whisperCopy ? whisperCopy.solarTerm : seasonCopy.solarTerm}
          </span>
          <span className="font-hand text-[15px] tracking-[0.1em] text-[#EDEBE4]/80">
            {whisperCopy ? t.act4.compass.revealedTag : seasonCopy.label}
          </span>
        </div>

        {activeWhisper && whisperCopy ? (
          <div
            key={activeWhisper.year}
            data-ring-whisper-active={activeWhisper.year}
            className="animate-qiwu-imprint-reveal space-y-2 border-l border-[#FF441A]/70 pl-4"
          >
            <p className="font-zh-display text-[19px] leading-relaxed tracking-[0.06em] text-[#EDEBE4]">
              {t.common.quoteOpen}
              {whisperCopy.primary}
              {t.common.quoteClose}
            </p>
            <p className="font-hand text-[17px] leading-relaxed tracking-[0.03em] text-[#F2B872]/88">
              {whisperCopy.companion}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 border-l border-[var(--hairline-color)] pl-4">
            <p className="font-hand text-[16px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]/80">
              {t.act4.compass.idlePrompt}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-0.5">
              {HIDDEN_RING_WHISPERS.map((node) => (
                <button
                  key={node.year}
                  type="button"
                  data-cursor="interactive"
                  onClick={() => onSelectNodeYear(node.year)}
                  className="font-hud-mono cursor-pointer border-b border-[#EDEBE4]/22 pb-0.5 text-[13px] tracking-[0.14em] text-[#EDEBE4]/78 transition-colors hover:border-[#F2B872] hover:text-[#F2B872]"
                >
                  Y{String(node.year).padStart(2, '0')}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

/**
 * 第四幕 · 廿五载年轮与和解（100vw 无边框森林长卷 + 三片不规则金缮残片 + 五语重构）
 */
export function TwentyFiveYearsPulse({ onReturnTop }: TwentyFiveYearsPulseProps) {
  const { t } = useI18n();
  const pulseSectionRef = useRef<HTMLDivElement | null>(null);
  const cardsSectionRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);

  const isPulseVisible = useInViewSleep(pulseSectionRef, '180px 0px');
  const isCardsVisible = useInViewSleep(cardsSectionRef, '160px 0px');
  const isPulseVisibleRef = useRef(isPulseVisible);
  isPulseVisibleRef.current = isPulseVisible;

  const setTension = useMindscapeStore((state) => state.setTension);

  const [targetYear, setTargetYear] = useState<number>(13);
  const [isDraggingRuler, setIsDraggingRuler] = useState(false);
  const [glintNodeYear, setGlintNodeYear] = useState<number | null>(null);

  const targetYearRef = useRef<number>(13);
  targetYearRef.current = targetYear;
  const smoothYearRef = useRef<number>(13);
  const lastWholeYearRef = useRef<number>(13);
  const scrubWindRef = useRef<number>(0);
  const ringGlintStrengthRef = useRef<number>(0);

  const trees = useMemo(() => buildFifteenTrees(), []);
  const motes = useMemo(() => buildFloatingMotes(64), []);

  const activeWhisper = useMemo<HiddenRingWhisperSpec | null>(() => {
    let best: HiddenRingWhisperSpec | null = null;
    let bestDist = 0.72;
    for (let i = 0; i < HIDDEN_RING_WHISPERS.length; i++) {
      const item = HIDDEN_RING_WHISPERS[i];
      const d = Math.abs(targetYear - item.year);
      if (d <= bestDist) {
        bestDist = d;
        best = item;
      }
    }
    return best;
  }, [targetYear]);

  const activeWhisperRef = useRef<HiddenRingWhisperSpec | null>(activeWhisper);
  activeWhisperRef.current = activeWhisper;

  const jumpToYear = useCallback((nextYear: number) => {
    const clampedYear = clamp(nextYear, 1, 25);
    const deltaYear = clampedYear - targetYearRef.current;
    scrubWindRef.current = clamp(scrubWindRef.current + deltaYear * 0.011, -0.085, 0.085);
    setTargetYear(clampedYear);

    const rounded = Math.round(clampedYear);
    if (rounded !== lastWholeYearRef.current) {
      lastWholeYearRef.current = rounded;
      const ratio = (clampedYear - 1) / 24;
      visitorConstellation.recordRingYearVisit(rounded);

      const hitNode = HIDDEN_RING_WHISPERS.find((w) => w.year === rounded);
      if (hitNode) {
        ringGlintStrengthRef.current = 1.0;
        setGlintNodeYear(hitNode.year);
        ambientAudioEngine.playKarplusPluck({
          pitchNorm: ratio,
          normalizedX: ratio,
          intensity: 0.78,
        });
      } else {
        ambientAudioEngine.playKarplusPluck({
          pitchNorm: ratio,
          normalizedX: ratio,
          intensity: 0.38,
        });
      }
    }
  }, []);

  const updateYearFromClientX = useCallback(
    (clientX: number) => {
      const node = rulerRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
      jumpToYear(1 + ratio * 24);
    },
    [jumpToYear],
  );

  const handleRulerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingRuler(true);
    useMindscapeStore.getState().beginUserInteraction('timeline');
    updateYearFromClientX(event.clientX);
  };

  const handleRulerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingRuler) return;
    event.stopPropagation();
    updateYearFromClientX(event.clientX);
  };

  const handleRulerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingRuler) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDraggingRuler(false);
    useMindscapeStore.getState().endUserInteraction('timeline');
  };

  useEffect(() => {
    return () => {
      useMindscapeStore.getState().endUserInteraction('timeline');
    };
  }, []);

  useEffect(() => {
    const wrap = canvasWrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = Math.max(Math.round(wrap.getBoundingClientRect().width), 320);
    let height = Math.max(Math.round(wrap.getBoundingClientRect().height), 320);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(Math.round(rect.width), 300);
      height = Math.max(Math.round(rect.height), 300);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    window.addEventListener('resize', resize, { passive: true });

    let rafId = 0;
    let lastMs = performance.now();
    let elapsed = 0;
    let destroyed = false;

    const drawFrame = (now: number) => {
      if (destroyed) return;
      rafId = window.requestAnimationFrame(drawFrame);

      if (!isPulseVisibleRef.current || document.hidden) {
        lastMs = now;
        return;
      }

      const dt = clamp((now - lastMs) / 1000, 0.004, 0.05);
      lastMs = now;
      elapsed += dt;

      const yearLerp = 1 - Math.exp(-8.8 * dt);
      smoothYearRef.current += (targetYearRef.current - smoothYearRef.current) * yearLerp;
      scrubWindRef.current *= Math.exp(-3.4 * dt);
      if (Math.abs(scrubWindRef.current) < 0.0004) {
        scrubWindRef.current = 0;
      }
      if (ringGlintStrengthRef.current > 0.005) {
        ringGlintStrengthRef.current *= Math.exp(-2.6 * dt);
      } else {
        ringGlintStrengthRef.current = 0;
      }

      const profile = accessibilityAndPerf.getProfile();
      renderFifteenTreesScene({
        ctx,
        width,
        height,
        dpr,
        elapsed,
        dt,
        yearValue: smoothYearRef.current,
        tension: atmosphereBridge.tension,
        scrubWind: scrubWindRef.current,
        trees,
        motes,
        highlightedTreeIndex: activeWhisperRef.current?.treeIndex ?? null,
        ringGlintStrength: ringGlintStrengthRef.current,
        moteRatio: profile.treeMoteRatio,
        reducedMotion: profile.reducedMotion,
        noumenalFactor: atmosphereBridge.noumenalFactor,
      });
    };

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      destroyed = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [motes, trees]);

  const roundedYear = Math.round(clamp(targetYear, 1, 25));
  const yearStr = String(roundedYear).padStart(2, '0');
  const activeSeasonIdx = getSeasonIndexForYear(targetYear);
  const currentSeason = TREE_SEASONS[activeSeasonIdx];
  const currentSeasonCopy = t.act4.seasons[currentSeason.id];
  const activeWhisperCopy = activeWhisper
    ? t.act4.whispers[activeWhisper.year as 3 | 8 | 14 | 19 | 24]
    : null;
  const progressPercent = ((clamp(targetYear, 1, 25) - 1) / 24) * 100;

  return (
    <section
      id="act-reconciliation"
      data-act-index={3}
      aria-label={t.act4.ariaLabel}
      className="relative z-10 w-full max-w-none overflow-x-clip pt-16 pb-24 md:pt-22 md:pb-32"
    >
      {/* ====================================================================
          Part A: 未完成的年轮 — 真正 100vw 无边框森林长卷 + 悬浮标尺与罗盘
         ==================================================================== */}
      <div ref={pulseSectionRef} className="mb-20 md:mb-28">
        <div className="stage-frame">
          <header className="scrim-editorial mb-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <div className="flex flex-wrap items-center gap-4">
                <CalligraphicChapterSeal mark="04" caption={t.act4.chapterSealWord} />
                <p className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]/90">
                  {t.act4.eyebrow}
                </p>
              </div>
              <div className="mt-3 flex flex-wrap items-start gap-5">
                <h2 className="type-heading font-zh-display font-light tracking-[0.14em] text-[var(--ink-primary)]">
                  {t.act4.heading}
                </h2>
                <InterlinearGloss gloss={INTERLINEAR_GLOSSES['rings-unfinished']} />
              </div>
              <p className="type-subtitle font-hand mt-2.5 tracking-[0.04em] text-[#EDEBE4]/82">
                {t.act4.subtitle}
              </p>
            </div>

            {/* 四季无框游标索引条 */}
            <div
              className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--hairline-color)] pb-2.5 lg:flex-nowrap"
              data-no-ignite="true"
            >
              {TREE_SEASONS.map((season, idx) => {
                const active = idx === activeSeasonIdx;
                const sc = t.act4.seasons[season.id];
                return (
                  <button
                    key={season.id}
                    type="button"
                    data-cursor="interactive"
                    aria-pressed={active}
                    onClick={() => jumpToYear(season.jumpYear)}
                    className="group relative inline-flex cursor-pointer items-center gap-2 pb-1 whitespace-nowrap transition-colors duration-300 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full transition-all duration-300"
                      style={{
                        backgroundColor: active ? season.accentHex : 'rgba(237, 235, 228, 0.3)',
                        boxShadow: active ? `0 0 8px ${season.accentHex}` : 'none',
                      }}
                    />
                    <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/74">
                      0{idx + 1}
                    </span>
                    <span
                      className={`font-zh-display text-[15px] tracking-[0.1em] transition-colors duration-300 ${
                        active
                          ? 'text-[#EDEBE4]'
                          : 'text-[#EDEBE4]/74 group-hover:text-[#EDEBE4]'
                      }`}
                    >
                      {sc.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 -bottom-[11px] h-[1.5px] transition-opacity duration-300"
                      style={{
                        backgroundColor: season.accentHex,
                        opacity: active ? 0.92 : 0,
                      }}
                    />
                  </button>
                );
              })}
            </div>
          </header>
        </div>

        {/* 100vw 无边框满宽森林长卷：彻底移除外框与内缩 padding，上下羽化融入全站光影 */}
        <div
          id="fifteen-trees-pulse-slot"
          data-phase-slot="fifteen-trees-pulse"
          data-no-ignite="true"
          className="relative w-full"
        >
          {/* 顶部悬浮季节与年份刻度（无框） */}
          <div className="stage-frame flex flex-wrap items-center justify-between gap-3 pb-2">
            <span
              className="font-hud-mono text-[13px] tracking-[0.18em] transition-colors duration-500"
              style={{ color: currentSeason.accentHex }}
            >
              {currentSeasonCopy.codeLabel}
            </span>
            <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/86">
              {t.act4.yearBadge(yearStr)}
            </span>
          </div>

          <div
            ref={canvasWrapRef}
            className="fullbleed-canvas-feather relative h-[380px] w-full sm:h-[460px] md:h-[540px]"
          >
            <canvas
              ref={canvasRef}
              className="block h-full w-full"
              aria-label={t.act4.canvasAria(roundedYear, currentSeasonCopy.label)}
            />

            <div className="pointer-events-none absolute bottom-5 left-[var(--stage-gutter)] flex flex-wrap items-center gap-3">
              <span className="font-hand text-[16px] tracking-[0.1em] text-[#EDEBE4]/86">
                {currentSeasonCopy.lineage}
              </span>
              {activeWhisperCopy && (
                <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#F2B872]">
                  · {activeWhisperCopy.solarTerm}
                </span>
              )}
            </div>
          </div>

          {/* 悬浮地平线 25 年时间标尺（无背景盒子，右侧为悬浮日晷留出避让呼吸区） */}
          <div className="stage-frame pt-4 md:pr-44">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-hud-mono whitespace-nowrap text-[13px] tracking-[0.18em] text-[#EDEBE4]/78">
                {t.act4.timeAxisLabel}
              </span>
              <span className="font-hud-mono shrink-0 whitespace-nowrap text-[13px] tracking-[0.16em] text-[#F2B872]">
                {t.act4.yearHeading(yearStr, currentSeasonCopy.label)}
              </span>
            </div>

            <div
              ref={rulerRef}
              role="slider"
              tabIndex={0}
              aria-label={t.act4.rulerAria}
              aria-valuemin={1}
              aria-valuemax={25}
              aria-valuenow={roundedYear}
              aria-valuetext={t.act4.rulerValueText(roundedYear, currentSeasonCopy.label)}
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={handleRulerPointerUp}
              onPointerCancel={handleRulerPointerUp}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  jumpToYear(Math.round(targetYear) + 1);
                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  jumpToYear(Math.round(targetYear) - 1);
                }
              }}
              className={`relative flex h-12 touch-none select-none items-center focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872] ${
                isDraggingRuler ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <div className="relative h-px w-full bg-[var(--hairline-color)]">
                <div
                  className="absolute inset-y-0 left-0 h-[1.5px] transition-[background-color] duration-500"
                  style={{
                    width: `${progressPercent}%`,
                    backgroundColor: currentSeason.accentHex,
                  }}
                />
              </div>

              <div className="pointer-events-none absolute inset-x-0 flex items-center justify-between">
                {Array.from({ length: 25 }).map((_, idx) => {
                  const yr = idx + 1;
                  const isMajor = yr === 1 || yr === 7 || yr === 13 || yr === 19 || yr === 25;
                  const isHiddenWhisperNode = HIDDEN_RING_WHISPERS.some((w) => w.year === yr);
                  const isCurrentWhisper = activeWhisper?.year === yr;
                  const isJustGlinted = glintNodeYear === yr;
                  const passed = yr <= roundedYear;

                  return (
                    <span key={yr} className="relative flex flex-col items-center">
                      {isHiddenWhisperNode && (
                        <span
                          className={`mb-1 block rounded-full transition-all duration-300 ${
                            isCurrentWhisper || isJustGlinted
                              ? 'h-2 w-2 scale-125 bg-[#FF441A]'
                              : 'h-1.5 w-1.5 bg-[#F2B872]/60'
                          }`}
                          style={{
                            boxShadow:
                              isCurrentWhisper || isJustGlinted
                                ? '0 0 12px rgba(255, 68, 26, 0.9)'
                                : 'none',
                          }}
                        />
                      )}
                      <span
                        className="block w-px transition-colors duration-300"
                        style={{
                          height: isMajor ? 16 : isHiddenWhisperNode ? 11 : 7,
                          backgroundColor: isCurrentWhisper
                            ? '#FF441A'
                            : passed
                              ? currentSeason.accentHex
                              : 'rgba(237, 235, 228, 0.28)',
                          opacity: passed || isCurrentWhisper ? 0.96 : 0.62,
                        }}
                      />
                    </span>
                  );
                })}
              </div>

              <div
                className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${progressPercent}%` }}
              >
                <div
                  className="flex h-6 w-6 items-center justify-center rounded-full border bg-[#070709]/92 transition-transform duration-200"
                  style={{
                    borderColor: activeWhisper ? '#FF441A' : currentSeason.accentHex,
                    transform: isDraggingRuler ? 'scale(1.18)' : 'scale(1)',
                    boxShadow: `0 0 18px ${activeWhisper ? '#FF441A88' : `${currentSeason.accentHex}66`}`,
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: activeWhisper ? '#FF441A' : '#EDEBE4' }}
                  />
                </div>
              </div>
            </div>

            <div className="font-hud-mono mt-1 flex items-center justify-between text-[13px] tracking-[0.16em] text-[#EDEBE4]/78">
              <span>{t.act4.seasons.winter.milestone}</span>
              <span className="hidden sm:inline">{t.act4.seasons.spring.milestone}</span>
              <span className="hidden sm:inline">{t.act4.seasons.summer.milestone}</span>
              <span className="hidden sm:inline">{t.act4.seasons.autumn.milestone}</span>
              <span>25 · ∞</span>
            </div>

            {/* 森林长卷下方双翼：左翼凝视悖论哲思 + 右翼无框悬浮季节日晷罗盘 */}
            <div className="mt-10 grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
              <div className="scrim-editorial border-l border-[#F2B872]/55 pl-5 lg:col-span-6">
                <QuantumGazeFragment
                  id="rings-gaze-paradox"
                  coordinateCode={t.act4.ringsGazeParadox.coord}
                  zh={currentSeasonCopy.poeticPrimary}
                  en={currentSeasonCopy.poeticCompanion}
                  stillnessPoemZh={t.act4.ringsGazeParadox.stillnessPrimary}
                  stillnessPoemEn={t.act4.ringsGazeParadox.stillnessCompanion}
                />
                <NoumenalArchitectNote fig="FIG.06" className="mt-4" />
              </div>

              <div className="lg:col-span-6">
                <SeasonalLightCompass
                  yearValue={targetYear}
                  season={currentSeason}
                  activeWhisper={activeWhisper}
                  onSelectNodeYear={jumpToYear}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="stage-frame">
        {/* Part A.5: 乌力波（Oulipo）三轨流变断章碑 */}
        <AleatoricPoemStele />

        {/* ====================================================================
            Part B: 「敏感与和解」三片不规则金缮残片（Organic Kintsugi Shards）
           ==================================================================== */}
        <div ref={cardsSectionRef} className="mb-24 md:mb-32">
          <div className="scrim-editorial mb-14 grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="md:col-span-6">
              <p className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]/90">
                {t.act4.vessels.eyebrow}
              </p>
              <h3 className="type-heading font-zh-display mt-3 font-light tracking-[0.14em] text-[var(--ink-primary)]">
                {t.act4.vessels.heading}
              </h3>
              <p className="type-subtitle font-hand mt-2.5 tracking-[0.04em] text-[#EDEBE4]/82">
                {t.act4.vessels.subtitle}
              </p>
            </div>
            <div className="flex flex-col justify-end gap-6 md:col-span-6">
              <p className="type-body font-zh-body text-[#EDEBE4]/86">
                {t.act4.vessels.intro}
              </p>
              <SousRatureText pair={SOUS_RATURE_PAIRS['rature-rings']} />
            </div>
          </div>

          <div className="flex flex-col gap-12 md:gap-16">
            {RECONCILIATION_FOLIOS.map((folio) => (
              <SensitivityWipeCard
                key={folio.id}
                folio={folio}
                isSectionVisible={isCardsVisible}
                onResonate={(value) => setTension(value)}
              />
            ))}
          </div>
        </div>

        {/* Part C: 活态艺术书版权页与算法金石篆刻室 */}
        <ArchivalColophon onReturnTop={onReturnTop} />
      </div>

      <MarginaliaRail note={MARGINALIA_NOTES[3]} />
    </section>
  );
}
