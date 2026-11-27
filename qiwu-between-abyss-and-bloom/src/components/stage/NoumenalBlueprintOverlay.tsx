import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useI18n } from '@/i18n';
import {
  atmosphereBridge,
  OSCILLOSCOPE_BUFFER_SIZE,
} from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import { useMindscapeStore } from '@/store/useMindscapeStore';

export type ArchitectNoteFig =
  | 'FIG.01'
  | 'FIG.02'
  | 'FIG.03'
  | 'FIG.04'
  | 'FIG.05'
  | 'FIG.06'
  | 'FIG.07';

const ACT_FIGS: Record<0 | 1 | 2 | 3, readonly ArchitectNoteFig[]> = {
  0: ['FIG.01', 'FIG.02'],
  1: ['FIG.03', 'FIG.04'],
  2: ['FIG.05'],
  3: ['FIG.06', 'FIG.07'],
};

/**
 * 挂载于各幕非对称留白边缘的本体批注组件（仅在剖面视界显影，全面接入五语 i18n）
 */
export function NoumenalArchitectNote({
  fig,
  align = 'left',
  className = '',
}: {
  fig: ArchitectNoteFig;
  align?: 'left' | 'right';
  className?: string;
}) {
  const { t } = useI18n();
  const isNoumenalView = useMindscapeStore((state) => state.isNoumenalView);

  if (!isNoumenalView) {
    return null;
  }

  const note = t.noumenal.notes[fig];

  return (
    <aside
      data-noumenal-note={fig}
      aria-label={`${fig}: ${note.title}`}
      className={`pointer-events-none relative z-25 flex flex-col gap-1.5 ${
        align === 'right'
          ? 'items-end border-r border-[#FF441A] pr-4 text-right'
          : 'items-start border-l border-[#FF441A] pl-4 text-left'
      } ${className}`}
      style={{
        background:
          align === 'right'
            ? 'linear-gradient(270deg, rgba(7,7,9,0.92) 0%, rgba(7,7,9,0.68) 72%, rgba(7,7,9,0) 100%)'
            : 'linear-gradient(90deg, rgba(7,7,9,0.92) 0%, rgba(7,7,9,0.68) 72%, rgba(7,7,9,0) 100%)',
      }}
    >
      <div className="font-hud-mono flex flex-wrap items-center gap-2 text-[13px] tracking-[0.16em] text-[#FF441A]">
        <span>◎ {fig}</span>
        <span className="text-[#EDEBE4]/45">//</span>
        <span className="font-zh-body font-normal tracking-[0.1em] text-[#EDEBE4]">
          {note.title}
        </span>
        <span className="hidden text-[#EDEBE4]/68 sm:inline">[{note.sub}]</span>
      </div>

      <p className="font-zh-body max-w-2xl text-[15px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]">
        {note.body}
      </p>

      <p className="font-hand max-w-2xl text-[15.5px] leading-snug tracking-[0.02em] text-[#EDEBE4]/74">
        {note.bodyCompanion}
      </p>

      <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/70">
        {note.coordinate}
      </span>
    </aside>
  );
}

/**
 * 康德式“本体剖面视界”（NoumenalBlueprintOverlay — 建筑 X 光模式）
 */
export function NoumenalBlueprintOverlay() {
  const { t } = useI18n();
  const isNoumenalView = useMindscapeStore((state) => state.isNoumenalView);
  const activeAct = useMindscapeStore((state) => state.activeAct);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const scanlineRef = useRef<HTMLDivElement | null>(null);
  const scanReadoutRef = useRef<HTMLSpanElement | null>(null);
  const oscCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const telemetryLineRef = useRef<HTMLDivElement | null>(null);

  const scanPrefixRef = useRef(t.noumenal.scanPrefix);
  scanPrefixRef.current = t.noumenal.scanPrefix;

  useEffect(() => {
    const tick = () => {
      const overlayEl = overlayRef.current;
      const scanEl = scanlineRef.current;
      if (!overlayEl || !scanEl) return;

      const factor = atmosphereBridge.noumenalFactor;
      if (factor <= 0.001) {
        overlayEl.style.opacity = '0';
        overlayEl.style.clipPath = 'inset(0 100% 0 0)';
        scanEl.style.opacity = '0';
        return;
      }

      overlayEl.style.opacity = '1';
      const rightClipPercent = clamp((1 - factor) * 100, 0, 100);
      overlayEl.style.clipPath = `inset(0 ${rightClipPercent.toFixed(2)}% 0 0)`;

      const isScanning = factor > 0.002 && factor < 0.998;
      if (isScanning) {
        scanEl.style.opacity = '1';
        scanEl.style.transform = `translate3d(${(factor * window.innerWidth).toFixed(1)}px, 0, 0)`;
        if (scanReadoutRef.current) {
          scanReadoutRef.current.textContent = `${scanPrefixRef.current} // ${(factor * 100).toFixed(1)}%`;
        }
      } else {
        scanEl.style.opacity = '0';
      }

      const canvas = oscCanvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = 320;
        const cssH = 84;
        const pxW = Math.round(cssW * dpr);
        const pxH = Math.round(cssH * dpr);
        if (canvas.width !== pxW || canvas.height !== pxH) {
          canvas.width = pxW;
          canvas.height = pxH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = 'rgba(7, 7, 9, 0.88)';
          ctx.fillRect(0, 0, cssW, cssH);

          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(237, 235, 228, 0.16)';
          ctx.strokeRect(0.5, 0.5, cssW - 1, cssH - 1);

          const y042 = cssH - 0.42 * (cssH - 12) - 6;
          const y065 = cssH - 0.65 * (cssH - 12) - 6;
          const y015 = cssH - 0.15 * (cssH - 12) - 6;

          ctx.setLineDash([2, 4]);
          ctx.strokeStyle = 'rgba(237, 235, 228, 0.28)';
          ctx.beginPath();
          ctx.moveTo(0, y042);
          ctx.lineTo(cssW, y042);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255, 68, 26, 0.36)';
          ctx.beginPath();
          ctx.moveTo(0, y065);
          ctx.lineTo(cssW, y065);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(155, 160, 171, 0.24)';
          ctx.beginPath();
          ctx.moveTo(0, y015);
          ctx.lineTo(cssW, y015);
          ctx.stroke();
          ctx.setLineDash([]);

          const osc = atmosphereBridge.oscilloscope;
          const N = OSCILLOSCOPE_BUFFER_SIZE;

          ctx.strokeStyle = 'rgba(255, 68, 26, 0.34)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let i = 0; i < N; i++) {
            const idx = (osc.head + i) % N;
            const jVal = clamp(osc.jerk[idx], 0, 1);
            if (jVal < 0.02) continue;
            const x = (i / (N - 1)) * (cssW - 8) + 4;
            const h = jVal * (cssH - 14);
            ctx.moveTo(x, cssH - 4);
            ctx.lineTo(x, cssH - 4 - h);
          }
          ctx.stroke();

          ctx.strokeStyle = '#EDEBE4';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          for (let i = 0; i < N; i++) {
            const idx = (osc.head + i) % N;
            const tVal = clamp(osc.tension[idx], 0, 1);
            const x = (i / (N - 1)) * (cssW - 8) + 4;
            const y = cssH - tVal * (cssH - 12) - 6;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          ctx.strokeStyle = '#FF441A';
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          for (let i = 0; i < N; i++) {
            const idx = (osc.head + i) % N;
            const eVal = clamp(osc.entropy[idx], 0, 1);
            const x = (i / (N - 1)) * (cssW - 8) + 4;
            const y = cssH - eVal * (cssH - 12) - 6;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          ctx.restore();
        }
      }

      if (telemetryLineRef.current) {
        const tau = atmosphereBridge.tension.toFixed(3);
        const he = atmosphereBridge.visitorEntropy.toFixed(3);
        const j = atmosphereBridge.kinematicJerk.toFixed(2);
        const st = atmosphereBridge.stillnessDuration.toFixed(1);
        telemetryLineRef.current.textContent = `τ=${tau} · H_e=${he} · J=${j} · STILL=${st}s`;
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
    };
  }, []);

  const currentActFigs = ACT_FIGS[activeAct] ?? ACT_FIGS[0];

  return (
    <>
      <div
        ref={scanlineRef}
        aria-hidden="true"
        data-noumenal-scanline="true"
        className="pointer-events-none fixed inset-y-0 left-0 z-[85] w-[2px] bg-[#EDEBE4] opacity-0 will-change-transform"
        style={{
          boxShadow: '0 0 18px rgba(237, 235, 228, 0.95), -6px 0 24px rgba(255, 68, 26, 0.65)',
        }}
      >
        <span
          ref={scanReadoutRef}
          className="font-hud-mono absolute top-1/2 left-3 -translate-y-1/2 whitespace-nowrap bg-[#070709]/92 px-2 py-0.5 text-[13px] tracking-[0.18em] text-[#EDEBE4]"
        >
          {t.noumenal.scanPrefix} // 0.0%
        </span>
      </div>

      <div
        ref={overlayRef}
        data-noumenal-overlay="true"
        data-noumenal-active={isNoumenalView ? 'true' : 'false'}
        aria-hidden={!isNoumenalView}
        className="pointer-events-none fixed inset-0 z-30 overflow-hidden select-none"
        style={{
          opacity: 0,
          clipPath: 'inset(0 100% 0 0)',
        }}
      >
        <div
          className="absolute inset-0"
          style={{
            margin: 'clamp(20px, 2.8vw, 44px)',
            border: '1px solid rgba(237, 235, 228, 0.2)',
          }}
        >
          <div
            className="absolute inset-y-0 w-px bg-[#EDEBE4]/28"
            style={{ left: '61.803%' }}
          >
            <span className="font-hud-mono absolute top-[43.5%] left-2 whitespace-nowrap bg-[#070709]/88 px-1.5 text-[13px] tracking-[0.14em] text-[#EDEBE4]/86">
              {t.noumenal.goldenAxis}
            </span>
          </div>

          <div
            className="absolute inset-y-0 w-px border-l border-dashed border-[#9BA0AB]/32"
            style={{ left: '38.197%' }}
          >
            <span className="font-hud-mono absolute bottom-2 left-2 whitespace-nowrap bg-[#070709]/85 px-1.5 text-[13px] tracking-[0.14em] text-[#EDEBE4]/74">
              {t.noumenal.conjugateAxis}
            </span>
          </div>

          <div
            className="absolute inset-x-0 h-px border-t border-dashed border-[#FF441A]/55"
            style={{ top: '42.0%' }}
          >
            <span className="font-hud-mono absolute -top-6 right-3 whitespace-nowrap bg-[#070709]/88 px-1.5 text-[13px] tracking-[0.14em] text-[#FF441A]">
              {t.noumenal.horizonDatum}
            </span>
          </div>

          <div
            className="font-hud-mono absolute -translate-x-1/2 -translate-y-1/2 text-[15px] text-[#FF441A]"
            style={{ left: '61.803%', top: '42.0%' }}
          >
            ◎
          </div>
        </div>

        <div
          data-noumenal-oscilloscope="true"
          className="fixed top-[92px] right-[clamp(20px,2.8vw,44px)] z-35 flex w-[280px] flex-col items-end gap-1.5 bg-[#070709]/90 p-2.5 sm:top-[98px] sm:w-[336px]"
          style={{
            borderTop: '1px solid rgba(237, 235, 228, 0.52)',
            borderBottom: '1px solid rgba(255, 68, 26, 0.62)',
          }}
        >
          <div className="font-hud-mono flex w-full items-center justify-between gap-2 text-[13px] tracking-[0.1em]">
            <span className="text-[#EDEBE4]">CH.01 // τ(t)</span>
            <span className="text-[#FF441A]">CH.02 // H_e &amp; JERK</span>
          </div>

          <canvas
            ref={oscCanvasRef}
            width={320}
            height={84}
            className="block h-[84px] w-full"
          />

          <div
            ref={telemetryLineRef}
            className="font-hud-mono w-full truncate text-right text-[13px] tracking-[0.1em] text-[#EDEBE4]/88"
          >
            τ=0.420 · H_e=0.080 · J=0.00 · STILL=0.0s
          </div>
        </div>

        <div
          data-noumenal-act-index="true"
          className="fixed bottom-[clamp(20px,2.8vw,44px)] left-[clamp(20px,2.8vw,44px)] z-35 hidden max-w-xl flex-col gap-2 border-l border-[#EDEBE4] bg-[#070709]/90 py-2.5 pl-4 lg:flex"
        >
          <div className="font-hud-mono flex items-center gap-2 text-[13px] tracking-[0.16em] text-[#EDEBE4]">
            <span>{t.noumenal.sectionPrefix} // 0{activeAct + 1}</span>
            <span className="text-[#FF441A]">{t.noumenal.blueprintTag}</span>
          </div>
          {currentActFigs.map((fig) => {
            const note = t.noumenal.notes[fig];
            return (
              <div key={fig} className="space-y-0.5">
                <div className="font-hud-mono text-[13px] tracking-[0.12em] text-[#FF441A]">
                  {fig} // {note.title}
                </div>
                <p className="font-zh-body text-[14px] leading-snug text-[#EDEBE4]/92">
                  {note.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
