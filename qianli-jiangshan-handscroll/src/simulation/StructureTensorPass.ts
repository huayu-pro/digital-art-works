import * as THREE from 'three';
import type { RenderGraph } from '../core/RenderGraph';
import structureTensorFrag from '../shaders/analysis/structureTensor.frag.glsl';
import licInkFrag from '../shaders/analysis/licInk.frag.glsl';

/**
 * 第八轮：离屏 2x2 结构张量笔势切线场与 10 步双向 Flow-Aligned LIC + 方向 DoG 宋画白描墨骨抽绎
 */
export class StructureTensorPass {
  private readonly graph: RenderGraph;
  private readonly tensorTarget: THREE.WebGLRenderTarget;
  private readonly licTarget: THREE.WebGLRenderTarget;
  private readonly tensorMat: THREE.RawShaderMaterial;
  private readonly licMat: THREE.RawShaderMaterial;
  private readonly texelSize = new THREE.Vector2();

  constructor(graph: RenderGraph, isSoftwareGl: boolean) {
    this.graph = graph;
    const w = isSoftwareGl ? 320 : 640;
    const h = isSoftwareGl ? 180 : 360;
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

    this.tensorTarget = makeRT();
    this.licTarget = makeRT();

    this.tensorMat = graph.createFullscreenMaterial(structureTensorFrag, {
      uSourceTex: { value: null },
      uTexelSize: { value: this.texelSize },
    });

    this.licMat = graph.createFullscreenMaterial(licInkFrag, {
      uSourceTex: { value: null },
      uTensorTex: { value: this.tensorTarget.texture },
      uTexelSize: { value: this.texelSize },
    });
  }

  public get tensorTexture(): THREE.Texture {
    return this.tensorTarget.texture;
  }

  public get licInkTexture(): THREE.Texture {
    return this.licTarget.texture;
  }

  public execute(sourceTexture: THREE.Texture): void {
    this.tensorMat.uniforms.uSourceTex.value = sourceTexture;
    this.graph.runFullscreenPass(this.tensorMat, this.tensorTarget);

    this.licMat.uniforms.uSourceTex.value = sourceTexture;
    this.licMat.uniforms.uTensorTex.value = this.tensorTarget.texture;
    this.graph.runFullscreenPass(this.licMat, this.licTarget);
  }

  public dispose(): void {
    this.tensorTarget.dispose();
    this.licTarget.dispose();
    this.tensorMat.dispose();
    this.licMat.dispose();
  }
}
