import { useCallback, useEffect, useRef, useState } from 'react';
import Matter from 'matter-js';
import { ArrowDown, ArrowUp, Orbit, RotateCcw } from 'lucide-react';
import {
  ENTANGLED_CONCEPT_PAIRS,
  SANDBOX_BODIES,
  type SandboxBodySpec,
} from '@/data/exhibition';
import { CalligraphicChapterSeal } from '@/components/editorial/CalligraphicChapterSeal';
import { GlyphMorphField } from '@/components/editorial/GlyphMorphField';
import {
  InterlinearGloss,
  MarginaliaRail,
} from '@/components/editorial/MarginaliaCommentary';
import { QuantumGazeFragment } from '@/components/editorial/QuantumGazeFragment';
import { SousRatureText } from '@/components/editorial/SousRatureText';
import { NoumenalArchitectNote } from '@/components/stage/NoumenalBlueprintOverlay';
import {
  INTERLINEAR_GLOSSES,
  MARGINALIA_NOTES,
  SOUS_RATURE_PAIRS,
} from '@/data/fragments';
import { useI18n } from '@/i18n';
import type { BilingualQuote, I18nDictionary } from '@/i18n/types';
import { useInViewSleep } from '@/hooks/useInViewSleep';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import { ambientAudioEngine, type CollisionChimePole } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp, lerp, smoothstep } from '@/lib/math';
import {
  applyDragAngularMomentum,
  applyEmergentPairwiseForces,
  applyFlingAngularMomentum,
  applyInvisibleVortices,
  createInterferenceRipple,
  drawEntangledFilaments,
  drawInterferenceRipples,
  drawInvisibleVortexHints,
  drawResonanceLinks,
  stepEntangledConceptPairs,
  type EntangledFilament,
  type EntanglementStatus,
  type InterferenceRipple,
  type InvisibleVortexNode,
  type ResonanceLink,
  type SandboxBodyEntry,
} from '@/lib/sandboxField';
import { visitorConstellation } from '@/lib/visitorConstellation';
import {
  TENSION_PRESETS,
  useMindscapeStore,
  type MindscapeMode,
} from '@/store/useMindscapeStore';

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface QuotedFlashState {
  id: number;
  fragment: BilingualQuote;
  pairLabel: string;
  visible: boolean;
}

interface StageMetrics {
  width: number;
  height: number;
  dpr: number;
}

interface PhysicsRuntime {
  engine: Matter.Engine;
  walls: Matter.Body[];
  bodies: SandboxBodyEntry[];
  dragConstraint: Matter.Constraint | null;
  draggedBody: Matter.Body | null;
  dragLocalOffset: { x: number; y: number } | null;
  sparks: SparkParticle[];
  ripples: InterferenceRipple[];
  resonanceLinks: ResonanceLink[];
  entangledFilaments: EntangledFilament[];
  connectedEntangledIds: Set<string>;
  vortices: InvisibleVortexNode[];
  bodyGlow: Map<number, number>;
  width: number;
  height: number;
  scale: number;
  simTime: number;
  pointer: {
    inside: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
    speed: number;
    down: boolean;
    pointerId: number | null;
  };
}

function resolveCanvasFonts(): { display: string; hand: string; sans: string } {
  if (typeof window === 'undefined') {
    return {
      display: "'GenRyuMin2', serif",
      hand: "'Iansui', 'GenWanMin2', serif",
      sans: "'GenSekiGothic2', sans-serif",
    };
  }
  const style = getComputedStyle(document.documentElement);
  return {
    display: style.getPropertyValue('--font-display').trim() || "'GenRyuMin2', serif",
    hand: style.getPropertyValue('--font-hand').trim() || "'Iansui', 'GenWanMin2', serif",
    sans: style.getPropertyValue('--font-sans').trim() || "'GenSekiGothic2', sans-serif",
  };
}

/**
 * 生成 6~7 边不对称有机黑曜石/墨石凸多边形局部顶点（严格凸多边形、质心严格归零），
 * 无需 poly-decomp 即可供 Matter.js 与 Canvas 像素级同步使用。
 */
function buildObsidianPolygon(
  w: number,
  h: number,
  seedIdx: number,
): Array<{ x: number; y: number }> {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const variants: Array<Array<[number, number]>> = [
    [
      [-0.94, -0.42],
      [-0.38, -0.98],
      [0.54, -0.92],
      [1.0, -0.18],
      [0.82, 0.78],
      [-0.24, 1.0],
      [-0.98, 0.54],
    ],
    [
      [-1.0, -0.26],
      [-0.48, -0.96],
      [0.42, -1.0],
      [0.98, -0.34],
      [0.88, 0.68],
      [0.06, 0.98],
      [-0.86, 0.72],
    ],
    [
      [-0.92, -0.58],
      [-0.14, -1.0],
      [0.74, -0.84],
      [1.0, 0.08],
      [0.64, 0.92],
      [-0.46, 0.96],
      [-0.98, 0.28],
    ],
    [
      [-0.96, -0.34],
      [-0.32, -0.98],
      [0.62, -0.88],
      [0.98, -0.06],
      [0.72, 0.88],
      [-0.36, 0.96],
    ],
    [
      [-0.88, -0.66],
      [0.08, -1.0],
      [0.86, -0.62],
      [1.0, 0.24],
      [0.52, 0.96],
      [-0.58, 0.88],
      [-1.0, 0.06],
    ],
  ];

  const base = variants[seedIdx % variants.length];
  const raw = base.map(([nx, ny]) => ({ x: nx * hw, y: ny * hh }));

  // 质心归零保证渲染图形与 Matter.js 碰撞壳精确重合
  let cx = 0;
  let cy = 0;
  for (const pt of raw) {
    cx += pt.x;
    cy += pt.y;
  }
  cx /= raw.length;
  cy /= raw.length;
  return raw.map((pt) => ({ x: pt.x - cx, y: pt.y - cy }));
}

/** 绘制有机水滴/折射光棱镜曲面轮廓（彻底替代僵硬正六边形） */
function traceOrganicTeardrop(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.24);
  ctx.bezierCurveTo(r * 0.86, -r * 0.56, r * 1.12, r * 0.42, 0, r * 1.06);
  ctx.bezierCurveTo(-r * 1.12, r * 0.42, -r * 0.86, -r * 0.56, 0, -r * 1.24);
  ctx.closePath();
}

/** 动态测度多语词句尺寸，计算防溢出的多边形/漂浮字边界宽高 */
function measureConceptDimensions(
  ctx: CanvasRenderingContext2D,
  spec: SandboxBodySpec,
  dict: I18nDictionary,
  scale: number,
  idx: number,
): { w: number; h: number; polyLocal?: Array<{ x: number; y: number }> } {
  const fonts = resolveCanvasFonts();
  const localized = dict.act3.bodies[spec.id];
  const word = localized?.word ?? spec.zh ?? '';
  const sub = localized?.sub ?? spec.en ?? '';

  const wordSize =
    spec.group === 'bloom'
      ? Math.max(21, Math.round(25 * scale))
      : Math.max(19, Math.round(22.5 * scale));
  const subSize = 13;

  ctx.font =
    spec.group === 'bloom'
      ? `400 ${wordSize}px ${fonts.display}`
      : `300 ${wordSize}px ${fonts.display}`;
  const wordW = ctx.measureText(word).width;

  ctx.font = `400 ${subSize}px ${fonts.sans}`;
  const subLabel = sub === spec.coord ? sub : `${sub} · ${spec.coord}`;
  const subW = ctx.measureText(subLabel).width;

  const isAbyss = spec.group === 'abyss';
  const minW = (isAbyss ? 156 : 138) * scale;
  const padW = (isAbyss ? 66 : 44) * scale;
  const w = Math.round(Math.max(minW, wordW + padW, subW + padW * 0.85));
  const h = Math.round((isAbyss ? 74 : 58) * scale);

  return {
    w,
    h,
    polyLocal: isAbyss ? buildObsidianPolygon(w, h, idx) : undefined,
  };
}

function buildWalls(width: number, height: number): Matter.Body[] {
  const t = 84;
  const wallOpts: Matter.IChamferableBodyDefinition = {
    isStatic: true,
    restitution: 0.45,
    friction: 0.25,
    label: 'stage-wall',
  };
  return [
    Matter.Bodies.rectangle(width / 2, -t / 2, width + t * 2, t, wallOpts),
    Matter.Bodies.rectangle(width / 2, height + t / 2, width + t * 2, t, wallOpts),
    Matter.Bodies.rectangle(-t / 2, height / 2, t, height + t * 2, wallOpts),
    Matter.Bodies.rectangle(width + t / 2, height / 2, t, height + t * 2, wallOpts),
  ];
}

function spawnConceptBodies(
  ctx: CanvasRenderingContext2D,
  dict: I18nDictionary,
  width: number,
  height: number,
): SandboxBodyEntry[] {
  const scale = clamp(width / 960, 0.78, 1.08);
  const padX = Math.max(108 * scale, 72);
  const padY = 64;

  return SANDBOX_BODIES.map((spec, idx) => {
    const x = clamp(spec.spawnX * width, padX, Math.max(padX, width - padX));
    const y = clamp(spec.spawnY * height, padY, Math.max(padY, height - padY));

    const commonOpts: Matter.IChamferableBodyDefinition = {
      density: spec.density,
      frictionAir: spec.baseFrictionAir,
      friction: spec.group === 'abyss' ? 0.34 : 0.1,
      restitution: spec.group === 'abyss' ? 0.32 : 0.56,
      label: spec.id,
    };

    let body: Matter.Body;
    let w = 0;
    let h = 0;
    let r = 0;
    let polyLocal: Array<{ x: number; y: number }> | undefined;

    if (spec.kind === 'tablet') {
      const dims = measureConceptDimensions(ctx, spec, dict, scale, idx);
      w = dims.w;
      h = dims.h;
      polyLocal = dims.polyLocal;

      if (spec.group === 'abyss' && polyLocal) {
        body = Matter.Bodies.fromVertices(x, y, [polyLocal], commonOpts);
      } else {
        // B 组无框漂浮大字：以柔圆胶囊形碰撞体承载
        body = Matter.Bodies.rectangle(x, y, w, h, {
          ...commonOpts,
          chamfer: { radius: Math.round(h * 0.44) },
        });
      }
    } else if (spec.kind === 'obsidian-sphere') {
      r = Math.round((spec.radius ?? 20) * scale * 1.15);
      body = Matter.Bodies.circle(x, y, r, commonOpts);
    } else {
      r = Math.round((spec.radius ?? 20) * scale * 1.18);
      body = Matter.Bodies.circle(x, y, r, commonOpts);
    }

    const angle = ((idx % 5) - 2) * 0.045;
    Matter.Body.setAngle(body, angle);
    Matter.Body.setVelocity(body, {
      x: (idx % 2 === 0 ? 1 : -1) * (0.28 + (idx % 3) * 0.14),
      y: spec.group === 'abyss' ? 0.22 : -0.24,
    });

    return { body, spec, w, h, r, polyLocal };
  });
}

interface SandboxInstrumentConsoleProps {
  mode: MindscapeMode;
  tension: number;
  resetSpinDeg: number;
  variant: 'desktop' | 'mobile';
  onWeightlessDream: () => void;
  onReturnLiminal: () => void;
  onSinkOrder: () => void;
  onResetScatter: () => void;
}

/**
 * 无框悬浮物理场刻度控制台（彻底剥离旧方框边框，悬浮如空气）
 */
function SandboxInstrumentConsole({
  mode,
  tension,
  resetSpinDeg,
  variant,
  onWeightlessDream,
  onReturnLiminal,
  onSinkOrder,
  onResetScatter,
}: SandboxInstrumentConsoleProps) {
  const { t } = useI18n();
  const isDesktop = variant === 'desktop';
  const indicatorHex =
    mode === 'BLOOM' ? '#FF441A' : mode === 'ABYSS' ? '#9BA0AB' : '#F2B872';

  const presetKeys = [
    {
      id: 'bloom' as const,
      label: t.act3.consoleKeys.bloom.label,
      sub: t.act3.consoleKeys.bloom.sub,
      active: mode === 'BLOOM',
      accent: '#FF441A',
      onClick: onWeightlessDream,
    },
    {
      id: 'liminal' as const,
      label: t.act3.consoleKeys.liminal.label,
      sub: t.act3.consoleKeys.liminal.sub,
      active: mode === 'LIMINAL',
      accent: '#F2B872',
      onClick: onReturnLiminal,
    },
    {
      id: 'abyss' as const,
      label: t.act3.consoleKeys.abyss.label,
      sub: t.act3.consoleKeys.abyss.sub,
      active: mode === 'ABYSS',
      accent: '#9BA0AB',
      onClick: onSinkOrder,
    },
  ];

  return (
    <div
      data-no-ignite="true"
      data-sandbox-console={variant}
      className={`scrim-floating ${
        isDesktop
          ? 'absolute bottom-5 left-[var(--stage-gutter)] z-20 hidden flex-wrap items-center gap-x-6 gap-y-2 sm:flex'
          : 'mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-[var(--stage-gutter)] sm:hidden'
      }`}
      style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.94)' }}
    >
      <div className="flex items-center gap-2">
        <span
          className="h-1.5 w-1.5 rounded-full transition-colors duration-500"
          style={{
            backgroundColor: indicatorHex,
            boxShadow: `0 0 10px ${indicatorHex}`,
          }}
        />
        <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/76">
          {t.act3.consoleTitle} · {tension.toFixed(2)}
        </span>
      </div>

      <span className="hidden h-3 w-px bg-[#EDEBE4]/22 md:inline-block" aria-hidden="true" />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {presetKeys.map((key) => (
          <button
            key={key.id}
            type="button"
            data-cursor="interactive"
            aria-pressed={key.active}
            onClick={key.onClick}
            className="group relative inline-flex cursor-pointer items-baseline gap-1.5 py-0.5 transition-colors duration-300 focus:outline-none focus-visible:text-[#F2B872]"
          >
            {key.active && (
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: key.accent,
                  boxShadow: `0 0 8px ${key.accent}`,
                }}
              />
            )}
            <span
              className="font-zh-display text-[15px] tracking-[0.12em] transition-colors"
              style={{
                color: key.active ? '#EDEBE4' : 'rgba(237, 235, 228, 0.74)',
              }}
            >
              {key.label}
            </span>
            <span
              className="font-hud-mono text-[13px] tracking-[0.12em]"
              style={{
                color: key.active ? key.accent : 'rgba(237, 235, 228, 0.56)',
              }}
            >
              {key.sub}
            </span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-0 -bottom-0.5 left-0 h-px transition-opacity duration-300"
              style={{
                opacity: key.active ? 0.92 : 0,
                background: `linear-gradient(90deg, transparent 0%, ${key.accent} 50%, transparent 100%)`,
              }}
            />
          </button>
        ))}

        <span className="h-3 w-px bg-[#EDEBE4]/22" aria-hidden="true" />

        <button
          type="button"
          data-cursor="interactive"
          onClick={onResetScatter}
          className="group inline-flex cursor-pointer items-center gap-1.5 py-0.5 font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/82 transition-colors duration-300 hover:text-[#F2B872] focus:outline-none"
        >
          <RotateCcw
            className="h-3.5 w-3.5 text-[#F2B872]/88 transition-transform duration-500 ease-out"
            style={{ transform: `rotate(${resetSpinDeg}deg)` }}
            strokeWidth={1.6}
          />
          <span>{t.act3.consoleKeys.scatter.label}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * 第三幕 · 临界概念物理场（ConsciousnessSandbox — matter-js）
 * - 14 枚高雅画廊质感刚体（A 组重/沉渊概念+磨砂黑玻璃球 vs B 组轻/微光概念+琥珀/钴蓝棱镜光核）
 * - 三态差异化物理法则：临界态双向浮沉拉锯 / 深渊态 0.95G 重压与粘滞拖拽 / 破茧态 -0.04G 失重与光标星轨场
 * - 中高速碰撞溅射金橙粒子火花，并在背景极柔和浮现源自 docxs/ 归档的金句（1.8 秒后淡出）
 */
export function ConsciousnessSandbox() {
  const { locale, t } = useI18n();
  const dictRef = useRef<I18nDictionary>(t);
  dictRef.current = t;

  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<PhysicsRuntime | null>(null);
  const isVisible = useInViewSleep(sectionRef, '180px 0px');
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;

  const tension = useMindscapeStore((state) => state.tension);
  const mode = useMindscapeStore((state) => state.mode);
  const hasTraversedExtremes = useMindscapeStore((state) => state.hasTraversedExtremes);
  const setTension = useMindscapeStore((state) => state.setTension);

  const [metrics, setMetrics] = useState<StageMetrics>({ width: 0, height: 0, dpr: 1 });
  const [hoveredBodyId, setHoveredBodyId] = useState<string | null>(null);
  const [isDraggingBody, setIsDraggingBody] = useState(false);
  const [quoteFlash, setQuoteFlash] = useState<QuotedFlashState | null>(null);
  const [resetSpinDeg, setResetSpinDeg] = useState(0);
  const [entangledStatuses, setEntangledStatuses] = useState<Record<string, EntanglementStatus>>({
    'pair-order-drift': 'entangled',
    'pair-edge-lumen': 'entangled',
    'pair-hush-ember': 'entangled',
  });
  const lastLedgerSyncMsRef = useRef<number>(0);

  const quoteTimerRef = useRef<number | null>(null);
  const lastQuoteTriggerMsRef = useRef<number>(0);
  const quoteSeqRef = useRef<number>(0);

  const triggerBackgroundQuote = useCallback(
    (specA: SandboxBodySpec, specB: SandboxBodySpec) => {
      const now = performance.now();
      if (now - lastQuoteTriggerMsRef.current < 950) return;
      lastQuoteTriggerMsRef.current = now;

      const chosen =
        specA.kind === 'tablet' && specB.kind === 'tablet'
          ? Math.random() > 0.5
            ? specA
            : specB
          : specA.kind === 'tablet'
            ? specA
            : specB;

      const d = dictRef.current;
      const fragment = d.fragments[chosen.fragmentId] ?? Object.values(d.fragments)[0];
      visitorConstellation.recordTriggeredFragment(chosen.fragmentId);
      const labelA =
        d.act3.bodies[specA.id]?.word ??
        (specA.kind === 'obsidian-sphere' ? d.act3.sphereLabel : d.act3.prismLabel);
      const labelB =
        d.act3.bodies[specB.id]?.word ??
        (specB.kind === 'obsidian-sphere' ? d.act3.sphereLabel : d.act3.prismLabel);
      const seq = ++quoteSeqRef.current;

      setQuoteFlash({
        id: seq,
        fragment,
        pairLabel: `${labelA} × ${labelB}`,
        visible: true,
      });

      if (quoteTimerRef.current !== null) {
        window.clearTimeout(quoteTimerRef.current);
      }
      quoteTimerRef.current = window.setTimeout(() => {
        setQuoteFlash((prev) => (prev && prev.id === seq ? { ...prev, visible: false } : prev));
      }, 1800);
    },
    [],
  );

  // 多语切换或字体就绪时，动态测度词句宽度并原地重构多边形/漂浮字刚体边界（绝不截断法语/英语长词）
  const syncBodyGeometriesToLocale = useCallback(() => {
    const rt = runtimeRef.current;
    const canvas = canvasRef.current;
    if (!rt || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const d = dictRef.current;
    rt.bodies.forEach((entry, idx) => {
      if (entry.spec.kind !== 'tablet') return;
      const dims = measureConceptDimensions(ctx, entry.spec, d, rt.scale, idx);
      entry.w = dims.w;
      entry.h = dims.h;
      entry.polyLocal = dims.polyLocal;

      const prevPos = { ...entry.body.position };
      const prevVel = { ...entry.body.velocity };
      const prevAngle = entry.body.angle;
      const prevAngVel = entry.body.angularVelocity;

      if (entry.spec.group === 'abyss' && dims.polyLocal) {
        Matter.Body.setAngle(entry.body, 0);
        Matter.Body.setVertices(entry.body, dims.polyLocal);
      } else {
        const hw = dims.w * 0.5;
        const hh = dims.h * 0.5;
        Matter.Body.setAngle(entry.body, 0);
        Matter.Body.setVertices(entry.body, [
          { x: -hw, y: -hh * 0.65 },
          { x: -hw * 0.72, y: -hh },
          { x: hw * 0.72, y: -hh },
          { x: hw, y: -hh * 0.65 },
          { x: hw, y: hh * 0.65 },
          { x: hw * 0.72, y: hh },
          { x: -hw * 0.72, y: hh },
          { x: -hw, y: hh * 0.65 },
        ]);
      }

      Matter.Body.setPosition(entry.body, prevPos);
      Matter.Body.setAngle(entry.body, prevAngle);
      Matter.Body.setVelocity(entry.body, prevVel);
      Matter.Body.setAngularVelocity(entry.body, prevAngVel);
    });
  }, []);

  useEffect(() => {
    syncBodyGeometriesToLocale();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        syncBodyGeometriesToLocale();
      });
    }
  }, [locale, syncBodyGeometriesToLocale]);

  // 主物理世界与 HiDPI Canvas 渲染循环
  useEffect(() => {
    const stageEl = stageRef.current;
    const canvas = canvasRef.current;
    if (!stageEl || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const initialRect = stageEl.getBoundingClientRect();
    const initW = Math.max(Math.round(initialRect.width), 320);
    const initH = Math.max(Math.round(initialRect.height), 420);
    const initDpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(initW * initDpr);
    canvas.height = Math.round(initH * initDpr);
    setMetrics({ width: initW, height: initH, dpr: Number(initDpr.toFixed(2)) });

    const engine = Matter.Engine.create({
      gravity: { x: 0, y: 0, scale: 0.001 },
      positionIterations: 6,
      velocityIterations: 4,
    });

    const walls = buildWalls(initW, initH);
    const spawned = spawnConceptBodies(ctx, dictRef.current, initW, initH);
    const specByBodyId = new Map<number, SandboxBodySpec>();
    spawned.forEach((item) => specByBodyId.set(item.body.id, item.spec));

    Matter.Composite.add(engine.world, [...walls, ...spawned.map((s) => s.body)]);

    const runtime: PhysicsRuntime = {
      engine,
      walls,
      bodies: spawned,
      dragConstraint: null,
      draggedBody: null,
      dragLocalOffset: null,
      sparks: [],
      ripples: [],
      resonanceLinks: [],
      entangledFilaments: [],
      connectedEntangledIds: new Set<string>(),
      vortices: [],
      bodyGlow: new Map(),
      width: initW,
      height: initH,
      scale: clamp(initW / 960, 0.78, 1.08),
      simTime: 0,
      pointer: {
        inside: false,
        x: initW * 0.5,
        y: initH * 0.5,
        vx: 0,
        vy: 0,
        speed: 0,
        down: false,
        pointerId: null,
      },
    };
    runtimeRef.current = runtime;

    // 碰撞火花 + 0.75px 同心干涉波纹 + 空灵水滴/钵音 + 背景 1.8s 金句浮现
    let lastSparkMs = 0;
    let lastRippleMs = 0;
    const onCollisionStart = (event: Matter.IEventCollision<Matter.Engine>) => {
      const t = atmosphereBridge.tension;
      const nowPerf = performance.now();

      for (const pair of event.pairs) {
        const { bodyA, bodyB } = pair;
        const specA = specByBodyId.get(bodyA.id);
        const specB = specByBodyId.get(bodyB.id);
        if (!specA && !specB) continue;

        const rvx = bodyA.velocity.x - bodyB.velocity.x;
        const rvy = bodyA.velocity.y - bodyB.velocity.y;
        const relSpeed = Math.hypot(rvx, rvy);

        // 两个概念刚体发生中高速碰撞
        if (specA && specB && relSpeed >= 1.15) {
          const support = pair.collision.supports[0];
          const cx = support
            ? support.x
            : (bodyA.position.x + bodyB.position.x) * 0.5;
          const cy = support
            ? support.y
            : (bodyA.position.y + bodyB.position.y) * 0.5;

          const intensity = clamp((relSpeed - 1.0) / 7.5, 0.2, 1);
          const crossPole = specA.group !== specB.group;

          // 点亮两个碰撞刚体边缘微光
          runtime.bodyGlow.set(bodyA.id, Math.max(runtime.bodyGlow.get(bodyA.id) ?? 0, 0.55 + intensity * 0.45));
          runtime.bodyGlow.set(bodyB.id, Math.max(runtime.bodyGlow.get(bodyB.id) ?? 0, 0.55 + intensity * 0.45));

          // 在碰撞接触点扩散 0.75px 同心干涉圆环（与 OpticalCursor 几何呼应）
          if (nowPerf - lastRippleMs > 70 && runtime.ripples.length < 14) {
            lastRippleMs = nowPerf;
            runtime.ripples.push(
              createInterferenceRipple(cx, cy, intensity, crossPole, t, false),
            );
          }

          // 粒子火花溅射（接入性能治理动态封顶总量保证满帧）
          const maxSparks = accessibilityAndPerf.getProfile().maxSparks;
          if (nowPerf - lastSparkMs > 45 && runtime.sparks.length < maxSparks) {
            lastSparkMs = nowPerf;
            const densityRatio = maxSparks / 180;
            const sparkCount = Math.max(4, Math.round(lerp(10, 20, intensity) * densityRatio));
            const palette =
              t < 0.3
                ? ['#F2B872', '#EDEBE4', '#9BA0AB']
                : crossPole
                  ? ['#FF441A', '#F2B872', '#EDEBE4', '#1238B5']
                  : ['#F2B872', '#FF441A', '#EDEBE4'];

            for (let i = 0; i < sparkCount; i++) {
              const angle = Math.random() * Math.PI * 2;
              const speed = (0.9 + Math.random() * 3.4) * (0.65 + intensity * 0.75);
              const maxLife = 0.42 + Math.random() * 0.46;
              runtime.sparks.push({
                x: cx,
                y: cy,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: maxLife,
                maxLife,
                size: 1.1 + Math.random() * 1.9,
                color: palette[i % palette.length],
              });
            }
          }

          // 触发 Web Audio 双极音色分化：
          // - 双重/秩序概念 -> 沉郁低频颂钵音 ('abyss')
          // - 双轻/微光概念 -> 清亮高频星尘泛音 ('bloom')
          // - 重 × 轻异极碰撞 -> 低频钵音与高频泛音错拍对话 ('cross')
          const chimePole: CollisionChimePole =
            specA.group === 'abyss' && specB.group === 'abyss'
              ? 'abyss'
              : specA.group === 'bloom' && specB.group === 'bloom'
                ? 'bloom'
                : 'cross';
          const avgMass = (bodyA.mass + bodyB.mass) * 0.5;
          ambientAudioEngine.playCollisionChime(
            intensity,
            chimePole,
            cx / Math.max(runtime.width, 1),
            avgMass,
          );

          // 记录碰撞与纠缠对足迹至观者漫游星图
          const matchedPair = ENTANGLED_CONCEPT_PAIRS.find(
            (p) =>
              (p.abyssBodyId === specA.id && p.bloomBodyId === specB.id) ||
              (p.abyssBodyId === specB.id && p.bloomBodyId === specA.id),
          );
          visitorConstellation.recordPhysicsCollision(matchedPair?.id);

          // 柔和浮现背景金句（1.8 秒后淡出）
          triggerBackgroundQuote(specA, specB);
        } else if (
          (specA || specB) &&
          relSpeed >= 3.2 &&
          runtime.sparks.length < accessibilityAndPerf.getProfile().maxSparks
        ) {
          // 刚体与画框边缘高能轻碰时的克制微火星与单环弱干涉波纹
          const support = pair.collision.supports[0];
          if (support) {
            if (runtime.ripples.length < 14) {
              runtime.ripples.push(
                createInterferenceRipple(
                  support.x,
                  support.y,
                  clamp((relSpeed - 2.8) / 6, 0.2, 0.7),
                  false,
                  t,
                  true,
                ),
              );
            }
            for (let i = 0; i < 5; i++) {
              const angle = Math.random() * Math.PI * 2;
              const speed = 0.7 + Math.random() * 2.0;
              runtime.sparks.push({
                x: support.x,
                y: support.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 0.35,
                maxLife: 0.35,
                size: 1.2,
                color: t > 0.6 ? '#F2B872' : '#9BA0AB',
              });
            }
          }
        }
      }
    };

    Matter.Events.on(engine, 'collisionStart', onCollisionStart);

    // 三态差异化物理法则（每帧实时响应 atmosphereBridge.tension）
    const applyPhysicsLaws = (dtSec: number) => {
      const t = atmosphereBridge.tension;
      const w = runtime.width;
      const h = runtime.height;

      // 三段平滑权重：
      // - 深渊 (< 0.35)：gravity.y = 0.95，全员沉重挤压底部 + 粘滞拖拽
      // - 临界 (0.35 ~ 0.60，平滑衔接至 0.65)：A 组沉向下半带，B 组浮向上半带，中带拉锯纠缠
      // - 破茧 (> 0.65)：gravity.y = -0.04 失重漫游 + 光标引力/斥力星轨场
      const abyssBlend = 1 - smoothstep(0.31, 0.36, t);
      const bloomBlend = smoothstep(0.60, 0.66, t);
      const liminalBlend = clamp(1 - abyssBlend - bloomBlend, 0, 1);

      engine.gravity.y = abyssBlend * 0.95 + bloomBlend * -0.04;
      engine.gravity.x = 0;

      // 动态更新拖拽约束刚度（深渊滞重粘稠 vs 破茧轻盈甩动）
      if (runtime.dragConstraint) {
        runtime.dragConstraint.stiffness = lerp(
          lerp(0.14, 0.042, abyssBlend),
          0.19,
          bloomBlend,
        );
        runtime.dragConstraint.damping = lerp(0.14, 0.34, abyssBlend);
      }

      // 衰减光标速度
      const ptrDecay = Math.exp(-9.5 * dtSec);
      runtime.pointer.vx *= ptrDecay;
      runtime.pointer.vy *= ptrDecay;
      runtime.pointer.speed = Math.hypot(runtime.pointer.vx, runtime.pointer.vy);

      // 概念间微力场（临界态异组轨道环绕 + 同组克制间距 / 深渊粘稠堆叠阻尼 / 炽烈防粘连与角动量余韵）
      runtime.resonanceLinks = applyEmergentPairwiseForces(runtime.bodies, {
        width: w,
        height: h,
        scale: runtime.scale,
        liminalBlend,
        abyssBlend,
        bloomBlend,
        draggedBody: runtime.draggedBody,
        dtSec,
      });

      // 设计五 (1)：推进 3 组哲学概念纠缠对（距离阈值内生长光丝、紧绷震颤、超界崩断火花）
      const entangleResult = stepEntangledConceptPairs(
        runtime.bodies,
        runtime.connectedEntangledIds,
        {
          width: w,
          height: h,
          scale: runtime.scale,
          tension: t,
          simTime: runtime.simTime,
          draggedBody: runtime.draggedBody,
        },
      );
      runtime.entangledFilaments = entangleResult.filaments;

      for (let sIdx = 0; sIdx < entangleResult.snaps.length; sIdx++) {
        const snap = entangleResult.snaps[sIdx];
        visitorConstellation.recordEntangledResonance(snap.pair.id);
        ambientAudioEngine.playSubtleWhisper(0.84, snap.midX / Math.max(w, 1));
        if (runtime.ripples.length < 14) {
          runtime.ripples.push(
            createInterferenceRipple(snap.midX, snap.midY, 0.55, true, t, true),
          );
        }
        const maxSparks = accessibilityAndPerf.getProfile().maxSparks;
        if (runtime.sparks.length < maxSparks) {
          for (let k = 0; k < 7; k++) {
            const a = (k / 7) * Math.PI * 2 + Math.random() * 0.4;
            const sp = 0.8 + Math.random() * 2.1;
            runtime.sparks.push({
              x: snap.midX,
              y: snap.midY,
              vx: Math.cos(a) * sp,
              vy: Math.sin(a) * sp,
              life: 0.44,
              maxLife: 0.44,
              size: 1.3,
              color: k % 2 === 0 ? '#FF441A' : '#F2B872',
            });
          }
        }
      }

      // 节流同步宽屏侧翼纠缠状态面板
      const nowPerf = performance.now();
      if (nowPerf - lastLedgerSyncMsRef.current > 360) {
        lastLedgerSyncMsRef.current = nowPerf;
        const nextMap: Record<string, EntanglementStatus> = {};
        for (let fIdx = 0; fIdx < runtime.entangledFilaments.length; fIdx++) {
          const fil = runtime.entangledFilaments[fIdx];
          nextMap[fil.pair.id] = fil.status;
          if (fil.status !== 'adrift') {
            visitorConstellation.recordEntangledResonance(fil.pair.id);
          }
        }
        setEntangledStatuses((prev) => {
          const changed = ENTANGLED_CONCEPT_PAIRS.some((p) => prev[p.id] !== nextMap[p.id]);
          return changed ? nextMap : prev;
        });
      }

      // 设计五 (2)：不可见微力场漩涡锚点（随 tension 缓慢游移，使漂浮词句自然绕行聚散）
      runtime.vortices = applyInvisibleVortices(runtime.bodies, {
        width: w,
        height: h,
        scale: runtime.scale,
        tension: t,
        simTime: runtime.simTime,
        draggedBody: runtime.draggedBody,
      });

      // 炽烈态拖拽过程角动量诱导（将局部抓握偏移按刚体实时角度旋回世界力臂）
      if (runtime.draggedBody && runtime.dragLocalOffset && bloomBlend > 0.15) {
        const worldLever = Matter.Vector.rotate(
          runtime.dragLocalOffset,
          runtime.draggedBody.angle,
        );
        applyDragAngularMomentum(
          runtime.draggedBody,
          worldLever,
          runtime.pointer.vx,
          runtime.pointer.vy,
          bloomBlend,
        );
      }

      for (let i = 0; i < runtime.bodies.length; i++) {
        const { body, spec } = runtime.bodies[i];
        const m = body.mass;

        // 1. 按心境动态调节空气阻力（弹性与摩擦已由 applyEmergentPairwiseForces 同步）
        const abyssAir = spec.group === 'abyss' ? 0.118 : 0.092;
        const bloomAir = spec.group === 'abyss' ? 0.014 : 0.01;
        body.frictionAir =
          liminalBlend * spec.baseFrictionAir +
          abyssBlend * abyssAir +
          bloomBlend * bloomAir;

        // 深渊拖拽时附加粘稠速度阻尼
        if (runtime.draggedBody === body && abyssBlend > 0.25) {
          const dragVisc = 1 - 0.12 * abyssBlend;
          Matter.Body.setVelocity(body, {
            x: body.velocity.x * dragVisc,
            y: body.velocity.y * dragVisc,
          });
        }

        // 2. 临界态（0.35 ~ 0.60）：弱重力双向漂浮拉锯
        if (liminalBlend > 0.01) {
          const phase = runtime.simTime * 0.65 + i * 1.37;
          if (spec.group === 'abyss') {
            // 重/沉渊概念：缓缓沉向下半临界带（54% ~ 72%），并随微澜起伏进入中带
            const bandY = h * (0.56 + (i % 3) * 0.058) + Math.sin(phase) * h * 0.045;
            const dy = bandY - body.position.y;
            const fx = Math.cos(phase * 0.75) * 0.000042 * m * liminalBlend;
            const fy =
              (0.00014 * m + dy * 0.0000046 * m) * liminalBlend;
            Matter.Body.applyForce(body, body.position, { x: fx, y: fy });
          } else {
            // 轻/微光概念：缓缓向上浮起并在上半临界带（26% ~ 47%）轻缓旋舞，偶尔轻探中带与 A 组碰撞
            const bandY = h * (0.31 + (i % 3) * 0.058) + Math.cos(phase * 1.15) * h * 0.065;
            const dy = bandY - body.position.y;
            const fx = Math.sin(phase * 0.92 + 0.8) * 0.000062 * m * liminalBlend;
            const fy =
              (-0.00012 * m + dy * 0.000005 * m) * liminalBlend;
            Matter.Body.applyForce(body, body.position, { x: fx, y: fy });
            // 轻盈空中慢速回转
            if (Math.abs(body.angularVelocity) < 0.018) {
              Matter.Body.setAngularVelocity(
                body,
                body.angularVelocity + Math.sin(phase) * 0.00045 * liminalBlend,
              );
            }
          }
        }

        // 3. 破茧炽烈态（> 0.65）：失重漫游 + 柔和边界回弹气垫 + 光标引力/斥力星轨场
        if (bloomBlend > 0.01) {
          const driftPhase = runtime.simTime * 0.8 + i * 1.91;
          // 防止长期停靠顶壁：顶部与左右柔和空气垫，保持全画布自由星散漂浮
          let cushionX = Math.cos(driftPhase * 0.6) * 0.000032 * m * bloomBlend;
          let cushionY = Math.sin(driftPhase * 0.5) * 0.000024 * m * bloomBlend;

          const topMargin = 68;
          if (body.position.y < topMargin) {
            const push = (topMargin - body.position.y) / topMargin;
            cushionY += push * 0.00034 * m * bloomBlend;
          }
          const sideMargin = 54;
          if (body.position.x < sideMargin) {
            cushionX += ((sideMargin - body.position.x) / sideMargin) * 0.00024 * m * bloomBlend;
          } else if (body.position.x > w - sideMargin) {
            cushionX -=
              ((body.position.x - (w - sideMargin)) / sideMargin) * 0.00024 * m * bloomBlend;
          }

          Matter.Body.applyForce(body, body.position, { x: cushionX, y: cushionY });

          // 鼠标指针温柔引力/斥力与星轨旋涡场（未抓握具体刚体时激活）
          if (runtime.pointer.inside && !runtime.draggedBody) {
            const dx = body.position.x - runtime.pointer.x;
            const dy = body.position.y - runtime.pointer.y;
            const dist = Math.hypot(dx, dy);
            const fieldRadius = Math.min(w, h) * 0.52;

            if (dist > 1 && dist < fieldRadius) {
              const nx = dx / dist;
              const ny = dy / dist;
              const falloff = Math.pow(1 - dist / fieldRadius, 1.45);

              // 中距离温柔牵引，近核轻柔排斥，形成悬浮环绕轨道
              const coreR = 76;
              const radialMag =
                dist < coreR
                  ? ((coreR - dist) / coreR) * 0.00052
                  : -falloff * 0.00026;

              // 切向星轨旋转 + 轻甩尾流力
              const swirlMag =
                falloff * (0.00019 + Math.min(runtime.pointer.speed, 28) * 0.000032);
              const wakeScale = falloff * 0.000036;

              const fx =
                (nx * radialMag - ny * swirlMag + runtime.pointer.vx * wakeScale) *
                m *
                bloomBlend;
              const fy =
                (ny * radialMag + nx * swirlMag + runtime.pointer.vy * wakeScale) *
                m *
                bloomBlend;

              Matter.Body.applyForce(body, body.position, { x: fx, y: fy });
            }
          }
        }

        // 4. 速度限幅 + 角度柔和校正（保证阅读优雅且无穿墙）
        const speed = Math.hypot(body.velocity.x, body.velocity.y);
        const maxSpeed = lerp(12.5, 8.2, abyssBlend);
        if (speed > maxSpeed) {
          const ratio = maxSpeed / speed;
          Matter.Body.setVelocity(body, {
            x: body.velocity.x * ratio,
            y: body.velocity.y * ratio,
          });
        }

        // 防止词碑过度倒置难以辨识（微弱回正力矩，允许 ±42° 自由倾角）
        if (spec.kind === 'tablet' && bloomBlend < 0.5) {
          const normalizedAngle = Math.atan2(Math.sin(body.angle), Math.cos(body.angle));
          if (Math.abs(normalizedAngle) > 0.72) {
            Matter.Body.setAngularVelocity(
              body,
              body.angularVelocity - normalizedAngle * 0.006,
            );
          }
        }
      }
    };

    // 绘制高雅画廊质感物理世界
    const drawScene = (dtSec: number) => {
      const w = runtime.width;
      const h = runtime.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const t = atmosphereBridge.tension;
      const bloomBlend = smoothstep(0.6, 0.72, t);
      const abyssBlend = 1 - smoothstep(0.28, 0.38, t);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 1. 临界平衡中带极微呼吸标线（仅在临界态轻显，象征二元拉锯地平线）
      const liminalVis = clamp(1 - abyssBlend - bloomBlend, 0, 1);
      if (liminalVis > 0.05) {
        const bandGrad = ctx.createLinearGradient(0, h * 0.38, 0, h * 0.62);
        bandGrad.addColorStop(0, 'rgba(242, 184, 114, 0)');
        bandGrad.addColorStop(0.5, `rgba(242, 184, 114, ${(0.055 * liminalVis).toFixed(3)})`);
        bandGrad.addColorStop(1, 'rgba(242, 184, 114, 0)');
        ctx.fillStyle = bandGrad;
        ctx.fillRect(0, h * 0.38, w, h * 0.24);

        // 1.5 异组概念黄金轨道带极细共鸣虚光丝
        drawResonanceLinks(ctx, runtime.resonanceLinks, t);
      }

      // 1.8 设计五：绘制不可见微力场漩涡的极微流线偏转暗示 & 3 组哲学概念纠缠光丝
      drawInvisibleVortexHints(ctx, runtime.vortices);
      drawEntangledFilaments(ctx, runtime.entangledFilaments, runtime.simTime, t);

      // 2. 破茧失重态下的光标温柔引力星轨指示环
      if (bloomBlend > 0.1 && runtime.pointer.inside && !runtime.draggedBody) {
        const px = runtime.pointer.x;
        const py = runtime.pointer.y;
        const pulse = 1 + Math.sin(runtime.simTime * 2.4) * 0.06;

        ctx.save();
        const halo = ctx.createRadialGradient(px, py, 2, px, py, 130 * pulse);
        halo.addColorStop(0, `rgba(242, 184, 114, ${(0.16 * bloomBlend).toFixed(3)})`);
        halo.addColorStop(0.45, `rgba(18, 56, 181, ${(0.09 * bloomBlend).toFixed(3)})`);
        halo.addColorStop(1, 'rgba(7, 7, 9, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(px, py, 130 * pulse, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(242, 184, 114, ${(0.22 * bloomBlend).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.setLineDash([3, 6]);
        ctx.beginPath();
        ctx.arc(px, py, 76 * pulse, runtime.simTime * 0.4, runtime.simTime * 0.4 + Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 3. 拖拽牵引极细光丝
      if (runtime.dragConstraint && runtime.draggedBody) {
        const pA = runtime.dragConstraint.pointA;
        const pB = runtime.draggedBody.position;
        if (pA) {
          ctx.save();
          ctx.strokeStyle =
            abyssBlend > 0.4
              ? 'rgba(155, 160, 171, 0.42)'
              : 'rgba(242, 184, 114, 0.56)';
          ctx.lineWidth = abyssBlend > 0.4 ? 1.4 : 0.9;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 4. 绘制 14 枚有机雕塑物理刚体（A 组不规则黑曜石多边形 + 磨砂暗球 vs B 组无框悬浮大字 + 有机水滴光棱镜）
      const activeDict = dictRef.current;
      const fonts = resolveCanvasFonts();

      for (let i = 0; i < runtime.bodies.length; i++) {
        const { body, spec, w: bw, h: bh, r, polyLocal } = runtime.bodies[i];
        const impactGlow = runtime.bodyGlow.get(body.id) ?? 0;
        if (impactGlow > 0.005) {
          runtime.bodyGlow.set(body.id, Math.max(0, impactGlow - dtSec * 1.9));
        }

        const isDragged = runtime.draggedBody === body;

        ctx.save();
        ctx.translate(body.position.x, body.position.y);
        ctx.rotate(body.angle);

        if (spec.kind === 'tablet') {
          const halfW = bw / 2;
          const halfH = bh / 2;
          const bodyCopy = activeDict.act3.bodies[spec.id];
          const primaryWord = bodyCopy?.word ?? spec.zh ?? '';
          const subWord = bodyCopy?.sub ?? spec.en ?? '';

          const activeEntangle = runtime.entangledFilaments.find(
            (f) =>
              f.status !== 'adrift' &&
              (f.pair.abyssBodyId === spec.id || f.pair.bloomBodyId === spec.id),
          );
          const isEntangled = Boolean(activeEntangle);
          const isTaut = activeEntangle?.status === 'taut';

          const bloomRes = atmosphereBridge.bloomResidue;
          const abyssRes = atmosphereBridge.abyssResidue;
          const accentTone =
            isDragged || impactGlow > 0.15 || isTaut
              ? spec.group === 'bloom' || t > 0.55
                ? `rgba(255, 68, 26, ${(0.84 + impactGlow * 0.16).toFixed(2)})`
                : `rgba(242, 184, 114, ${(0.82 + impactGlow * 0.18).toFixed(2)})`
              : spec.group === 'abyss'
                ? `rgba(155, 160, 171, ${clamp(lerp(0.62, 0.42, t) + abyssRes * 0.14, 0.34, 0.84).toFixed(2)})`
                : `rgba(242, 184, 114, ${clamp(lerp(0.56, 0.9, t) + bloomRes * 0.14, 0.46, 0.95).toFixed(2)})`;

          if (spec.group === 'abyss') {
            // A 组：不规则黑曜石/墨石斜切多边形刚体（5~7 边不对称凸多面体）
            const verts = polyLocal ?? buildObsidianPolygon(bw, bh, i);
            ctx.beginPath();
            verts.forEach((pt, vIdx) => {
              if (vIdx === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.closePath();

            const stoneGrad = ctx.createLinearGradient(-halfW, -halfH, halfW, halfH);
            stoneGrad.addColorStop(0, 'rgba(30, 36, 48, 0.92)');
            stoneGrad.addColorStop(0.45, 'rgba(12, 14, 20, 0.95)');
            stoneGrad.addColorStop(1, 'rgba(6, 7, 10, 0.97)');
            ctx.fillStyle = stoneGrad;
            ctx.fill();

            // 内部斜切地质纹理棱线
            ctx.save();
            ctx.clip();
            ctx.strokeStyle = 'rgba(237, 235, 228, 0.08)';
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(verts[1].x, verts[1].y);
            ctx.lineTo(verts[verts.length - 2].x, verts[verts.length - 2].y);
            ctx.stroke();

            const facetShine = ctx.createLinearGradient(-halfW, -halfH, 0, halfH * 0.4);
            facetShine.addColorStop(0, 'rgba(237, 235, 228, 0.11)');
            facetShine.addColorStop(1, 'rgba(237, 235, 228, 0)');
            ctx.fillStyle = facetShine;
            ctx.beginPath();
            ctx.moveTo(verts[0].x, verts[0].y);
            ctx.lineTo(verts[1].x, verts[1].y);
            ctx.lineTo(verts[2].x, verts[2].y);
            ctx.lineTo(0, 0);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            // 黑曜石轮廓刻痕
            ctx.strokeStyle = accentTone;
            ctx.lineWidth = isDragged || impactGlow > 0.2 ? 1.35 : 0.95;
            ctx.stroke();

            // 石面居中排印（GenRyuMin2 21~24px + GenSekiGothic2 13px 坐标）
            const wordSize = Math.max(19, Math.round(22.5 * runtime.scale));
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `300 ${wordSize}px ${fonts.display}`;
            ctx.fillStyle = '#EDEBE4';
            ctx.fillText(primaryWord, 0, -7 * runtime.scale);

            ctx.font = `400 13px ${fonts.sans}`;
            ctx.fillStyle = isEntangled
              ? 'rgba(242, 184, 114, 0.9)'
              : 'rgba(182, 188, 200, 0.78)';
            ctx.fillText(
              isEntangled
                ? `${subWord} · ✦`
                : subWord === spec.coord
                  ? subWord
                  : `${subWord} · ${spec.coord}`,
              0,
              14 * runtime.scale,
            );
          } else {
            // B 组：完全无外框纯悬浮大号文字刚体（柔和星云内光晕 + 微光星点）
            const haloR = Math.max(halfW * 1.18, 66);
            const haloGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, haloR);
            haloGrad.addColorStop(
              0,
              t > 0.6
                ? 'rgba(242, 184, 114, 0.22)'
                : 'rgba(18, 56, 181, 0.24)',
            );
            haloGrad.addColorStop(
              0.46,
              t > 0.6
                ? 'rgba(255, 68, 26, 0.12)'
                : 'rgba(11, 16, 30, 0.42)',
            );
            haloGrad.addColorStop(1, 'rgba(7, 7, 9, 0)');
            ctx.save();
            ctx.scale(1, 0.56);
            ctx.fillStyle = haloGrad;
            ctx.beginPath();
            ctx.arc(0, 0, haloR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // 左上微小漂浮星尘锚点（零矩形框线）
            const starX = -halfW + 12 * runtime.scale;
            const starY = -10 * runtime.scale;
            ctx.fillStyle = isTaut || t > 0.68 ? '#FF441A' : '#F2B872';
            ctx.beginPath();
            ctx.arc(starX, starY, isEntangled ? 2.5 : 1.8, 0, Math.PI * 2);
            ctx.fill();

            // 大号悬浮文字本体（GenRyuMin2 23~27px + 柔和星光外影）
            const wordSize = Math.max(21, Math.round(25.5 * runtime.scale));
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.save();
            ctx.shadowColor =
              isTaut || t > 0.62
                ? 'rgba(255, 68, 26, 0.55)'
                : 'rgba(242, 184, 114, 0.48)';
            ctx.shadowBlur = isDragged || impactGlow > 0.15 ? 20 : 12;
            ctx.font = `400 ${wordSize}px ${fonts.display}`;
            ctx.fillStyle = '#F5F3EC';
            ctx.fillText(primaryWord, 4 * runtime.scale, -6 * runtime.scale);
            ctx.restore();

            ctx.font = `400 13px ${fonts.hand}`;
            ctx.fillStyle = `rgba(242, 184, 114, ${lerp(0.8, 0.96, t).toFixed(2)})`;
            ctx.fillText(
              isEntangled ? `${subWord} · ✦` : subWord,
              4 * runtime.scale,
              15 * runtime.scale,
            );
          }
        } else if (spec.kind === 'obsidian-sphere') {
          // 黑色磨砂暗核圆球（A 组重物）
          const sphereGrad = ctx.createRadialGradient(
            -r * 0.34,
            -r * 0.34,
            r * 0.12,
            0,
            0,
            r,
          );
          sphereGrad.addColorStop(0, 'rgba(92, 100, 118, 0.88)');
          sphereGrad.addColorStop(0.32, 'rgba(24, 29, 38, 0.94)');
          sphereGrad.addColorStop(0.82, 'rgba(9, 10, 14, 0.96)');
          sphereGrad.addColorStop(1, 'rgba(4, 4, 6, 0.98)');

          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fillStyle = sphereGrad;
          ctx.fill();

          ctx.strokeStyle =
            impactGlow > 0.15
              ? `rgba(242, 184, 114, ${(0.58 + impactGlow * 0.4).toFixed(2)})`
              : `rgba(155, 160, 171, ${lerp(0.56, 0.34, t).toFixed(2)})`;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(0, 0, r * 0.76, -Math.PI * 0.82, -Math.PI * 0.28);
          ctx.strokeStyle = 'rgba(237, 235, 228, 0.26)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          ctx.strokeStyle = 'rgba(155, 160, 171, 0.3)';
          ctx.lineWidth = 0.65;
          ctx.beginPath();
          ctx.moveTo(-4, 0);
          ctx.lineTo(4, 0);
          ctx.moveTo(0, -4);
          ctx.lineTo(0, 4);
          ctx.stroke();
        } else {
          // 有机水滴 / 折射光棱镜圆体（B 组轻物，彻底替换生硬正六边形）
          const isAmber = spec.prismTint === 'amber';
          const glowRadius = r * (2.0 + t * 1.15 + impactGlow * 0.9);
          const aura = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, glowRadius);
          if (isAmber) {
            aura.addColorStop(0, `rgba(242, 184, 114, ${(0.38 + t * 0.34).toFixed(2)})`);
            aura.addColorStop(0.5, `rgba(255, 68, 26, ${(0.14 + t * 0.2).toFixed(2)})`);
            aura.addColorStop(1, 'rgba(255, 68, 26, 0)');
          } else {
            aura.addColorStop(0, `rgba(128, 164, 255, ${(0.36 + t * 0.36).toFixed(2)})`);
            aura.addColorStop(0.5, `rgba(18, 56, 181, ${(0.18 + t * 0.26).toFixed(2)})`);
            aura.addColorStop(1, 'rgba(18, 56, 181, 0)');
          }
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
          ctx.fill();

          traceOrganicTeardrop(ctx, r);
          const prismGrad = ctx.createRadialGradient(
            -r * 0.22,
            -r * 0.18,
            r * 0.1,
            0,
            r * 0.1,
            r * 1.15,
          );
          if (isAmber) {
            prismGrad.addColorStop(0, `rgba(255, 240, 214, ${lerp(0.42, 0.72, t).toFixed(2)})`);
            prismGrad.addColorStop(0.45, `rgba(242, 184, 114, ${lerp(0.28, 0.56, t).toFixed(2)})`);
            prismGrad.addColorStop(1, 'rgba(255, 68, 26, 0.26)');
          } else {
            prismGrad.addColorStop(0, `rgba(220, 232, 255, ${lerp(0.38, 0.68, t).toFixed(2)})`);
            prismGrad.addColorStop(0.45, `rgba(104, 146, 255, ${lerp(0.28, 0.56, t).toFixed(2)})`);
            prismGrad.addColorStop(1, 'rgba(18, 56, 181, 0.32)');
          }
          ctx.fillStyle = prismGrad;
          ctx.fill();

          ctx.strokeStyle = isAmber
            ? `rgba(242, 184, 114, ${lerp(0.52, 0.94, t).toFixed(2)})`
            : `rgba(156, 190, 255, ${lerp(0.48, 0.9, t).toFixed(2)})`;
          ctx.lineWidth = 1.05;
          ctx.stroke();

          // 水滴内部弧形折射高光与发光核点
          ctx.strokeStyle = 'rgba(237, 235, 228, 0.45)';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.arc(-r * 0.15, r * 0.12, r * 0.44, Math.PI * 0.8, Math.PI * 1.48);
          ctx.stroke();

          ctx.fillStyle = '#EDEBE4';
          ctx.beginPath();
          ctx.arc(0, r * 0.14, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      // 4.5 渲染 0.75px 同心碰撞干涉圆环（与 OpticalCursor 准星形成几何回声）
      drawInterferenceRipples(ctx, runtime.ripples, dtSec);

      // 5. 渲染碰撞金橙粒子火花（加法混合，纤细光尾）
      if (runtime.sparks.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = runtime.sparks.length - 1; i >= 0; i--) {
          const sp = runtime.sparks[i];
          sp.life -= dtSec;
          if (sp.life <= 0) {
            runtime.sparks.splice(i, 1);
            continue;
          }
          sp.x += sp.vx;
          sp.y += sp.vy;
          sp.vx *= 0.955;
          sp.vy *= 0.955;
          const alpha = clamp(sp.life / sp.maxLife, 0, 1);

          ctx.globalAlpha = alpha * 0.9;
          ctx.strokeStyle = sp.color;
          ctx.lineWidth = sp.size * 0.72;
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(sp.x - sp.vx * 2.4, sp.y - sp.vy * 2.4);
          ctx.stroke();

          ctx.fillStyle = '#EDEBE4';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size * 0.45 * alpha, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 6. 康德式“本体剖面视界”（Noumenal Blueprint X-Ray Mode）：
      //    实时可视化第三幕 matter-js 刚体的质心坐标、速度矢量箭头、受力连线与不可见微力场漩涡等势圈
      const noumenalFactor = atmosphereBridge.noumenalFactor;
      if (noumenalFactor > 0.01) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w * noumenalFactor, h);
        ctx.clip();

        // 6.1 绘制两座原本不可见的微力场漩涡等势拓扑与刚体受力连线
        for (let vIdx = 0; vIdx < runtime.vortices.length; vIdx++) {
          const v = runtime.vortices[vIdx];
          const isAttractor = v.id === 'attractor';
          ctx.strokeStyle = isAttractor
            ? 'rgba(237, 235, 228, 0.42)'
            : 'rgba(255, 68, 26, 0.46)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 5]);
          ctx.beginPath();
          ctx.arc(v.x, v.y, v.radius * 0.55, 0, Math.PI * 2);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(v.x, v.y, v.radius * 0.25, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // 漩涡中心准星
          ctx.strokeStyle = '#FF441A';
          ctx.beginPath();
          ctx.moveTo(v.x - 6, v.y);
          ctx.lineTo(v.x + 6, v.y);
          ctx.moveTo(v.x, v.y - 6);
          ctx.lineTo(v.x, v.y + 6);
          ctx.stroke();

          ctx.font = `400 13px ${fonts.sans}`;
          ctx.fillStyle = '#FF441A';
          ctx.fillText(
            `◎ VORTEX.0${vIdx + 1} [${v.id.toUpperCase()}] (${Math.round(v.x)},${Math.round(v.y)})`,
            v.x + 9,
            v.y - 7,
          );

          // 漩涡对作用半径内刚体的受力连线
          ctx.strokeStyle = 'rgba(255, 68, 26, 0.28)';
          ctx.setLineDash([2, 4]);
          for (let bIdx = 0; bIdx < runtime.bodies.length; bIdx++) {
            const bPos = runtime.bodies[bIdx].body.position;
            const dist = Math.hypot(bPos.x - v.x, bPos.y - v.y);
            if (dist < v.radius * 0.78) {
              ctx.beginPath();
              ctx.moveTo(v.x, v.y);
              ctx.lineTo(bPos.x, bPos.y);
              ctx.stroke();
            }
          }
          ctx.setLineDash([]);
        }

        // 6.2 绘制 14 枚刚体的 1px 工程线框、质心十字、速度矢量箭头 v 与受力矢量箭头 F
        const drawVectorArrow = (
          x0: number,
          y0: number,
          x1: number,
          y1: number,
          color: string,
        ) => {
          const dx = x1 - x0;
          const dy = y1 - y0;
          const len = Math.hypot(dx, dy);
          if (len < 2) return;
          const ang = Math.atan2(dy, dx);
          const headLen = 5.5;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(
            x1 - headLen * Math.cos(ang - Math.PI / 6),
            y1 - headLen * Math.sin(ang - Math.PI / 6),
          );
          ctx.moveTo(x1, y1);
          ctx.lineTo(
            x1 - headLen * Math.cos(ang + Math.PI / 6),
            y1 - headLen * Math.sin(ang + Math.PI / 6),
          );
          ctx.stroke();
        };

        for (let i = 0; i < runtime.bodies.length; i++) {
          const { body, spec, w: bw, h: bh, r, polyLocal } = runtime.bodies[i];
          const px = body.position.x;
          const py = body.position.y;

          // 刚体有机几何线框（直接描摹多边形或圆体轮廓）
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(body.angle);
          ctx.strokeStyle = 'rgba(237, 235, 228, 0.72)';
          ctx.lineWidth = 1;
          if (spec.kind === 'tablet' && polyLocal) {
            ctx.beginPath();
            polyLocal.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.closePath();
            ctx.stroke();
          } else if (spec.kind === 'tablet') {
            ctx.beginPath();
            ctx.ellipse(0, 0, bw * 0.5, bh * 0.5, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          // 质心十字准星 +
          ctx.strokeStyle = '#FF441A';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px - 4.5, py);
          ctx.lineTo(px + 4.5, py);
          ctx.moveTo(px, py - 4.5);
          ctx.lineTo(px, py + 4.5);
          ctx.stroke();

          // 瞬时速度矢量箭头 v（纸白 #EDEBE4 1px 实线）
          const vx = body.velocity.x;
          const vy = body.velocity.y;
          const vMag = Math.hypot(vx, vy);
          const vAngle = vMag > 0.05 ? Math.atan2(vy, vx) : body.angle;
          const vArrowLen = clamp(16 + vMag * 18, 18, 72);
          drawVectorArrow(
            px,
            py,
            px + Math.cos(vAngle) * vArrowLen,
            py + Math.sin(vAngle) * vArrowLen,
            '#EDEBE4',
          );

          // 受力/场梯度矢量箭头 F（朱红 #FF441A 1px 实线）
          const fDirY = spec.group === 'abyss' ? 1 : -1;
          const fDirX = (w * 0.5 - px) * 0.015;
          const fNorm = Math.max(Math.hypot(fDirX, fDirY), 0.01);
          const fLen = 24;
          drawVectorArrow(
            px,
            py,
            px + (fDirX / fNorm) * fLen,
            py + (fDirY / fNorm) * fLen,
            '#FF441A',
          );

          // 质心坐标与速度矢量读数（13px GenSekiGothic2）
          ctx.font = `400 13px ${fonts.sans}`;
          ctx.fillStyle = '#EDEBE4';
          ctx.fillText(
            `${spec.coord}(${Math.round(px)},${Math.round(py)})`,
            px + 8,
            py - (spec.kind === 'tablet' ? bh * 0.5 + 6 : r + 6),
          );
        }

        ctx.restore();
      }

      ctx.restore();
    };

    // ResizeObserver 自适应重建画布与四周物理壁
    const handleResize = () => {
      const rect = stageEl.getBoundingClientRect();
      const nextW = Math.max(Math.round(rect.width), 300);
      const nextH = Math.max(Math.round(rect.height), 400);
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

      if (nextW === runtime.width && nextH === runtime.height) {
        const pxW = Math.round(nextW * nextDpr);
        const pxH = Math.round(nextH * nextDpr);
        if (canvas.width !== pxW || canvas.height !== pxH) {
          canvas.width = pxW;
          canvas.height = pxH;
          setMetrics({ width: nextW, height: nextH, dpr: Number(nextDpr.toFixed(2)) });
        }
        return;
      }

      const scaleX = nextW / Math.max(runtime.width, 1);
      const scaleY = nextH / Math.max(runtime.height, 1);

      runtime.width = nextW;
      runtime.height = nextH;
      runtime.scale = clamp(nextW / 820, 0.72, 1.0);

      canvas.width = Math.round(nextW * nextDpr);
      canvas.height = Math.round(nextH * nextDpr);
      setMetrics({ width: nextW, height: nextH, dpr: Number(nextDpr.toFixed(2)) });

      // 替换四面静墙并钳制所有刚体在安全边界内
      Matter.Composite.remove(engine.world, runtime.walls);
      runtime.walls = buildWalls(nextW, nextH);
      Matter.Composite.add(engine.world, runtime.walls);

      for (const item of runtime.bodies) {
        const nx = clamp(item.body.position.x * scaleX, 56, nextW - 56);
        const ny = clamp(item.body.position.y * scaleY, 44, nextH - 44);
        Matter.Body.setPosition(item.body, { x: nx, y: ny });
      }
    };

    const ro = new ResizeObserver(handleResize);
    ro.observe(stageEl);
    window.addEventListener('resize', handleResize, { passive: true });

    // 主 RAF 循环（严格接入 IntersectionObserver 离屏休眠 + document.hidden 降耗）
    let rafId = 0;
    let lastMs = performance.now();
    let destroyed = false;

    const frame = (now: number) => {
      if (destroyed) return;
      rafId = window.requestAnimationFrame(frame);

      if (!isVisibleRef.current || document.hidden) {
        lastMs = now;
        return;
      }

      const dtSec = clamp((now - lastMs) / 1000, 0.004, 0.033);
      lastMs = now;
      const motionScale = atmosphereBridge.reducedMotion ? 0.38 : 1.0;
      const stepDt = dtSec * motionScale;
      runtime.simTime += stepDt;

      applyPhysicsLaws(stepDt);
      // 严格子步进 <= 16.66ms，既提升物理稳定性又彻底消除 Matter.js 控制台 delta 告警
      const stepMs = stepDt * 1000;
      if (stepMs > 16.5) {
        const halfMs = stepMs * 0.5;
        Matter.Engine.update(engine, halfMs);
        Matter.Engine.update(engine, halfMs);
      } else {
        Matter.Engine.update(engine, stepMs);
      }
      drawScene(dtSec);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      destroyed = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', handleResize);
      if (runtime.dragConstraint) {
        Matter.Composite.remove(engine.world, runtime.dragConstraint);
        runtime.dragConstraint = null;
      }
      runtime.draggedBody = null;
      runtime.dragLocalOffset = null;
      runtime.sparks.length = 0;
      runtime.ripples.length = 0;
      runtime.resonanceLinks.length = 0;
      runtime.bodyGlow.clear();
      Matter.Events.off(engine, 'collisionStart', onCollisionStart);
      Matter.Composite.clear(engine.world, false, true);
      Matter.Engine.clear(engine);
      runtimeRef.current = null;
      useMindscapeStore.getState().endUserInteraction('sandbox');
      if (quoteTimerRef.current !== null) {
        window.clearTimeout(quoteTimerRef.current);
        quoteTimerRef.current = null;
      }
    };
  }, [triggerBackgroundQuote]);

  // 无滚轮劫持的原生指针抓握、拖拽与星轨场交互
  const getLocalCoords = (clientX: number, clientY: number) => {
    const node = canvasRef.current;
    if (!node) return { x: 0, y: 0 };
    const rect = node.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rt = runtimeRef.current;
    if (!rt) return;

    const pt = getLocalCoords(event.clientX, event.clientY);
    rt.pointer.inside = true;
    rt.pointer.x = pt.x;
    rt.pointer.y = pt.y;
    rt.pointer.down = true;
    rt.pointer.pointerId = event.pointerId;

    const hits = Matter.Query.point(
      rt.bodies.map((b) => b.body),
      pt,
    );

    if (hits.length > 0) {
      const target = hits[0];
      const worldOffset = {
        x: pt.x - target.position.x,
        y: pt.y - target.position.y,
      };
      // 存入刚体局部坐标系，便于后续旋转过程中精确计算实时力臂
      const bodyLocalOffset = Matter.Vector.rotate(worldOffset, -target.angle);
      const constraint = Matter.Constraint.create({
        pointA: { x: pt.x, y: pt.y },
        bodyB: target,
        pointB: worldOffset,
        stiffness: 0.14,
        damping: 0.15,
        length: 0,
      });

      Matter.Composite.add(rt.engine.world, constraint);
      rt.dragConstraint = constraint;
      rt.draggedBody = target;
      rt.dragLocalOffset = bodyLocalOffset;
      setIsDraggingBody(true);
      useMindscapeStore.getState().beginUserInteraction('sandbox');
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rt = runtimeRef.current;
    if (!rt) return;

    const pt = getLocalCoords(event.clientX, event.clientY);
    const dx = pt.x - rt.pointer.x;
    const dy = pt.y - rt.pointer.y;

    rt.pointer.inside = true;
    rt.pointer.vx = rt.pointer.vx * 0.45 + dx * 0.55;
    rt.pointer.vy = rt.pointer.vy * 0.45 + dy * 0.55;
    rt.pointer.x = pt.x;
    rt.pointer.y = pt.y;

    if (rt.dragConstraint) {
      rt.dragConstraint.pointA = { x: pt.x, y: pt.y };
      return;
    }

    const hits = Matter.Query.point(
      rt.bodies.map((b) => b.body),
      pt,
    );
    const nextHover = hits.length > 0 ? hits[0].label : null;
    if (nextHover !== hoveredBodyId) {
      setHoveredBodyId(nextHover);
    }
  };

  const releaseDrag = (event?: React.PointerEvent<HTMLCanvasElement>) => {
    const rt = runtimeRef.current;
    if (!rt) return;

    if (rt.dragConstraint) {
      Matter.Composite.remove(rt.engine.world, rt.dragConstraint);
      rt.dragConstraint = null;
    }

    if (rt.draggedBody) {
      // 松手时根据模式赋予甩动余韵（深渊滞重衰减，破茧丝滑飞旋并注入优雅角动量）
      const t = atmosphereBridge.tension;
      const flingScale = t < 0.35 ? 0.16 : t > 0.65 ? 0.64 : 0.36;
      Matter.Body.setVelocity(rt.draggedBody, {
        x: clamp(rt.draggedBody.velocity.x + rt.pointer.vx * flingScale, -11, 11),
        y: clamp(rt.draggedBody.velocity.y + rt.pointer.vy * flingScale, -11, 11),
      });
      const worldLever = rt.dragLocalOffset
        ? Matter.Vector.rotate(rt.dragLocalOffset, rt.draggedBody.angle)
        : null;
      applyFlingAngularMomentum(
        rt.draggedBody,
        worldLever,
        rt.pointer.vx,
        rt.pointer.vy,
        t,
      );
      rt.draggedBody = null;
      rt.dragLocalOffset = null;
    }
    setIsDraggingBody(false);
    useMindscapeStore.getState().endUserInteraction('sandbox');

    if (
      event &&
      rt.pointer.pointerId !== null &&
      event.currentTarget.hasPointerCapture(rt.pointer.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(rt.pointer.pointerId);
    }
    rt.pointer.down = false;
    rt.pointer.pointerId = null;
  };

  const handlePointerLeave = () => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (!rt.draggedBody) {
      rt.pointer.inside = false;
      setHoveredBodyId(null);
    }
  };

  // 四枚控制台动作
  const handleWeightlessDream = () => {
    setTension(TENSION_PRESETS.BLOOM);
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.bodies.forEach(({ body }, idx) => {
      Matter.Body.setVelocity(body, {
        x: (idx % 2 === 0 ? 1 : -1) * (1.2 + Math.random() * 1.4),
        y: -(1.4 + Math.random() * 2.2),
      });
    });
  };

  const handleReturnLiminal = () => {
    setTension(TENSION_PRESETS.LIMINAL);
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.bodies.forEach(({ body, spec }) => {
      Matter.Body.setVelocity(body, {
        x: (Math.random() - 0.5) * 1.5,
        y: spec.group === 'abyss' ? 0.9 : -0.9,
      });
    });
  };

  const handleSinkOrder = () => {
    setTension(TENSION_PRESETS.ABYSS);
  };

  const handleResetScatter = () => {
    setResetSpinDeg((prev) => prev - 180);
    const rt = runtimeRef.current;
    if (!rt) return;
    const padX = Math.max(76 * rt.scale, 56);
    const padY = 54;

    rt.bodies.forEach(({ body, spec }, idx) => {
      const jitterX = (Math.random() - 0.5) * 34;
      const jitterY = (Math.random() - 0.5) * 28;
      const x = clamp(spec.spawnX * rt.width + jitterX, padX, Math.max(padX, rt.width - padX));
      const y = clamp(spec.spawnY * rt.height + jitterY, padY, Math.max(padY, rt.height - padY));
      Matter.Body.setPosition(body, { x, y });
      Matter.Body.setAngle(body, ((idx % 5) - 2) * 0.05);
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.025);
      Matter.Body.setVelocity(body, {
        x: (Math.random() - 0.5) * 2.2,
        y: (Math.random() - 0.5) * 2.2,
      });
    });
  };

  // 点击右侧纠缠对观测铭牌：牵引该对概念相互靠近发生纠缠共鸣，并浮现对应哲思
  const handleFocusEntangledPair = (pairId: string) => {
    const rt = runtimeRef.current;
    const pair = ENTANGLED_CONCEPT_PAIRS.find((p) => p.id === pairId);
    if (!rt || !pair) return;

    const entryA = rt.bodies.find((b) => b.spec.id === pair.abyssBodyId);
    const entryB = rt.bodies.find((b) => b.spec.id === pair.bloomBodyId);
    if (entryA && entryB) {
      const midX = clamp((entryA.body.position.x + entryB.body.position.x) * 0.5, 140, rt.width - 140);
      const midY = clamp((entryA.body.position.y + entryB.body.position.y) * 0.5, 120, rt.height - 120);
      const dx = midX - entryA.body.position.x;
      const dy = midY - entryA.body.position.y;
      Matter.Body.setVelocity(entryA.body, { x: dx * 0.032, y: dy * 0.032 });
      Matter.Body.setVelocity(entryB.body, {
        x: (midX - entryB.body.position.x) * 0.032,
        y: (midY - entryB.body.position.y) * 0.032,
      });
      rt.bodyGlow.set(entryA.body.id, 0.9);
      rt.bodyGlow.set(entryB.body.id, 0.9);
      visitorConstellation.recordEntangledResonance(pair.id);
      ambientAudioEngine.playCollisionChime(0.55, 'cross', midX / Math.max(rt.width, 1));
      triggerBackgroundQuote(entryA.spec, entryB.spec);
    }
  };

  const regime =
    tension < 0.35 ? 'ABYSS' : tension > 0.65 ? 'BLOOM' : 'LIMINAL';
  const displayGravity =
    regime === 'ABYSS' ? '+0.95G' : regime === 'BLOOM' ? '−0.04G' : '±0.00G';

  return (
    <section
      ref={sectionRef}
      id="act-gravity-field"
      data-act-index={2}
      aria-label={t.act3.ariaLabel}
      className="relative z-10 flex min-h-[100svh] w-full max-w-none flex-col justify-center overflow-x-clip pt-16 pb-18 md:pt-22 md:pb-24"
    >
      {/* 幕首策展信息 + 字形解体雕塑（位于全幅 .stage-frame 内） */}
      <div className="stage-frame">
        <header className="scrim-editorial mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-4">
              <CalligraphicChapterSeal mark="03" caption={t.act3.chapterSealWord} />
              <p className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]/90">
                {t.act3.eyebrow}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap items-start gap-5">
              <h2 className="type-heading font-zh-display font-light tracking-[0.14em] text-[var(--ink-primary)]">
                {t.act3.heading}
              </h2>
              <InterlinearGloss gloss={INTERLINEAR_GLOSSES['sandbox-gravity']} />
            </div>
            <p className="type-subtitle font-hand mt-2.5 tracking-[0.04em] text-[#EDEBE4]/82">
              {t.act3.subtitle}
            </p>
          </div>

          <div
            className="font-hud-mono flex flex-wrap items-center gap-4 text-[13px] tracking-[0.18em] text-[#EDEBE4]/84"
            style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.92)' }}
          >
            <span>{t.act3.fragmentsBadge(tension.toFixed(2))}</span>
            {hasTraversedExtremes && (
              <span className="inline-flex items-center gap-1.5 text-[#F2B872]/92">
                <span className="h-1.5 w-1.5 rounded-full bg-[#F2B872]" />
                {t.act3.hysteresisBadge}
              </span>
            )}
          </div>
        </header>

        <GlyphMorphField />
      </div>

      {/* 真正 100vw 满宽无边框物理画布：彻底拆除旧矩形外框与内缩 padding，与全站底层光影直接融合 */}
      <div
        ref={stageRef}
        id="consciousness-sandbox-stage"
        data-physics-slot="matter-js"
        data-physics-interactive="true"
        data-no-ignite="true"
        data-stage-visible={isVisible}
        data-dpr-cap={metrics.dpr}
        className="fullbleed-canvas-feather relative h-[64vh] min-h-[480px] w-full overflow-hidden sm:h-[76vh] sm:min-h-[580px]"
        style={{
          background:
            'radial-gradient(ellipse 84% 72% at 50% 50%, rgba(7,7,9,0.46) 0%, rgba(7,7,9,0.22) 60%, rgba(7,7,9,0) 100%)',
        }}
      >
        <ul className="sr-only font-zh-display">
          {SANDBOX_BODIES.filter((b) => b.kind === 'tablet').map((b) => {
            const copy = t.act3.bodies[b.id];
            return (
              <li key={b.id}>
                {copy?.word ?? b.zh} {copy?.sub ?? b.en}
              </li>
            );
          })}
        </ul>

        {/* 极细水平/垂直空间参考虚丝（无闭合矩形边框） */}
        <div className="pointer-events-none absolute inset-0 z-0">
          <div className="absolute inset-x-0 top-1/2 h-px border-t border-dashed border-[#EDEBE4]/14" />
          <div className="absolute inset-y-8 left-1/2 w-px border-l border-dashed border-[#EDEBE4]/10" />

          <div className="flex items-center justify-between gap-2 px-[var(--stage-gutter)] pt-4">
            <div className="flex items-center gap-2">
              {regime === 'ABYSS' ? (
                <ArrowDown className="h-3.5 w-3.5 text-[#9BA0AB]" strokeWidth={1.5} />
              ) : regime === 'BLOOM' ? (
                <ArrowUp className="h-3.5 w-3.5 text-[#FF441A]" strokeWidth={1.5} />
              ) : (
                <Orbit className="h-3.5 w-3.5 text-[#F2B872]" strokeWidth={1.5} />
              )}
              <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/78">
                {t.act3.stageScaleLabel}
              </span>
            </div>

            <span className="font-hud-mono shrink-0 text-[13px] tracking-[0.16em] text-[#EDEBE4]/82">
              {displayGravity} // {tension.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Matter.js 100vw 满宽透明画布 */}
        <canvas
          ref={canvasRef}
          data-physics-body="true"
          data-physics-interactive="true"
          data-cursor={hoveredBodyId || isDraggingBody ? 'physics-grab' : 'physics-field'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={releaseDrag}
          onPointerCancel={releaseDrag}
          onPointerLeave={handlePointerLeave}
          className={`relative z-10 block h-full w-full select-none ${
            hoveredBodyId
              ? 'cursor-grab active:cursor-grabbing'
              : regime === 'BLOOM'
                ? 'cursor-crosshair'
                : 'cursor-default'
          }`}
        />

        {/* 碰撞触发的浮空哲思金句 */}
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-x-4 top-[26%] z-[15] flex -translate-y-1/2 flex-col items-center justify-center text-center transition-opacity duration-700"
          style={{ opacity: quoteFlash?.visible ? 1 : 0 }}
        >
          {quoteFlash && (
            <div
              className="max-w-3xl px-8 py-6"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(7,7,9,0.88) 0%, rgba(7,7,9,0.52) 58%, rgba(7,7,9,0) 84%)',
              }}
            >
              <p className="font-hud-mono mb-2 text-[13px] tracking-[0.2em] text-[#F2B872]/95">
                {t.act3.collisionResonance} // {quoteFlash.pairLabel}
              </p>
              <p className="type-subtitle font-zh-display font-light text-[#EDEBE4]">
                {t.common.quoteOpen}
                {quoteFlash.fragment.primary}
                {t.common.quoteClose}
              </p>
              <p className="type-companion-latin font-hand mt-2 text-[#EDEBE4]/84">
                {quoteFlash.fragment.companion}
              </p>
            </div>
          )}
        </div>

        {/* 桌面端左下无框悬浮物理场刻度控制台 */}
        <SandboxInstrumentConsole
          mode={mode}
          tension={tension}
          resetSpinDeg={resetSpinDeg}
          variant="desktop"
          onWeightlessDream={handleWeightlessDream}
          onReturnLiminal={handleReturnLiminal}
          onSinkOrder={handleSinkOrder}
          onResetScatter={handleResetScatter}
        />
      </div>

      {/* 移动端无框物理场控制台 */}
      <SandboxInstrumentConsole
        mode={mode}
        tension={tension}
        resetSpinDeg={resetSpinDeg}
        variant="mobile"
        onWeightlessDream={handleWeightlessDream}
        onReturnLiminal={handleReturnLiminal}
        onSinkOrder={handleSinkOrder}
        onResetScatter={handleResetScatter}
      />

      {/* 下方宽幅无框三列存在主义概念纠缠观测带 + 凝视悖论 & 涂抹之下的书写 */}
      <div className="stage-frame mt-8">
        <aside
          data-no-ignite="true"
          aria-label={t.act3.entangledAria}
          className="scrim-editorial flex flex-col gap-5 py-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div className="flex flex-wrap items-baseline gap-4">
              <p className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]/92">
                {t.act3.entangledHeader}
              </p>
              <p className="font-hand text-[15.5px] tracking-[0.04em] text-[#EDEBE4]/78">
                {t.act3.entangledIntro}
              </p>
            </div>
            <p className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/72">
              {t.act3.vorticesFooter}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3 md:gap-10">
            {ENTANGLED_CONCEPT_PAIRS.map((pair) => {
              const pairCopy =
                t.act3.entangledPairs[
                  pair.id as 'pair-order-drift' | 'pair-edge-lumen' | 'pair-hush-ember'
                ];
              const st = entangledStatuses[pair.id] ?? 'entangled';
              const statusLabel = t.act3.entangledStatus[st];
              const statusColor =
                st === 'taut'
                  ? '#FF441A'
                  : st === 'entangled'
                    ? '#F2B872'
                    : '#9BA0AB';

              return (
                <button
                  key={pair.id}
                  type="button"
                  data-cursor="interactive"
                  onClick={() => handleFocusEntangledPair(pair.id)}
                  className="group flex cursor-pointer flex-col items-start gap-1.5 border-t border-[var(--hairline-color)] pt-3.5 text-left transition-colors hover:border-[#F2B872]/60 focus:outline-none"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-zh-display text-[20px] tracking-[0.1em] text-[#EDEBE4] group-hover:text-[#F2B872]">
                      {pairCopy.title}
                    </span>
                    <span
                      className="font-hud-mono text-[13px] tracking-[0.12em]"
                      style={{ color: statusColor }}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/68">
                    {pairCopy.sub}
                  </span>
                  <p className="font-zh-body mt-0.5 text-[16px] leading-relaxed tracking-[0.04em] text-[#EDEBE4]/82">
                    {pairCopy.note}
                  </p>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="scrim-editorial mt-10 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <QuantumGazeFragment
              id="sandbox-gaze-paradox"
              coordinateCode={t.act3.gazeParadox.coord}
              zh={t.act3.gazeParadox.primary}
              en={t.act3.gazeParadox.companion}
              stillnessPoemZh={t.act3.gazeParadox.stillnessPrimary}
              stillnessPoemEn={t.act3.gazeParadox.stillnessCompanion}
            />
          </div>
          <div className="lg:col-span-5">
            <NoumenalArchitectNote fig="FIG.05" />
            <div className="mt-6">
              <SousRatureText pair={SOUS_RATURE_PAIRS['rature-gravity']} align="right" />
            </div>
          </div>
        </div>
      </div>

      <MarginaliaRail note={MARGINALIA_NOTES[2]} className="top-[52%]" />
    </section>
  );
}
