import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useI18n } from '@/i18n';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { resolveCursorMode, type CursorSemanticMode } from '@/lib/interactionZones';
import { clamp } from '@/lib/math';
import { useMindscapeStore } from '@/store/useMindscapeStore';

const RING_BASE = 34;
const CHARGE_RING_R = 23;
const CHARGE_CIRCUMFERENCE = 2 * Math.PI * CHARGE_RING_R;

/**
 * 桌面端自定义光学透镜光标（OpticalCursor）：
 * - 严格仅在桌面精准指针环境（hover: hover & pointer: fine）启用，触屏端自动隐退
 * - 内层：4px 锐利反色光核（mix-blend-difference）近零延迟跟随
 * - 外层：34px 基准延迟 Lerp 跟随细线圆环，支持 5 种语义形态无缝切换：
 *   1) 空白长按区 (hold)：环内浮现极小 HOLD 字样，同步渲染 0~0.35s 屏息蓄能弧
 *   2) 第二幕记忆切片 (develop)：柔光显影圈（暗房暖琥珀微光光圈）
 *   3) 第三幕物理体/物理场 (physics-field / physics-grab)：可拖拽星芒十字准星
 *   4) 第四幕敏感卡片 (soothe)：温柔扩散的呼吸光晕
 *   5) 常规按钮与仪控 (interactive)：紧凑精准焦点环
 */
export function OpticalCursor() {
  const { t } = useI18n();
  const [isDesktopFinePointer, setIsDesktopFinePointer] = useState(false);
  const [visible, setVisible] = useState(false);
  const [cursorMode, setCursorMode] = useState<CursorSemanticMode>('hold');
  const [isPointerDown, setIsPointerDown] = useState(false);

  const mindscapeMode = useMindscapeStore((state) => state.mode);
  const holdPhase = useMindscapeStore((state) => state.holdPhase);
  const isNoumenalView = useMindscapeStore((state) => state.isNoumenalView);
  const gazePhase = useMindscapeStore((state) => state.gazePhase);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const chargeArcRef = useRef<SVGCircleElement | null>(null);
  const holdLabelRef = useRef<HTMLSpanElement | null>(null);

  const stateRef = useRef({
    targetX: -200,
    targetY: -200,
    ringX: -200,
    ringY: -200,
    visible: false,
    mode: 'hold' as CursorSemanticMode,
    hasMoved: false,
    pendingHoldTimer: null as number | null,
    labelAlpha: 0.78,
  });

  // 探测桌面宽屏精准指针环境（触屏端与 < 768px 窄屏均彻底隐退，避免移动视口出现悬浮光标）
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => {
      const eligible = mq.matches && window.innerWidth >= 768;
      setIsDesktopFinePointer(eligible);
      if (!eligible) {
        stateRef.current.visible = false;
        setVisible(false);
        document.documentElement.classList.remove('qiwu-optical-cursor');
      }
    };
    sync();
    mq.addEventListener('change', sync);
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  // 主 60fps 光学阻尼跟随与区域语义侦测
  useEffect(() => {
    if (!isDesktopFinePointer) {
      document.documentElement.classList.remove('qiwu-optical-cursor');
      return;
    }

    const st = stateRef.current;

    const commitVisibility = (next: boolean) => {
      if (st.visible === next) return;
      st.visible = next;
      setVisible(next);
      document.documentElement.classList.toggle('qiwu-optical-cursor', next);
    };

    const applyModeImmediate = (next: CursorSemanticMode) => {
      if (st.mode === next) return;
      st.mode = next;
      if (containerRef.current) {
        containerRef.current.dataset.cursorMode = next;
      }
      setCursorMode(next);
    };

    /**
     * 快起柔落形态切换：进入交互/显影/物理/擦拭区即时响应（快起），
     * 退回空白 hold 态施加 55ms 微滞回防抖，消除掠过控制缝隙时的视觉闪跳
     */
    const commitMode = (next: CursorSemanticMode) => {
      if (next !== 'hold') {
        if (st.pendingHoldTimer !== null) {
          window.clearTimeout(st.pendingHoldTimer);
          st.pendingHoldTimer = null;
        }
        applyModeImmediate(next);
        return;
      }

      if (st.mode === 'hold') return;
      if (st.pendingHoldTimer !== null) return;
      st.pendingHoldTimer = window.setTimeout(() => {
        st.pendingHoldTimer = null;
        applyModeImmediate('hold');
      }, 55);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        commitVisibility(false);
        return;
      }

      st.targetX = event.clientX;
      st.targetY = event.clientY;

      if (!st.hasMoved) {
        st.ringX = event.clientX;
        st.ringY = event.clientY;
        st.hasMoved = true;
      }

      commitVisibility(true);
      commitMode(resolveCursorMode(event.target));
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        commitVisibility(false);
        return;
      }
      setIsPointerDown(true);
      commitMode(resolveCursorMode(event.target));
    };

    const handlePointerUp = () => {
      setIsPointerDown(false);
    };

    const handleMouseLeaveWindow = (event: MouseEvent) => {
      if (!event.relatedTarget) {
        commitVisibility(false);
        setIsPointerDown(false);
      }
    };

    const handleWindowBlur = () => {
      commitVisibility(false);
      setIsPointerDown(false);
    };

    // 页面滚动时即使指针静止，也重新采样指针下方的语义区域
    const handleScroll = () => {
      if (!st.visible) return;
      const under = document.elementFromPoint(st.targetX, st.targetY);
      commitMode(resolveCursorMode(under));
    };

    const tick = (_time: number, deltaTime: number) => {
      const dt = clamp(deltaTime / 1000, 0.004, 0.05);
      const coreEl = coreRef.current;
      const ringEl = ringRef.current;
      if (!coreEl || !ringEl || !st.visible) return;

      // 内层 4px 光核近乎实时贴合原生指针，保证极高指向精度
      coreEl.style.transform = `translate3d(${st.targetX.toFixed(2)}px, ${st.targetY.toFixed(2)}px, 0)`;

      // 外层透镜环指数 Lerp 延迟跟随（减弱动态下直接贴合，常规态物理快起、敏感柔落）
      if (atmosphereBridge.reducedMotion) {
        st.ringX = st.targetX;
        st.ringY = st.targetY;
      } else {
        const followSpeed =
          st.mode === 'physics-grab'
            ? 18.0
            : st.mode === 'interactive'
              ? 15.5
              : st.mode === 'soothe'
                ? 8.8
                : 12.2;
        const alpha = 1 - Math.exp(-followSpeed * dt);
        st.ringX += (st.targetX - st.ringX) * alpha;
        st.ringY += (st.targetY - st.ringY) * alpha;
      }

      ringEl.style.transform = `translate3d(${st.ringX.toFixed(2)}px, ${st.ringY.toFixed(2)}px, 0)`;

      // 留白大于喧嚣：移动时隐去光标微字，仅在静置或蓄力时极轻柔浮现
      const labelEl = holdLabelRef.current;
      if (labelEl) {
        const charge = atmosphereBridge.holdCharge;
        const fastSweepFade =
          charge > 0.02
            ? 0.88
            : clamp(0.46 - atmosphereBridge.speed * 0.28, 0.12, 0.46);
        const lRate = fastSweepFade > st.labelAlpha ? 9.0 : 5.5;
        st.labelAlpha += (fastSweepFade - st.labelAlpha) * (1 - Math.exp(-lRate * dt));
        labelEl.style.opacity = st.labelAlpha.toFixed(3);
      }

      // 同步 0 ~ 0.35s 屏息蓄能环进度
      const chargeEl = chargeArcRef.current;
      if (chargeEl) {
        const charge = atmosphereBridge.holdCharge;
        if (charge > 0.01) {
          chargeEl.style.opacity = (0.45 + charge * 0.55).toFixed(3);
          chargeEl.style.strokeDashoffset = (CHARGE_CIRCUMFERENCE * (1 - charge)).toFixed(2);
        } else {
          chargeEl.style.opacity = '0';
          chargeEl.style.strokeDashoffset = CHARGE_CIRCUMFERENCE.toFixed(2);
        }
      }
    };

    gsap.ticker.add(tick);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    document.addEventListener('mouseout', handleMouseLeaveWindow);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      if (st.pendingHoldTimer !== null) {
        window.clearTimeout(st.pendingHoldTimer);
        st.pendingHoldTimer = null;
      }
      gsap.ticker.remove(tick);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('mouseout', handleMouseLeaveWindow);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('scroll', handleScroll);
      document.documentElement.classList.remove('qiwu-optical-cursor');
    };
  }, [isDesktopFinePointer]);

  if (!isDesktopFinePointer) {
    return null;
  }

  const accentColor =
    mindscapeMode === 'BLOOM'
      ? '#FF441A'
      : mindscapeMode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const isHold = cursorMode === 'hold';
  const isDevelop = cursorMode === 'develop';
  const isPhysics = cursorMode === 'physics-field' || cursorMode === 'physics-grab';
  const isPhysicsGrab = cursorMode === 'physics-grab';
  const isSoothe = cursorMode === 'soothe';
  const isInteractive = cursorMode === 'interactive';
  const isCharging = holdPhase === 'charging';
  const isIgnited = holdPhase === 'ignited';

  // 外环目标尺寸：基准 34px，依据语义状态优雅形变
  const outerDiameter = isSoothe
    ? 68
    : isDevelop
      ? 58
      : isHold
        ? isCharging
          ? 44
          : 50
        : isPhysics
          ? isPhysicsGrab
            ? 42
            : 46
          : isInteractive
            ? 26
            : RING_BASE;

  const pressScale = isPointerDown ? 0.86 : 1;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-optical-cursor="true"
      data-cursor-mode={cursorMode}
      className="pointer-events-none fixed inset-0 z-[90] overflow-hidden select-none"
      style={{
        opacity: visible ? 1 : 0,
        transition: 'opacity 220ms ease-out',
      }}
    >
      {/* 内层：4px 锐利反色光核 */}
      <div
        ref={coreRef}
        className="fixed top-0 left-0 will-change-transform mix-blend-difference"
        style={{ transform: 'translate3d(-200px, -200px, 0)' }}
      >
        <span
          className="block rounded-full bg-[#EDEBE4] transition-transform duration-200"
          style={{
            width: 4,
            height: 4,
            transform: `translate(-50%, -50%) scale(${isPointerDown ? 1.45 : isSoothe ? 0.75 : 1})`,
          }}
        />
      </div>

      {/* 外层：延迟 Lerp 跟随的状态感知光学透镜环（基准 34px） */}
      <div
        ref={ringRef}
        className="fixed top-0 left-0 will-change-transform"
        style={{ transform: 'translate3d(-200px, -200px, 0)' }}
      >
        <div
          className="relative flex items-center justify-center rounded-full"
          style={{
            width: outerDiameter,
            height: outerDiameter,
            transform: `translate(-50%, -50%) scale(${pressScale})`,
            transitionProperty: 'width, height, border-color, background-color, box-shadow, transform',
            transitionDuration: isHold ? '360ms' : '210ms',
            transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
            borderWidth: isSoothe || isPhysics ? 0 : 1,
            borderStyle: 'solid',
            borderColor: isIgnited
              ? '#FF441A'
              : isDevelop
                ? 'rgba(242, 184, 114, 0.72)'
                : isHold
                  ? isCharging
                    ? '#F2B872'
                    : 'rgba(237, 235, 228, 0.42)'
                  : isInteractive
                    ? `${accentColor}aa`
                    : 'rgba(237, 235, 228, 0.46)',
            background: isDevelop
              ? 'radial-gradient(circle, rgba(242,184,114,0.22) 0%, rgba(237,235,228,0.07) 52%, rgba(242,184,114,0) 76%)'
              : isSoothe
                ? 'radial-gradient(circle, rgba(242,184,114,0.26) 0%, rgba(237,235,228,0.14) 40%, rgba(242,184,114,0.04) 68%, transparent 100%)'
                : isIgnited
                  ? 'radial-gradient(circle, rgba(255,68,26,0.16) 0%, transparent 72%)'
                  : 'transparent',
            boxShadow: isDevelop
              ? '0 0 24px rgba(242, 184, 114, 0.24), inset 0 0 12px rgba(242, 184, 114, 0.14)'
              : isSoothe
                ? '0 0 34px rgba(242, 184, 114, 0.28)'
                : 'none',
          }}
        >
          {/* 1) 空白长按区：极简现象学状态微标（严守 >= 13px 字号底线）+ 0~0.35s 蓄能弧 */}
          {isHold && (
            <>
              <span
                ref={holdLabelRef}
                className="font-hud-mono select-none whitespace-nowrap text-[13px] leading-none tracking-[0.14em] transition-colors duration-200"
                style={{
                  color: isNoumenalView
                    ? '#FF441A'
                    : isIgnited
                      ? '#FF441A'
                      : isCharging
                        ? '#F2B872'
                        : gazePhase === 'agitated'
                          ? '#FF441A'
                          : gazePhase === 'still-gaze'
                            ? '#F2B872'
                            : 'rgba(237, 235, 228, 0.78)',
                  transform: 'translateY(34px)',
                }}
              >
                {isNoumenalView
                  ? t.hud.cursor.xray
                  : isIgnited
                    ? t.hud.cursor.release
                    : isCharging
                      ? t.hud.cursor.breathe
                      : gazePhase === 'agitated'
                        ? t.hud.cursor.repulse
                        : gazePhase === 'still-gaze'
                          ? t.hud.cursor.gaze
                          : t.hud.cursor.still}
              </span>
              <svg
                viewBox="0 0 52 52"
                className="pointer-events-none absolute -inset-1 h-[calc(100%+8px)] w-[calc(100%+8px)] overflow-visible"
              >
                <circle
                  ref={chargeArcRef}
                  cx="26"
                  cy="26"
                  r={CHARGE_RING_R}
                  fill="none"
                  stroke={isIgnited ? '#FF441A' : '#F2B872'}
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeDasharray={CHARGE_CIRCUMFERENCE}
                  strokeDashoffset={CHARGE_CIRCUMFERENCE}
                  opacity="0"
                  transform="rotate(-90 26 26)"
                />
              </svg>
            </>
          )}

          {/* 2) 第二幕记忆切片：柔光显影圈细微光学对焦刻度 */}
          {isDevelop && (
            <svg
              viewBox="0 0 58 58"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <circle
                cx="29"
                cy="29"
                r="22"
                fill="none"
                stroke="rgba(242, 184, 114, 0.34)"
                strokeWidth="0.75"
                strokeDasharray="3 5"
              />
              <line x1="29" y1="3" x2="29" y2="7.5" stroke="#F2B872" strokeWidth="0.85" />
              <line x1="29" y1="50.5" x2="29" y2="55" stroke="#F2B872" strokeWidth="0.85" />
              <line x1="3" y1="29" x2="7.5" y2="29" stroke="#F2B872" strokeWidth="0.85" />
              <line x1="50.5" y1="29" x2="55" y2="29" stroke="#F2B872" strokeWidth="0.85" />
            </svg>
          )}

          {/* 3) 第三幕物理体 / 物理场：可拖拽星芒十字准星 */}
          {isPhysics && (
            <svg
              viewBox="0 0 48 48"
              className={`pointer-events-none h-full w-full overflow-visible transition-transform duration-300 ${
                isPhysicsGrab ? 'rotate-45' : 'rotate-0'
              }`}
            >
              {/* 外围纤细星轨虚圆 */}
              <circle
                cx="24"
                cy="24"
                r={isPhysicsGrab ? 16 : 18.5}
                fill="none"
                stroke={isPhysicsGrab ? '#FF441A' : accentColor}
                strokeOpacity={isPhysicsGrab ? 0.85 : 0.45}
                strokeWidth="0.85"
                strokeDasharray={isPhysicsGrab ? 'none' : '2.5 4.5'}
              />
              {/* 十字准星主轴 */}
              <g
                stroke={isPhysicsGrab ? '#EDEBE4' : accentColor}
                strokeWidth={isPhysicsGrab ? 1.1 : 0.9}
                strokeLinecap="round"
              >
                <line x1="24" y1="2" x2="24" y2="11" />
                <line x1="24" y1="37" x2="24" y2="46" />
                <line x1="2" y1="24" x2="11" y2="24" />
                <line x1="37" y1="24" x2="46" y2="24" />
              </g>
              {/* 四斜向极微星芒尖 */}
              <g
                stroke="#F2B872"
                strokeOpacity={isPhysicsGrab ? 0.92 : 0.65}
                strokeWidth="0.75"
                strokeLinecap="round"
              >
                <line x1="13.5" y1="13.5" x2="17.2" y2="17.2" />
                <line x1="34.5" y1="13.5" x2="30.8" y2="17.2" />
                <line x1="13.5" y1="34.5" x2="17.2" y2="30.8" />
                <line x1="34.5" y1="34.5" x2="30.8" y2="30.8" />
              </g>
            </svg>
          )}

          {/* 4) 第四幕敏感卡片：温柔扩散的水彩呼吸光晕 */}
          {isSoothe && (
            <span
              className="animate-qiwu-breathe pointer-events-none absolute -inset-2 rounded-full"
              style={{
                background:
                  'radial-gradient(circle, rgba(242,184,114,0.22) 0%, rgba(237,235,228,0.09) 46%, transparent 74%)',
                filter: 'blur(6px)',
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
