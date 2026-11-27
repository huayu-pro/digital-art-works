/**
 * 2D Isotropic Optical Wave Refraction Field (RGBA16F DoubleFBO).
 *
 * Texture contract:
 *   - uWaveTex (waveW x 256 RGBA16F, square-texel aspect-matched):
 *       R = u(t)
 *       G = u(t-1)
 *       B = du/dx
 *       A = du/dy
 *
 * Uses an isotropic 9-point Laplacian stencil (-20/6, 4/6, 1/6) on square texels,
 * fixed sub-stepping with Courant number c*dt = 0.38 <= 0.42, global damping 0.986,
 * and a 12px smooth absorbing sponge boundary (PML-like) to eliminate edge reflections.
 */

import { clamp, clamp01 } from '../core/motionPhysics';
import type { DoubleFBO, FBO, GLCore, ShaderProgram } from './glCore';

const DEFAULT_WAVE_SPEED = 0.38; // c * dt <= 0.42 Courant safety ceiling
const WAVE_GAMMA = 0.986;
const FIXED_STEP_SEC = 1 / 60;
const ABSORB_MARGIN_PX = 12.0;

const WAVE_IMPULSE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWave;
uniform vec2 uPoint;
uniform float uRadius;
uniform float uAmplitude;
uniform float uAspect;

void main() {
  vec4 state = texture(uWave, vUv);
  vec2 p = (vUv - uPoint) * vec2(uAspect, 1.0);
  float r2 = dot(p, p);
  float pulse = uAmplitude * exp(-r2 / max(1e-5, uRadius * uRadius));

  // Add energy cleanly to both u(t) and u(t-1) with gentle forward bias so wave expands radially
  float nextCur = clamp(state.r + pulse, -1.6, 1.6);
  float nextPrev = clamp(state.g + pulse * 0.68, -1.6, 1.6);
  fragColor = vec4(nextCur, nextPrev, state.b, state.a);
}
`;

const WAVE_LINE_IMPULSE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWave;
uniform vec2 uSegA;
uniform vec2 uSegB;
uniform float uRadius;
uniform float uAmplitude;
uniform float uAspect;

void main() {
  vec4 state = texture(uWave, vUv);
  vec2 scale = vec2(uAspect, 1.0);
  vec2 p = vUv * scale;
  vec2 a = uSegA * scale;
  vec2 b = uSegB * scale;
  vec2 ab = b - a;
  float lenSq = max(dot(ab, ab), 1e-6);
  float t = clamp(dot(p - a, ab) / lenSq, 0.0, 1.0);
  vec2 closest = a + ab * t;
  vec2 d = p - closest;
  float r2 = dot(d, d);

  // Smooth Hanning longitudinal taper along the plucked string span -> seamless cylindrical wavefront
  float taper = sin(3.14159265 * t);
  float pulse = uAmplitude * taper * exp(-r2 / max(1e-5, uRadius * uRadius));

  float nextCur = clamp(state.r + pulse, -1.6, 1.6);
  float nextPrev = clamp(state.g + pulse * 0.64, -1.6, 1.6);
  fragColor = vec4(nextCur, nextPrev, state.b, state.a);
}
`;

const WAVE_RING_IMPULSE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWave;
uniform vec2 uCenter;
uniform float uRingRadius;
uniform float uBandWidth;
uniform float uAmplitude;
uniform float uAspect;

void main() {
  vec4 state = texture(uWave, vUv);
  vec2 p = (vUv - uCenter) * vec2(uAspect, 1.0);
  float r = length(p);
  float dr = r - uRingRadius;
  // Pure isotropic circular Gaussian ring wavefront (zero discrete-lobe rosette artifacts!)
  float pulse = uAmplitude * exp(-(dr * dr) / max(1e-5, uBandWidth * uBandWidth));

  float nextCur = clamp(state.r + pulse, -1.6, 1.6);
  float nextPrev = clamp(state.g + pulse * 0.66, -1.6, 1.6);
  fragColor = vec4(nextCur, nextPrev, state.b, state.a);
}
`;

const WAVE_STEP_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWave;
uniform vec2 uTexelSize;
uniform vec2 uGridSize;
uniform float uCourantSq;

void main() {
  vec4 center = texture(uWave, vUv);
  float uC = center.r;
  float uPrev = center.g;

  vec2 dx = vec2(uTexelSize.x, 0.0);
  vec2 dy = vec2(0.0, uTexelSize.y);

  float uL  = texture(uWave, vUv - dx).r;
  float uR  = texture(uWave, vUv + dx).r;
  float uB  = texture(uWave, vUv - dy).r;
  float uT  = texture(uWave, vUv + dy).r;

  float uLB = texture(uWave, vUv - dx - dy).r;
  float uRB = texture(uWave, vUv + dx - dy).r;
  float uLT = texture(uWave, vUv - dx + dy).r;
  float uRT = texture(uWave, vUv + dx + dy).r;

  // Isotropic 9-point Laplacian stencil (eliminates square-grid anisotropy!)
  // Weights: center = -20/6, axial = 4/6, diagonal = 1/6
  float laplacian = (
    4.0 * (uL + uR + uB + uT)
    + (uLB + uRB + uLT + uRT)
    - 20.0 * uC
  ) / 6.0;

  // 12px smooth absorbing sponge boundary (PML-like damping)
  vec2 px = vUv * uGridSize;
  float distToEdge = min(min(px.x, uGridSize.x - px.x), min(px.y, uGridSize.y - px.y));
  float pml = smoothstep(0.0, ${ABSORB_MARGIN_PX.toFixed(1)}, distToEdge);
  float damping = mix(0.84, ${WAVE_GAMMA.toFixed(4)}, pml);

  float uNext = (2.0 * uC - uPrev + uCourantSq * laplacian) * damping;
  uNext = clamp(uNext, -1.8, 1.8);

  // Compute isotropic central-difference refractive gradient in the same pass
  float gradX = 0.5 * (uR - uL);
  float gradY = 0.5 * (uT - uB);

  fragColor = vec4(uNext, uC, gradX, gradY);
}
`;

export class OpticalWaveField {
  private readonly glCore: GLCore;
  private waveW: number;
  private waveH: number;
  private aspect: number;
  private waveBuffer: DoubleFBO;
  private accumulatorSec = 0;

  private readonly impulseProg: ShaderProgram;
  private readonly lineImpulseProg: ShaderProgram;
  private readonly ringImpulseProg: ShaderProgram;
  private readonly stepProg: ShaderProgram;

  public constructor(glCore: GLCore, aspect: number) {
    this.glCore = glCore;
    this.aspect = clamp(aspect, 0.5, 1.8);
    this.waveH = 256;
    this.waveW = Math.max(128, Math.round(256 * this.aspect));

    this.waveBuffer = glCore.createDoubleFBO(this.waveW, this.waveH, 'RGBA16F', 'LINEAR');
    this.impulseProg = glCore.createProgram(WAVE_IMPULSE_FRAG, 'wave-impulse');
    this.lineImpulseProg = glCore.createProgram(WAVE_LINE_IMPULSE_FRAG, 'wave-line-impulse');
    this.ringImpulseProg = glCore.createProgram(WAVE_RING_IMPULSE_FRAG, 'wave-ring-impulse');
    this.stepProg = glCore.createProgram(WAVE_STEP_FRAG, 'wave-step');
  }

  public get uWaveTex(): FBO {
    return this.waveBuffer.read;
  }

  public resize(aspect: number): void {
    const clampedAspect = clamp(aspect, 0.5, 1.8);
    const nextW = Math.max(128, Math.round(256 * clampedAspect));
    this.aspect = clampedAspect;
    if (nextW === this.waveW) return;
    this.waveW = nextW;
    this.waveBuffer.resize(this.waveW, this.waveH);
  }

  public impulse(xNorm: number, yNorm: number, radius = 0.045, amplitude = 0.45): void {
    const u = clamp01(xNorm);
    const v = clamp01(1 - yNorm);
    this.glCore.blit(this.waveBuffer.write, this.impulseProg, {
      uWave: this.waveBuffer.read,
      uPoint: [u, v],
      uRadius: clamp(radius, 0.015, 0.25),
      uAmplitude: clamp(amplitude, -1.2, 1.2),
      uAspect: this.waveW / this.waveH,
    });
    this.waveBuffer.swap();
  }

  /** Emits a seamless continuous cylindrical wavefront along a segment (1 GPU pass, zero dot artifacts). */
  public emitLineWave(
    x0Norm: number,
    y0Norm: number,
    x1Norm: number,
    y1Norm: number,
    amplitude: number,
    radius = 0.022,
  ): void {
    this.glCore.blit(this.waveBuffer.write, this.lineImpulseProg, {
      uWave: this.waveBuffer.read,
      uSegA: [clamp01(x0Norm), clamp01(1 - y0Norm)],
      uSegB: [clamp01(x1Norm), clamp01(1 - y1Norm)],
      uRadius: clamp(radius, 0.012, 0.14),
      uAmplitude: clamp(amplitude, -1.2, 1.2),
      uAspect: this.waveW / this.waveH,
    });
    this.waveBuffer.swap();
  }

  /** Emits a mathematically smooth isotropic circular wavefront ring (used for Einstein Ring Conjunction). */
  public emitRingWave(
    xNorm: number,
    yNorm: number,
    ringRadius: number,
    amplitude: number,
    bandWidth = 0.026,
  ): void {
    this.glCore.blit(this.waveBuffer.write, this.ringImpulseProg, {
      uWave: this.waveBuffer.read,
      uCenter: [clamp01(xNorm), clamp01(1 - yNorm)],
      uRingRadius: clamp(ringRadius, 0.02, 0.45),
      uBandWidth: clamp(bandWidth, 0.012, 0.14),
      uAmplitude: clamp(amplitude, -1.2, 1.2),
      uAspect: this.waveW / this.waveH,
    });
    this.waveBuffer.swap();
  }

  public step(dt: number, waveSpeed = DEFAULT_WAVE_SPEED): void {
    if (dt <= 0) return;
    this.accumulatorSec = Math.min(this.accumulatorSec + dt, FIXED_STEP_SEC * 4);

    const safeSpeed = clamp(waveSpeed, 0.2, 0.415);
    const courantSq = safeSpeed * safeSpeed;
    const texelSize: readonly [number, number] = [1 / this.waveW, 1 / this.waveH];
    const gridSize: readonly [number, number] = [this.waveW, this.waveH];

    while (this.accumulatorSec >= FIXED_STEP_SEC) {
      this.glCore.blit(this.waveBuffer.write, this.stepProg, {
        uWave: this.waveBuffer.read,
        uTexelSize: texelSize,
        uGridSize: gridSize,
        uCourantSq: courantSq,
      });
      this.waveBuffer.swap();
      this.accumulatorSec -= FIXED_STEP_SEC;
    }
  }

  public clear(): void {
    this.glCore.clear(this.waveBuffer.read, 0, 0, 0, 0);
    this.glCore.clear(this.waveBuffer.write, 0, 0, 0, 0);
    this.accumulatorSec = 0;
  }

  public dispose(): void {
    this.waveBuffer.dispose();
    this.impulseProg.dispose();
    this.lineImpulseProg.dispose();
    this.ringImpulseProg.dispose();
    this.stepProg.dispose();
  }
}
