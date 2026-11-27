import { useEffect, useRef, useState } from 'react';
import { AmbientStage } from '@/components/stage/AmbientStage';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import { atmosphereBridge, publishPerfSnapshot } from '@/lib/atmosphereBridge';
import { clamp, lerp } from '@/lib/math';
import { ReactionDiffusionInkPass } from '@/lib/reactionDiffusionPass';
import {
  ATMOSPHERE_FRAG,
  ATMOSPHERE_VERT,
  PARTICLES_FRAG,
  PARTICLES_VERT,
} from '@/shaders/atmosphere.glsl';

const NEBULA_PARTICLE_COUNT = 84; // 严格落在 60~100 颗星云粒子区间

/** 确定性伪随机生成器，确保每次加载星云排布皆保持策展级平衡 */
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
    console.warn('[AtmosphereCanvas] Shader compile failed:', gl.getShaderInfoLog(shader));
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

  // Shader 对象在链接后即可安全释放引用
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[AtmosphereCanvas] Program link failed:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * 构建 84 颗 Darren Yao 式星云微光粒子的交错顶点数据 (8 floats / vertex)
 */
function buildNebulaParticleData(count: number): Float32Array {
  const rand = createSeededRandom(2026042);
  const data = new Float32Array(count * 8);

  for (let i = 0; i < count; i++) {
    const offset = i * 8;
    // a_seed: (initX, initY, depthSize, phase)
    data[offset + 0] = rand();
    data[offset + 1] = rand();
    data[offset + 2] = 0.22 + Math.pow(rand(), 1.35) * 0.78;
    data[offset + 3] = rand() * Math.PI * 2;
    // a_motion: (riseSpeed, swayAmp, twinkleFreq, colorMix)
    data[offset + 4] = 0.011 + rand() * 0.036;
    data[offset + 5] = 0.008 + rand() * 0.026;
    data[offset + 6] = 0.8 + rand() * 1.9;
    data[offset + 7] = rand();
  }

  return data;
}

/**
 * Layer -1 (`fixed inset-0 -z-10`) 全局底层 WebGL/GLSL 光影引擎：
 * - Pass 1：全屏单三角形多层 FBM + Domain Warping 流场、三态插值、光标水波折射/色差、丁达尔光晕、暗角与动态颗粒
 * - Pass 2：84 颗 GPU 星云微光粒子（加法混合，破茧时缓缓升腾呼吸）
 * - 严格遵守性能铁律：DPR 封顶 <= 2、窗口 Resize 自适应重建、高分屏帧率自适应守卫、切后台休眠与无 WebGL 降级
 */
export function AtmosphereCanvas() {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [useFallback, setUseFallback] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const contextAttributes: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    };

    const gl2 = canvas.getContext('webgl2', contextAttributes);
    const gl: WebGLRenderingContext | null =
      gl2 ?? canvas.getContext('webgl', contextAttributes);

    if (!gl) {
      atmosphereBridge.perf.webglVersion = 'fallback';
      publishPerfSnapshot();
      setUseFallback(true);
      return;
    }

    const webglVersion: 'webgl2' | 'webgl1' = gl2 ? 'webgl2' : 'webgl1';
    let destroyed = false;
    let contextLost = false;
    let rafId = 0;

    let bgProgram: WebGLProgram | null = null;
    let particleProgram: WebGLProgram | null = null;
    let quadBuffer: WebGLBuffer | null = null;
    let particleBuffer: WebGLBuffer | null = null;
    let rdPass: ReactionDiffusionInkPass | null = null;
    const fallbackTrailBuf = new Float32Array(8 * 4);

    // 统一查找 Uniform / Attrib 句柄，避免热循环中反复查询
    interface GlResources {
      bgPosLoc: number;
      bgUniforms: {
        resolution: WebGLUniformLocation | null;
        dpr: WebGLUniformLocation | null;
        time: WebGLUniformLocation | null;
        flowTime: WebGLUniformLocation | null;
        tension: WebGLUniformLocation | null;
        mouse: WebGLUniformLocation | null;
        velocity: WebGLUniformLocation | null;
        speed: WebGLUniformLocation | null;
        holdCharge: WebGLUniformLocation | null;
        holdOrigin: WebGLUniformLocation | null;
        shockwaveAge: WebGLUniformLocation | null;
        shockwaveOrigin: WebGLUniformLocation | null;
        shockwaveStrength: WebGLUniformLocation | null;
        tremor: WebGLUniformLocation | null;
        scrollVelocity: WebGLUniformLocation | null;
        liminalFactor: WebGLUniformLocation | null;
        interActCalm: WebGLUniformLocation | null;
        qualityTier: WebGLUniformLocation | null;
        reducedMotion: WebGLUniformLocation | null;
        experienceResidue: WebGLUniformLocation | null;
        developerPhase: WebGLUniformLocation | null;
        chronos: WebGLUniformLocation | null;
        noumenalFactor: WebGLUniformLocation | null;
        rdTex: WebGLUniformLocation | null;
        rdEnabled: WebGLUniformLocation | null;
        rdTexelSize: WebGLUniformLocation | null;
        inkTrail: WebGLUniformLocation | null;
        breathAirflow: WebGLUniformLocation | null;
        breathMist: WebGLUniformLocation | null;
        breathOrigin: WebGLUniformLocation | null;
        silenceCalm: WebGLUniformLocation | null;
      };
      ptSeedLoc: number;
      ptMotionLoc: number;
      ptUniforms: {
        time: WebGLUniformLocation | null;
        tension: WebGLUniformLocation | null;
        dpr: WebGLUniformLocation | null;
        renderScale: WebGLUniformLocation | null;
        mouse: WebGLUniformLocation | null;
        resolution: WebGLUniformLocation | null;
        shockwaveAge: WebGLUniformLocation | null;
        shockwaveOrigin: WebGLUniformLocation | null;
        shockwaveStrength: WebGLUniformLocation | null;
        scrollVelocity: WebGLUniformLocation | null;
        interActCalm: WebGLUniformLocation | null;
        experienceResidue: WebGLUniformLocation | null;
        chronos: WebGLUniformLocation | null;
      };
    }

    let resources: GlResources | null = null;

    const initResources = (): boolean => {
      bgProgram = linkProgram(gl, ATMOSPHERE_VERT, ATMOSPHERE_FRAG);
      particleProgram = linkProgram(gl, PARTICLES_VERT, PARTICLES_FRAG);
      if (!bgProgram || !particleProgram) {
        if (bgProgram) {
          gl.deleteProgram(bgProgram);
          bgProgram = null;
        }
        if (particleProgram) {
          gl.deleteProgram(particleProgram);
          particleProgram = null;
        }
        return false;
      }

      // 全屏单三角形（无对角接缝，最小顶点开销）
      quadBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW,
      );

      // 84 颗 GPU 星云微光粒子缓冲
      particleBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, particleBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        buildNebulaParticleData(NEBULA_PARTICLE_COUNT),
        gl.STATIC_DRAW,
      );

      const initRdRes =
        typeof window !== 'undefined' && window.innerWidth >= 900 ? 384 : 256;
      rdPass = new ReactionDiffusionInkPass(gl, quadBuffer, Boolean(gl2), initRdRes);

      resources = {
        bgPosLoc: gl.getAttribLocation(bgProgram, 'a_position'),
        bgUniforms: {
          resolution: gl.getUniformLocation(bgProgram, 'u_resolution'),
          dpr: gl.getUniformLocation(bgProgram, 'u_dpr'),
          time: gl.getUniformLocation(bgProgram, 'u_time'),
          flowTime: gl.getUniformLocation(bgProgram, 'u_flowTime'),
          tension: gl.getUniformLocation(bgProgram, 'u_tension'),
          mouse: gl.getUniformLocation(bgProgram, 'u_mouse'),
          velocity: gl.getUniformLocation(bgProgram, 'u_velocity'),
          speed: gl.getUniformLocation(bgProgram, 'u_speed'),
          holdCharge: gl.getUniformLocation(bgProgram, 'u_holdCharge'),
          holdOrigin: gl.getUniformLocation(bgProgram, 'u_holdOrigin'),
          shockwaveAge: gl.getUniformLocation(bgProgram, 'u_shockwaveAge'),
          shockwaveOrigin: gl.getUniformLocation(bgProgram, 'u_shockwaveOrigin'),
          shockwaveStrength: gl.getUniformLocation(bgProgram, 'u_shockwaveStrength'),
          tremor: gl.getUniformLocation(bgProgram, 'u_tremor'),
          scrollVelocity: gl.getUniformLocation(bgProgram, 'u_scrollVelocity'),
          liminalFactor: gl.getUniformLocation(bgProgram, 'u_liminalFactor'),
          interActCalm: gl.getUniformLocation(bgProgram, 'u_interActCalm'),
          qualityTier: gl.getUniformLocation(bgProgram, 'u_qualityTier'),
          reducedMotion: gl.getUniformLocation(bgProgram, 'u_reducedMotion'),
          experienceResidue: gl.getUniformLocation(bgProgram, 'u_experienceResidue'),
          developerPhase: gl.getUniformLocation(bgProgram, 'u_developerPhase'),
          chronos: gl.getUniformLocation(bgProgram, 'u_chronos'),
          noumenalFactor: gl.getUniformLocation(bgProgram, 'u_noumenalFactor'),
          rdTex: gl.getUniformLocation(bgProgram, 'u_rdTex'),
          rdEnabled: gl.getUniformLocation(bgProgram, 'u_rdEnabled'),
          rdTexelSize: gl.getUniformLocation(bgProgram, 'u_rdTexelSize'),
          inkTrail: gl.getUniformLocation(bgProgram, 'u_inkTrail[0]'),
          breathAirflow: gl.getUniformLocation(bgProgram, 'u_breathAirflow'),
          breathMist: gl.getUniformLocation(bgProgram, 'u_breathMist'),
          breathOrigin: gl.getUniformLocation(bgProgram, 'u_breathOrigin'),
          silenceCalm: gl.getUniformLocation(bgProgram, 'u_silenceCalm'),
        },
        ptSeedLoc: gl.getAttribLocation(particleProgram, 'a_seed'),
        ptMotionLoc: gl.getAttribLocation(particleProgram, 'a_motion'),
        ptUniforms: {
          time: gl.getUniformLocation(particleProgram, 'u_time'),
          tension: gl.getUniformLocation(particleProgram, 'u_tension'),
          dpr: gl.getUniformLocation(particleProgram, 'u_dpr'),
          renderScale: gl.getUniformLocation(particleProgram, 'u_renderScale'),
          mouse: gl.getUniformLocation(particleProgram, 'u_mouse'),
          resolution: gl.getUniformLocation(particleProgram, 'u_resolution'),
          shockwaveAge: gl.getUniformLocation(particleProgram, 'u_shockwaveAge'),
          shockwaveOrigin: gl.getUniformLocation(particleProgram, 'u_shockwaveOrigin'),
          shockwaveStrength: gl.getUniformLocation(particleProgram, 'u_shockwaveStrength'),
          scrollVelocity: gl.getUniformLocation(particleProgram, 'u_scrollVelocity'),
          interActCalm: gl.getUniformLocation(particleProgram, 'u_interActCalm'),
          experienceResidue: gl.getUniformLocation(particleProgram, 'u_experienceResidue'),
          chronos: gl.getUniformLocation(particleProgram, 'u_chronos'),
        },
      };

      return true;
    };

    if (!initResources()) {
      atmosphereBridge.perf.webglVersion = 'fallback';
      publishPerfSnapshot();
      setUseFallback(true);
      return;
    }

    let cappedDpr = Math.min(window.devicePixelRatio || 1, 2);
    let renderScale = 1.0;
    let pixelWidth = 1;
    let pixelHeight = 1;

    const syncPerfAttributes = () => {
      publishPerfSnapshot();
      const slot = slotRef.current;
      if (!slot) return;
      const p = atmosphereBridge.perf;
      slot.dataset.webgl = p.webglVersion;
      slot.dataset.fps = String(p.fps);
      slot.dataset.frameMs = String(p.avgFrameMs);
      slot.dataset.minFps = String(p.minFps);
      slot.dataset.dpr = String(p.dpr);
      slot.dataset.renderScale = String(p.renderScale);
      slot.dataset.canvasSize = `${p.width}x${p.height}`;
      slot.dataset.particles = String(p.particleCount);
      slot.dataset.activeParticles = String(p.activeParticles);
      slot.dataset.qualityTier = p.qualityTier;
      slot.dataset.fbmOctaves = p.fbmOctaves;
      slot.dataset.reducedMotion = p.reducedMotion ? 'true' : 'false';
      slot.dataset.liminalFactor = String(p.liminalFactor);
      slot.dataset.interActCalm = String(p.interActCalm);
      slot.dataset.rdMode = p.rdMode;
      slot.dataset.rdResolution = String(p.rdResolution);
      slot.dataset.monolithActive = p.monolithActive ? 'true' : 'false';
    };

    const resize = () => {
      if (contextLost) return;
      cappedDpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(window.innerWidth, 1);
      const cssH = Math.max(window.innerHeight, 1);

      const nextW = Math.max(1, Math.round(cssW * cappedDpr * renderScale));
      const nextH = Math.max(1, Math.round(cssH * cappedDpr * renderScale));

      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }

      pixelWidth = nextW;
      pixelHeight = nextH;
      gl.viewport(0, 0, pixelWidth, pixelHeight);

      atmosphereBridge.perf.dpr = Number(cappedDpr.toFixed(2));
      atmosphereBridge.perf.renderScale = Number(renderScale.toFixed(2));
      atmosphereBridge.perf.width = pixelWidth;
      atmosphereBridge.perf.height = pixelHeight;
      atmosphereBridge.perf.webglVersion = webglVersion;
      atmosphereBridge.perf.particleCount = NEBULA_PARTICLE_COUNT;
      atmosphereBridge.perf.activeParticles = Math.max(
        18,
        Math.round(NEBULA_PARTICLE_COUNT * atmosphereBridge.particleRatio),
      );
      syncPerfAttributes();
    };

    resize();

    let elapsedTime = 0;
    let flowTime = 0;
    let smoothSilenceCalm = 0;
    let lastNow = performance.now();

    // 滚动 30 帧窗口性能统计与高分屏自适应缩放守卫
    const frameWindow: number[] = [];
    let minFpsObserved = 60;
    let totalSamples = 0;
    let lastAdaptTime = performance.now();
    let lastPublishTime = performance.now();

    const renderFrame = (now: number) => {
      if (destroyed) return;
      rafId = window.requestAnimationFrame(renderFrame);

      if (document.hidden || contextLost || !resources || !bgProgram || !particleProgram) {
        lastNow = now;
        return;
      }

      const rawDtMs = now - lastNow;
      lastNow = now;

      // 过滤后台切换产生的异常帧间隔
      if (rawDtMs > 0.5 && rawDtMs < 250) {
        frameWindow.push(rawDtMs);
        if (frameWindow.length > 30) frameWindow.shift();
        totalSamples += 1;

        if (frameWindow.length >= 12) {
          let sum = 0;
          let worst = 0;
          for (let i = 0; i < frameWindow.length; i++) {
            sum += frameWindow[i];
            if (frameWindow[i] > worst) worst = frameWindow[i];
          }
          const avgMs = sum / frameWindow.length;
          const currentFps = 1000 / Math.max(avgMs, 1);
          const instantMinFps = 1000 / Math.max(worst, 1);
          if (totalSamples > 15) {
            minFpsObserved = Math.min(minFpsObserved, instantMinFps);
          }

          atmosphereBridge.perf.fps = Number(currentFps.toFixed(1));
          atmosphereBridge.perf.avgFrameMs = Number(avgMs.toFixed(2));
          atmosphereBridge.perf.minFps = Number(Math.max(minFpsObserved, 1).toFixed(1));
          atmosphereBridge.perf.sampleCount = totalSamples;

          // 高分屏帧率自适应守卫：同步驱动全局三档质量治理（FBM 层数、粒子密度、高频微震颤）与内部分辨率缩放
          accessibilityAndPerf.recordFrameWindow(avgMs, now);
          if (now - lastAdaptTime > 1200 && frameWindow.length >= 24) {
            if (avgMs > 22.5 && renderScale > 0.68) {
              renderScale = clamp(renderScale - 0.08, 0.68, 1.0);
              lastAdaptTime = now;
              resize();
            } else if (avgMs < 13.5 && renderScale < 1.0) {
              renderScale = clamp(renderScale + 0.06, 0.68, 1.0);
              lastAdaptTime = now;
              resize();
            }
          }
        }
      }

      const dt = Math.min(Math.max(rawDtMs / 1000, 0.001), 0.05);
      const reducedMotion = atmosphereBridge.reducedMotion;
      const motionFactor = reducedMotion ? 0.08 : 1.0;
      const tension = atmosphereBridge.tension;
      const scrollVelocity = atmosphereBridge.scrollVelocity;
      const liminalFactor = atmosphereBridge.liminalFactor;
      const interActCalm = atmosphereBridge.interActCalm;

      // 累加相位 flowTime：幕间留白走廊自动收敛流场湍流速度，并融合极轻微滚速呼吸
      const corridorSlowdown = lerp(1.0, 0.44, interActCalm);
      const scrollFlowBoost = Math.abs(scrollVelocity) * 0.08 * (1 - interActCalm * 0.5);
      elapsedTime += dt * motionFactor;
      flowTime +=
        dt * (lerp(0.11, 0.34, tension) * corridorSlowdown + scrollFlowBoost) * motionFactor;

      const mouseX = atmosphereBridge.mouseX;
      const mouseY = 1.0 - atmosphereBridge.mouseY; // WebGL 原点在左下角
      const holdX = atmosphereBridge.holdOriginX;
      const holdY = 1.0 - atmosphereBridge.holdOriginY;
      const shockX = atmosphereBridge.shockwaveOriginX;
      const shockY = 1.0 - atmosphereBridge.shockwaveOriginY;
      const breathX = atmosphereBridge.breathOriginX;
      const breathY = 1.0 - atmosphereBridge.breathOriginY;
      const breathWind = atmosphereBridge.breathAirflow;
      const velX = atmosphereBridge.velX;
      const velY = -atmosphereBridge.velY;

      // =====================================================================
      // Pass 0: ReactionDiffusionInkPass — 具有物理记忆的宣纸墨迹场 (Ping-Pong FBO)
      // =====================================================================
      const forceRdFallback = atmosphereBridge.qualityTier === 'low';
      const desiredRdRes: 256 | 384 =
        atmosphereBridge.qualityTier === 'high' && window.innerWidth >= 900 ? 384 : 256;
      const rdTex = rdPass
        ? rdPass.step({
            dt,
            time: elapsedTime,
            tension,
            mouseX,
            mouseY,
            mouseSpeed: atmosphereBridge.speed,
            holdCharge: atmosphereBridge.holdCharge,
            holdOriginX: holdX,
            holdOriginY: holdY,
            shockwaveAge: atmosphereBridge.shockwaveAge,
            shockwaveOriginX: shockX,
            shockwaveOriginY: shockY,
            shockwaveStrength: atmosphereBridge.shockwaveStrength,
            scrollVelocity,
            breathWind,
            breathOriginX: breathX,
            breathOriginY: breathY,
            reducedMotion,
            forceFallback: forceRdFallback,
            desiredResolution: desiredRdRes,
          })
        : null;

      if (rdPass) {
        atmosphereBridge.perf.rdMode = rdPass.getMode(forceRdFallback || reducedMotion);
        atmosphereBridge.perf.rdResolution = rdTex ? rdPass.getResolution() : 0;
        if (!rdTex) {
          rdPass.fillFallbackTrailArray(fallbackTrailBuf);
        }
      } else {
        atmosphereBridge.perf.rdMode = 'single-pass-fallback';
        atmosphereBridge.perf.rdResolution = 0;
      }

      // 恢复主画布全屏视口
      gl.viewport(0, 0, pixelWidth, pixelHeight);

      // =====================================================================
      // Pass 1: 全屏 FBM + Domain Warping + 宣纸墨迹场合成着色器
      // =====================================================================
      gl.disable(gl.BLEND);
      gl.useProgram(bgProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(resources.bgPosLoc);
      gl.vertexAttribPointer(resources.bgPosLoc, 2, gl.FLOAT, false, 0, 0);

      const u = resources.bgUniforms;
      if (rdTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, rdTex);
        gl.uniform1i(u.rdTex, 0);
        gl.uniform1f(u.rdEnabled, 1.0);
        const res = rdPass ? rdPass.getResolution() : 256;
        gl.uniform2f(u.rdTexelSize, 1.0 / Math.max(res, 1), 1.0 / Math.max(res, 1));
      } else {
        gl.uniform1f(u.rdEnabled, 0.0);
        gl.uniform2f(u.rdTexelSize, 1.0 / 256.0, 1.0 / 256.0);
        gl.uniform4fv(u.inkTrail, fallbackTrailBuf);
      }
      gl.uniform2f(u.resolution, pixelWidth, pixelHeight);
      gl.uniform1f(u.dpr, cappedDpr * renderScale);
      gl.uniform1f(u.time, elapsedTime);
      gl.uniform1f(u.flowTime, flowTime);
      gl.uniform1f(u.tension, tension);
      gl.uniform2f(u.mouse, mouseX, mouseY);
      gl.uniform2f(u.velocity, velX, velY);
      gl.uniform1f(u.speed, atmosphereBridge.speed);
      gl.uniform1f(u.holdCharge, atmosphereBridge.holdCharge);
      gl.uniform2f(u.holdOrigin, holdX, holdY);
      gl.uniform1f(u.shockwaveAge, atmosphereBridge.shockwaveAge);
      gl.uniform2f(u.shockwaveOrigin, shockX, shockY);
      gl.uniform1f(u.shockwaveStrength, atmosphereBridge.shockwaveStrength);
      gl.uniform2f(
        u.tremor,
        atmosphereBridge.tremorX * cappedDpr * renderScale,
        -atmosphereBridge.tremorY * cappedDpr * renderScale,
      );
      gl.uniform1f(u.scrollVelocity, scrollVelocity);
      gl.uniform1f(u.liminalFactor, liminalFactor);
      gl.uniform1f(u.interActCalm, interActCalm);
      gl.uniform1f(u.qualityTier, atmosphereBridge.fbmQuality);
      gl.uniform1f(u.reducedMotion, reducedMotion ? 1.0 : 0.0);
      gl.uniform2f(
        u.experienceResidue,
        atmosphereBridge.abyssResidue,
        atmosphereBridge.bloomResidue,
      );
      gl.uniform1f(u.developerPhase, atmosphereBridge.developerPhase);
      gl.uniform2f(
        u.chronos,
        atmosphereBridge.chronos.thermalBias,
        atmosphereBridge.chronos.particleTempo,
      );
      const targetSilenceCalm = atmosphereBridge.isDeepSilence ? 1 : 0;
      smoothSilenceCalm +=
        (targetSilenceCalm - smoothSilenceCalm) * (1 - Math.exp(-1.6 * dt));
      if (smoothSilenceCalm < 0.002 && targetSilenceCalm === 0) {
        smoothSilenceCalm = 0;
      }

      gl.uniform1f(u.noumenalFactor, atmosphereBridge.noumenalFactor);
      gl.uniform1f(u.breathAirflow, breathWind);
      gl.uniform1f(u.breathMist, atmosphereBridge.breathMist);
      gl.uniform2f(u.breathOrigin, breathX, breathY);
      gl.uniform1f(u.silenceCalm, smoothSilenceCalm);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(resources.bgPosLoc);

      // =====================================================================
      // Pass 2: GPU 星云微光粒子（动态跟随 qualityTier / reducedMotion 缩放粒子密度）
      // =====================================================================
      const activeParticleCount = Math.max(
        18,
        Math.round(NEBULA_PARTICLE_COUNT * atmosphereBridge.particleRatio),
      );
      atmosphereBridge.perf.activeParticles = activeParticleCount;

      if (
        tension > 0.30 ||
        atmosphereBridge.shockwaveAge >= 0 ||
        atmosphereBridge.bloomResidue > 0.05
      ) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(particleProgram);
        gl.bindBuffer(gl.ARRAY_BUFFER, particleBuffer);

        const stride = 8 * Float32Array.BYTES_PER_ELEMENT;
        gl.enableVertexAttribArray(resources.ptSeedLoc);
        gl.vertexAttribPointer(resources.ptSeedLoc, 4, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(resources.ptMotionLoc);
        gl.vertexAttribPointer(
          resources.ptMotionLoc,
          4,
          gl.FLOAT,
          false,
          stride,
          4 * Float32Array.BYTES_PER_ELEMENT,
        );

        const pu = resources.ptUniforms;
        gl.uniform1f(pu.time, elapsedTime);
        gl.uniform1f(pu.tension, tension);
        gl.uniform1f(pu.dpr, cappedDpr);
        gl.uniform1f(pu.renderScale, renderScale);
        gl.uniform2f(pu.mouse, mouseX, mouseY);
        gl.uniform2f(pu.resolution, pixelWidth, pixelHeight);
        gl.uniform1f(pu.shockwaveAge, atmosphereBridge.shockwaveAge);
        gl.uniform2f(pu.shockwaveOrigin, shockX, shockY);
        gl.uniform1f(pu.shockwaveStrength, atmosphereBridge.shockwaveStrength);
        gl.uniform1f(pu.scrollVelocity, scrollVelocity);
        gl.uniform1f(pu.interActCalm, interActCalm);
        gl.uniform2f(
          pu.experienceResidue,
          atmosphereBridge.abyssResidue,
          atmosphereBridge.bloomResidue,
        );
        gl.uniform2f(
          pu.chronos,
          atmosphereBridge.chronos.thermalBias,
          atmosphereBridge.chronos.particleTempo,
        );

        gl.drawArrays(gl.POINTS, 0, activeParticleCount);
        gl.disableVertexAttribArray(resources.ptSeedLoc);
        gl.disableVertexAttribArray(resources.ptMotionLoc);
        gl.disable(gl.BLEND);
      }

      if (now - lastPublishTime > 240) {
        lastPublishTime = now;
        syncPerfAttributes();
      }
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
    };

    const handleContextRestored = () => {
      contextLost = false;
      if (initResources()) {
        resize();
      } else {
        setUseFallback(true);
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        lastNow = performance.now();
      }
    };

    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      destroyed = true;
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);

      if (!contextLost) {
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.useProgram(null);
        if (rdPass) rdPass.dispose(false);
        if (quadBuffer) gl.deleteBuffer(quadBuffer);
        if (particleBuffer) gl.deleteBuffer(particleBuffer);
        if (bgProgram) gl.deleteProgram(bgProgram);
        if (particleProgram) gl.deleteProgram(particleProgram);
      } else if (rdPass) {
        rdPass.dispose(true);
      }
      rdPass = null;
      quadBuffer = null;
      particleBuffer = null;
      bgProgram = null;
      particleProgram = null;
      resources = null;
    };
  }, []);

  if (useFallback) {
    return <AmbientStage />;
  }

  return (
    <div
      ref={slotRef}
      id="webgl-stage-slot"
      data-phase-slot="webgl-shader-canvas"
      data-dpr-cap="2"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full overflow-hidden select-none"
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        style={{ backgroundColor: '#070709' }}
      />
    </div>
  );
}
