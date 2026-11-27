import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n';
import type { I18nDictionary } from '@/i18n/types';
import { useInViewSleep } from '@/hooks/useInViewSleep';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import { MONOLITH_FRAG, MONOLITH_VERT } from '@/shaders/monolith.glsl';
import { useMindscapeStore } from '@/store/useMindscapeStore';

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[RaymarchedMonolith] Shader compile failed:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[RaymarchedMonolith] Program link failed:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * 在 512x512 离屏画布绘制 Z-Back 源流明体（GenRyuMin2）多语字形与光学刻度纹理，
 * 传入 Raymarching 着色器参与物理 RGB 柯西色散折射采样。
 */
function paintBackdropGlyphCanvas(
  canvas: HTMLCanvasElement,
  monolithCopy: I18nDictionary['act1']['monolith'],
  isEastAsian: boolean,
): void {
  const size = 512;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(237, 235, 228, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.14);
  ctx.lineTo(size * 0.5, size * 0.86);
  ctx.moveTo(size * 0.14, size * 0.5);
  ctx.lineTo(size * 0.86, size * 0.5);
  ctx.stroke();

  const displayFont =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--font-display')
      .trim() || '"GenRyuMin2", serif';
  const serifFont =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--font-serif')
      .trim() || '"GenWanMin2", serif';

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (isEastAsian) {
    const colRight = monolithCopy.backRight;
    ctx.font = `300 48px ${displayFont}`;
    ctx.fillStyle = 'rgba(237, 235, 228, 0.92)';
    colRight.forEach((ch, idx) => {
      ctx.fillText(ch, size * 0.61, size * (0.26 + idx * 0.145));
    });

    const colLeft = monolithCopy.backLeft;
    ctx.font = `300 38px ${displayFont}`;
    ctx.fillStyle = 'rgba(242, 184, 114, 0.84)';
    colLeft.forEach((ch, idx) => {
      ctx.fillText(ch, size * 0.39, size * (0.31 + idx * 0.125));
    });
  } else {
    // EN/FR：宽幅水平诗行叠印参与光学色散折射
    ctx.font = `300 36px ${displayFont}`;
    ctx.fillStyle = 'rgba(237, 235, 228, 0.92)';
    ctx.fillText(monolithCopy.backRight.join(' '), size * 0.5, size * 0.42);

    ctx.font = `300 28px ${serifFont}`;
    ctx.fillStyle = 'rgba(242, 184, 114, 0.84)';
    ctx.fillText(monolithCopy.backLeft.join(' '), size * 0.5, size * 0.57);
  }

  ctx.font = `400 20px ${serifFont}`;
  ctx.fillStyle = 'rgba(237, 235, 228, 0.68)';
  ctx.fillText(monolithCopy.canvasLine, size * 0.5, size * 0.82);
}

/**
 * 纯数学拓扑光学异物「栖梧之核 / The Liminal Stone」
 * - 响应五语切换，实时重绘并上传 512×512 GenRyuMin2 WebGL 折射纹理
 */
export function RaymarchedMonolith({ className = '' }: { className?: string }) {
  const { locale, t } = useI18n();
  const isEastAsian = locale === 'zh-Hans' || locale === 'zh-Hant' || locale === 'ja';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadGlyphRef = useRef<(() => void) | null>(null);
  const monolithCopyRef = useRef(t.act1.monolith);
  const isEastAsianRef = useRef(isEastAsian);
  monolithCopyRef.current = t.act1.monolith;
  isEastAsianRef.current = isEastAsian;

  const isVisible = useInViewSleep(containerRef, '140px 0px');
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;

  const [useFallback, setUseFallback] = useState(false);

  const tension = useMindscapeStore((state) => state.tension);
  const mode = useMindscapeStore((state) => state.mode);

  // 语种切换时即时重绘并刷新 WebGL 折射字形纹理
  useEffect(() => {
    uploadGlyphRef.current?.();
  }, [locale]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const attrs: WebGLContextAttributes = {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    };

    const gl =
      (canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null) ??
      canvas.getContext('webgl', attrs);

    if (!gl) {
      setUseFallback(true);
      return;
    }

    let destroyed = false;
    let contextLost = false;
    let rafId = 0;

    let program: WebGLProgram | null = null;
    let quadBuffer: WebGLBuffer | null = null;
    let glyphTex: WebGLTexture | null = null;
    const glyphCanvas = document.createElement('canvas');

    let posLoc = -1;
    let uniforms: {
      resolution: WebGLUniformLocation | null;
      time: WebGLUniformLocation | null;
      tension: WebGLUniformLocation | null;
      mouse: WebGLUniformLocation | null;
      maxSteps: WebGLUniformLocation | null;
      noumenalFactor: WebGLUniformLocation | null;
      glyphTex: WebGLUniformLocation | null;
    } = {
      resolution: null,
      time: null,
      tension: null,
      mouse: null,
      maxSteps: null,
      noumenalFactor: null,
      glyphTex: null,
    };

    const uploadGlyphTexture = () => {
      if (!glyphTex || contextLost) return;
      paintBackdropGlyphCanvas(glyphCanvas, monolithCopyRef.current, isEastAsianRef.current);
      gl.bindTexture(gl.TEXTURE_2D, glyphTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphCanvas);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };

    uploadGlyphRef.current = uploadGlyphTexture;

    const initResources = (): boolean => {
      program = linkProgram(gl, MONOLITH_VERT, MONOLITH_FRAG);
      if (!program) return false;

      quadBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

      glyphTex = gl.createTexture();
      if (!glyphTex) return false;
      gl.bindTexture(gl.TEXTURE_2D, glyphTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      uploadGlyphTexture();

      posLoc = gl.getAttribLocation(program, 'a_position');
      uniforms = {
        resolution: gl.getUniformLocation(program, 'u_resolution'),
        time: gl.getUniformLocation(program, 'u_time'),
        tension: gl.getUniformLocation(program, 'u_tension'),
        mouse: gl.getUniformLocation(program, 'u_mouse'),
        maxSteps: gl.getUniformLocation(program, 'u_maxSteps'),
        noumenalFactor: gl.getUniformLocation(program, 'u_noumenalFactor'),
        glyphTex: gl.getUniformLocation(program, 'u_glyphTex'),
      };
      return true;
    };

    if (!initResources()) {
      setUseFallback(true);
      return;
    }

    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      document.fonts.ready.then(() => {
        if (!destroyed && !contextLost) {
          uploadGlyphTexture();
        }
      });
    }

    let pixelW = 1;
    let pixelH = 1;

    const resize = () => {
      if (contextLost) return;
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tierScale = atmosphereBridge.qualityTier === 'low' ? 0.72 : 1.0;
      const nextW = Math.max(1, Math.round(rect.width * dpr * tierScale));
      const nextH = Math.max(1, Math.round(rect.height * dpr * tierScale));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      pixelW = nextW;
      pixelH = nextH;
    };

    resize();

    let elapsed = 0;
    let lastNow = performance.now();

    const renderFrame = (now: number) => {
      if (destroyed) return;
      rafId = window.requestAnimationFrame(renderFrame);

      const active = isVisibleRef.current && !document.hidden && !contextLost;
      atmosphereBridge.perf.monolithActive = active;
      if (!active || !program || posLoc < 0 || !glyphTex) {
        lastNow = now;
        return;
      }

      const rawDt = (now - lastNow) / 1000;
      lastNow = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      const motionFactor = atmosphereBridge.reducedMotion ? 0.08 : 1.0;
      elapsed += dt * motionFactor;

      const maxSteps =
        atmosphereBridge.qualityTier === 'high'
          ? 52
          : atmosphereBridge.qualityTier === 'balanced'
            ? 44
            : 36;
      atmosphereBridge.perf.monolithSteps = maxSteps;

      const rect = container.getBoundingClientRect();
      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      const clientX = atmosphereBridge.mouseX * vw;
      const clientY = atmosphereBridge.mouseY * vh;
      const localMouseX = clamp((clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
      const localMouseY = 1.0 - clamp((clientY - rect.top) / Math.max(rect.height, 1), 0, 1);

      gl.viewport(0, 0, pixelW, pixelH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glyphTex);
      gl.uniform1i(uniforms.glyphTex, 0);

      gl.uniform2f(uniforms.resolution, pixelW, pixelH);
      gl.uniform1f(uniforms.time, elapsed);
      gl.uniform1f(uniforms.tension, atmosphereBridge.tension);
      gl.uniform2f(uniforms.mouse, localMouseX, localMouseY);
      gl.uniform1f(uniforms.maxSteps, maxSteps);
      gl.uniform1f(uniforms.noumenalFactor, atmosphereBridge.noumenalFactor);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(posLoc);
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };

    const handleContextRestored = () => {
      contextLost = false;
      if (initResources()) resize();
      else setUseFallback(true);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (resizeObserver) resizeObserver.observe(container);
    window.addEventListener('resize', resize, { passive: true });
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      destroyed = true;
      uploadGlyphRef.current = null;
      atmosphereBridge.perf.monolithActive = false;
      window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);

      if (!contextLost) {
        if (glyphTex) gl.deleteTexture(glyphTex);
        if (quadBuffer) gl.deleteBuffer(quadBuffer);
        if (program) gl.deleteProgram(program);
      }
      glyphTex = null;
      quadBuffer = null;
      program = null;
    };
  }, []);

  const topoStateLabel = t.act1.monolith.topoLabels[mode];

  return (
    <div
      ref={containerRef}
      data-liminal-monolith="true"
      data-monolith-mode={mode}
      aria-hidden="true"
      className={`pointer-events-none relative flex items-center justify-center select-none ${className}`}
    >
      {/* Z-Back (z-[5]): 雕塑后方的自适应明体铭文 */}
      <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center opacity-48">
        {isEastAsian ? (
          <div className="flex items-start gap-9">
            <span className="vertical-rl font-zh-display text-[24px] tracking-[0.42em] text-[#F2B872]/68 sm:text-[28px]">
              {t.act1.monolith.backLeft.join('')}
            </span>
            <span className="vertical-rl font-zh-display -mt-6 text-[28px] tracking-[0.38em] text-[#EDEBE4]/78 sm:text-[34px]">
              {t.act1.monolith.backRight.join('')}
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="font-zh-display text-[22px] tracking-[0.2em] text-[#EDEBE4]/74 sm:text-[26px]">
              {t.act1.monolith.backRight.join(' ')}
            </span>
            <span className="font-hand text-[19px] tracking-[0.14em] text-[#F2B872]/68 sm:text-[22px]">
              {t.act1.monolith.backLeft.join(' ')}
            </span>
          </div>
        )}
      </div>

      {/* Z-Mid (z-[15]): 纯 GLSL Sphere Tracing 透明画布 */}
      {useFallback ? (
        <svg
          viewBox="0 0 240 240"
          className="relative z-[15] h-full w-full max-w-[360px] opacity-80"
          fill="none"
        >
          <polygon
            points="120,24 206,120 120,216 34,120"
            stroke="#EDEBE4"
            strokeWidth="1"
            strokeOpacity="0.65"
          />
          <polygon
            points="120,48 182,120 120,192 58,120"
            stroke="#F2B872"
            strokeWidth="1"
            strokeOpacity="0.45"
          />
        </svg>
      ) : (
        <canvas
          ref={canvasRef}
          className="relative z-[15] block h-full w-full"
          style={{ backgroundColor: 'transparent' }}
        />
      )}

      {/* Z-Front (z-[25]): 前景自适应明体与 13px 光学拓扑坐标 */}
      <div
        className="pointer-events-none absolute inset-0 z-[25] flex flex-col justify-between p-2"
        style={{ textShadow: '0 2px 14px rgba(7, 7, 9, 0.88)' }}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/78">
            STONE // {tension.toFixed(2)}
          </span>
          <span className="editorial-vertical-adaptive font-zh-display pt-2 pr-1 text-[21px] leading-none tracking-[0.26em] text-[#EDEBE4]/94 sm:text-[24px]">
            {t.act1.monolith.frontTitle}
          </span>
        </div>

        <div className="flex items-end justify-between gap-2">
          <span className="editorial-vertical-adaptive font-hand pb-1 pl-1 text-[16px] tracking-[0.2em] text-[#F2B872]/88">
            {t.act1.monolith.frontSub}
          </span>
          <span className="font-hud-mono text-right text-[13px] tracking-[0.14em] text-[#EDEBE4]/78">
            {topoStateLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
