import * as THREE from 'three';
import { REALM_CAMERA_KEYFRAMES, WORLD_LAYOUT, type GuoXiMode } from '../config/curatorData';

export interface Camera6DOFState {
  x: number;
  y: number;
  z: number;
  pitchRad: number;
  yawRad: number;
  fovDeg: number;
  diveFactor: number;
  focusLinearDepth: number;
  mode: GuoXiMode;
  scrollWindowLeftU: number;
  scrollWindowRightU: number;
}

/** 纯数学样条评估：沿郭熙「四境」关键帧进行 Catmull-Rom 平滑插值 */
export function evaluateGuoXiSpline(progress: number): {
  zDepth: number;
  yOffset: number;
  pitchRad: number;
  fovDeg: number;
  mode: GuoXiMode;
} {
  const p = Math.max(0, Math.min(1, progress));
  const kf = REALM_CAMERA_KEYFRAMES;

  let i1 = 0;
  for (let i = 0; i < kf.length - 1; i++) {
    if (p >= kf[i].progress && p <= kf[i + 1].progress) {
      i1 = i;
      break;
    }
  }
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(kf.length - 1, i1 + 1);
  const i3 = Math.min(kf.length - 1, i1 + 2);

  const span = Math.max(1e-5, kf[i2].progress - kf[i1].progress);
  const t = Math.max(0, Math.min(1, (p - kf[i1].progress) / span));
  const t2 = t * t;
  const t3 = t2 * t;

  const catmull = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (
      2 * p1
      + (-p0 + p2) * t
      + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
      + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );

  return {
    zDepth: catmull(kf[i0].zDepth, kf[i1].zDepth, kf[i2].zDepth, kf[i3].zDepth),
    yOffset: catmull(kf[i0].yOffset, kf[i1].yOffset, kf[i2].yOffset, kf[i3].yOffset),
    pitchRad: catmull(kf[i0].pitchRad, kf[i1].pitchRad, kf[i2].pitchRad, kf[i3].pitchRad),
    fovDeg: Math.max(
      WORLD_LAYOUT.minFovDeg,
      Math.min(WORLD_LAYOUT.maxFovDeg, catmull(kf[i0].fovDeg, kf[i1].fovDeg, kf[i2].fovDeg, kf[i3].fovDeg))
    ),
    mode: t < 0.5 ? kf[i1].mode : kf[i2].mode,
  };
}

export class CameraRig6DOF {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly state: Camera6DOFState;

  private aspect = 16 / 9;
  private scrollAspect: number = WORLD_LAYOUT.scrollAspect;

  // Gaze pointer [-1..1] for +-2.5 deg parallax tilt
  private targetGazeX = 0;
  private targetGazeY = 0;
  private smoothGazeX = 0;
  private smoothGazeY = 0;

  // Free user Z-zoom offset (Shift+Wheel / pinch)
  private userZoomOffset = 0;
  private smoothZoomOffset = 0;

  // "芥子须弥" Mustard-Seed physical Z-dive
  private diving = false;
  private diveFocusNdcX = 0;
  private diveFocusNdcY = 0;
  private smoothDive = 0;
  private smoothDiveX = 0;
  private smoothDiveY = 0;

  // Opening 2.0s breath push-in transition
  private introPushFactor = 1.0;

  constructor(aspect = 16 / 9) {
    this.aspect = Math.max(0.4, aspect);
    this.camera = new THREE.PerspectiveCamera(WORLD_LAYOUT.baseFovDeg, this.aspect, 0.1, 40.0);
    this.state = {
      x: 0,
      y: 0,
      z: 3.45,
      pitchRad: 0,
      yawRad: 0,
      fovDeg: WORLD_LAYOUT.baseFovDeg,
      diveFactor: 0,
      focusLinearDepth: 0.345,
      mode: '望',
      scrollWindowLeftU: 0.84,
      scrollWindowRightU: 1.0,
    };
    this.camera.position.set(0, 0, 3.45);
  }

  public setViewportAspect(aspect: number): void {
    this.aspect = Math.max(0.4, aspect);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  public setScrollAspect(scrollAspect: number): void {
    this.scrollAspect = Math.max(2.0, scrollAspect);
  }

  public setGazeNdc(ndcX: number, ndcY: number): void {
    this.targetGazeX = Math.max(-1, Math.min(1, ndcX));
    this.targetGazeY = Math.max(-1, Math.min(1, ndcY));
  }

  public adjustFreeZoom(delta: number): void {
    this.userZoomOffset = Math.max(-1.65, Math.min(0.65, this.userZoomOffset + delta));
  }

  public startMustardDive(ndcX: number, ndcY: number): void {
    this.diving = true;
    this.diveFocusNdcX = Math.max(-0.75, Math.min(0.75, ndcX));
    this.diveFocusNdcY = Math.max(-0.55, Math.min(0.55, ndcY));
  }

  public stopMustardDive(): void {
    this.diving = false;
  }

  public isDiving(): boolean {
    return this.diving || this.smoothDive > 0.05;
  }

  public triggerOpeningBreathPush(): void {
    this.introPushFactor = 1.0;
  }

  /** 每帧零 GC 更新 6-DOF 三远摄影机并计算解析视锥防穿帮锁 */
  public update(dtSec: number, elapsedTime: number, scrollProgress: number, reducedMotion: boolean): Camera6DOFState {
    const dt = Math.max(0.001, Math.min(0.08, dtSec));
    const spline = evaluateGuoXiSpline(scrollProgress);

    // Smooth opening 2.0s breath push-in
    this.introPushFactor *= Math.exp(-dt * 1.4);

    // Smooth gaze damping (+-2.5 degrees max)
    const gazeAlpha = 1 - Math.exp(-dt * 3.8);
    this.smoothGazeX += (this.targetGazeX - this.smoothGazeX) * gazeAlpha;
    this.smoothGazeY += (this.targetGazeY - this.smoothGazeY) * gazeAlpha;

    // Smooth free zoom
    this.smoothZoomOffset += (this.userZoomOffset - this.smoothZoomOffset) * (1 - Math.exp(-dt * 5.2));

    // Smooth Mustard-Seed physical Z-dive (1.8s smooth glide in / out)
    const diveTarget = this.diving ? 1.0 : 0.0;
    const diveRate = this.diving ? 2.2 : 2.8;
    this.smoothDive += (diveTarget - this.smoothDive) * (1 - Math.exp(-dt * diveRate));
    this.smoothDiveX += ((this.diving ? this.diveFocusNdcX : 0) - this.smoothDiveX) * (1 - Math.exp(-dt * 3.4));
    this.smoothDiveY += ((this.diving ? this.diveFocusNdcY : 0) - this.smoothDiveY) * (1 - Math.exp(-dt * 3.4));

    // 7-second physiological chest breathing micro-motion (±0.007 world units)
    const breathAmp = reducedMotion ? 0 : 0.007;
    const breathY = Math.sin(elapsedTime * ((Math.PI * 2) / 7.0)) * breathAmp;
    const breathZ = Math.cos(elapsedTime * ((Math.PI * 2) / 7.0)) * breathAmp * 1.4;

    // Base Z from Guo Xi spline + free zoom + opening push + Mustard-Seed dive down to ~0.76 (approx 4.5x magnification)
    const baseZ = Math.max(1.35, Math.min(4.0, spline.zDepth + this.smoothZoomOffset + this.introPushFactor * 0.42));
    const diveTargetZ = 0.76;
    const finalZ = baseZ + (diveTargetZ - baseZ) * this.smoothDive + breathZ;

    // Analytical FOV & half visible world span at Z3 = 0
    const finalFov = spline.fovDeg - this.smoothDive * 2.5;
    const halfVisH = Math.tan((finalFov * Math.PI) / 360) * finalZ;
    const halfVisW = halfVisH * this.aspect;

    // Analytical vertical anti-clipping lock via soft tanh clamp
    const maxSafeY = Math.max(0.0, WORLD_LAYOUT.planeHeight * 0.48 - halfVisH);
    const rawY = spline.yOffset * (1 - this.smoothDive) + this.smoothDiveY * 0.58 * this.smoothDive + breathY;
    const safeY = maxSafeY > 0.005 ? Math.tanh(rawY / maxSafeY) * maxSafeY : 0;

    // Compute exact scroll UV window visible across the horizontal frustum (rightmost u=1.0 is start progress=0.0)
    const visibleUWidth = Math.min(0.95, (halfVisW * 2) / (WORLD_LAYOUT.planeHeight * this.scrollAspect));
    const halfU = visibleUWidth * 0.5;
    // Map progress 0..1 cleanly from right edge (1 - halfU) to left edge (halfU)
    const baseCenterU = (1.0 - halfU) - scrollProgress * Math.max(0.001, 1.0 - visibleUWidth);
    const diveShiftU = this.smoothDiveX * halfU * 0.55 * this.smoothDive;
    const centerU = Math.max(halfU, Math.min(1.0 - halfU, baseCenterU + diveShiftU));

    // Restrained +-2.5 degree max gaze tilt (0.0436 rad)
    const maxTiltRad = reducedMotion ? 0 : 0.0436 * (1 - this.smoothDive * 0.65);
    const yawRad = -this.smoothGazeX * maxTiltRad;
    const pitchRad = spline.pitchRad * (1 - this.smoothDive) + this.smoothGazeY * maxTiltRad * 0.68;

    // Apply transform to Three.js PerspectiveCamera
    this.camera.fov = finalFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(this.smoothGazeX * 0.08 * (1 - this.smoothDive), safeY, finalZ);
    this.camera.rotation.set(pitchRad, yawRad, 0, 'YXZ');

    this.state.x = this.camera.position.x;
    this.state.y = safeY;
    this.state.z = finalZ;
    this.state.pitchRad = pitchRad;
    this.state.yawRad = yawRad;
    this.state.fovDeg = finalFov;
    this.state.diveFactor = this.smoothDive;
    this.state.focusLinearDepth = Math.max(0.05, Math.min(0.95, finalZ / 10.0));
    this.state.mode = spline.mode;
    this.state.scrollWindowLeftU = Math.max(0, centerU - halfU);
    this.state.scrollWindowRightU = Math.min(1, centerU + halfU);

    return this.state;
  }

  /** Exposes smoothed gaze parallax, Mustard-Seed dive focus NDC, and free zoom offset for the 3D world camera */
  public getInteractionOffsets(): {
    gazeX: number;
    gazeY: number;
    diveNdcX: number;
    diveNdcY: number;
    zoomOffset: number;
  } {
    return {
      gazeX: this.smoothGazeX,
      gazeY: this.smoothGazeY,
      diveNdcX: this.smoothDiveX,
      diveNdcY: this.smoothDiveY,
      zoomOffset: this.smoothZoomOffset,
    };
  }

  /** 将屏幕归一化坐标 (0..1, 0=左/下) 反算为当前原画全局 (u, v) */
  public screenToScrollUV(screenX01: number, screenY01BottomUp: number): [number, number] {
    const u = this.state.scrollWindowLeftU
      + Math.max(0, Math.min(1, screenX01)) * (this.state.scrollWindowRightU - this.state.scrollWindowLeftU);
    const v = Math.max(0, Math.min(1, screenY01BottomUp));
    return [u, v];
  }
}
