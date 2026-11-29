import * as THREE from 'three';
import type { RenderGraph } from '../core/RenderGraph';
import inkRiverStringFrag from '../shaders/main/inkRiverString.frag.glsl';

/**
 * 第九轮：底部 WebGL「墨川抚弦」活水导览丝带与 128 节点一维琴弦驻波求解器
 * 零 HTML 进度条：以淡墨丝线映照全卷山脊轮廓，朱砂舟点直达千里，掠弦触发物理驻波与古琴泛音。
 */
export class InkRiverNav {
  private readonly graph: RenderGraph;
  private readonly nodeCount = 128;
  private readonly ridgeProfile = new Float32Array(128);
  private readonly yCurr = new Float32Array(128);
  private readonly yPrev = new Float32Array(128);
  private readonly yNext = new Float32Array(128);
  private readonly texData = new Uint8Array(128 * 4);
  private readonly ridgeTex: THREE.DataTexture;
  private readonly material: THREE.RawShaderMaterial;

  private isScrubbing = false;
  private hoverX = -1;
  private lastPluckIdx = -1;
  private lastPluckTime = 0;

  constructor(graph: RenderGraph, initialRidgeProfile?: Float32Array) {
    this.graph = graph;
    if (initialRidgeProfile && initialRidgeProfile.length === this.nodeCount) {
      this.ridgeProfile.set(initialRidgeProfile);
    } else {
      for (let i = 0; i < this.nodeCount; i++) {
        const t = i / (this.nodeCount - 1);
        this.ridgeProfile[i] = 0.25 + 0.45 * Math.abs(Math.sin(t * Math.PI * 5.2));
      }
    }

    this.ridgeTex = new THREE.DataTexture(this.texData, this.nodeCount, 1, THREE.RGBAFormat);
    this.ridgeTex.minFilter = THREE.LinearFilter;
    this.ridgeTex.magFilter = THREE.LinearFilter;
    this.ridgeTex.wrapS = THREE.ClampToEdgeWrapping;
    this.ridgeTex.wrapT = THREE.ClampToEdgeWrapping;
    this.syncTexture();

    this.material = graph.createFullscreenMaterial(
      inkRiverStringFrag,
      {
        uRidgeTex: { value: this.ridgeTex },
        uScrollProgress: { value: 0 },
        uOpacity: { value: 1 },
        uNightMode: { value: 0 },
        uHoverX: { value: -1 },
      },
      {
        transparent: true,
        blending: THREE.NormalBlending,
      }
    );
  }

  public setRidgeProfile(profile: Float32Array): void {
    if (profile.length === this.nodeCount) {
      this.ridgeProfile.set(profile);
    }
  }

  public isPointInRibbon(clientY: number, viewportH: number): boolean {
    return clientY >= viewportH - Math.max(48, viewportH * 0.085);
  }

  public isScrubbingRibbon(): boolean {
    return this.isScrubbing;
  }

  public handlePointerDown(clientX: number, clientY: number, viewportW: number, viewportH: number): number | null {
    if (!this.isPointInRibbon(clientY, viewportH)) return null;
    this.isScrubbing = true;
    const x01 = Math.max(0.07, Math.min(0.93, clientX / Math.max(1, viewportW)));
    this.pluckAt(x01, 0.52);
    // Rightmost (0.93) = progress 0.0 (Start); Leftmost (0.07) = progress 1.0 (End)
    return Math.max(0, Math.min(1, (0.93 - x01) / 0.86));
  }

  public handlePointerMove(
    clientX: number,
    clientY: number,
    viewportW: number,
    viewportH: number,
    onPluckSound: (x01: number) => void
  ): number | null {
    const x01 = Math.max(0, Math.min(1, clientX / Math.max(1, viewportW)));
    if (this.isScrubbing) {
      this.hoverX = x01;
      const clampedX = Math.max(0.07, Math.min(0.93, x01));
      this.pluckAt(clampedX, 0.28);
      return Math.max(0, Math.min(1, (0.93 - clampedX) / 0.86));
    }

    if (this.isPointInRibbon(clientY, viewportH)) {
      this.hoverX = x01;
      const idx = Math.floor(x01 * (this.nodeCount - 1));
      const now = performance.now();
      if (Math.abs(idx - this.lastPluckIdx) >= 4 && now - this.lastPluckTime > 120) {
        this.lastPluckIdx = idx;
        this.lastPluckTime = now;
        this.pluckAt(x01, 0.34);
        onPluckSound(x01);
      }
    } else {
      this.hoverX = -1;
    }
    return null;
  }

  public handlePointerUp(): void {
    this.isScrubbing = false;
  }

  public pluckAt(x01: number, amplitude = 0.36): void {
    const center = Math.max(2, Math.min(this.nodeCount - 3, Math.floor(x01 * (this.nodeCount - 1))));
    for (let i = -3; i <= 3; i++) {
      const idx = center + i;
      if (idx > 0 && idx < this.nodeCount - 1) {
        const w = Math.exp(-(i * i) * 0.35);
        this.yCurr[idx] = Math.max(-0.9, Math.min(0.9, this.yCurr[idx] + amplitude * w));
      }
    }
  }

  /** 每帧求解 128 节点一维波动琴弦方程并在底部视口渲染（零堆分配） */
  public updateAndRender(
    scrollProgress: number,
    stillnessFactor: number,
    nightMode: number,
    viewportW: number,
    viewportH: number
  ): void {
    // 1D discrete guqin string standing-wave equation (fixed endpoints y[0]=y[127]=0)
    for (let i = 1; i < this.nodeCount - 1; i++) {
      this.yNext[i] =
        (2 * this.yCurr[i] - this.yPrev[i] + 0.18 * (this.yCurr[i - 1] + this.yCurr[i + 1] - 2 * this.yCurr[i])) * 0.965;
    }
    this.yNext[0] = 0;
    this.yNext[this.nodeCount - 1] = 0;

    for (let i = 0; i < this.nodeCount; i++) {
      this.yPrev[i] = this.yCurr[i];
      this.yCurr[i] = this.yNext[i];
    }
    this.syncTexture();

    const opacity = Math.max(0, 1 - stillnessFactor);
    if (opacity < 0.01) return;

    const renderer = this.graph.renderer;
    const ribbonH = Math.max(44, Math.floor(viewportH * 0.072));
    this.material.uniforms.uScrollProgress.value = scrollProgress;
    this.material.uniforms.uOpacity.value = opacity;
    this.material.uniforms.uNightMode.value = nightMode;
    this.material.uniforms.uHoverX.value = this.hoverX;

    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, viewportW, ribbonH);
    renderer.setScissor(0, 0, viewportW, ribbonH);
    renderer.setScissorTest(true);
    renderer.autoClear = false;
    this.graph.runFullscreenPass(this.material, null, false);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, viewportW, viewportH);
    renderer.autoClear = true;
  }

  private syncTexture(): void {
    for (let i = 0; i < this.nodeCount; i++) {
      const off = i * 4;
      this.texData[off] = Math.max(0, Math.min(255, Math.round(this.ridgeProfile[i] * 255)));
      this.texData[off + 1] = Math.max(0, Math.min(255, Math.round((this.yCurr[i] * 0.5 + 0.5) * 255)));
      this.texData[off + 2] = 0;
      this.texData[off + 3] = 255;
    }
    this.ridgeTex.needsUpdate = true;
  }

  public dispose(): void {
    this.ridgeTex.dispose();
    this.material.dispose();
  }
}
