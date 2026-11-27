import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Download, Eye, RotateCcw, Sparkles } from 'lucide-react';
import { InterlinearGloss } from '@/components/editorial/MarginaliaCommentary';
import { ProceduralSealCarver } from '@/components/editorial/ProceduralSealCarver';
import { NoumenalArchitectNote } from '@/components/stage/NoumenalBlueprintOverlay';
import { ALL_FRAGMENTS, INTERLINEAR_GLOSSES } from '@/data/fragments';
import { useI18n } from '@/i18n';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import {
  downloadEphemeraPng,
  downloadEphemeraSvg,
  renderEphemeraToCanvas,
} from '@/lib/ephemeraExportEngine';
import { clamp } from '@/lib/math';
import { generateProceduralSeal } from '@/lib/proceduralSealEngine';
import {
  visitorConstellation,
  type EphemeraBilingualVerse,
  type VisitorConstellationSnapshot,
} from '@/lib/visitorConstellation';
import { useMindscapeStore } from '@/store/useMindscapeStore';

interface ArchivalColophonProps {
  onReturnTop: () => void;
}

function formatStampTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * 活态艺术书版权页（Living Art-Book Colophon）与算法金石篆刻室 — 五语 + ButTaiwan 字族
 */
export function ArchivalColophon({ onReturnTop }: ArchivalColophonProps) {
  const { locale, t } = useI18n();
  const isEastAsian = locale === 'zh-Hans' || locale === 'zh-Hant' || locale === 'ja';

  const tension = useMindscapeStore((state) => state.tension);
  const mode = useMindscapeStore((state) => state.mode);
  const roamImprint = useMindscapeStore((state) => state.roamImprint);
  const setTensionLocked = useMindscapeStore((state) => state.setTensionLocked);
  const returnToLiminal = useMindscapeStore((state) => state.returnToLiminal);
  const leaveRoamImprint = useMindscapeStore((state) => state.leaveRoamImprint);
  const clearRoamImprint = useMindscapeStore((state) => state.clearRoamImprint);

  const [snapshot, setSnapshot] = useState<VisitorConstellationSnapshot>(() =>
    visitorConstellation.getSnapshot(locale),
  );
  const [selectedStarIdx, setSelectedStarIdx] = useState<number>(0);
  const [verseSourceMode, setVerseSourceMode] = useState<'oulipo' | 'constellation'>('oulipo');
  const [inkTone, setInkTone] = useState<'cinnabar' | 'cold-ink'>('cinnabar');

  const [isSealImpressed, setIsSealImpressed] = useState<boolean>(false);
  const [isPressingSeal, setIsPressingSeal] = useState<boolean>(false);
  const [pressPulseKey, setPressPulseKey] = useState<number>(0);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [ephemeraPreviewUrl, setEphemeraPreviewUrl] = useState<string | null>(null);
  const [showEphemeraProof, setShowEphemeraProof] = useState<boolean>(false);
  const [lastExportInfo, setLastExportInfo] = useState<{
    filename: string;
    formatLabel: string;
  } | null>(null);

  const pressTimerRef = useRef<number | null>(null);

  // 订阅漫游星图变更 + 语种切换立即刷新快照
  useEffect(() => {
    setSnapshot(visitorConstellation.getSnapshot(locale));
    const unsub = visitorConstellation.subscribe(() => {
      setSnapshot(visitorConstellation.getSnapshot(locale));
    });
    const timer = window.setInterval(() => {
      setSnapshot(visitorConstellation.getSnapshot(locale));
    }, 1000);
    return () => {
      unsub();
      window.clearInterval(timer);
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
    };
  }, [locale]);

  const sealSpec = useMemo(
    () =>
      generateProceduralSeal({
        seed: snapshot.roamHash,
        meanTension: snapshot.meanTension,
        stars: snapshot.stars,
      }),
    [snapshot.roamHash, snapshot.meanTension, snapshot.stars],
  );

  const sealStylePool =
    sealSpec.polarity === 'yin' ? t.colophon.sealStyles.yin : t.colophon.sealStyles.yang;
  const localizedSealStyle =
    sealStylePool[sealSpec.turbulenceSeed % sealStylePool.length] ?? sealSpec.styleLabelZh;

  const activeStar =
    snapshot.stars[Math.min(selectedStarIdx, snapshot.stars.length - 1)] ?? snapshot.stars[0];

  const activeVerse = useMemo<EphemeraBilingualVerse>(() => {
    if (verseSourceMode === 'constellation' && activeStar) {
      return {
        sourceType: 'roam-fragment',
        sourceBadge: `${activeStar.code} // ${activeStar.zhTitle}`,
        zh: activeStar.poemZh,
        en: activeStar.poemEn,
      };
    }
    return snapshot.oulipoVerse;
  }, [verseSourceMode, activeStar, snapshot.oulipoVerse]);

  useEffect(() => {
    if (!isSealImpressed || !showEphemeraProof) return;
    let cancelled = false;
    void renderEphemeraToCanvas({
      snapshot,
      sealSpec,
      activeVerse,
      inkTone,
      dict: t,
    })
      .then((res) => {
        if (!cancelled) {
          setEphemeraPreviewUrl(res.dataUrl);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isSealImpressed, showEphemeraProof, snapshot, sealSpec, activeVerse, inkTone, t]);

  const handleImpressSeal = useCallback(() => {
    const prevId = roamImprint?.fragmentId;
    const candidates = ALL_FRAGMENTS.filter((item) => item.id !== prevId);
    const chosen =
      candidates[snapshot.roamHash % Math.max(1, candidates.length)] ?? ALL_FRAGMENTS[0];
    const nextSeq = visitorConstellation.recordSealImpression(chosen.id);
    const edgeYPercent = Math.round(42 + ((nextSeq * 7) % 15));

    leaveRoamImprint({
      sequence: nextSeq,
      fragmentId: chosen.id,
      capturedTension: tension,
      capturedMode: mode,
      edgeYPercent,
      stampTime: formatStampTime(),
    });

    const freshSnap = visitorConstellation.getSnapshot(locale);
    setSnapshot(freshSnap);
    setIsSealImpressed(true);
    setIsPressingSeal(true);
    setPressPulseKey((k) => k + 1);
    ambientAudioEngine.playImprintChime();

    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
    }
    pressTimerRef.current = window.setTimeout(() => {
      setIsPressingSeal(false);
    }, 620);

    const freshSeal = generateProceduralSeal({
      seed: freshSnap.roamHash,
      meanTension: freshSnap.meanTension,
      stars: freshSnap.stars,
    });
    void renderEphemeraToCanvas({
      snapshot: freshSnap,
      sealSpec: freshSeal,
      activeVerse,
      inkTone,
      dict: t,
    })
      .then((res) => {
        setEphemeraPreviewUrl(res.dataUrl);
      })
      .catch(() => undefined);
  }, [
    roamImprint?.fragmentId,
    snapshot.roamHash,
    leaveRoamImprint,
    tension,
    mode,
    locale,
    activeVerse,
    inkTone,
    t,
  ]);

  const handleExportEphemeraPng = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    ambientAudioEngine.playKarplusPluck({
      pitchNorm: 0.64,
      normalizedX: 0.78,
      intensity: 0.72,
    });
    try {
      const res = await downloadEphemeraPng({
        snapshot,
        sealSpec,
        activeVerse,
        inkTone,
        dict: t,
      });
      setEphemeraPreviewUrl(res.dataUrl);
      setLastExportInfo({ filename: res.filenamePng, formatLabel: '1200×1800 PNG' });
      setShowEphemeraProof(true);
    } finally {
      setIsExporting(false);
    }
  }, [isExporting, snapshot, sealSpec, activeVerse, inkTone, t]);

  const handleExportEphemeraSvg = useCallback(() => {
    ambientAudioEngine.playKarplusPluck({
      pitchNorm: 0.82,
      normalizedX: 0.82,
      intensity: 0.56,
    });
    const filename = downloadEphemeraSvg({
      snapshot,
      sealSpec,
      activeVerse,
      inkTone,
      dict: t,
    });
    setLastExportInfo({ filename, formatLabel: t.colophon.svgFormatLabel });
  }, [snapshot, sealSpec, activeVerse, inkTone, t]);

  const handleReturnToThreshold = useCallback(() => {
    setTensionLocked(false);
    returnToLiminal();
    ambientAudioEngine.playSubtleWhisper(0.42, 0.5);
  }, [setTensionLocked, returnToLiminal]);

  const handleResetArchiveAndRoam = useCallback(() => {
    visitorConstellation.resetConstellation();
    clearRoamImprint();
    setTensionLocked(false);
    returnToLiminal();
    setIsSealImpressed(false);
    setIsPressingSeal(false);
    setPressPulseKey(0);
    setShowEphemeraProof(false);
    setEphemeraPreviewUrl(null);
    setLastExportInfo(null);
    setSelectedStarIdx(0);
    setSnapshot(visitorConstellation.getSnapshot(locale));
    ambientAudioEngine.playSubtleWhisper(0.42, 0.5);
  }, [clearRoamImprint, setTensionLocked, returnToLiminal, locale]);

  const poleAccentHex =
    snapshot.dominantPole === 'BLOOM'
      ? '#FF441A'
      : snapshot.dominantPole === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const telemetryRows = [
    {
      key: 'duration',
      code: t.colophon.telemetryCodes.duration,
      value: snapshot.durationFormatted,
      note: t.colophon.durationNote,
    },
    {
      key: 'equilibrium',
      code: t.colophon.telemetryCodes.equilibrium,
      value: snapshot.equilibriumReading,
      valueColor: poleAccentHex,
      note: t.colophon.equilibriumNote(
        snapshot.equilibriumZh,
        snapshot.minTensionVisited.toFixed(2),
        snapshot.maxTensionVisited.toFixed(2),
      ),
    },
    {
      key: 'entropy',
      code: t.colophon.telemetryCodes.entropy,
      value: snapshot.entropyVerdict.codeLabel,
      note: `${snapshot.entropyVerdict.poeticNote} (H_e = ${snapshot.entropyVerdict.meanEntropy.toFixed(3)})`,
    },
    {
      key: 'resonance',
      code: t.colophon.telemetryCodes.resonance,
      value: snapshot.resonanceReading,
      note: t.colophon.resonanceNote(
        snapshot.illuminatedPlates.length,
        snapshot.reconciledFolios.length,
        snapshot.visitedRingYears.length,
      ),
    },
    {
      key: 'solar',
      code: t.colophon.telemetryCodes.solar,
      value: snapshot.localSolarReading,
      note: snapshot.localSolarZh,
    },
  ];

  const companionIsLatin = !/[\u3040-\u30ff\u3400-\u9fff]/.test(activeVerse.en);

  return (
    <div
      id="qiwu-colophon-ritual"
      data-archival-colophon="true"
      className={`scrim-editorial relative w-full max-w-none pt-16 pb-10 ${
        isPressingSeal ? 'animate-qiwu-paper-tremor' : ''
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#EDEBE4]/24 to-transparent"
      />

      {/* 展览牌记眉标与唯一档案编号 */}
      <div className="mb-12 flex flex-wrap items-baseline justify-between gap-4 sm:pl-11 lg:pl-14">
        <div className="flex items-center gap-3">
          <span className="h-1.5 w-1.5 rotate-45 bg-[#B83B28]" aria-hidden="true" />
          <span className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]/92">
            {t.colophon.eyebrow}
          </span>
        </div>

        <div className="font-hud-mono flex flex-wrap items-center gap-4 text-[13px] tracking-[0.18em] text-[#EDEBE4]/84">
          <span data-colophon-archive-code={snapshot.archiveCode}>
            {snapshot.archiveCode}
          </span>
          <span className="text-[#EDEBE4]/38">//</span>
          <span className="text-[#F2B872]">SEED 0x{snapshot.roamHashHex}</span>
        </div>
      </div>

      {/* 12 列全出血非对称三联画版式 */}
      <div
        data-no-ignite="true"
        className="grid grid-cols-1 gap-12 sm:pl-11 lg:grid-cols-12 lg:items-start lg:gap-10 lg:pr-8 lg:pl-14"
      >
        {/* 左翼（Cols 1–4）：实时漫游物证 */}
        <div
          data-journey-telemetry="true"
          className="flex items-start gap-5 sm:gap-7 lg:col-span-4"
        >
          {isEastAsian && (
            <div className="hidden shrink-0 flex-col items-center gap-3 border-r border-[var(--hairline-color)] pt-1 pr-4 sm:flex">
              <span className="vertical-rl font-zh-display text-[16px] font-light tracking-[0.38em] text-[#EDEBE4]/88">
                {t.colophon.verticalSpine}
              </span>
              <span className="h-8 w-px bg-gradient-to-b from-[#B83B28] to-transparent" />
              <span className="vertical-rl-sideways font-hud-mono text-[13px] tracking-[0.18em] text-[#EDEBE4]/68">
                {t.colophon.verticalSub}
              </span>
            </div>
          )}

          <dl className="flex-1 divide-y divide-[#EDEBE4]/10">
            {telemetryRows.map((row) => (
              <div key={row.key} className="py-3.5 first:pt-0 last:pb-0">
                <dt className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/74">
                  {row.code}
                </dt>
                <dd
                  data-telemetry-key={row.key}
                  className="font-hud-mono mt-1 text-[16px] tracking-[0.14em] text-[#EDEBE4] sm:text-[17px]"
                  style={row.valueColor ? { color: row.valueColor } : undefined}
                >
                  {row.value}
                </dd>
                <p className="font-zh-body mt-1 text-[14.5px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]/76">
                  {row.note}
                </p>
              </div>
            ))}
          </dl>
        </div>

        {/* 中轴（Cols 5–9）：无框悬浮漫游星图与定格双语断章 */}
        <div
          data-visitor-constellation="true"
          className="flex flex-col justify-between gap-8 lg:col-span-5"
        >
          <div className="relative">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#F2B872]/92">
                {t.colophon.constellationTrace(snapshot.stars.length)}
              </span>
              {activeStar && (
                <span className="font-hand text-[15px] tracking-[0.08em] text-[#EDEBE4]/88">
                  {activeStar.code} · {activeStar.zhTitle}
                </span>
              )}
            </div>

            <div className="relative h-[210px] w-full">
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="h-full w-full overflow-visible"
                aria-label={t.colophon.constellationAria}
              >
                <line
                  x1="6"
                  y1="50"
                  x2="94"
                  y2="50"
                  stroke="rgba(237, 235, 228, 0.1)"
                  strokeWidth="0.45"
                  strokeDasharray="2 4"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1="61.8"
                  y1="10"
                  x2="61.8"
                  y2="90"
                  stroke="rgba(237, 235, 228, 0.1)"
                  strokeWidth="0.45"
                  strokeDasharray="2 4"
                  vectorEffect="non-scaling-stroke"
                />

                {snapshot.edges.map((edge, idx) => {
                  const s1 = snapshot.stars[edge.fromIdx];
                  const s2 = snapshot.stars[edge.toIdx];
                  if (!s1 || !s2) return null;
                  const mx = (s1.x + s2.x) * 0.5;
                  const my = clamp((s1.y + s2.y) * 0.5 + edge.controlOffset * 0.5, 10, 90);
                  const d = `M ${s1.x.toFixed(1)} ${s1.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${s2.x.toFixed(1)} ${s2.y.toFixed(1)}`;
                  return (
                    <path
                      key={`edge-${idx}`}
                      d={d}
                      fill="none"
                      stroke={
                        edge.dashed
                          ? 'rgba(155, 160, 171, 0.34)'
                          : 'rgba(242, 184, 114, 0.62)'
                      }
                      strokeWidth={edge.dashed ? '0.8' : '1.15'}
                      strokeDasharray={edge.dashed ? '3 5' : 'none'}
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
              </svg>

              {snapshot.stars.map((star, idx) => {
                const isSelected = idx === selectedStarIdx;
                return (
                  <button
                    key={star.id}
                    type="button"
                    data-cursor="interactive"
                    data-constellation-star={star.id}
                    aria-label={`${star.zhTitle} — ${star.detail}`}
                    onClick={() => setSelectedStarIdx(idx)}
                    onPointerEnter={() => setSelectedStarIdx(idx)}
                    style={{
                      left: `${star.x}%`,
                      top: `${star.y}%`,
                    }}
                    className="group absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer p-2 focus:outline-none"
                  >
                    <span
                      className={`block rounded-full transition-all duration-300 ${
                        isSelected ? 'scale-150' : 'group-hover:scale-125'
                      }`}
                      style={{
                        width: `${star.radius * 2.4}px`,
                        height: `${star.radius * 2.4}px`,
                        backgroundColor: star.color,
                        boxShadow: isSelected
                          ? `0 0 16px ${star.color}, 0 0 6px #EDEBE4`
                          : `0 0 10px ${star.color}88`,
                      }}
                    />
                    <span
                      className={`font-hud-mono pointer-events-none absolute top-full left-1/2 mt-1 -translate-x-1/2 whitespace-nowrap text-[13px] tracking-[0.12em] transition-opacity ${
                        isSelected
                          ? 'text-[#F2B872] opacity-100'
                          : 'text-[#EDEBE4]/74 opacity-80 group-hover:opacity-100'
                      }`}
                    >
                      {star.code}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeStar && (
              <p className="font-zh-body mt-2 text-[15px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]/82">
                {activeStar.detail}
              </p>
            )}
          </div>

          <div
            data-colophon-inscribed-verse="true"
            className="space-y-3 border-l border-[#B83B28]/78 pl-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#F2B872]">
                {activeVerse.sourceBadge}
              </span>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-cursor="interactive"
                  onClick={() => setVerseSourceMode('oulipo')}
                  className={`font-hud-mono cursor-pointer text-[13px] tracking-[0.12em] transition-colors ${
                    verseSourceMode === 'oulipo'
                      ? 'border-b border-[#F2B872] text-[#EDEBE4]'
                      : 'text-[#EDEBE4]/70 hover:text-[#EDEBE4]'
                  }`}
                >
                  {t.colophon.verseTabOulipo}
                </button>
                <span className="text-[#EDEBE4]/28">/</span>
                <button
                  type="button"
                  data-cursor="interactive"
                  onClick={() => setVerseSourceMode('constellation')}
                  className={`font-hud-mono cursor-pointer text-[13px] tracking-[0.12em] transition-colors ${
                    verseSourceMode === 'constellation'
                      ? 'border-b border-[#F2B872] text-[#EDEBE4]'
                      : 'text-[#EDEBE4]/70 hover:text-[#EDEBE4]'
                  }`}
                >
                  {t.colophon.verseTabConstellation}
                </button>
              </div>
            </div>

            <p className="type-body font-zh-display font-light text-[#EDEBE4]">
              {t.common.quoteOpen}
              {activeVerse.zh}
              {t.common.quoteClose}
            </p>
            <p
              className={
                companionIsLatin
                  ? 'font-zh-body text-[clamp(1.38rem,1.8vw,1.9rem)] italic leading-snug text-[#EDEBE4]/84'
                  : 'font-hand text-[clamp(1.06rem,1.25vw,1.28rem)] leading-relaxed text-[#F2B872]/86'
              }
            >
              {activeVerse.en}
            </p>
          </div>
        </div>

        {/* 右翼（Cols 10–12）：算法金石篆刻室与数字藏书票拓印台 */}
        <div
          data-seal-carving-studio="true"
          className="flex flex-col items-start justify-between gap-7 lg:col-span-3 lg:items-end lg:text-right"
        >
          <div className="flex items-start gap-6 sm:gap-7 lg:flex-row-reverse">
            <div className="flex items-start gap-3.5">
              <p className="editorial-vertical-adaptive font-zh-display text-[17px] leading-snug font-light tracking-[0.26em] text-[var(--ink-primary)]">
                {t.colophon.verticalColophonSign}
              </p>
              {isEastAsian && <InterlinearGloss gloss={INTERLINEAR_GLOSSES['colophon-seal']} />}
            </div>

            <div className="flex flex-col items-center gap-3">
              <ProceduralSealCarver
                spec={sealSpec}
                isImpressed={isSealImpressed}
                isPressing={isPressingSeal}
                pressPulseKey={pressPulseKey}
                inkTone={inkTone}
                onImpress={handleImpressSeal}
              />

              <div className="flex flex-col items-center gap-0.5 text-center">
                <span className="font-hand text-[15px] tracking-[0.1em] text-[#EDEBE4]/92">
                  {localizedSealStyle}
                </span>
                <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#B83B28]">
                  #{sealSpec.seedHex}
                </span>
              </div>

              <div className="flex items-center gap-2.5 pt-0.5">
                <button
                  type="button"
                  data-cursor="interactive"
                  onClick={() => setInkTone('cinnabar')}
                  className={`font-hud-mono cursor-pointer text-[13px] tracking-[0.1em] transition-colors ${
                    inkTone === 'cinnabar'
                      ? 'border-b border-[#B83B28] text-[#EDEBE4]'
                      : 'text-[#EDEBE4]/70 hover:text-[#EDEBE4]'
                  }`}
                >
                  {t.colophon.inkCinnabar}
                </button>
                <span className="text-[#EDEBE4]/28">·</span>
                <button
                  type="button"
                  data-cursor="interactive"
                  onClick={() => setInkTone('cold-ink')}
                  className={`font-hud-mono cursor-pointer text-[13px] tracking-[0.1em] transition-colors ${
                    inkTone === 'cold-ink'
                      ? 'border-b border-[#9BA0AB] text-[#EDEBE4]'
                      : 'text-[#EDEBE4]/70 hover:text-[#EDEBE4]'
                  }`}
                >
                  {t.colophon.inkCold}
                </button>
              </div>
            </div>
          </div>

          <div className="flex w-full flex-col items-start gap-3.5 border-t border-[var(--hairline-color)] pt-5 lg:items-end">
            <button
              type="button"
              data-cursor="interactive"
              data-qiwu-imprint-trigger="true"
              onClick={handleImpressSeal}
              className="group font-hud-mono relative inline-flex cursor-pointer items-center gap-2.5 py-1.5 text-left text-[13px] tracking-[0.16em] text-[#EDEBE4] underline decoration-[#EDEBE4]/28 underline-offset-4 transition-colors duration-300 hover:text-[#F2B872] hover:decoration-[#F2B872] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]"
            >
              <span
                className="h-2 w-2 rotate-45 transition-transform duration-500 group-hover:scale-125"
                style={{
                  backgroundColor:
                    inkTone === 'cold-ink' ? '#8C919C' : sealSpec.cinnabarHex,
                  boxShadow: isSealImpressed ? `0 0 12px ${sealSpec.cinnabarHex}` : 'none',
                }}
              />
              <span>
                {isSealImpressed ? t.colophon.reimpressBtn : t.colophon.impressBtn}
              </span>
            </button>

            {isSealImpressed && (
              <div
                data-ephemera-export-actions="true"
                className="animate-qiwu-imprint-reveal flex flex-col items-start gap-2.5 lg:items-end"
              >
                <button
                  type="button"
                  data-cursor="interactive"
                  data-export-ephemera-png="true"
                  disabled={isExporting}
                  onClick={() => {
                    void handleExportEphemeraPng();
                  }}
                  className="group font-hud-mono relative inline-flex cursor-pointer items-center gap-2 py-1 text-left text-[13px] tracking-[0.16em] text-[#F2B872] transition-colors duration-300 hover:text-[#EDEBE4] disabled:opacity-50"
                >
                  <Download
                    className="h-3.5 w-3.5 text-[#B83B28] transition-transform duration-300 group-hover:translate-y-0.5"
                    strokeWidth={1.6}
                  />
                  <span>
                    {isExporting ? t.colophon.exportingBtn : t.colophon.exportPngBtn}
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-4 pr-14 sm:pr-0">
                  <button
                    type="button"
                    data-cursor="interactive"
                    data-export-ephemera-svg="true"
                    onClick={handleExportEphemeraSvg}
                    className="font-hud-mono cursor-pointer text-[13px] tracking-[0.14em] text-[#EDEBE4]/78 transition-colors hover:text-[#F2B872]"
                  >
                    {t.colophon.exportSvgBtn}
                  </button>

                  {ephemeraPreviewUrl && (
                    <button
                      type="button"
                      data-cursor="interactive"
                      data-toggle-ephemera-proof="true"
                      onClick={() => setShowEphemeraProof((prev) => !prev)}
                      className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.14em] text-[#F2B872]/90 transition-colors hover:text-[#EDEBE4]"
                    >
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>
                        {showEphemeraProof ? t.colophon.hideProofBtn : t.colophon.showProofBtn}
                      </span>
                    </button>
                  )}
                </div>

                {lastExportInfo && (
                  <span
                    data-ephemera-exported-file={lastExportInfo.filename}
                    className="font-hud-mono text-[13px] tracking-[0.12em] text-[#EDEBE4]/78"
                  >
                    {t.colophon.exportedPrefix} {lastExportInfo.filename} ({lastExportInfo.formatLabel})
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 离屏 1200×1800px 竖版数字藏书票暗房显影样张 */}
      {isSealImpressed && showEphemeraProof && ephemeraPreviewUrl && (
        <div
          data-ephemera-proof-drawer="true"
          data-no-ignite="true"
          className="animate-qiwu-imprint-reveal mt-14 flex flex-col items-start justify-between gap-8 border-t border-[var(--hairline-color)] pt-10 sm:pr-40 sm:pl-11 md:flex-row md:items-start lg:pr-48 lg:pl-14"
        >
          <div className="space-y-3 text-left">
            <p className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]">
              {t.colophon.proofEyebrow}
            </p>
            <p className="font-zh-body max-w-2xl text-[16px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]/90">
              {t.colophon.proofDesc(sealSpec.seedHex)}
            </p>
            <p className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/74">
              {snapshot.archiveCode} // {snapshot.localSolarReading} // {snapshot.equilibriumReading}
            </p>
          </div>

          <div className="relative shrink-0">
            <img
              src={ephemeraPreviewUrl}
              alt={t.colophon.proofAlt(snapshot.archiveCode)}
              className="h-auto w-[260px] sm:w-[300px]"
              style={{
                boxShadow: '0 28px 64px rgba(7, 7, 9, 0.78)',
              }}
            />
          </div>
        </div>
      )}

      <NoumenalArchitectNote fig="FIG.07" align="right" className="mt-12 sm:pr-40 lg:pr-48" />

      {/* 终章底部地平线 */}
      <div
        data-no-ignite="true"
        className="mt-14 flex flex-wrap items-center justify-between gap-6 border-t border-[var(--hairline-color)] pt-8 pr-16 sm:pr-44 sm:pl-11 lg:pr-52 lg:pl-14"
      >
        <p className="font-hand text-[22px] tracking-[0.06em] text-[#EDEBE4]/82">
          {t.colophon.horizonQuote}
        </p>

        <div className="flex flex-wrap items-center gap-6 sm:gap-8">
          <button
            type="button"
            data-cursor="interactive"
            data-return-liminal-042="true"
            onClick={handleReturnToThreshold}
            className="group font-hud-mono relative inline-flex cursor-pointer items-center gap-2 py-1 text-[13px] tracking-[0.18em] text-[#F2B872] transition-colors duration-300 hover:text-[#EDEBE4] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]"
          >
            <span className="animate-qiwu-breathe h-1.5 w-1.5 rounded-full bg-[#F2B872]" />
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t.colophon.returnLiminalBtn}</span>
          </button>

          <button
            type="button"
            data-cursor="interactive"
            onClick={handleResetArchiveAndRoam}
            className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.16em] text-[#EDEBE4]/78 transition-colors hover:text-[#FF441A]"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t.colophon.resetRoamBtn}</span>
          </button>

          <button
            type="button"
            data-cursor="interactive"
            onClick={onReturnTop}
            className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.16em] text-[#EDEBE4]/78 transition-colors hover:text-[#EDEBE4]"
          >
            <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{t.common.returnTop}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
