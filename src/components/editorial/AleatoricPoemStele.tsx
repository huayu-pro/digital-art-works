import { useState } from 'react';
import { useI18n } from '@/i18n';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { visitorConstellation } from '@/lib/visitorConstellation';

/**
 * 乌力波（Oulipo）三轨流变断章碑（AleatoricPoemStele）— 全幅无框 + 五语诗学矩阵
 */
export function AleatoricPoemStele() {
  const { t } = useI18n();
  const [indices, setIndices] = useState<[number, number, number]>([1, 2, 1]);
  const [pulseTrack, setPulseTrack] = useState<number | null>(null);

  const stepTrack = (trackIdx: 0 | 1 | 2, delta: 1 | -1 = 1) => {
    const nextIdx = (indices[trackIdx] + delta + 5) % 5;
    const nextTuple: [number, number, number] = [...indices] as [number, number, number];
    nextTuple[trackIdx] = nextIdx;
    setIndices(nextTuple);
    visitorConstellation.recordOulipoCombination(nextTuple, true);
    setPulseTrack(trackIdx);
    ambientAudioEngine.playKarplusPluck({
      pitchNorm: (nextIdx + trackIdx * 1.6) / 7.5,
      normalizedX: 0.2 + trackIdx * 0.3,
      intensity: 0.62,
    });
    window.setTimeout(() => {
      setPulseTrack((curr) => (curr === trackIdx ? null : curr));
    }, 360);
  };

  const comboNumber = indices[0] * 25 + indices[1] * 5 + indices[2] + 1;
  const comboStr = String(comboNumber).padStart(3, '0');

  const combinedCompanion = t.oulipo.joinCompanion(
    t.oulipo.tracks[0][indices[0]].companion,
    t.oulipo.tracks[1][indices[1]].companion,
    t.oulipo.tracks[2][indices[2]].companion,
  );

  return (
    <section
      data-oulipo-stele="true"
      data-no-ignite="true"
      aria-label={t.oulipo.ariaLabel}
      className="relative my-16 w-full py-12 sm:my-24 sm:py-16"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#EDEBE4]/20 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#EDEBE4]/20 to-transparent"
      />

      {/* 碑首坐标与组合实时编号 */}
      <div className="mb-10 flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="h-1.5 w-1.5 rotate-45 bg-[#F2B872]/85" aria-hidden="true" />
          <span className="font-hud-mono text-[13px] tracking-[0.2em] text-[#EDEBE4]/84">
            {t.oulipo.eyebrow}
          </span>
        </div>

        <span
          data-oulipo-index={comboStr}
          className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]"
        >
          {t.oulipo.combinationPrefix} {comboStr} {t.oulipo.combinationOf}
        </span>
      </div>

      {/* 三轨机械阻尼活字印版（全幅 12 列错落展开） */}
      <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-8">
        {([0, 1, 2] as const).map((trackIdx) => {
          const trackItems = t.oulipo.tracks[trackIdx];
          const meta = t.oulipo.trackMeta[trackIdx];
          const activeIdx = indices[trackIdx];
          const activeItem = trackItems[activeIdx];
          const prevItem = trackItems[(activeIdx + 4) % 5];
          const nextItem = trackItems[(activeIdx + 1) % 5];
          const isPulsing = pulseTrack === trackIdx;

          const colSpanClass =
            trackIdx === 0
              ? 'md:col-span-4'
              : trackIdx === 1
                ? 'md:col-span-4 md:mt-6'
                : 'md:col-span-4 md:mt-12';

          return (
            <div key={meta.code} className={`flex flex-col ${colSpanClass}`}>
              <div className="mb-4 flex items-center justify-between border-b border-[var(--hairline-color)] pb-2">
                <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/74">
                  {meta.code}
                </span>
                <span className="font-hand text-[14.5px] tracking-[0.08em] text-[#F2B872]/86">
                  {meta.label} · 0{activeIdx + 1}/05
                </span>
              </div>

              <button
                type="button"
                data-cursor="interactive"
                data-oulipo-track={trackIdx}
                onClick={() => stepTrack(trackIdx, 1)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    stepTrack(trackIdx, -1);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    stepTrack(trackIdx, 1);
                  }
                }}
                aria-label={t.oulipo.trackAriaTemplate(meta.label, activeItem.primary)}
                className="group relative flex cursor-pointer flex-col items-start py-2 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]/60"
              >
                <span
                  aria-hidden="true"
                  className="font-zh-display block text-[16px] font-light tracking-[0.08em] text-[#EDEBE4]/28 transition-all duration-300 group-hover:text-[#EDEBE4]/48"
                >
                  {prevItem.primary}
                </span>

                <span
                  className={`font-zh-display my-2.5 block text-[clamp(1.45rem,2.1vw,1.95rem)] font-light leading-[1.45] tracking-[0.08em] text-[#EDEBE4] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isPulsing
                      ? 'translate-y-0.5 text-[#F2B872] opacity-95'
                      : 'translate-y-0 opacity-100 group-hover:text-[#F2B872]'
                  }`}
                >
                  {activeItem.primary}
                </span>

                <span
                  aria-hidden="true"
                  className="font-zh-display block text-[16px] font-light tracking-[0.08em] text-[#EDEBE4]/28 transition-all duration-300 group-hover:text-[#EDEBE4]/48"
                >
                  {nextItem.primary}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* 底部全幅合流互文诗行（移除旧 max-w-4xl 窄限） */}
      <div className="scrim-editorial mt-10 flex flex-col items-start justify-between gap-4 pt-6 md:flex-row md:items-end">
        <p
          aria-live="polite"
          className="font-zh-body w-full text-[clamp(1.55rem,2.2vw,2.2rem)] italic leading-snug tracking-[0.02em] text-[#EDEBE4]/88"
        >
          {combinedCompanion}
        </p>
        <span className="font-hud-mono shrink-0 text-[13px] tracking-[0.16em] text-[#EDEBE4]/72">
          {t.oulipo.tapHint}
        </span>
      </div>
    </section>
  );
}
