import * as THREE from 'three';
import type { RenderGraph } from '../core/RenderGraph';
import autoMaskFrag from '../shaders/analysis/autoMask.frag.glsl';

/**
 * 第一轮：五通道隐藏数据首帧 GPU 自动语义推算 MRT Pass
 * 输出：
 * - depthTexture (Slot 0): 连续平滑深度图
 * - maskTexture  (Slot 1): R=江水 / G=林木 / B=石青石绿矿彩 / A=建筑屋舟
 * - flowTexture  (Slot 2): RG=江面东流导向矢量场
 */
export class AutoSemanticAnalyzer {
  private readonly graph: RenderGraph;
  private readonly mrtTarget: THREE.WebGLRenderTarget;
  private readonly material: THREE.RawShaderMaterial;
  private readonly texelSize = new THREE.Vector2(1 / 1024, 1 / 128);

  constructor(graph: RenderGraph, initialAlbedo: THREE.Texture, isSoftwareGl: boolean) {
    this.graph = graph;
    const width = isSoftwareGl ? 512 : 1024;
    const height = isSoftwareGl ? 96 : 128;
    this.texelSize.set(1 / width, 1 / height);

    this.mrtTarget = new THREE.WebGLRenderTarget(width, height, {
      count: 3,
      type: graph.getPreferredFloatType(),
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.material = graph.createFullscreenMaterial(autoMaskFrag, {
      uAlbedoTex: { value: initialAlbedo },
      uTexelSize: { value: this.texelSize },
    });

    this.analyze(initialAlbedo);
  }

  public get depthTexture(): THREE.Texture {
    return this.mrtTarget.textures[0];
  }

  public get maskTexture(): THREE.Texture {
    return this.mrtTarget.textures[1];
  }

  public get flowTexture(): THREE.Texture {
    return this.mrtTarget.textures[2];
  }

  public analyze(albedoTexture: THREE.Texture): void {
    this.material.uniforms.uAlbedoTex.value = albedoTexture;
    this.graph.runFullscreenPass(this.material, this.mrtTarget, false);
  }

  public dispose(): void {
    this.mrtTarget.dispose();
    this.material.dispose();
  }
}
