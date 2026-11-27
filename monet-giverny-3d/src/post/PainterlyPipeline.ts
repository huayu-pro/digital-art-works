import * as THREE from 'three';
import {
  FULLSCREEN_VERTEX,
  KUWAHARA_FRAG,
  MONET_FINISH_FRAG,
  STRUCTURE_TENSOR_FRAG,
  TENSOR_BLUR_FRAG,
} from '../shaders/painterlyPost.glsl';

export type PostViewMode = 'final' | 'raw' | 'kuwahara' | 'tensor' | 'split';

const VIEW_MODE_INDEX: Record<PostViewMode, number> = {
  final: 0,
  raw: 1,
  kuwahara: 2,
  tensor: 3,
  split: 4,
};

export interface PainterlyPipelineOptions {
  renderer: THREE.WebGLRenderer;
  width: number;
  height: number;
  lutA: THREE.Texture;
  lutB: THREE.Texture;
  linenWeave: THREE.Texture;
  linenNormal: THREE.Texture;
  sunDir: THREE.Vector3;
}

export class PainterlyPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private width: number;
  private height: number;

  public readonly rtReflection: THREE.WebGLRenderTarget;
  public readonly rtScene: THREE.WebGLRenderTarget;
  private readonly rtTensorRaw: THREE.WebGLRenderTarget;
  private readonly rtTensorTemp: THREE.WebGLRenderTarget;
  private readonly rtTensor: THREE.WebGLRenderTarget;
  private readonly rtKuwahara: THREE.WebGLRenderTarget;

  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  private readonly tensorMat: THREE.ShaderMaterial;
  private readonly blurHMat: THREE.ShaderMaterial;
  private readonly blurVMat: THREE.ShaderMaterial;
  private readonly kuwaharaMat: THREE.ShaderMaterial;
  private readonly finishMat: THREE.ShaderMaterial;

  private readonly mirrorCamera: THREE.PerspectiveCamera;
  private readonly mirrorTarget = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3();
  public readonly reflectionViewProj = new THREE.Matrix4();

  constructor(opts: PainterlyPipelineOptions) {
    this.renderer = opts.renderer;
    this.width = Math.max(2, Math.floor(opts.width));
    this.height = Math.max(2, Math.floor(opts.height));

    const halfW = Math.max(2, Math.floor(this.width * 0.5));
    const halfH = Math.max(2, Math.floor(this.height * 0.5));

    const hdrOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    };

    const postOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };

    this.rtReflection = new THREE.WebGLRenderTarget(halfW, halfH, hdrOpts);
    this.rtScene = new THREE.WebGLRenderTarget(this.width, this.height, {
      ...hdrOpts,
      depthTexture: new THREE.DepthTexture(this.width, this.height, THREE.UnsignedIntType),
    });
    this.rtScene.depthTexture!.minFilter = THREE.NearestFilter;
    this.rtScene.depthTexture!.magFilter = THREE.NearestFilter;

    this.rtTensorRaw = new THREE.WebGLRenderTarget(this.width, this.height, postOpts);
    this.rtTensorTemp = new THREE.WebGLRenderTarget(this.width, this.height, postOpts);
    this.rtTensor = new THREE.WebGLRenderTarget(this.width, this.height, postOpts);
    this.rtKuwahara = new THREE.WebGLRenderTarget(this.width, this.height, postOpts);

    const texelSize = new THREE.Vector2(1 / this.width, 1 / this.height);

    this.tensorMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rtScene.texture },
        uTexelSize: { value: texelSize.clone() },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: STRUCTURE_TENSOR_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.blurHMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: this.rtTensorRaw.texture },
        uTexelSize: { value: texelSize.clone() },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: TENSOR_BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.blurVMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: this.rtTensorTemp.texture },
        uTexelSize: { value: texelSize.clone() },
        uDirection: { value: new THREE.Vector2(0, 1) },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: TENSOR_BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.kuwaharaMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rtScene.texture },
        tTensor: { value: this.rtTensor.texture },
        tDepth: { value: this.rtScene.depthTexture },
        uTexelSize: { value: texelSize.clone() },
        uCameraNear: { value: 0.25 },
        uCameraFar: { value: 260 },
        uKuwaharaRadius: { value: 3.2 },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: KUWAHARA_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.finishMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.rtScene.texture },
        tKuwahara: { value: this.rtKuwahara.texture },
        tTensor: { value: this.rtTensor.texture },
        tDepth: { value: this.rtScene.depthTexture },
        tLutA: { value: opts.lutA },
        tLutB: { value: opts.lutB },
        tLinenWeave: { value: opts.linenWeave },
        tLinenNormal: { value: opts.linenNormal },
        uEraMix: { value: 0 },
        uLutStrength: { value: 0.85 },
        uCanvasStrength: { value: 0.38 },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uSunDir: { value: opts.sunDir.clone() },
        uViewMode: { value: 0 },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: MONET_FINISH_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.tensorMat);
    this.quad.frustumCulled = false;
    this.postScene.add(this.quad);

    this.mirrorCamera = new THREE.PerspectiveCamera();
  }

  public setSize(width: number, height: number): void {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;

    const halfW = Math.max(2, Math.floor(w * 0.5));
    const halfH = Math.max(2, Math.floor(h * 0.5));

    this.rtReflection.setSize(halfW, halfH);
    this.rtScene.setSize(w, h);
    this.rtTensorRaw.setSize(w, h);
    this.rtTensorTemp.setSize(w, h);
    this.rtTensor.setSize(w, h);
    this.rtKuwahara.setSize(w, h);

    const texel = new THREE.Vector2(1 / w, 1 / h);
    this.tensorMat.uniforms.uTexelSize.value.copy(texel);
    this.blurHMat.uniforms.uTexelSize.value.copy(texel);
    this.blurVMat.uniforms.uTexelSize.value.copy(texel);
    this.kuwaharaMat.uniforms.uTexelSize.value.copy(texel);
    this.finishMat.uniforms.uResolution.value.set(w, h);
  }

  public setEraLuts(lutA: THREE.Texture, lutB: THREE.Texture, mix: number): void {
    this.finishMat.uniforms.tLutA.value = lutA;
    this.finishMat.uniforms.tLutB.value = lutB;
    this.finishMat.uniforms.uEraMix.value = THREE.MathUtils.clamp(mix, 0, 1);
  }

  public setViewMode(mode: PostViewMode): void {
    this.finishMat.uniforms.uViewMode.value = VIEW_MODE_INDEX[mode];
  }

  public setParameters(params: {
    kuwaharaRadius?: number;
    lutStrength?: number;
    canvasStrength?: number;
    sunDir?: THREE.Vector3;
  }): void {
    if (params.kuwaharaRadius !== undefined) {
      this.kuwaharaMat.uniforms.uKuwaharaRadius.value = params.kuwaharaRadius;
    }
    if (params.lutStrength !== undefined) {
      this.finishMat.uniforms.uLutStrength.value = params.lutStrength;
    }
    if (params.canvasStrength !== undefined) {
      this.finishMat.uniforms.uCanvasStrength.value = params.canvasStrength;
    }
    if (params.sunDir !== undefined) {
      this.finishMat.uniforms.uSunDir.value.copy(params.sunDir);
    }
  }

  public lastSceneDrawCalls = 0;
  public lastSceneTriangles = 0;
  public lastTotalDrawCalls = 0;

  /**
   * Execute Pass 0 (Planar Reflection) + Pass 1-4 (Scene -> Tensor -> Kuwahara -> Monet LUT & Canvas).
   */
  public render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    waterObject: THREE.Object3D | null,
    setReflectionFlag: (active: boolean) => void,
    onReflectionMatrix?: (viewProj: THREE.Matrix4) => void
  ): void {
    let totalCalls = 0;

    // Pass 0: Half-resolution Planar Reflection across Y = 0
    this.mirrorCamera.fov = camera.fov;
    this.mirrorCamera.aspect = camera.aspect;
    this.mirrorCamera.near = camera.near;
    this.mirrorCamera.far = camera.far;
    this.mirrorCamera.updateProjectionMatrix();

    camera.getWorldDirection(this.camForward);
    this.mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
    this.mirrorTarget.set(
      camera.position.x + this.camForward.x,
      -camera.position.y - this.camForward.y,
      camera.position.z + this.camForward.z
    );
    this.mirrorCamera.up.set(0, 1, 0);
    this.mirrorCamera.lookAt(this.mirrorTarget);
    this.mirrorCamera.updateMatrixWorld();

    this.reflectionViewProj.multiplyMatrices(
      this.mirrorCamera.projectionMatrix,
      this.mirrorCamera.matrixWorldInverse
    );
    if (onReflectionMatrix) {
      onReflectionMatrix(this.reflectionViewProj);
    }

    const prevWaterVis = waterObject ? waterObject.visible : false;
    if (waterObject) waterObject.visible = false;
    setReflectionFlag(true);

    this.renderer.setRenderTarget(this.rtReflection);
    this.renderer.clear();
    this.renderer.render(scene, this.mirrorCamera);
    totalCalls += this.renderer.info.render.calls;

    setReflectionFlag(false);
    if (waterObject) waterObject.visible = prevWaterVis;

    // Pass 1: Main Scene HDR + DepthTexture
    this.kuwaharaMat.uniforms.uCameraNear.value = camera.near;
    this.kuwaharaMat.uniforms.uCameraFar.value = camera.far;

    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.lastSceneDrawCalls = this.renderer.info.render.calls;
    this.lastSceneTriangles = this.renderer.info.render.triangles;
    totalCalls += this.lastSceneDrawCalls;

    // Pass 2: Structure Tensor + Separable Gaussian Blur (sigma = 2.0)
    this.quad.material = this.tensorMat;
    this.renderer.setRenderTarget(this.rtTensorRaw);
    this.renderer.render(this.postScene, this.postCamera);
    totalCalls += this.renderer.info.render.calls;

    this.quad.material = this.blurHMat;
    this.renderer.setRenderTarget(this.rtTensorTemp);
    this.renderer.render(this.postScene, this.postCamera);
    totalCalls += this.renderer.info.render.calls;

    this.quad.material = this.blurVMat;
    this.renderer.setRenderTarget(this.rtTensor);
    this.renderer.render(this.postScene, this.postCamera);
    totalCalls += this.renderer.info.render.calls;

    // Pass 3: Depth-Adaptive 8-Sector Anisotropic Kuwahara
    this.quad.material = this.kuwaharaMat;
    this.renderer.setRenderTarget(this.rtKuwahara);
    this.renderer.render(this.postScene, this.postCamera);
    totalCalls += this.renderer.info.render.calls;

    // Pass 4: Monet 3D LUT + Linen Canvas Finish -> Screen
    this.quad.material = this.finishMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
    totalCalls += this.renderer.info.render.calls;
    this.lastTotalDrawCalls = totalCalls;
  }

  public dispose(): void {
    this.rtReflection.dispose();
    this.rtScene.dispose();
    this.rtTensorRaw.dispose();
    this.rtTensorTemp.dispose();
    this.rtTensor.dispose();
    this.rtKuwahara.dispose();
    this.quad.geometry.dispose();
    this.tensorMat.dispose();
    this.blurHMat.dispose();
    this.blurVMat.dispose();
    this.kuwaharaMat.dispose();
    this.finishMat.dispose();
  }
}
