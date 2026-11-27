import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { useI18n } from '@/i18n';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp, lerp, smoothstep } from '@/lib/math';

export interface PhotosensitiveOpticalState {
  progress: number;
  focusX: number;
  imprintRatio: number;
  isExpanded: boolean;
}

export interface PhotosensitiveQuoteHandle {
  updateOpticalState: (state: PhotosensitiveOpticalState) => void;
}

interface PhotosensitiveQuoteProps {
  zh: string;
  en: string;
  mode: 'in-plate' | 'editorial';
  eyebrow?: string;
  className?: string;
}

function segmentPrimaryQuote(text: string): { segments: string[]; spaced: boolean } {
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
  if (!hasCjk) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length <= 3) return { segments: [text], spaced: true };
    const groupCount = words.length >= 10 ? 4 : 3;
    const perGroup = Math.ceil(words.length / groupCount);
    const groups: string[] = [];
    for (let i = 0; i < words.length; i += perGroup) {
      groups.push(words.slice(i, i + perGroup).join(' '));
    }
    return { segments: groups, spaced: true };
  }

  const rawClauses = text
    .split(/(?<=[，、。；：——])/)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: string[] = [];
  for (const clause of rawClauses) {
    if (clause.length > 9) {
      const mid = Math.ceil(clause.length / 2);
      segments.push(clause.slice(0, mid), clause.slice(mid));
    } else {
      segments.push(clause);
    }
  }
  return { segments: segments.length > 0 ? segments : [text], spaced: false };
}

function segmentCompanionQuote(text: string): { segments: string[]; spaced: boolean } {
  return segmentPrimaryQuote(text);
}

/**
 * 金句的「光敏排版」（PhotosensitiveQuote）— 五语自适应切分 + ButTaiwan 杂志字阶
 */
export const PhotosensitiveQuote = forwardRef<PhotosensitiveQuoteHandle, PhotosensitiveQuoteProps>(
  function PhotosensitiveQuote({ zh, en, mode, eyebrow, className = '' }, ref) {
    const { t } = useI18n();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const scrimRef = useRef<HTMLDivElement | null>(null);
    const meniscusRef = useRef<HTMLSpanElement | null>(null);
    const eyebrowRef = useRef<HTMLParagraphElement | null>(null);
    const zhLineRef = useRef<HTMLParagraphElement | null>(null);
    const enLineRef = useRef<HTMLParagraphElement | null>(null);
    const zhSegRefs = useRef<Array<HTMLSpanElement | null>>([]);
    const enSegRefs = useRef<Array<HTMLSpanElement | null>>([]);

    const primarySplit = useMemo(() => segmentPrimaryQuote(zh), [zh]);
    const companionSplit = useMemo(() => segmentCompanionQuote(en), [en]);

    zhSegRefs.current.length = primarySplit.segments.length;
    enSegRefs.current.length = companionSplit.segments.length;

    const primaryIsLatin = primarySplit.spaced;
    const companionIsLatin = companionSplit.spaced;

    useImperativeHandle(
      ref,
      () => ({
        updateOpticalState(state: PhotosensitiveOpticalState) {
          const rootEl = rootRef.current;
          if (!rootEl) return;

          const prefersReduced = atmosphereBridge.reducedMotion;
          const isTouchDevice =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(hover: none) and (pointer: coarse)').matches;

          const progress = state.isExpanded ? 1 : clamp(state.progress, 0, 1);
          const focusX = clamp(state.focusX, 0, 1);
          const imprint = clamp(state.imprintRatio, 0, 1);

          rootEl.dataset.developProgress = progress.toFixed(3);

          if (mode === 'in-plate') {
            const restFloor = imprint * 0.14;
            const globalClarity = clamp(progress * 1.18, restFloor, 1);
            const zhTrackingEm = primaryIsLatin
              ? lerp(0.08, 0.015, smoothstep(0.02, 0.92, globalClarity))
              : lerp(0.24, 0.08, smoothstep(0.02, 0.92, globalClarity));
            const enTrackingEm = companionIsLatin
              ? lerp(0.1, 0.02, smoothstep(0.02, 0.92, globalClarity))
              : lerp(0.18, 0.06, smoothstep(0.02, 0.92, globalClarity));

            rootEl.dataset.zhTracking = zhTrackingEm.toFixed(3);

            if (scrimRef.current) {
              const scrimAlpha = smoothstep(0.06, 0.72, progress);
              scrimRef.current.style.opacity = clamp(scrimAlpha + restFloor * 0.65, 0, 1).toFixed(3);
            }

            if (eyebrowRef.current) {
              const eyebrowAlpha = clamp(smoothstep(0.12, 0.78, globalClarity), restFloor * 0.9, 0.95);
              eyebrowRef.current.style.opacity = eyebrowAlpha.toFixed(3);
              eyebrowRef.current.style.letterSpacing = `${lerp(0.3, 0.18, smoothstep(0, 0.9, globalClarity)).toFixed(3)}em`;
            }

            if (zhLineRef.current) {
              zhLineRef.current.style.letterSpacing = `${zhTrackingEm.toFixed(3)}em`;
              const zhLift = prefersReduced ? 0 : lerp(6.5, 0, smoothstep(0, 0.88, globalClarity));
              zhLineRef.current.style.transform =
                zhLift > 0.08 ? `translate3d(0, ${zhLift.toFixed(2)}px, 0)` : '';
            }
            if (enLineRef.current) {
              enLineRef.current.style.letterSpacing = `${enTrackingEm.toFixed(3)}em`;
              const enLift = prefersReduced ? 0 : lerp(5.0, 0, smoothstep(0.05, 0.92, globalClarity));
              enLineRef.current.style.transform =
                enLift > 0.08 ? `translate3d(0, ${enLift.toFixed(2)}px, 0)` : '';
            }

            const updateSegments = (
              refs: Array<HTMLSpanElement | null>,
              count: number,
              maxBlurPx: number,
              maxOpacity: number,
              isPrimary: boolean,
            ) => {
              for (let i = 0; i < count; i++) {
                const el = refs[i];
                if (!el) continue;
                const anchorX = count === 1 ? 0.5 : lerp(0.18, 0.82, i / (count - 1));
                const proximity = Math.exp(-Math.pow((focusX - anchorX) / 0.4, 2));
                const localBeamBoost = state.isExpanded
                  ? 1
                  : proximity * Math.min(progress * 1.55, 0.36);
                const localClarity = clamp(
                  progress * 0.86 + localBeamBoost,
                  restFloor,
                  1,
                );

                const opacity = clamp(
                  lerp(restFloor, maxOpacity, smoothstep(0.03, 0.86, localClarity)),
                  0,
                  maxOpacity,
                );
                el.style.opacity = opacity.toFixed(3);

                if (prefersReduced) {
                  el.style.filter = '';
                  continue;
                }

                const blurPx = lerp(maxBlurPx, 0, Math.pow(smoothstep(0, 0.94, localClarity), 0.72));
                const midGlow = Math.sin(smoothstep(0.08, 0.92, localClarity) * Math.PI);
                const brightness = lerp(0.76, 1.06, localClarity);

                if (blurPx < 0.08 && Math.abs(brightness - 1) < 0.04) {
                  el.style.filter = '';
                } else if (blurPx < 0.08) {
                  el.style.filter = `brightness(${brightness.toFixed(2)})`;
                } else {
                  el.style.filter = `blur(${blurPx.toFixed(2)}px) brightness(${brightness.toFixed(2)})`;
                }

                el.style.textShadow =
                  midGlow > 0.12 && isPrimary
                    ? `0 2px 12px rgba(7, 7, 9, 0.9), 0 0 ${(12 * midGlow).toFixed(1)}px rgba(242, 184, 114, ${(0.36 * midGlow).toFixed(2)})`
                    : '0 2px 10px rgba(7, 7, 9, 0.9)';
              }
            };

            updateSegments(zhSegRefs.current, primarySplit.segments.length, 5.4, 1.0, true);
            updateSegments(enSegRefs.current, companionSplit.segments.length, 4.2, 0.9, false);
          } else {
            const editorialRestClarity = lerp(0, 0.44, imprint);
            const effective = clamp(Math.max(progress * 1.15, editorialRestClarity), 0, 1);

            const zhTrackingEm = primaryIsLatin
              ? lerp(0.04, 0.01, smoothstep(0, 0.88, effective))
              : lerp(0.12, 0.05, smoothstep(0, 0.88, effective));
            const enTrackingEm = companionIsLatin
              ? lerp(0.05, 0.015, smoothstep(0, 0.88, effective))
              : lerp(0.1, 0.04, smoothstep(0, 0.88, effective));
            rootEl.dataset.zhTracking = zhTrackingEm.toFixed(3);

            if (zhLineRef.current) {
              zhLineRef.current.style.letterSpacing = `${zhTrackingEm.toFixed(3)}em`;
            }
            if (enLineRef.current) {
              enLineRef.current.style.letterSpacing = `${enTrackingEm.toFixed(3)}em`;
            }

            if (meniscusRef.current) {
              const fillRatio = clamp(Math.max(progress, imprint * 0.28), 0.12, 1);
              meniscusRef.current.style.transform = `scaleY(${fillRatio.toFixed(3)})`;
              meniscusRef.current.style.opacity = lerp(0.42, 0.95, fillRatio).toFixed(3);
            }

            const updateEditorialSegments = (
              refs: Array<HTMLSpanElement | null>,
              count: number,
              restBlur: number,
              minOpacity: number,
              maxOpacity: number,
            ) => {
              for (let i = 0; i < count; i++) {
                const el = refs[i];
                if (!el) continue;
                const anchorX = count === 1 ? 0.5 : lerp(0.18, 0.82, i / (count - 1));
                const proximity = Math.exp(-Math.pow((focusX - anchorX) / 0.46, 2));
                const localBoost = state.isExpanded ? 1 : proximity * Math.min(progress * 1.25, 0.28);
                const localClarity = clamp(
                  Math.max(progress * 0.92 + localBoost, editorialRestClarity),
                  0,
                  1,
                );

                const opacity = lerp(minOpacity, maxOpacity, smoothstep(0, 0.82, localClarity));
                el.style.opacity = opacity.toFixed(3);

                if (prefersReduced) {
                  el.style.filter = '';
                  continue;
                }

                const blurPx = lerp(restBlur, 0, smoothstep(0.04, 0.76, localClarity));
                el.style.filter = blurPx > 0.06 ? `blur(${blurPx.toFixed(2)}px)` : '';
              }
            };

            const restEditorialZhBlur = isTouchDevice ? 0 : 0.75;
            const restEditorialEnBlur = isTouchDevice ? 0 : 0.55;
            updateEditorialSegments(
              zhSegRefs.current,
              primarySplit.segments.length,
              restEditorialZhBlur,
              0.78,
              1.0,
            );
            updateEditorialSegments(
              enSegRefs.current,
              companionSplit.segments.length,
              restEditorialEnBlur,
              0.72,
              0.94,
            );
          }
        },
      }),
      [
        companionIsLatin,
        companionSplit.segments.length,
        mode,
        primaryIsLatin,
        primarySplit.segments.length,
      ],
    );

    if (mode === 'in-plate') {
      return (
        <div
          ref={rootRef}
          data-photosensitive-quote="in-plate"
          data-develop-progress="0.000"
          data-zh-tracking="0.240"
          className={`pointer-events-none absolute inset-0 z-10 flex flex-col justify-center px-8 py-10 sm:px-12 ${className}`}
        >
          <div className="relative max-w-[92%] space-y-2.5 border-l border-[#F2B872]/60 px-5 py-3.5">
            <div
              ref={scrimRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10"
              style={{
                opacity: 0,
                background:
                  'linear-gradient(90deg, rgba(7,7,9,0.78) 0%, rgba(7,7,9,0.44) 72%, rgba(7,7,9,0) 100%)',
              }}
            />

            {eyebrow && (
              <p
                ref={eyebrowRef}
                className="font-hud-mono text-[13px] tracking-[0.18em] text-[#F2B872]/95"
                style={{ opacity: 0 }}
              >
                {eyebrow}
              </p>
            )}

            <p
              ref={zhLineRef}
              className="type-body font-zh-display text-[#EDEBE4] will-change-transform"
              style={{ letterSpacing: primaryIsLatin ? '0.02em' : '0.16em' }}
            >
              {primarySplit.segments.map((seg, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === primarySplit.segments.length - 1;
                return (
                  <span
                    key={`in-p-${idx}`}
                    ref={(el) => {
                      zhSegRefs.current[idx] = el;
                    }}
                    className="inline opacity-0 will-change-[opacity,filter]"
                  >
                    {isFirst ? t.common.quoteOpen : ''}
                    {seg}
                    {primarySplit.spaced && !isLast ? ' ' : ''}
                    {isLast ? t.common.quoteClose : ''}
                  </span>
                );
              })}
            </p>

            <p
              ref={enLineRef}
              className={`will-change-transform ${
                companionIsLatin
                  ? 'font-zh-body text-[clamp(1.38rem,1.8vw,1.9rem)] italic leading-snug text-[#EDEBE4]/92'
                  : 'font-hand text-[clamp(1.05rem,1.25vw,1.28rem)] leading-relaxed text-[#F2B872]/88'
              }`}
            >
              {companionSplit.segments.map((seg, idx) => (
                <span
                  key={`in-c-${idx}`}
                  ref={(el) => {
                    enSegRefs.current[idx] = el;
                  }}
                  className="inline opacity-0 will-change-[opacity,filter]"
                >
                  {seg}
                  {companionSplit.spaced && idx < companionSplit.segments.length - 1 ? ' ' : ''}
                </span>
              ))}
            </p>
          </div>
        </div>
      );
    }

    return (
      <div
        ref={rootRef}
        data-photosensitive-quote="editorial"
        data-develop-progress="0.000"
        data-zh-tracking="0.120"
        className={`relative pl-4 ${className}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0.5 left-0 w-px bg-[var(--hairline-color)]"
        />
        <span
          ref={meniscusRef}
          aria-hidden="true"
          className="absolute inset-y-0.5 left-0 w-px origin-bottom bg-[#F2B872] transition-colors duration-300"
          style={{ transform: 'scaleY(0.12)', opacity: 0.42 }}
        />

        <blockquote className="space-y-2.5">
          <p
            ref={zhLineRef}
            className="type-body font-zh-body text-[var(--ink-primary)]"
            style={{ letterSpacing: primaryIsLatin ? '0.015em' : '0.08em' }}
          >
            {primarySplit.segments.map((seg, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === primarySplit.segments.length - 1;
              return (
                <span
                  key={`ed-p-${idx}`}
                  ref={(el) => {
                    zhSegRefs.current[idx] = el;
                  }}
                  className="inline will-change-[opacity,filter]"
                  style={{ opacity: 0.86 }}
                >
                  {isFirst ? t.common.quoteOpen : ''}
                  {seg}
                  {primarySplit.spaced && !isLast ? ' ' : ''}
                  {isLast ? t.common.quoteClose : ''}
                </span>
              );
            })}
          </p>

          <p
            ref={enLineRef}
            className={
              companionIsLatin
                ? 'font-zh-body text-[clamp(1.4rem,1.85vw,1.95rem)] italic leading-snug text-[#EDEBE4]/82'
                : 'font-hand text-[clamp(1.06rem,1.28vw,1.3rem)] leading-relaxed text-[#F2B872]/82'
            }
          >
            {companionSplit.segments.map((seg, idx) => (
              <span
                key={`ed-c-${idx}`}
                ref={(el) => {
                  enSegRefs.current[idx] = el;
                }}
                className="inline will-change-[opacity,filter]"
                style={{ opacity: 0.78 }}
              >
                {seg}
                {companionSplit.spaced && idx < companionSplit.segments.length - 1 ? ' ' : ''}
              </span>
            ))}
          </p>
        </blockquote>
      </div>
    );
  },
);
