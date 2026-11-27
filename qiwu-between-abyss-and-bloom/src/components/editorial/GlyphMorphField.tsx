import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useI18n } from '@/i18n';
import { useInViewSleep } from '@/hooks/useInViewSleep';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import { useMindscapeStore } from '@/store/useMindscapeStore';

interface ResolvedMorphPair {
  id: 'breath' | 'clarity';
  fromGlyph: string;
  toGlyph: string;
  fromTag: string;
  toTag: string;
}

const TARGET_PARTICLE_COUNT = 1560;
const SAMPLE_W = 680;
const SAMPLE_H = 190;

interface InkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  axNorm: number;
  ayNorm: number;
  bxNorm: number;
  byNorm: number;
  size: number;
  phase: number;
  toneMix: number;
}

function sampleGlyphPoints(text: string): Array<{ nx: number; ny: number }> {
  const offscreen = document.createElement('canvas');
  offscreen.width = SAMPLE_W;
  offscreen.height = SAMPLE_H;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return [];

  const displayFont =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--font-display')
      .trim() || "'GenRyuMin2', serif";

  ctx.clearRect(0, 0, SAMPLE_W, SAMPLE_H);
  ctx.fillStyle = '#EDEBE4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // 自适应字号测量：确保法语/英语长词（如 ÉTOUFFER / SENSIBILITÉ）绝不截断
  let fontSize = 112;
  ctx.font = `300 ${fontSize}px ${displayFont}`;
  const measured = ctx.measureText(text).width;
  const maxAllowedW = SAMPLE_W * 0.86;
  if (measured > maxAllowedW && measured > 0) {
    fontSize = Math.max(44, Math.floor(fontSize * (maxAllowedW / measured)));
    ctx.font = `300 ${fontSize}px ${displayFont}`;
  }

  ctx.fillText(text, SAMPLE_W * 0.5, SAMPLE_H * 0.52);

  const img = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
  const raw: Array<{ nx: number; ny: number }> = [];

  for (let y = 0; y < SAMPLE_H; y += 2) {
    for (let x = 0; x < SAMPLE_W; x += 2) {
      const alpha = img[(y * SAMPLE_W + x) * 4 + 3];
      if (alpha > 100) {
        raw.push({ nx: x / SAMPLE_W, ny: y / SAMPLE_H });
      }
    }
  }

  if (raw.length === 0) {
    return Array.from({ length: TARGET_PARTICLE_COUNT }, (_, i) => ({
      nx: 0.16 + ((i % 60) / 60) * 0.68,
      ny: 0.3 + (Math.floor(i / 60) / 26) * 0.4,
    }));
  }

  const sampled: Array<{ nx: number; ny: number }> = [];
  for (let i = 0; i < TARGET_PARTICLE_COUNT; i++) {
    const idx = Math.floor((i / TARGET_PARTICLE_COUNT) * raw.length) % raw.length;
    sampled.push(raw[idx]);
  }
  return sampled;
}

function buildParticles(pair: ResolvedMorphPair): InkParticle[] {
  const ptsA = sampleGlyphPoints(pair.fromGlyph);
  const ptsB = sampleGlyphPoints(pair.toGlyph);
  const particles: InkParticle[] = [];

  for (let i = 0; i < TARGET_PARTICLE_COUNT; i++) {
    const a = ptsA[i];
    const b = ptsB[i];
    particles.push({
      x: a.nx,
      y: a.ny,
      vx: 0,
      vy: 0,
      axNorm: a.nx,
      ayNorm: a.ny,
      bxNorm: b.nx,
      byNorm: b.ny,
      size: 1.1 + ((i * 17) % 10) * 0.09,
      phase: (i * 0.37) % (Math.PI * 2),
      toneMix: ((i * 31) % 100) / 100,
    });
  }
  return particles;
}

/**
 * 字形解体与意义跃迁（GlyphMorphField — GenRyuMin2 五语实时字形采样粒子）
 */
export function GlyphMorphField() {
  const { locale, t } = useI18n();
  const tension = useMindscapeStore((s) => s.tension);
  const [pairId, setPairId] = useState<'breath' | 'clarity'>('breath');
  const [manualReleased, setManualReleased] = useState(false);
  const [particleCount, setParticleCount] = useState(TARGET_PARTICLE_COUNT);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isVisible = useInViewSleep(containerRef, '120px 0px');

  const pair: ResolvedMorphPair = useMemo(() => {
    const p = t.act3.glyphMorph.pairs[pairId];
    return {
      id: pairId,
      fromGlyph: p.fromGlyph,
      toGlyph: p.toGlyph,
      fromTag: p.fromTag,
      toTag: p.toTag,
    };
  }, [pairId, t.act3.glyphMorph.pairs]);

  const isMorphed = manualReleased || tension >= 0.65;

  const runtimeRef = useRef({
    particles: [] as InkParticle[],
    width: 720,
    height: 220,
    dpr: 1,
    targetToB: false,
    morphTimer: 0,
    simTime: 0,
    pointerX: -999,
    pointerY: -999,
    pointerActive: false,
    lastAutoReleaseMs: 0,
    reducedMotion: accessibilityAndPerf.getProfile().reducedMotion,
  });

  const triggerWindScatter = useCallback((toB: boolean) => {
    const rt = runtimeRef.current;
    if (rt.targetToB === toB) return;
    rt.targetToB = toB;
    rt.morphTimer = 1.4;

    if (rt.reducedMotion) {
      for (const p of rt.particles) {
        p.x = toB ? p.bxNorm : p.axNorm;
        p.y = toB ? p.byNorm : p.ayNorm;
        p.vx = 0;
        p.vy = 0;
      }
      return;
    }

    for (let i = 0; i < rt.particles.length; i++) {
      const p = rt.particles[i];
      const angle = (p.axNorm * 7.2 + p.ayNorm * 5.4 + p.phase) * 1.1;
      const speed = 0.34 + (i % 7) * 0.07;
      p.vx += Math.cos(angle) * speed;
      p.vy += Math.sin(angle) * speed * 0.72 - 0.08;
    }
    ambientAudioEngine.playCollisionChime(0.55, toB ? 'bloom' : 'abyss', 0.5);
  }, []);

  useEffect(() => {
    triggerWindScatter(isMorphed);
  }, [isMorphed, triggerWindScatter]);

  // 语种或词对变化时重新以 GenRyuMin2 采样 1,560 颗墨点粒子
  useEffect(() => {
    let cancelled = false;

    const initParticles = () => {
      if (cancelled) return;
      const rt = runtimeRef.current;
      const prev = rt.particles;
      const next = buildParticles(pair);
      if (prev.length === next.length) {
        // 保留当前位置令语种切换时如墨滴重组般丝滑过渡
        for (let i = 0; i < next.length; i++) {
          next[i].x = prev[i].x;
          next[i].y = prev[i].y;
        }
      } else if (rt.targetToB) {
        for (const p of next) {
          p.x = p.bxNorm;
          p.y = p.byNorm;
        }
      }
      rt.particles = next;
      setParticleCount(next.length);
    };

    const fontTimeout = window.setTimeout(initParticles, 320);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        window.clearTimeout(fontTimeout);
        initParticles();
      });
    } else {
      window.clearTimeout(fontTimeout);
      initParticles();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(fontTimeout);
    };
  }, [pair, locale]);

  useEffect(() => {
    const unsub = accessibilityAndPerf.subscribe((profile) => {
      runtimeRef.current.reducedMotion = profile.reducedMotion;
    });
    return unsub;
  }, []);

  useEffect(() => {
    const wrap = containerRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(280, Math.round(rect.width));
      const height = Math.max(160, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      runtimeRef.current.width = width;
      runtimeRef.current.height = height;
      runtimeRef.current.dpr = dpr;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible) return;

    let rafId = 0;
    let lastMs = performance.now();

    const step = (now: number) => {
      if (document.hidden) {
        rafId = window.requestAnimationFrame(step);
        return;
      }

      const dt = clamp((now - lastMs) / 1000, 0.004, 0.045);
      lastMs = now;

      const rt = runtimeRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) {
        rafId = window.requestAnimationFrame(step);
        return;
      }

      rt.simTime += dt;
      if (rt.morphTimer > 0) {
        rt.morphTimer = Math.max(0, rt.morphTimer - dt);
      }

      const { width, height, dpr, particles, targetToB, reducedMotion } = rt;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const stiffness = 19.5;
      const damping = 5.4;
      const liveTension = atmosphereBridge.tension;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const tx = targetToB ? p.bxNorm : p.axNorm;
        const ty = targetToB ? p.byNorm : p.ayNorm;

        if (!reducedMotion) {
          const fx = (tx - p.x) * stiffness - p.vx * damping;
          const fy = (ty - p.y) * stiffness - p.vy * damping;
          p.vx += fx * dt;
          p.vy += fy * dt;

          if (rt.pointerActive) {
            const dx = p.x - rt.pointerX;
            const dy = (p.y - rt.pointerY) * (height / width);
            const distSq = dx * dx + dy * dy;
            if (distSq < 0.018 && distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const push = (1 - dist / 0.134) * 1.45;
              p.vx += (dx / dist) * push * dt;
              p.vy += (dy / dist) * push * dt;
            }
          }

          p.x += p.vx * dt;
          p.y += p.vy * dt;
        } else {
          p.x = tx;
          p.y = ty;
        }

        const breatheX = reducedMotion ? 0 : Math.sin(rt.simTime * 1.35 + p.phase) * 0.85;
        const breatheY = reducedMotion ? 0 : Math.cos(rt.simTime * 1.15 + p.phase) * 0.95;

        const px = p.x * width + breatheX;
        const py = p.y * height + breatheY;

        if (targetToB || liveTension > 0.65) {
          ctx.fillStyle =
            p.toneMix > 0.78
              ? 'rgba(255, 68, 26, 0.86)'
              : p.toneMix > 0.42
                ? 'rgba(242, 184, 114, 0.9)'
                : 'rgba(237, 235, 228, 0.9)';
        } else {
          ctx.fillStyle =
            p.toneMix > 0.72
              ? 'rgba(155, 160, 171, 0.78)'
              : 'rgba(237, 235, 228, 0.88)';
        }

        ctx.fillRect(px, py, p.size, p.size);
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isVisible]);

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(rect.height, 1), 0, 1);
    runtimeRef.current.pointerX = nx;
    runtimeRef.current.pointerY = ny;
    runtimeRef.current.pointerActive = true;

    if (!manualReleased && nx > 0.25 && nx < 0.75 && ny > 0.2 && ny < 0.8) {
      runtimeRef.current.lastAutoReleaseMs = performance.now();
      setManualReleased(true);
    }
  };

  const handlePointerLeave = () => {
    runtimeRef.current.pointerActive = false;
  };

  return (
    <div
      data-glyph-morph-field="true"
      data-particle-count={particleCount}
      data-morph-state={isMorphed ? 'released' : 'bound'}
      data-no-ignite="true"
      className="relative mb-6 w-full py-2"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 xl:pr-[196px]">
        <div className="font-hud-mono flex flex-wrap items-center gap-3 text-[13px] tracking-[0.18em]">
          <span className={isMorphed ? 'text-[#FF441A]' : 'text-[#EDEBE4]/82'}>
            {t.act3.glyphMorph.phasePrefix} // {isMorphed ? pair.toTag : pair.fromTag}
          </span>
          <span className="text-[#EDEBE4]/62">
            · {particleCount} {t.act3.glyphMorph.particlesSuffix}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <button
            type="button"
            data-cursor="interactive"
            onClick={() => {
              setPairId((prev) => (prev === 'breath' ? 'clarity' : 'breath'));
              setManualReleased(false);
            }}
            className="font-hud-mono cursor-pointer text-[13px] tracking-[0.16em] text-[#EDEBE4]/78 underline decoration-[#EDEBE4]/28 underline-offset-4 transition-colors hover:text-[#F2B872]"
          >
            {pairId === 'breath'
              ? t.act3.glyphMorph.switchToClarity
              : t.act3.glyphMorph.switchToBreath}
          </button>

          <button
            type="button"
            data-cursor="interactive"
            onClick={() => setManualReleased((prev) => !prev)}
            className="font-hud-mono cursor-pointer text-[13px] tracking-[0.16em] text-[#F2B872] underline decoration-[#F2B872]/45 underline-offset-4 transition-colors hover:text-[#EDEBE4]"
          >
            {isMorphed ? t.act3.glyphMorph.condenseBtn : t.act3.glyphMorph.releaseBtn}
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        role="button"
        tabIndex={0}
        aria-label={t.act3.glyphMorph.ariaTemplate(isMorphed ? pair.toGlyph : pair.fromGlyph)}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={() => {
          if (performance.now() - runtimeRef.current.lastAutoReleaseMs < 450) {
            return;
          }
          setManualReleased((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setManualReleased((prev) => !prev);
          }
        }}
        data-cursor="interactive"
        className="relative h-[180px] w-full cursor-pointer overflow-hidden focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872]/60 sm:h-[215px]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 50%, rgba(7,7,9,0.52) 0%, rgba(7,7,9,0) 76%)',
        }}
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
    </div>
  );
}
