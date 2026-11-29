import * as THREE from 'three';
import type { RenderGraph } from '../core/RenderGraph';
import brushStrokeFrag from '../shaders/main/brushStroke.frag.glsl';
import inkDissolveFrag from '../shaders/main/inkDissolve.frag.glsl';
import { OpeningSilkMounting } from './OpeningSilkMounting';

export type IntroPhase = 'INTRO' | 'DISSOLVING' | 'ACTIVE';

/**
 * 第三轮：石涛「一画开天」启卷仪式与域扭曲水墨溶解状态机
 * 溶解完成后自动销毁封面 FBO，绝不残留内存或阻塞画卷事件。
 */
export class OneStrokeIntro {
  public phase: IntroPhase = 'INTRO';
  private readonly graph: RenderGraph;
  private readonly reducedMotion: boolean;
  private mounting: OpeningSilkMounting | null;
  private brushTarget: THREE.WebGLRenderTarget | null;
  private brushMat: THREE.RawShaderMaterial | null;
  private dissolveMat: THREE.RawShaderMaterial | null;
  private readonly splinePts: THREE.Vector2[] = [];

  private strokeStartMs = 0;
  private dissolveStartMs = 0;
  private dissolveProgress = 0;
  private readonly onEnterActive: () => void;

  constructor(
    graph: RenderGraph,
    container: HTMLElement,
    initialRidgePts: Float32Array,
    reducedMotion: boolean,
    skipIntro: boolean,
    onEnterActive: () => void
  ) {
    this.graph = graph;
    this.reducedMotion = reducedMotion;
    this.onEnterActive = onEnterActive;

    for (let i = 0; i < 24; i++) {
      this.splinePts.push(new THREE.Vector2(initialRidgePts[i * 2] ?? i / 23, initialRidgePts[i * 2 + 1] ?? 0.5));
    }

    if (skipIntro) {
      this.phase = 'ACTIVE';
      this.mounting = null;
      this.brushTarget = null;
      this.brushMat = null;
      this.dissolveMat = null;
      document.body.dataset.state = 'active';
      return;
    }

    document.body.dataset.state = 'intro';
    this.strokeStartMs = performance.now();
    this.brushTarget = new THREE.WebGLRenderTarget(1024, 576, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.brushMat = graph.createFullscreenMaterial(brushStrokeFrag, {
      uSceneTex: { value: null },
      uProgress: { value: reducedMotion ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uAspect: { value: 16 / 9 },
      uSplinePts: { value: this.splinePts },
    });

    this.dissolveMat = graph.createFullscreenMaterial(inkDissolveFrag, {
      uIntroTex: { value: this.brushTarget.texture },
      uSceneTex: { value: null },
      uDissolve: { value: 0 },
      uTime: { value: 0 },
    });

    this.mounting = new OpeningSilkMounting(container, () => {
      this.triggerOpen();
    });
  }

  public updateRidgeSpline(pts: Float32Array): void {
    // 2-pass smoothing over extracted opening peak silhouette for graceful sinuous Song brush rhythm
    const smoothedY = new Float32Array(24);
    for (let i = 0; i < 24; i++) {
      smoothedY[i] = pts[i * 2 + 1] ?? 0.5;
    }
    for (let pass = 0; pass < 2; pass++) {
      const prev = smoothedY.slice();
      for (let i = 1; i < 23; i++) {
        smoothedY[i] = prev[i - 1] * 0.25 + prev[i] * 0.5 + prev[i + 1] * 0.25;
      }
    }
    for (let i = 0; i < 24 && i * 2 + 1 < pts.length; i++) {
      const t = i / 23;
      const x = 0.06 + t * 0.62; // Gracefully sweeps across left-center silk toward right-mounted title
      this.splinePts[i].set(x, smoothedY[i]);
    }
  }

  public triggerOpen(): void {
    if (this.phase !== 'INTRO') return;
    this.phase = 'DISSOLVING';
    this.dissolveStartMs = performance.now();
    document.body.dataset.state = 'dissolving';
    this.mounting?.beginDissolve();
    this.onEnterActive();
  }

  public isActive(): boolean {
    return this.phase === 'ACTIVE';
  }

  public updateAndRender(
    _dtSec: number,
    elapsedTime: number,
    aspect: number,
    livingSceneTexture: THREE.Texture,
    outputTarget: THREE.WebGLRenderTarget | null
  ): boolean {
    if (this.phase === 'ACTIVE' || !this.brushMat || !this.dissolveMat || !this.brushTarget) {
      return false;
    }

    const nowMs = performance.now();
    const strokeSec = (nowMs - this.strokeStartMs) * 0.001;

    // 2.6s ease-in-out Song brush trajectory along authentic opening peak ridge
    const rawT = this.reducedMotion ? 1.0 : Math.min(1.0, Math.max(0.0, strokeSec / 2.6));
    const easedT = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;

    this.brushMat.uniforms.uSceneTex.value = livingSceneTexture;
    this.brushMat.uniforms.uProgress.value = easedT;
    this.brushMat.uniforms.uTime.value = elapsedTime;
    this.brushMat.uniforms.uAspect.value = aspect;
    this.graph.runFullscreenPass(this.brushMat, this.brushTarget);

    if (this.phase === 'DISSOLVING') {
      const duration = this.reducedMotion ? 0.5 : 1.8;
      const dissolveSec = (nowMs - this.dissolveStartMs) * 0.001;
      this.dissolveProgress = Math.min(1.0, Math.max(0.0, dissolveSec / duration));
      if (this.dissolveProgress >= 1.0) {
        this.finishAndDispose();
        return false;
      }
    }

    this.dissolveMat.uniforms.uIntroTex.value = this.brushTarget.texture;
    this.dissolveMat.uniforms.uSceneTex.value = livingSceneTexture;
    this.dissolveMat.uniforms.uDissolve.value = this.dissolveProgress;
    this.dissolveMat.uniforms.uTime.value = elapsedTime;
    this.graph.runFullscreenPass(this.dissolveMat, outputTarget);
    return true;
  }

  private finishAndDispose(): void {
    this.phase = 'ACTIVE';
    document.body.dataset.state = 'active';
    this.mounting?.destroy();
    this.mounting = null;
    this.brushTarget?.dispose();
    this.brushTarget = null;
    this.brushMat?.dispose();
    this.brushMat = null;
    this.dissolveMat?.dispose();
    this.dissolveMat = null;
  }

  public dispose(): void {
    this.finishAndDispose();
  }
}
