import * as THREE from 'three';
import type { RenderGraph } from '../core/RenderGraph';
import type { QualityProfile } from '../core/PerformanceGovernor';
import waveEqFrag from '../shaders/water/waveEq.frag.glsl';

/**
 * 第五轮：RG16F 双缓冲二维波动方程解算器（岸界与桥墩 Neumann 硬反射 + 16 路并发波源冲量队列）
 */
export class WaterWaveFBO {
  private readonly graph: RenderGraph;
  private waveRead: THREE.WebGLRenderTarget;
  private waveWrite: THREE.WebGLRenderTarget;
  private readonly waveMat: THREE.RawShaderMaterial;
  private readonly texelSize = new THREE.Vector2();
  private readonly scrollWindow = new THREE.Vector2(0.84, 1.0);
  private readonly impulses: THREE.Vector4[] = [];
  private impulseCount = 0;
  private prevScrollCenterU = 0.92;

  constructor(graph: RenderGraph, profile: QualityProfile, maskTex: THREE.Texture) {
    this.graph = graph;
    const [w, h] = profile.waveSize;
    this.texelSize.set(1 / w, 1 / h);

    const makeRT = () =>
      new THREE.WebGLRenderTarget(w, h, {
        type: graph.getPreferredFloatType(),
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: false,
        stencilBuffer: false,
      });

    this.waveRead = makeRT();
    this.waveWrite = makeRT();

    for (let i = 0; i < 16; i++) {
      this.impulses.push(new THREE.Vector4(0, 0, 0.02, 0));
    }

    this.waveMat = graph.createFullscreenMaterial(waveEqFrag, {
      uWavePrev: { value: this.waveRead.texture },
      uMaskTex: { value: maskTex },
      uTexelSize: { value: this.texelSize },
      uScrollWindow: { value: this.scrollWindow },
      uScrollDeltaU: { value: 0 },
      uImpulseCount: { value: 0 },
      uImpulses: { value: this.impulses },
    });
  }

  public get texture(): THREE.Texture {
    return this.waveRead.texture;
  }

  public setMaskTexture(maskTex: THREE.Texture): void {
    this.waveMat.uniforms.uMaskTex.value = maskTex;
  }

  /** 注入一路水面波源冲量（点击点水、雨滴、原画孤舟尾波）——零 GC */
  public addImpulse(screenX01: number, screenY01BottomUp: number, radius = 0.018, amplitude = 0.45): void {
    if (this.impulseCount >= 16) return;
    this.impulses[this.impulseCount++].set(screenX01, screenY01BottomUp, radius, amplitude);
  }

  public step(scrollLeftU: number, scrollRightU: number, weatherMoisture: number): void {
    const centerU = 0.5 * (scrollLeftU + scrollRightU);
    const spanU = Math.max(0.01, scrollRightU - scrollLeftU);
    const deltaScreenX = (centerU - this.prevScrollCenterU) / spanU;
    this.prevScrollCenterU = centerU;

    // 细雨模式按泊松概率自动向江面投入细密干涉微涟
    if (weatherMoisture > 0.52 && this.impulseCount < 14) {
      const prob = (weatherMoisture - 0.50) * 0.85;
      if (Math.random() < prob) {
        this.addImpulse(0.06 + Math.random() * 0.88, 0.10 + Math.random() * 0.30, 0.011, 0.22);
      }
    }

    this.scrollWindow.set(scrollLeftU, scrollRightU);
    this.waveMat.uniforms.uWavePrev.value = this.waveRead.texture;
    this.waveMat.uniforms.uScrollDeltaU.value = Math.max(-0.2, Math.min(0.2, deltaScreenX));
    this.waveMat.uniforms.uImpulseCount.value = this.impulseCount;

    this.graph.runFullscreenPass(this.waveMat, this.waveWrite);

    const tmp = this.waveRead;
    this.waveRead = this.waveWrite;
    this.waveWrite = tmp;
    this.impulseCount = 0;
  }

  public dispose(): void {
    this.waveRead.dispose();
    this.waveWrite.dispose();
    this.waveMat.dispose();
  }
}
