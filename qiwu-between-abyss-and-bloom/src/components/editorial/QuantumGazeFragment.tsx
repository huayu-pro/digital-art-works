import { useEffect, useMemo, useRef } from 'react';
import gsap from 'gsap';
import { useI18n } from '@/i18n';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp, lerp, smoothstep } from '@/lib/math';
import { useMindscapeStore } from '@/store/useMindscapeStore';

export interface QuantumGazeFragmentProps {
  id: string;
  zh: string;
  en: string;
  stillnessPoemZh: string;
  stillnessPoemEn: string;
  coordinateCode?: string;
  marginAlign?: 'right' | 'left' | 'bottom';
  quoted?: boolean;
  className?: string;
}

/** 自适应分词：东亚方块字按 1~2 字簇切分，拉丁语系按词元切分（避免切断法/英单词） */
function splitPrimaryIntoTokens(text: string): { tokens: string[]; spaced: boolean } {
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
  if (!hasCjk) {
    return { tokens: text.trim().split(/\s+/).filter(Boolean), spaced: true };
  }
  const chars = Array.from(text);
  if (chars.length <= 14) return { tokens: chars, spaced: false };
  const clusters: string[] = [];
  for (let i = 0; i < chars.length; i += 2) {
    clusters.push(chars.slice(i, i + 2).join(''));
  }
  return { tokens: clusters, spaced: false };
}

function splitCompanionIntoTokens(text: string): { tokens: string[]; spaced: boolean } {
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
  if (!hasCjk) {
    return { tokens: text.trim().split(/\s+/).filter(Boolean), spaced: true };
  }
  const chars = Array.from(text);
  if (chars.length <= 16) return { tokens: chars, spaced: false };
  const clusters: string[] = [];
  for (let i = 0; i < chars.length; i += 2) {
    clusters.push(chars.slice(i, i + 2).join(''));
  }
  return { tokens: clusters, spaced: false };
}

/**
 * 作品的“主体性与抵抗”（凝视悖论 / Quantum Observer Paradox）— 五语 + ButTaiwan 杂志字阶
 */
export function QuantumGazeFragment({
  id,
  zh,
  en,
  stillnessPoemZh,
  stillnessPoemEn,
  coordinateCode = 'GAZE // PARADOX',
  marginAlign = 'right',
  quoted = false,
  className = '',
}: QuantumGazeFragmentProps) {
  const { locale, t } = useI18n();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const zhLineRef = useRef<HTMLParagraphElement | null>(null);
  const enLineRef = useRef<HTMLParagraphElement | null>(null);
  const stillnessAsideRef = useRef<HTMLDivElement | null>(null);
  const statusBadgeRef = useRef<HTMLSpanElement | null>(null);
  const zhClusterRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const enWordRefs = useRef<Array<HTMLSpanElement | null>>([]);

  const isNoumenalView = useMindscapeStore((state) => state.isNoumenalView);

  const primarySplit = useMemo(() => splitPrimaryIntoTokens(zh), [zh]);
  const companionSplit = useMemo(() => splitCompanionIntoTokens(en), [en]);

  // 清除长度变化后的旧 ref 槽位
  zhClusterRefs.current.length = primarySplit.tokens.length;
  enWordRefs.current.length = companionSplit.tokens.length;

  const qgCopyRef = useRef(t.editorial.quantumGaze);
  qgCopyRef.current = t.editorial.quantumGaze;

  useEffect(() => {
    const state = {
      agitationEnv: 0,
      stillnessEnv: 0,
      phaseTime: 0,
      lastPhaseAttr: 'neutral',
    };

    const tick = (_time: number, deltaTime: number) => {
      const rootEl = rootRef.current;
      if (!rootEl) return;

      const dt = clamp(deltaTime / 1000, 0.004, 0.05);
      state.phaseTime += dt;

      const entropy = atmosphereBridge.visitorEntropy;
      const stillness = atmosphereBridge.stillnessDuration;
      const reducedMotion = atmosphereBridge.reducedMotion;

      const isAgitated = entropy > 0.65;
      const targetAgitation = isAgitated
        ? clamp(0.45 + ((entropy - 0.65) / 0.35) * 0.55, 0.45, 1.0)
        : smoothstep(0.52, 0.65, entropy) * 0.24;

      const isStillGaze = stillness > 2.2 && entropy < 0.15;
      const targetStillness = isStillGaze
        ? clamp(0.82 + smoothstep(2.2, 3.2, stillness) * 0.18, 0.82, 1.0)
        : 0;

      const agiRate = targetAgitation > state.agitationEnv ? 14.0 : 5.5;
      state.agitationEnv +=
        (targetAgitation - state.agitationEnv) * (1 - Math.exp(-agiRate * dt));
      if (state.agitationEnv < 0.003 && targetAgitation === 0) {
        state.agitationEnv = 0;
      }

      const stillRate = targetStillness > state.stillnessEnv ? 4.2 : 9.0;
      state.stillnessEnv +=
        (targetStillness - state.stillnessEnv) * (1 - Math.exp(-stillRate * dt));
      if (state.stillnessEnv < 0.003 && targetStillness === 0) {
        state.stillnessEnv = 0;
      }

      const currentPhase = isAgitated
        ? 'agitated'
        : isStillGaze
          ? 'still-gaze'
          : 'neutral';

      if (state.lastPhaseAttr !== currentPhase) {
        state.lastPhaseAttr = currentPhase;
        rootEl.dataset.gazePhase = currentPhase;
        rootEl.dataset.dispersionActive = isAgitated ? 'true' : 'false';
        rootEl.dataset.stillnessRevealed = isStillGaze ? 'true' : 'false';
      }

      const agi = state.agitationEnv;
      const still = state.stillnessEnv;

      if (zhLineRef.current) {
        const blurPx = reducedMotion ? 0 : agi * 2.35;
        zhLineRef.current.style.filter =
          blurPx > 0.08
            ? `blur(${blurPx.toFixed(2)}px)`
            : still > 0.5
              ? 'contrast(1.14) brightness(1.06)'
              : 'none';
      }

      if (enLineRef.current) {
        const blurPx = reducedMotion ? 0 : agi * 1.95;
        enLineRef.current.style.filter =
          blurPx > 0.08
            ? `blur(${blurPx.toFixed(2)}px)`
            : still > 0.5
              ? 'contrast(1.12)'
              : 'none';
      }

      const ptrOffsetX = atmosphereBridge.mouseX - 0.5;
      const ptrOffsetY = atmosphereBridge.mouseY - 0.5;

      const zhNodes = zhClusterRefs.current;
      for (let i = 0; i < zhNodes.length; i++) {
        const el = zhNodes[i];
        if (!el) continue;

        if (agi < 0.01 || reducedMotion) {
          if (el.style.transform) el.style.transform = '';
          if (el.style.textShadow) el.style.textShadow = '';
          if (el.style.opacity) el.style.opacity = '';
          continue;
        }

        const normPos = zhNodes.length > 1 ? i / (zhNodes.length - 1) - 0.5 : 0;
        const waveA = Math.sin(state.phaseTime * 11.5 + i * 1.73);
        const waveB = Math.cos(state.phaseTime * 9.2 - i * 2.19);
        const kerningTearX = normPos * 32 + (i % 2 === 0 ? -1 : 1) * 4.5;
        const repelX = (kerningTearX - ptrOffsetX * 14 + waveA * 7.5) * agi;
        const repelY = ((i % 2 === 0 ? -1 : 1) * 5.5 - ptrOffsetY * 9 + waveB * 5.2) * agi;
        const skewDeg = waveA * 6.5 * agi;

        el.style.transform = `translate3d(${repelX.toFixed(2)}px, ${repelY.toFixed(2)}px, 0) skewX(${skewDeg.toFixed(1)}deg)`;

        const caShift = (4.5 + Math.abs(waveA) * 6.5) * agi;
        const cobaltAlpha = (0.78 * agi).toFixed(2);
        const flameAlpha = (0.74 * agi).toFixed(2);
        el.style.textShadow = `${caShift.toFixed(1)}px ${(-caShift * 0.38).toFixed(1)}px 0 rgba(18, 56, 181, ${cobaltAlpha}), ${(-caShift).toFixed(1)}px ${(caShift * 0.42).toFixed(1)}px 0 rgba(255, 68, 26, ${flameAlpha})`;
        el.style.opacity = lerp(1.0, 0.58, agi).toFixed(2);
      }

      const enNodes = enWordRefs.current;
      for (let i = 0; i < enNodes.length; i++) {
        const el = enNodes[i];
        if (!el) continue;

        if (agi < 0.01 || reducedMotion) {
          if (el.style.transform) el.style.transform = '';
          if (el.style.textShadow) el.style.textShadow = '';
          if (el.style.opacity) el.style.opacity = '';
          continue;
        }

        const normPos = enNodes.length > 1 ? i / (enNodes.length - 1) - 0.5 : 0;
        const wave = Math.sin(state.phaseTime * 10.4 + i * 1.91);
        const kerningTearX = normPos * 36 + (i % 2 === 0 ? -1 : 1) * 5.0;
        const repelX = (kerningTearX - ptrOffsetX * 12 + wave * 6.2) * agi;
        const repelY = ((i % 2 === 0 ? 1 : -1) * 4.2 + wave * 3.8) * agi;

        el.style.transform = `translate3d(${repelX.toFixed(2)}px, ${repelY.toFixed(2)}px, 0)`;
        const caShift = (3.8 + Math.abs(wave) * 5.2) * agi;
        el.style.textShadow = `${caShift.toFixed(1)}px 0 0 rgba(18, 56, 181, ${(0.74 * agi).toFixed(2)}), ${(-caShift).toFixed(1)}px 0 0 rgba(255, 68, 26, ${(0.68 * agi).toFixed(2)})`;
        el.style.opacity = lerp(0.9, 0.52, agi).toFixed(2);
      }

      if (stillnessAsideRef.current) {
        stillnessAsideRef.current.style.opacity = still.toFixed(3);
        const slideOffset = reducedMotion ? 0 : (1 - still) * 8;
        stillnessAsideRef.current.style.transform = `translate3d(0, ${slideOffset.toFixed(2)}px, 0)`;
      }

      if (statusBadgeRef.current) {
        if (isAgitated) {
          statusBadgeRef.current.textContent = qgCopyRef.current.repulsionTag(entropy.toFixed(2));
          statusBadgeRef.current.style.color = '#FF441A';
        } else if (isStillGaze) {
          statusBadgeRef.current.textContent = qgCopyRef.current.crystallizedTag(stillness.toFixed(1));
          statusBadgeRef.current.style.color = '#F2B872';
        } else {
          statusBadgeRef.current.textContent = `${coordinateCode} // H_e ${entropy.toFixed(2)}`;
          statusBadgeRef.current.style.color = 'rgba(237, 235, 228, 0.72)';
        }
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
    };
  }, [coordinateCode, companionSplit.tokens.length, primarySplit.tokens.length, locale]);

  const companionIsLatin = !/[\u3040-\u30ff\u3400-\u9fff]/.test(en);

  return (
    <div
      ref={rootRef}
      data-quantum-gaze-id={id}
      data-gaze-phase="neutral"
      data-dispersion-active="false"
      data-stillness-revealed="false"
      className={`relative flex flex-col gap-3 ${className}`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="h-px w-6 bg-[#F2B872]/65 transition-all duration-500"
        />
        <span
          ref={statusBadgeRef}
          className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/74 transition-colors duration-300"
        >
          {coordinateCode} // H_e 0.08
        </span>
      </div>

      {/* 主体哲思短句（杂志级 20px~26px，伴生拉丁文 1.22x 比例） */}
      <div className="relative space-y-2.5">
        <p
          ref={zhLineRef}
          className="type-body font-zh-display font-light text-[#EDEBE4] will-change-[filter]"
          style={{ letterSpacing: primarySplit.spaced ? '0.015em' : '0.06em' }}
        >
          {quoted && <span className="text-[#F2B872]/88">{t.common.quoteOpen}</span>}
          {primarySplit.tokens.map((token, idx) => (
            <span key={`qg-p-${idx}`}>
              <span
                ref={(el) => {
                  zhClusterRefs.current[idx] = el;
                }}
                data-quantum-glyph="zh"
                className="inline-block will-change-[transform,opacity]"
              >
                {token}
              </span>
              {primarySplit.spaced && idx < primarySplit.tokens.length - 1 ? ' ' : ''}
            </span>
          ))}
          {quoted && <span className="text-[#F2B872]/88">{t.common.quoteClose}</span>}
        </p>

        <p
          ref={enLineRef}
          className={`font-zh-body font-light text-[#EDEBE4]/86 will-change-[filter] ${
            companionIsLatin
              ? 'text-[clamp(1.42rem,1.9vw,1.98rem)] leading-[1.38] italic tracking-[0.02em]'
              : 'font-hand text-[clamp(1.05rem,1.25vw,1.28rem)] leading-[1.68] tracking-[0.08em]'
          }`}
        >
          {companionSplit.tokens.map((token, idx) => (
            <span key={`qg-c-${idx}`}>
              <span
                ref={(el) => {
                  enWordRefs.current[idx] = el;
                }}
                data-quantum-glyph="en"
                className="inline-block will-change-[transform,opacity]"
              >
                {token}
              </span>
              {companionSplit.spaced && idx < companionSplit.tokens.length - 1 ? ' ' : ''}
            </span>
          ))}
        </p>
      </div>

      {/* 仅向“静止者”显露的页边无框极细手札诗句 */}
      <div
        ref={stillnessAsideRef}
        data-stillness-epigraph={id}
        aria-live="polite"
        style={{ opacity: 0 }}
        className={`pointer-events-none relative mt-2 border-l border-[#F2B872]/75 pl-4 transition-opacity duration-300 ${
          marginAlign === 'right'
            ? 'xl:ml-6'
            : marginAlign === 'left'
              ? 'xl:mr-6'
              : ''
        }`}
      >
        <div className="font-hud-mono mb-1 flex flex-wrap items-center gap-2 text-[13px] tracking-[0.16em] text-[#F2B872]">
          <span>{t.editorial.quantumGaze.stillnessHeader}</span>
          <span className="text-[#EDEBE4]/45">//</span>
          <span>{t.editorial.quantumGaze.stillnessSub}</span>
        </div>
        <p className="font-hand text-[17px] leading-relaxed tracking-[0.06em] text-[#EDEBE4]">
          {stillnessPoemZh}
        </p>
        <p className="font-zh-body mt-0.5 text-[18px] italic leading-snug tracking-[0.02em] text-[#F2B872]/90">
          {stillnessPoemEn}
        </p>
      </div>

      {isNoumenalView && (
        <div
          data-noumenal-gaze-formula={id}
          className="font-hud-mono mt-1 border-t border-dashed border-[#EDEBE4]/35 pt-1.5 text-[13px] tracking-[0.14em] text-[#FF441A]"
        >
          PARADOX GATE // REPULSE IF H_e(v, κ&apos;, J) &gt; 0.65 · CRYSTALLIZE IF T_still &gt; 2.2s &amp; H_e &lt; 0.15
        </div>
      )}
    </div>
  );
}
