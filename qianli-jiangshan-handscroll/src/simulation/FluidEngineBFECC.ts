import * as THREE from 'three';
import type { RenderGraph } from '../core/RenderGraph';
import type { QualityProfile } from '../core/PerformanceGovernor';
import splatFrag from '../shaders/fluid/splat.frag.glsl';
import advectBfeccFrag from '../shaders/fluid/advectBFECC.frag.glsl';
import curlFrag from '../shaders/fluid/curl.frag.glsl';
import vorticityFrag from '../shaders/fluid/vorticity.frag.glsl';
import divergenceFrag from '../shaders/fluid/divergence.frag.glsl';
import jacobiFrag from '../shaders/fluid/jacobi.frag.glsl';
import gradSubtractFrag from '../shaders/fluid/gradSubtract.frag.glsl';

interface CapsuleSplatCmd {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  vx: number;
  vy: number;
  mist: number;
  ink: number;
  radius: number;
}

/**
 * 第四轮：全站统一 GPU BFECC 二阶流体母引擎 + 240Hz 胶囊注力 + 跨 Z 轴四级延迟风浪传导环
 */
export class FluidEngineBFECC {
  private readonly graph: RenderGraph;
  private velRead: THREE.WebGLRenderTarget;
  private velWrite: THREE.WebGLRenderTarget;
  private velTemp: THREE.WebGLRenderTarget;
  private curlFBO: THREE.WebGLRenderTarget;
  private divFBO: THREE.WebGLRenderTarget;
  private pressRead: THREE.WebGLRenderTarget;
  private pressWrite: THREE.WebGLRenderTarget;
  private mistRead: THREE.WebGLRenderTarget;
  private mistWrite: THREE.WebGLRenderTarget;
  private mistTemp: THREE.WebGLRenderTarget;
  private inkRead: THREE.WebGLRenderTarget;
  private inkWrite: THREE.WebGLRenderTarget;
  private inkTemp: THREE.WebGLRenderTarget;

  private readonly splatMat: THREE.RawShaderMaterial;
  private readonly curlMat: THREE.RawShaderMaterial;
  private readonly vorticityMat: THREE.RawShaderMaterial;
  private readonly divergenceMat: THREE.RawShaderMaterial;
  private readonly jacobiMat: THREE.RawShaderMaterial;
  private readonly gradSubMat: THREE.RawShaderMaterial;
  private readonly advectMat: THREE.RawShaderMaterial;

  private readonly velTexelSize = new THREE.Vector2();
  private readonly dyeTexelSize = new THREE.Vector2();
  private readonly scrollWindow = new THREE.Vector2(0.84, 1.0);
  private readonly splatPointA = new THREE.Vector2();
  private readonly splatPointB = new THREE.Vector2();
  private readonly splatValue = new THREE.Vector3();

  // Zero-GC pre-allocated capsule splat ring queue (handles 240Hz getCoalescedEvents)
  private readonly splatPool: CapsuleSplatCmd[] = [];
  private splatCount = 0;

  // Multi-Depth Wind Delay Queue (800ms ring buffer for Z4=0ms, Z3=220ms, Z2=450ms, Z1=700ms)
  private readonly windRingLen = 64;
  private readonly windRingX = new Float32Array(64);
  private readonly windRingY = new Float32Array(64);
  private readonly windRingT = new Float64Array(64);
  private windRingCursor = 0;
  public readonly windZ4 = new THREE.Vector2();
  public readonly windZ3 = new THREE.Vector2();
  public readonly windZ2 = new THREE.Vector2();
  public readonly windZ1 = new THREE.Vector2();

  // Zero-readPixels CPU kinetic energy integrator
  private kineticEnergy = 0.08;
  private jacobiSteps: number;

  constructor(graph: RenderGraph, profile: QualityProfile, depthTex: THREE.Texture) {
    this.graph = graph;
    this.jacobiSteps = profile.jacobiIterations;

    const [vw, vh] = profile.fluidSize;
    const dw = Math.min(512, Math.floor(vw * 1.25));
    const dh = Math.min(256, Math.floor(vh * 1.25));
    this.velTexelSize.set(1 / vw, 1 / vh);
    this.dyeTexelSize.set(1 / dw, 1 / dh);

    const makeRT = (w: number, h: number) =>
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

    this.velRead = makeRT(vw, vh);
    this.velWrite = makeRT(vw, vh);
    this.velTemp = makeRT(vw, vh);
    this.curlFBO = makeRT(vw, vh);
    this.divFBO = makeRT(vw, vh);
    this.pressRead = makeRT(vw, vh);
    this.pressWrite = makeRT(vw, vh);
    this.mistRead = makeRT(dw, dh);
    this.mistWrite = makeRT(dw, dh);
    this.mistTemp = makeRT(dw, dh);
    this.inkRead = makeRT(dw, dh);
    this.inkWrite = makeRT(dw, dh);
    this.inkTemp = makeRT(dw, dh);

    for (let i = 0; i < 32; i++) {
      this.splatPool.push({ ax: 0, ay: 0, bx: 0, by: 0, vx: 0, vy: 0, mist: 0, ink: 0, radius: 0.03 });
    }

    this.splatMat = graph.createFullscreenMaterial(splatFrag, {
      uTargetTex: { value: this.velRead.texture },
      uPointA: { value: this.splatPointA },
      uPointB: { value: this.splatPointB },
      uSplatValue: { value: this.splatValue },
      uRadius: { value: 0.03 },
      uAspect: { value: 1.77 },
      uMode: { value: 0 },
    });

    this.curlMat = graph.createFullscreenMaterial(curlFrag, {
      uVelocityTex: { value: this.velRead.texture },
      uTexelSize: { value: this.velTexelSize },
    });

    this.vorticityMat = graph.createFullscreenMaterial(vorticityFrag, {
      uVelocityTex: { value: this.velRead.texture },
      uCurlTex: { value: this.curlFBO.texture },
      uDepthTex: { value: depthTex },
      uTexelSize: { value: this.velTexelSize },
      uScrollWindow: { value: this.scrollWindow },
      uTime: { value: 0 },
      uDt: { value: 0.016 },
      uCurlStrength: { value: 8.5 },
    });

    this.divergenceMat = graph.createFullscreenMaterial(divergenceFrag, {
      uVelocityTex: { value: this.velRead.texture },
      uDepthTex: { value: depthTex },
      uTexelSize: { value: this.velTexelSize },
      uScrollWindow: { value: this.scrollWindow },
    });

    this.jacobiMat = graph.createFullscreenMaterial(jacobiFrag, {
      uPressureTex: { value: this.pressRead.texture },
      uDivergenceTex: { value: this.divFBO.texture },
      uTexelSize: { value: this.velTexelSize },
    });

    this.gradSubMat = graph.createFullscreenMaterial(gradSubtractFrag, {
      uPressureTex: { value: this.pressRead.texture },
      uVelocityTex: { value: this.velRead.texture },
      uTexelSize: { value: this.velTexelSize },
    });

    this.advectMat = graph.createFullscreenMaterial(advectBfeccFrag, {
      uVelocityTex: { value: this.velRead.texture },
      uSourceTex: { value: this.velRead.texture },
      uForwardTex: { value: this.velRead.texture },
      uTexelSize: { value: this.velTexelSize },
      uDt: { value: 0.016 },
      uDissipation: { value: 0.99 },
      uStage: { value: 0 },
    });
  }

  public get velocityTexture(): THREE.Texture {
    return this.velRead.texture;
  }

  public get mistTexture(): THREE.Texture {
    return this.mistRead.texture;
  }

  public get inkTexture(): THREE.Texture {
    return this.inkRead.texture;
  }

  public getKineticEnergy(): number {
    return this.kineticEnergy;
  }

  public setDepthTexture(depthTex: THREE.Texture): void {
    this.vorticityMat.uniforms.uDepthTex.value = depthTex;
    this.divergenceMat.uniforms.uDepthTex.value = depthTex;
  }

  public setJacobiSteps(steps: number): void {
    this.jacobiSteps = Math.max(4, Math.min(24, steps));
  }

  /** 将高频指针轨迹封装为无断层胶囊注力指令入队（零堆分配） */
  public enqueueCapsule(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    vx: number,
    vy: number,
    mist: number,
    ink: number,
    radius = 0.036
  ): void {
    if (this.splatCount >= this.splatPool.length) return;
    const cmd = this.splatPool[this.splatCount++];
    cmd.ax = ax;
    cmd.ay = ay;
    cmd.bx = bx;
    cmd.by = by;
    cmd.vx = vx;
    cmd.vy = vy;
    cmd.mist = mist;
    cmd.ink = ink;
    cmd.radius = radius;

    const impulseMag = Math.hypot(vx, vy) * 0.008;
    this.kineticEnergy = Math.min(1.0, this.kineticEnergy + impulseMag);
  }

  /** 执行完整 7-Pass BFECC 流体闭环与四级纵深风浪延迟分发 */
  public step(
    dtSec: number,
    elapsedTime: number,
    aspect: number,
    scrollLeftU: number,
    scrollRightU: number,
    scrollVelocity: number
  ): void {
    const dt = Math.max(0.004, Math.min(0.024, dtSec));
    this.scrollWindow.set(scrollLeftU, scrollRightU);

    // Accumulate net instantaneous wind for the 4-tier Multi-Depth Delay Queue
    let netWindX = -scrollVelocity * 1.8;
    let netWindY = 0;

    // 1. Splat Pass (velocity, mist, ink)
    this.splatMat.uniforms.uAspect.value = aspect;
    for (let i = 0; i < this.splatCount; i++) {
      const cmd = this.splatPool[i];
      this.splatPointA.set(cmd.ax, cmd.ay);
      this.splatPointB.set(cmd.bx, cmd.by);
      this.splatMat.uniforms.uRadius.value = cmd.radius;
      netWindX += cmd.vx * 0.008;
      netWindY += cmd.vy * 0.008;

      if (Math.abs(cmd.vx) > 0.001 || Math.abs(cmd.vy) > 0.001) {
        this.splatMat.uniforms.uTargetTex.value = this.velRead.texture;
        this.splatMat.uniforms.uMode.value = 0;
        this.splatValue.set(cmd.vx, cmd.vy, 0);
        this.graph.runFullscreenPass(this.splatMat, this.velWrite);
        this.swapVel();
      }
      if (cmd.mist > 0.001) {
        this.splatMat.uniforms.uTargetTex.value = this.mistRead.texture;
        this.splatMat.uniforms.uMode.value = 1;
        this.splatValue.set(cmd.mist, 0, 0);
        this.graph.runFullscreenPass(this.splatMat, this.mistWrite);
        this.swapMist();
      }
      if (cmd.ink > 0.001) {
        this.splatMat.uniforms.uTargetTex.value = this.inkRead.texture;
        this.splatMat.uniforms.uMode.value = 1;
        this.splatValue.set(cmd.ink, 0, 0);
        this.graph.runFullscreenPass(this.splatMat, this.inkWrite);
        this.swapInk();
      }
    }
    this.splatCount = 0;

    // Record into Multi-Depth Wind Delay Queue and sample 0ms / 220ms / 450ms / 700ms delays
    this.windRingX[this.windRingCursor] = Math.max(-1.5, Math.min(1.5, netWindX));
    this.windRingY[this.windRingCursor] = Math.max(-1.5, Math.min(1.5, netWindY));
    this.windRingT[this.windRingCursor] = elapsedTime;
    this.windRingCursor = (this.windRingCursor + 1) % this.windRingLen;

    this.sampleWindDelay(elapsedTime, 0.0, this.windZ4);
    this.sampleWindDelay(elapsedTime, 0.22, this.windZ3);
    this.sampleWindDelay(elapsedTime, 0.45, this.windZ2);
    this.sampleWindDelay(elapsedTime, 0.70, this.windZ1);

    // Decay kinetic energy smoothly with scroll velocity floor
    const scrollEnergy = Math.min(0.85, Math.abs(scrollVelocity) * 4.5);
    this.kineticEnergy += (Math.max(0.06, scrollEnergy) - this.kineticEnergy) * (1 - Math.exp(-dt * 2.2));

    // 2. Curl Pass
    this.curlMat.uniforms.uVelocityTex.value = this.velRead.texture;
    this.graph.runFullscreenPass(this.curlMat, this.curlFBO);

    // 3. Vorticity Confinement + 14s Eastern Monsoon + Mountain Peak Deflection
    this.vorticityMat.uniforms.uVelocityTex.value = this.velRead.texture;
    this.vorticityMat.uniforms.uCurlTex.value = this.curlFBO.texture;
    this.vorticityMat.uniforms.uTime.value = elapsedTime;
    this.vorticityMat.uniforms.uDt.value = dt;
    this.graph.runFullscreenPass(this.vorticityMat, this.velWrite);
    this.swapVel();

    // 4. Divergence Pass
    this.divergenceMat.uniforms.uVelocityTex.value = this.velRead.texture;
    this.graph.runFullscreenPass(this.divergenceMat, this.divFBO);

    // 5. Jacobi Pressure Poisson Iterations
    this.jacobiMat.uniforms.uDivergenceTex.value = this.divFBO.texture;
    for (let j = 0; j < this.jacobiSteps; j++) {
      this.jacobiMat.uniforms.uPressureTex.value = this.pressRead.texture;
      this.graph.runFullscreenPass(this.jacobiMat, this.pressWrite);
      const tmp = this.pressRead;
      this.pressRead = this.pressWrite;
      this.pressWrite = tmp;
    }

    // 6. Pressure Gradient Subtraction (strictly incompressible velocity)
    this.gradSubMat.uniforms.uPressureTex.value = this.pressRead.texture;
    this.gradSubMat.uniforms.uVelocityTex.value = this.velRead.texture;
    this.graph.runFullscreenPass(this.gradSubMat, this.velWrite);
    this.swapVel();

    // 7. BFECC 2nd-Order Advection (Velocity, Mist ~11s retention, Ink ~6.5s retention)
    this.runBfeccAdvect(this.velRead, this.velTemp, this.velWrite, this.velTexelSize, dt, 0.986);
    this.swapVel();

    this.runBfeccAdvect(this.mistRead, this.mistTemp, this.mistWrite, this.dyeTexelSize, dt, 0.9965);
    this.swapMist();

    this.runBfeccAdvect(this.inkRead, this.inkTemp, this.inkWrite, this.dyeTexelSize, dt, 0.992);
    this.swapInk();
  }

  private runBfeccAdvect(
    source: THREE.WebGLRenderTarget,
    temp: THREE.WebGLRenderTarget,
    dest: THREE.WebGLRenderTarget,
    texelSize: THREE.Vector2,
    dt: number,
    dissipation: number
  ): void {
    this.advectMat.uniforms.uVelocityTex.value = this.velRead.texture;
    this.advectMat.uniforms.uSourceTex.value = source.texture;
    this.advectMat.uniforms.uForwardTex.value = source.texture;
    this.advectMat.uniforms.uTexelSize.value = texelSize;
    this.advectMat.uniforms.uDt.value = dt;
    this.advectMat.uniforms.uDissipation.value = 1.0;
    this.advectMat.uniforms.uStage.value = 0;
    this.graph.runFullscreenPass(this.advectMat, temp);

    this.advectMat.uniforms.uForwardTex.value = temp.texture;
    this.advectMat.uniforms.uDissipation.value = dissipation;
    this.advectMat.uniforms.uStage.value = 1;
    this.graph.runFullscreenPass(this.advectMat, dest);
  }

  private sampleWindDelay(nowSec: number, delaySec: number, out: THREE.Vector2): void {
    const targetT = nowSec - delaySec;
    let bestIdx = (this.windRingCursor - 1 + this.windRingLen) % this.windRingLen;
    let bestDiff = Infinity;
    for (let i = 0; i < this.windRingLen; i++) {
      const d = Math.abs(this.windRingT[i] - targetT);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    out.set(this.windRingX[bestIdx], this.windRingY[bestIdx]);
  }

  private swapVel(): void {
    const tmp = this.velRead;
    this.velRead = this.velWrite;
    this.velWrite = tmp;
  }

  private swapMist(): void {
    const tmp = this.mistRead;
    this.mistRead = this.mistWrite;
    this.mistWrite = tmp;
  }

  private swapInk(): void {
    const tmp = this.inkRead;
    this.inkRead = this.inkWrite;
    this.inkWrite = tmp;
  }

  public dispose(): void {
    this.velRead.dispose();
    this.velWrite.dispose();
    this.velTemp.dispose();
    this.curlFBO.dispose();
    this.divFBO.dispose();
    this.pressRead.dispose();
    this.pressWrite.dispose();
    this.mistRead.dispose();
    this.mistWrite.dispose();
    this.mistTemp.dispose();
    this.inkRead.dispose();
    this.inkWrite.dispose();
    this.inkTemp.dispose();
    this.splatMat.dispose();
    this.curlMat.dispose();
    this.vorticityMat.dispose();
    this.divergenceMat.dispose();
    this.jacobiMat.dispose();
    this.gradSubMat.dispose();
    this.advectMat.dispose();
  }
}
