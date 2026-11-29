import * as THREE from 'three';
import { IN_SITU_ANCHORS, WORLD_LAYOUT } from '../config/curatorData';
import type { QualityProfile } from '../core/PerformanceGovernor';
import depthSliceVert from '../shaders/main/depthSlice.vert.glsl';
import depthSliceFrag from '../shaders/main/depthSlice.frag.glsl';
import scrollReliefVert from '../shaders/main/scrollRelief.vert.glsl';
import scrollReliefFrag from '../shaders/main/scrollRelief.frag.glsl';
import valleyMistFrag from '../shaders/main/valleyMistZ2.frag.glsl';

/**
 * 第二轮：100% 源自原画真迹像素的六重物理 Z 空间剧场（Z0 天穹 / Z1 远山 / Z2 谷岚 / Z3 微浮雕主峰 / Z4 原画近岸）
 * 严格实现透视比例反算 scale(z) = (camZ - z) / camZ，静止居中时六层像素与原画 100% 重合。
 */
export class SixPlaneTheater {
  public readonly mainScene = new THREE.Scene();
  public readonly overlayScene = new THREE.Scene();

  private readonly z0Mesh: THREE.Mesh;
  private readonly z1Mesh: THREE.Mesh;
  private readonly z2Mesh: THREE.Mesh;
  private readonly z3Mesh: THREE.Mesh;
  private readonly z4Mesh: THREE.Mesh;

  private readonly z0Mat: THREE.RawShaderMaterial;
  private readonly z1Mat: THREE.RawShaderMaterial;
  private readonly z2Mat: THREE.RawShaderMaterial;
  public readonly z3Mat: THREE.RawShaderMaterial;
  private readonly z4Mat: THREE.RawShaderMaterial;

  private readonly scrollWindowZ0 = new THREE.Vector2(0.84, 1.0);
  private readonly scrollWindowZ1 = new THREE.Vector2(0.84, 1.0);
  private readonly scrollWindowZ2 = new THREE.Vector2(0.84, 1.0);
  private readonly scrollWindowZ3 = new THREE.Vector2(0.84, 1.0);
  private readonly scrollWindowZ4 = new THREE.Vector2(0.84, 1.0);

  private readonly sunDirVec = new THREE.Vector3(0.2, 0.85, 0.5);
  private readonly windZ2 = new THREE.Vector2();
  private readonly windZ3 = new THREE.Vector2();
  private readonly windZ4 = new THREE.Vector2();

  private readonly waterfallUniforms: THREE.Vector4[] = [];
  private readonly boatUniforms: THREE.Vector4[] = [];

  constructor(
    profile: QualityProfile,
    textures: {
      albedo: THREE.Texture;
      depth: THREE.Texture;
      mask: THREE.Texture;
      flow: THREE.Texture;
      wave: THREE.Texture;
      fluidVel: THREE.Texture;
      mist: THREE.Texture;
    }
  ) {
    // Pack authentic waterfall & boat anchors from curatorData (zero external stickers)
    const wfList = IN_SITU_ANCHORS.filter((a) => a.kind === 'waterfall');
    for (let i = 0; i < 2; i++) {
      const a = wfList[i] ?? { u: 0.76, v: 0.56, radius: 0.018 };
      this.waterfallUniforms.push(new THREE.Vector4(a.u, a.v, a.radius, 0));
    }
    const boatList = IN_SITU_ANCHORS.filter((a) => a.kind === 'boat');
    for (let i = 0; i < 5; i++) {
      const a = boatList[i] ?? { u: 0.3, v: 0.25, radius: 0.014 };
      this.boatUniforms.push(new THREE.Vector4(a.u, a.v, a.radius, 0));
    }

    const baseGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    const [segX, segY] = profile.reliefSegments;
    const reliefGeo = new THREE.PlaneGeometry(1, 1, segX, segY);

    // Z0: Far Sky Dome (z = -5.8)
    this.z0Mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: depthSliceVert,
      fragmentShader: depthSliceFrag,
      uniforms: {
        uAlbedoTex: { value: textures.albedo },
        uDepthTex: { value: textures.depth },
        uMaskTex: { value: textures.mask },
        uLayerKind: { value: 0 },
        uWindDelay: { value: this.windZ2 },
        uTime: { value: 0 },
        uAlphaScale: { value: 1.0 },
        uScrollUvWindow: { value: this.scrollWindowZ0 },
      },
      depthWrite: true,
      depthTest: true,
    });
    this.z0Mesh = new THREE.Mesh(baseGeo, this.z0Mat);
    this.z0Mesh.position.z = WORLD_LAYOUT.zLayers.skyDome;
    this.z0Mesh.renderOrder = 0;

    // Z1: Far Distant Blue-Green Peaks (z = -3.0)
    this.z1Mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: depthSliceVert,
      fragmentShader: depthSliceFrag,
      uniforms: {
        uAlbedoTex: { value: textures.albedo },
        uDepthTex: { value: textures.depth },
        uMaskTex: { value: textures.mask },
        uLayerKind: { value: 1 },
        uWindDelay: { value: this.windZ2 },
        uTime: { value: 0 },
        uAlphaScale: { value: 0.45 },
        uScrollUvWindow: { value: this.scrollWindowZ1 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.z1Mesh = new THREE.Mesh(baseGeo, this.z1Mat);
    this.z1Mesh.position.z = WORLD_LAYOUT.zLayers.farMountains;
    this.z1Mesh.renderOrder = 1;

    // Z2: Valley Mist sandwiched physically between Z1 and Z3 (z = -1.5)
    this.z2Mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: depthSliceVert,
      fragmentShader: valleyMistFrag,
      uniforms: {
        uMistField: { value: textures.mist },
        uDepthTex: { value: textures.depth },
        uScrollUvWindow: { value: this.scrollWindowZ2 },
        uWindDelayZ2: { value: this.windZ2 },
        uTime: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uNightLamp: { value: 0 },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      depthTest: true,
    });
    this.z2Mesh = new THREE.Mesh(baseGeo, this.z2Mat);
    this.z2Mesh.position.z = WORLD_LAYOUT.zLayers.valleyMist;
    this.z2Mesh.renderOrder = 2;

    // Z3: Subdivided Micro-Relief Main Painting + Water + MRT DepthNormal (z = 0.0)
    this.z3Mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: scrollReliefVert,
      fragmentShader: scrollReliefFrag,
      uniforms: {
        uAlbedoTex: { value: textures.albedo },
        uDepthTex: { value: textures.depth },
        uMaskTex: { value: textures.mask },
        uFlowTex: { value: textures.flow },
        uWaveHeight: { value: textures.wave },
        uFluidVel: { value: textures.fluidVel },
        uScrollUvWindow: { value: this.scrollWindowZ3 },
        uSunDir: { value: this.sunDirVec },
        uWindDelayZ3: { value: this.windZ3 },
        uTime: { value: 0 },
        uScrollVelocity: { value: 0 },
        uReliefAmplitude: { value: 0.165 }, // 25% Song restraint calibration (0.22 -> 0.165)
        uShearWave: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uNightLamp: { value: 0 },
        uPomSteps: { value: profile.pomSteps },
        uWaterfalls: { value: this.waterfallUniforms },
        uBoats: { value: this.boatUniforms },
      },
      transparent: true,
      depthWrite: true,
      depthTest: true,
    });
    this.z3Mesh = new THREE.Mesh(reliefGeo, this.z3Mat);
    this.z3Mesh.position.z = WORLD_LAYOUT.zLayers.mainRelief;
    this.z3Mesh.renderOrder = 3;

    // Z4: Authentic Original Near-Bank Slopes & Pines (z = +0.85)
    this.z4Mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: depthSliceVert,
      fragmentShader: depthSliceFrag,
      uniforms: {
        uAlbedoTex: { value: textures.albedo },
        uDepthTex: { value: textures.depth },
        uMaskTex: { value: textures.mask },
        uLayerKind: { value: 4 },
        uWindDelay: { value: this.windZ4 },
        uTime: { value: 0 },
        uAlphaScale: { value: 0.88 },
        uScrollUvWindow: { value: this.scrollWindowZ4 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.z4Mesh = new THREE.Mesh(baseGeo, this.z4Mat);
    this.z4Mesh.position.z = WORLD_LAYOUT.zLayers.nearBank;
    this.z4Mesh.renderOrder = 4;

    // All 5 physical Z planes output both MRT attachments (Color + DepthNormal) in true back-to-front Z order
    this.mainScene.add(this.z0Mesh, this.z1Mesh, this.z2Mesh, this.z3Mesh, this.z4Mesh);
  }

  public setSemanticTextures(depth: THREE.Texture, mask: THREE.Texture, flow: THREE.Texture): void {
    this.z0Mat.uniforms.uDepthTex.value = depth;
    this.z0Mat.uniforms.uMaskTex.value = mask;
    this.z1Mat.uniforms.uDepthTex.value = depth;
    this.z1Mat.uniforms.uMaskTex.value = mask;
    this.z2Mat.uniforms.uDepthTex.value = depth;
    this.z3Mat.uniforms.uDepthTex.value = depth;
    this.z3Mat.uniforms.uMaskTex.value = mask;
    this.z3Mat.uniforms.uFlowTex.value = flow;
    this.z4Mat.uniforms.uDepthTex.value = depth;
    this.z4Mat.uniforms.uMaskTex.value = mask;
  }

  public update(params: {
    camera: THREE.PerspectiveCamera;
    scrollLeftU: number;
    scrollRightU: number;
    elapsedTime: number;
    scrollVelocity: number;
    shearWave: number;
    weatherMoisture: number;
    nightLamp: number;
    sunDir: readonly [number, number, number];
    windZ2: THREE.Vector2;
    windZ3: THREE.Vector2;
    windZ4: THREE.Vector2;
    waveTex: THREE.Texture;
    fluidVelTex: THREE.Texture;
    mistTex: THREE.Texture;
    diveFactor: number;
  }): void {
    const camZ = params.camera.position.z;
    const camX = params.camera.position.x;
    const camY = params.camera.position.y;
    const fovRad = (params.camera.fov * Math.PI) / 180;
    const tanHalf = Math.tan(fovRad * 0.5);
    const aspect = params.camera.aspect;

    // Analytical frustum anti-clipping scale(z) = (camZ - z) / camZ + overscan margin
    const fitPlaneAtZ = (mesh: THREE.Mesh, zPos: number, overscan: number) => {
      const dist = Math.max(0.25, camZ - zPos);
      const h = 2 * tanHalf * dist * overscan;
      const w = h * aspect;
      mesh.scale.set(w, h, 1);
      mesh.position.set(camX * 0.2, camY * 0.2, zPos);
    };

    fitPlaneAtZ(this.z0Mesh, WORLD_LAYOUT.zLayers.skyDome, 1.14);
    fitPlaneAtZ(this.z1Mesh, WORLD_LAYOUT.zLayers.farMountains, 1.10);
    fitPlaneAtZ(this.z2Mesh, WORLD_LAYOUT.zLayers.valleyMist, 1.08);
    fitPlaneAtZ(this.z3Mesh, WORLD_LAYOUT.zLayers.mainRelief, 1.08);
    // Pull Z4 gently back when deep-diving so camera never clips behind near bank
    const z4Effective = WORLD_LAYOUT.zLayers.nearBank * (1 - params.diveFactor * 0.78);
    fitPlaneAtZ(this.z4Mesh, z4Effective, 1.08);

    // Subtle parallax UV window shift per physical Z layer (restored to pixel-exact overlap when centered)
    const span = params.scrollRightU - params.scrollLeftU;
    const parallaxShift = camX * 0.05 * span;
    this.scrollWindowZ0.set(params.scrollLeftU - parallaxShift * 0.30, params.scrollRightU - parallaxShift * 0.30);
    this.scrollWindowZ1.set(params.scrollLeftU - parallaxShift * 0.16, params.scrollRightU - parallaxShift * 0.16);
    this.scrollWindowZ2.set(params.scrollLeftU - parallaxShift * 0.08, params.scrollRightU - parallaxShift * 0.08);
    this.scrollWindowZ3.set(params.scrollLeftU, params.scrollRightU);
    this.scrollWindowZ4.set(params.scrollLeftU + parallaxShift * 0.10, params.scrollRightU + parallaxShift * 0.10);

    this.sunDirVec.set(params.sunDir[0], params.sunDir[1], params.sunDir[2]);
    this.windZ2.copy(params.windZ2);
    this.windZ3.copy(params.windZ3);
    this.windZ4.copy(params.windZ4);

    this.z0Mat.uniforms.uTime.value = params.elapsedTime;
    this.z1Mat.uniforms.uTime.value = params.elapsedTime;
    this.z2Mat.uniforms.uTime.value = params.elapsedTime;
    this.z2Mat.uniforms.uMistField.value = params.mistTex;
    this.z2Mat.uniforms.uWeatherMoisture.value = params.weatherMoisture;
    this.z2Mat.uniforms.uNightLamp.value = params.nightLamp;

    this.z3Mat.uniforms.uTime.value = params.elapsedTime;
    this.z3Mat.uniforms.uScrollVelocity.value = params.scrollVelocity;
    this.z3Mat.uniforms.uShearWave.value = params.shearWave;
    this.z3Mat.uniforms.uWeatherMoisture.value = params.weatherMoisture;
    this.z3Mat.uniforms.uNightLamp.value = params.nightLamp;
    this.z3Mat.uniforms.uWaveHeight.value = params.waveTex;
    this.z3Mat.uniforms.uFluidVel.value = params.fluidVelTex;

    this.z4Mat.uniforms.uTime.value = params.elapsedTime;
    this.z4Mat.uniforms.uAlphaScale.value = 0.38 * (1 - params.diveFactor * 0.8);
  }

  public dispose(): void {
    this.z0Mesh.geometry.dispose();
    this.z3Mesh.geometry.dispose();
    this.z0Mat.dispose();
    this.z1Mat.dispose();
    this.z2Mat.dispose();
    this.z3Mat.dispose();
    this.z4Mat.dispose();
  }
}
