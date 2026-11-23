import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import gsap from 'gsap';
import { Lock, Unlock, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import { TENSION_PRESETS, useMindscapeStore } from '@/store/useMindscapeStore';

const DIAL_SIZE = 116;
const CENTER = DIAL_SIZE / 2;
const RADIUS = 43;
const CHARGE_RADIUS = 53;
const CHARGE_CIRCUMFERENCE = 2 * Math.PI * CHARGE_RADIUS;

const START_DEG = 125;
const SWEEP_DEG = 230;
const TICK_COUNT = 24;

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
): string {
  const start = polarToCartesian(cx, cy, radius, startAngle);
  const end = polarToCartesian(cx, cy, radius, endAngle);
  const sweep = endAngle - startAngle;
  const largeArcFlag = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function pointerToTension(clientX: number, clientY: number, rect: DOMRect): number {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const rawDeg = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  const normalized = (rawDeg + 360) % 360;

  let offset = (normalized - START_DEG + 360) % 360;
  if (offset > SWEEP_DEG) {
    const deadZone = 360 - SWEEP_DEG;
    offset = offset - SWEEP_DEG < deadZone / 2 ? SWEEP_DEG : 0;
  }

  return clamp(offset / SWEEP_DEG, 0, 1);
}

/**
 * 右下角圆形「临界日晷控制器（Liminal Dial）」（去方框化 + 五语重构）
 * - 圆形日晷本体保持精密天文圆弧，下方三极跃迁条彻底去除矩形边框，以无框光点/下划线悬浮
 */
export function LiminalDial() {
  const { t } = useI18n();
  const dialRef = useRef<HTMLDivElement | null>(null);
  const chargeCircleRef = useRef<SVGCircleElement | null>(null);
  const chargeGlowRef = useRef<SVGCircleElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const tension = useMindscapeStore((state) => state.tension);
  const mode = useMindscapeStore((state) => state.mode);
  const holdPhase = useMindscapeStore((state) => state.holdPhase);
  const isTensionLocked = useMindscapeStore((state) => state.isTensionLocked);
  const isDriftingToLiminal = useMindscapeStore((state) => state.isDriftingToLiminal);
  const setTension = useMindscapeStore((state) => state.setTension);
  const sinkToAbyss = useMindscapeStore((state) => state.sinkToAbyss);
  const returnToLiminal = useMindscapeStore((state) => state.returnToLiminal);
  const bloomToFreedom = useMindscapeStore((state) => state.bloomToFreedom);
  const toggleTensionLock = useMindscapeStore((state) => state.toggleTensionLock);

  useEffect(() => {
    const tick = () => {
      const circle = chargeCircleRef.current;
      const glow = chargeGlowRef.current;
      if (!circle) return;

      const charge = atmosphereBridge.holdCharge;
      const shockBurst =
        atmosphereBridge.shockwaveAge >= 0 && atmosphereBridge.shockwaveAge < 0.45
          ? 1 - atmosphereBridge.shockwaveAge / 0.45
          : 0;

      const visibleProgress = Math.max(charge, shockBurst > 0 ? 1 : 0);
      const dashOffset = CHARGE_CIRCUMFERENCE * (1 - visibleProgress);
      circle.style.strokeDashoffset = dashOffset.toFixed(2);
      circle.style.opacity =
        charge > 0.01
          ? (0.35 + charge * 0.65).toFixed(3)
          : shockBurst > 0.01
            ? (shockBurst * 0.95).toFixed(3)
            : '0';

      if (glow) {
        glow.style.opacity =
          charge > 0.01
            ? (charge * 0.42).toFixed(3)
            : shockBurst > 0.01
              ? (shockBurst * 0.65).toFixed(3)
              : '0';
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
    };
  }, []);

  const lastSoundTensionRef = useRef<number>(tension);

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const node = dialRef.current;
      if (!node) return;
      const next = pointerToTension(clientX, clientY, node.getBoundingClientRect());
      const delta = next - lastSoundTensionRef.current;
      if (Math.abs(delta) >= 0.012) {
        lastSoundTensionRef.current = next;
        ambientAudioEngine.playDialDampingStep(next, delta);
      }
      setTension(next);
    },
    [setTension],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    useMindscapeStore.getState().beginUserInteraction('dial');
    updateFromPointer(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    event.stopPropagation();
    updateFromPointer(event.clientX, event.clientY);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDragging(false);
    useMindscapeStore.getState().endUserInteraction('dial');
  };

  useEffect(() => {
    return () => {
      useMindscapeStore.getState().endUserInteraction('dial');
    };
  }, []);

  const activeEndDeg = START_DEG + SWEEP_DEG * clamp(tension, 0.002, 1);
  const trackPath = describeArc(CENTER, CENTER, RADIUS, START_DEG, START_DEG + SWEEP_DEG);
  const activePath = describeArc(CENTER, CENTER, RADIUS, START_DEG, activeEndDeg);
  const handlePoint = polarToCartesian(CENTER, CENTER, RADIUS, activeEndDeg);
  const liminalMarkInner = polarToCartesian(
    CENTER,
    CENTER,
    RADIUS - 5,
    START_DEG + SWEEP_DEG * TENSION_PRESETS.LIMINAL,
  );
  const liminalMarkOuter = polarToCartesian(
    CENTER,
    CENTER,
    RADIUS + 5,
    START_DEG + SWEEP_DEG * TENSION_PRESETS.LIMINAL,
  );

  const dialAccent =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const isCharging = holdPhase === 'charging';
  const isIgnited = holdPhase === 'ignited';

  return (
    <aside
      aria-label={t.hud.dialAria}
      data-no-ignite="true"
      className="pointer-events-auto fixed right-[clamp(20px,2.8vw,44px)] bottom-[clamp(20px,2.8vw,44px)] z-40 flex flex-col items-end gap-2.5"
    >
      {/* 移动端收折态：54×54px 圆形微环 */}
      {!mobileExpanded && (
        <button
          type="button"
          onClick={() => setMobileExpanded(true)}
          aria-label={t.hud.dialExpandAria(tension.toFixed(2))}
          className="relative flex h-[54px] w-[54px] cursor-pointer items-center justify-center rounded-full sm:hidden"
          style={{
            background:
              'radial-gradient(circle, rgba(11,13,20,0.82) 0%, rgba(7,7,9,0.62) 72%, rgba(7,7,9,0.2) 100%)',
            backdropFilter: 'blur(10px)',
            boxShadow: `0 8px 24px rgba(7, 7, 9, 0.52), 0 0 18px ${dialAccent}28`,
          }}
        >
          <svg viewBox="0 0 54 54" className="h-[54px] w-[54px]" aria-hidden="true">
            <circle
              cx="27"
              cy="27"
              r="21"
              fill="none"
              stroke="rgba(237,235,228,0.16)"
              strokeWidth="1.2"
            />
            <circle
              cx="27"
              cy="27"
              r="21"
              fill="none"
              stroke={dialAccent}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeDasharray={`${(2 * Math.PI * 21).toFixed(1)}`}
              strokeDashoffset={`${(2 * Math.PI * 21 * (1 - clamp(tension, 0.03, 1))).toFixed(1)}`}
              transform="rotate(-90 27 27)"
            />
          </svg>
          <span className="font-hud-mono pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-medium tracking-[0.04em] text-[#EDEBE4]">
            {tension.toFixed(2)}
          </span>
        </button>
      )}

      {/* 完整日晷仪器与无框三极微调条 */}
      <div
        className={`${
          mobileExpanded ? 'flex' : 'hidden sm:flex'
        } origin-bottom-right flex-col items-end gap-2.5`}
      >
        {/* 移动端展开态无框收起微钮 */}
        <button
          type="button"
          onClick={() => setMobileExpanded(false)}
          aria-label={t.hud.dialCollapseAria}
          className="scrim-floating inline-flex cursor-pointer items-center gap-1 font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/84 sm:hidden"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>{t.hud.dialCollapse}</span>
        </button>

        {/* 圆形日晷仪器本体（柔和径向消融圆面，无厚重实边） */}
        <div
          ref={dialRef}
          role="slider"
          tabIndex={0}
          aria-label={t.hud.dialSliderAria}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={Number(tension.toFixed(2))}
          aria-valuetext={`${tension.toFixed(2)} ${t.common.modes[mode].shortTag}${
            isTensionLocked ? ` ${t.hud.dialLockedSuffix}` : ''
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
              event.preventDefault();
              const next = clamp(tension + 0.05, 0, 1);
              ambientAudioEngine.playDialDampingStep(next, 0.05);
              setTension(next);
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
              event.preventDefault();
              const next = clamp(tension - 0.05, 0, 1);
              ambientAudioEngine.playDialDampingStep(next, -0.05);
              setTension(next);
            }
          }}
          className={`relative flex h-[116px] w-[116px] touch-none select-none items-center justify-center rounded-full transition-all duration-300 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872] ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          } ${isCharging ? 'scale-[0.97]' : isIgnited ? 'scale-[1.03]' : ''}`}
          style={{
            background:
              'radial-gradient(circle, rgba(11,13,20,0.74) 0%, rgba(7,7,9,0.48) 68%, rgba(7,7,9,0) 100%)',
            backdropFilter: 'blur(8px)',
            boxShadow:
              isDragging || isIgnited
                ? `0 0 32px ${dialAccent}40`
                : isCharging
                  ? '0 0 26px rgba(242, 184, 114, 0.34)'
                  : '0 10px 28px rgba(7, 7, 9, 0.42)',
          }}
        >
          <svg
            width={DIAL_SIZE}
            height={DIAL_SIZE}
            viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
            className="overflow-visible"
          >
            <circle
              ref={chargeGlowRef}
              cx={CENTER}
              cy={CENTER}
              r={CHARGE_RADIUS}
              fill="none"
              stroke={isIgnited ? '#FF441A' : '#F2B872'}
              strokeWidth="4.5"
              opacity="0"
              style={{ filter: 'blur(3px)' }}
            />
            <circle
              ref={chargeCircleRef}
              cx={CENTER}
              cy={CENTER}
              r={CHARGE_RADIUS}
              fill="none"
              stroke={isIgnited ? '#FF441A' : '#F2B872'}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeDasharray={CHARGE_CIRCUMFERENCE}
              strokeDashoffset={CHARGE_CIRCUMFERENCE}
              opacity="0"
              transform={`rotate(-90 ${CENTER} ${CENTER})`}
            />

            {Array.from({ length: TICK_COUNT + 1 }).map((_, idx) => {
              const ratio = idx / TICK_COUNT;
              const angle = START_DEG + SWEEP_DEG * ratio;
              const isMajor = idx % 6 === 0;
              const p1 = polarToCartesian(CENTER, CENTER, RADIUS - (isMajor ? 4 : 2), angle);
              const p2 = polarToCartesian(CENTER, CENTER, RADIUS + (isMajor ? 2.5 : 1), angle);
              return (
                <line
                  key={idx}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="rgba(237,235,228,0.26)"
                  strokeWidth={isMajor ? 1 : 0.65}
                />
              );
            })}

            <path
              d={trackPath}
              fill="none"
              stroke="rgba(237, 235, 228, 0.16)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />

            <line
              x1={liminalMarkInner.x}
              y1={liminalMarkInner.y}
              x2={liminalMarkOuter.x}
              y2={liminalMarkOuter.y}
              stroke="#F2B872"
              strokeWidth="1.3"
              strokeOpacity="0.88"
            />

            <path
              d={activePath}
              fill="none"
              stroke={dialAccent}
              strokeWidth="2.1"
              strokeLinecap="round"
            />

            <circle
              cx={handlePoint.x}
              cy={handlePoint.y}
              r={isDragging ? 7.5 : 5.5}
              fill={dialAccent}
              fillOpacity="0.24"
            />
            <circle
              cx={handlePoint.x}
              cy={handlePoint.y}
              r="3.2"
              fill="#EDEBE4"
              stroke={dialAccent}
              strokeWidth="1.4"
            />
          </svg>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-hud-mono text-[13px] leading-none tracking-[0.06em] text-[#FF441A]/92">
              {isCharging ? t.hud.dialCenter.breathe : '↑1.0'}
            </span>
            <span className="font-hud-mono my-0.5 text-[16px] leading-tight font-medium tracking-[0.06em] text-[#EDEBE4]">
              {tension.toFixed(2)}
            </span>
            <span className="font-hud-mono text-[13px] leading-none tracking-[0.06em] text-[#EDEBE4]/74">
              {isTensionLocked
                ? t.hud.dialCenter.still
                : isDriftingToLiminal
                  ? '↺0.42'
                  : '↓0.0'}
            </span>
          </div>
        </div>

        {/* 无框悬浮三极跃迁 + 驻留微调刻度（彻底去除旧矩形底框与边框） */}
        <div
          className="scrim-floating flex items-center gap-2 py-0.5"
          style={{ textShadow: '0 2px 12px rgba(7, 7, 9, 0.94)' }}
        >
          <button
            type="button"
            data-cursor="interactive"
            onClick={sinkToAbyss}
            title={t.hud.dialModes.abyssTitle}
            className={`cursor-pointer px-1 py-0.5 font-hud-mono text-[13px] tracking-[0.12em] transition-colors duration-300 ${
              mode === 'ABYSS'
                ? 'text-[#EDEBE4] underline decoration-[#9BA0AB] underline-offset-4'
                : 'text-[#EDEBE4]/74 hover:text-[#EDEBE4]'
            }`}
          >
            {t.hud.dialModes.abyss}
          </button>
          <span className="text-[13px] text-[#EDEBE4]/28" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            data-cursor="interactive"
            onClick={returnToLiminal}
            title={t.hud.dialModes.liminalTitle}
            className={`cursor-pointer px-1 py-0.5 font-hud-mono text-[13px] tracking-[0.12em] transition-colors duration-300 ${
              mode === 'LIMINAL'
                ? 'text-[#F2B872] underline decoration-[#F2B872] underline-offset-4'
                : 'text-[#EDEBE4]/74 hover:text-[#EDEBE4]'
            }`}
          >
            {t.hud.dialModes.liminal}
          </button>
          <span className="text-[13px] text-[#EDEBE4]/28" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            data-cursor="interactive"
            onClick={bloomToFreedom}
            title={t.hud.dialModes.bloomTitle}
            className={`cursor-pointer px-1 py-0.5 font-hud-mono text-[13px] tracking-[0.12em] transition-colors duration-300 ${
              mode === 'BLOOM'
                ? 'text-[#EDEBE4] underline decoration-[#FF441A] underline-offset-4'
                : 'text-[#EDEBE4]/74 hover:text-[#EDEBE4]'
            }`}
          >
            {t.hud.dialModes.bloom}
          </button>

          <span className="mx-0.5 h-3 w-px bg-[#EDEBE4]/24" aria-hidden="true" />

          <button
            type="button"
            data-cursor="interactive"
            onClick={toggleTensionLock}
            aria-pressed={isTensionLocked}
            aria-label={
              isTensionLocked ? t.hud.dialModes.unlockAria : t.hud.dialModes.lockAria
            }
            title={
              isTensionLocked ? t.hud.dialModes.lockTitle : t.hud.dialModes.unlockedTitle
            }
            className={`inline-flex cursor-pointer items-center gap-1 px-1 py-0.5 font-hud-mono text-[13px] tracking-[0.1em] transition-colors duration-300 ${
              isTensionLocked
                ? 'text-[#F2B872]'
                : 'text-[#EDEBE4]/74 hover:text-[#EDEBE4]'
            }`}
          >
            {isTensionLocked ? (
              <Lock className="h-3.5 w-3.5" strokeWidth={1.6} />
            ) : (
              <Unlock className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
            <span>{isTensionLocked ? t.hud.dialModes.locked : t.hud.dialModes.lock}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
