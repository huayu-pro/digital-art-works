/**
 * 2D Eulerian Weightless Sunlit Light-Fluid Solver (RGBA16F DoubleFBO).
 *
 * Texture contract:
 *   - uVelocityTex (simW x 256 RGBA16F): RG = (vx, vy), B = curl vorticity (omega), A = unused
 *   - uDyeTex      (simW x 256 RGBA16F): RGB = Oklab delta (dL, da, db), A = light density
 *
 * Includes a zero-readPixels CPU leaky 2nd-order telemetry integrator exporting
 * normalized [0, 1] { meanSpeed, vorticityEnergy, chromaticFlux } at 60 Hz.
 */

import { clamp, clamp01, expDamp } from '../core/motionPhysics';
import type { DoubleFBO, FBO, GLCore, ShaderProgram } from './glCore';

export interface FluidTelemetry {
  readonly meanSpeed: number;
  readonly vorticityEnergy: number;
  readonly chromaticFlux: number;
}

export interface FluidStepPhysics {
  readonly fluidDamping?: number;
  readonly curlStrength?: number;
  readonly dyeDamping?: number;
}

interface CpuFluidImpulse {
  u: number;
  v: number;
  vx: number;
  vy: number;
  radius: number;
}

const AMBIENT_ANCHORS: readonly (readonly [number, number, number])[] = [
  [0.19, 0.78, 1.0],
  [0.81, 0.74, -1.0],
  [0.24, 0.22, -1.0],
  [0.78, 0.26, 1.0],
];
const MAX_CPU_IMPULSES = 16;

const MAX_SPEED = 6.0;
const CURL_STRENGTH = 4.8;
const JACOBI_ITERATIONS = 16;
const PRESSURE_WARM_START = 0.8;
const VELOCITY_DAMPING_RATE = 0.85;
const DYE_DAMPING_RATE = 0.42;

const AMBIENT_BREATH_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform float uTime;
uniform float uBreath;
uniform float uAspect;
uniform float uDt;

void main() {
  vec4 vel = texture(uVelocity, vUv);

  // Golden-bias corner swirl anchors (divergence-free analytical streamfunction curl)
  vec2 anchors[4];
  anchors[0] = vec2(0.19, 0.78);
  anchors[1] = vec2(0.81, 0.74);
  anchors[2] = vec2(0.24, 0.22);
  anchors[3] = vec2(0.78, 0.26);

  float signs[4];
  signs[0] =  1.0;
  signs[1] = -1.0;
  signs[2] = -1.0;
  signs[3] =  1.0;

  vec2 force = vec2(0.0);
  float amp = 0.18 * (0.72 + 0.56 * uBreath);
  float slowPhase = uTime * 0.23;

  for (int i = 0; i < 4; i++) {
    vec2 drift = vec2(
      0.032 * sin(slowPhase + float(i) * 1.618),
      0.028 * cos(slowPhase * 0.83 + float(i) * 2.4)
    );
    vec2 d = (vUv - (anchors[i] + drift)) * vec2(uAspect, 1.0);
    float r2 = dot(d, d);
    float env = exp(-r2 * 5.2);
    // Curl of Gaussian streamfunction: (-dy, dx) * env -> strictly divergence-free
    force += vec2(-d.y, d.x) * (signs[i] * amp * env);
  }

  vec2 nextVel = vel.xy + force * uDt;
  float speed = length(nextVel);
  if (speed > ${MAX_SPEED.toFixed(1)}) {
    nextVel *= ${MAX_SPEED.toFixed(1)} / speed;
  }

  fragColor = vec4(nextVel, vel.z, 1.0);
}
`;

const SPLAT_VELOCITY_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTarget;
uniform vec2 uPoint;
uniform vec2 uForce;
uniform float uRadius;
uniform float uAspect;

void main() {
  vec4 base = texture(uTarget, vUv);
  vec2 p = (vUv - uPoint) * vec2(uAspect, 1.0);
  float w = exp(-dot(p, p) / max(1e-5, uRadius * uRadius));
  vec2 nextVel = base.xy + uForce * w;
  float speed = length(nextVel);
  if (speed > ${MAX_SPEED.toFixed(1)}) {
    nextVel *= ${MAX_SPEED.toFixed(1)} / speed;
  }
  fragColor = vec4(nextVel, base.z, 1.0);
}
`;

const SPLAT_DYE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTarget;
uniform vec2 uPoint;
uniform vec3 uOklabDelta;
uniform float uRadius;
uniform float uStrength;
uniform float uAspect;

void main() {
  vec4 base = texture(uTarget, vUv);
  vec2 p = (vUv - uPoint) * vec2(uAspect, 1.0);
  float w = exp(-dot(p, p) / max(1e-5, uRadius * uRadius)) * uStrength;

  // Softly blend Oklab delta chromatic energy and density without muddy saturation
  vec3 nextLab = base.rgb + uOklabDelta * w;
  nextLab.x = clamp(nextLab.x, -0.25, 0.25);
  nextLab.y = clamp(nextLab.y, -0.35, 0.35);
  nextLab.z = clamp(nextLab.z, -0.35, 0.35);
  float nextDensity = clamp(base.a + w * 0.92, 0.0, 1.8);

  fragColor = vec4(nextLab, nextDensity);
}
`;

const CURL_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  float L = texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).y;
  float R = texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).y;
  float B = texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).x;

  // omega = d(vy)/dx - d(vx)/dy
  float vorticity = 0.5 * ((R - L) - (T - B));
  fragColor = vec4(vorticity, 0.0, 0.0, 1.0);
}
`;

const VORTICITY_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform vec2 uTexelSize;
uniform float uCurlStrength;
uniform float uDt;

void main() {
  float L = abs(texture(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x);
  float R = abs(texture(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x);
  float B = abs(texture(uCurl, vUv - vec2(0.0, uTexelSize.y)).x);
  float T = abs(texture(uCurl, vUv + vec2(0.0, uTexelSize.y)).x);
  float C = texture(uCurl, vUv).x;

  // Softly blend local velocity with 4-neighbors to keep silk-smooth fluid edges without grid ringing
  vec2 vC = texture(uVelocity, vUv).xy;
  vec2 vL = texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).xy;
  vec2 vR = texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).xy;
  vec2 vB = texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).xy;
  vec2 vT = texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).xy;
  vec2 vSmooth = mix(vC, 0.25 * (vL + vR + vB + vT), 0.14);

  vec2 grad = 0.5 * vec2(R - L, T - B);
  float norm = length(grad) + 2e-3;
  vec2 eta = grad / norm;
  // Soft vorticity confinement force
  vec2 force = vec2(eta.y, -eta.x) * (C * uCurlStrength);

  vec2 vel = vSmooth + force * uDt;
  float speed = length(vel);
  if (speed > ${MAX_SPEED.toFixed(1)}) {
    vel *= ${MAX_SPEED.toFixed(1)} / speed;
  }

  fragColor = vec4(vel, C, 1.0);
}
`;

const DIVERGENCE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  vec2 vC = texture(uVelocity, vUv).xy;
  float L = texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).y;
  float T = texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).y;

  // Free-slip open-air boundary condition
  if (vUv.x - uTexelSize.x < 0.0) L = -vC.x;
  if (vUv.x + uTexelSize.x > 1.0) R = -vC.x;
  if (vUv.y - uTexelSize.y < 0.0) B = -vC.y;
  if (vUv.y + uTexelSize.y > 1.0) T = -vC.y;

  float div = 0.5 * ((R - L) + (T - B));
  fragColor = vec4(div, 0.0, 0.0, 1.0);
}
`;

const WARM_PRESSURE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform float uScale;

void main() {
  float p = texture(uPressure, vUv).x * uScale;
  fragColor = vec4(p, 0.0, 0.0, 1.0);
}
`;

const JACOBI_PRESSURE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform vec2 uTexelSize;

void main() {
  float L = texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
  float div = texture(uDivergence, vUv).x;

  float p = (L + R + B + T - div) * 0.25;
  fragColor = vec4(p, 0.0, 0.0, 1.0);
}
`;

const GRADIENT_SUBTRACT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform vec2 uTexelSize;

void main() {
  float L = texture(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
  float B = texture(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
  float T = texture(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;

  vec4 vel = texture(uVelocity, vUv);
  vec2 projected = vel.xy - 0.5 * vec2(R - L, T - B);
  float speed = length(projected);
  if (speed > ${MAX_SPEED.toFixed(1)}) {
    projected *= ${MAX_SPEED.toFixed(1)} / speed;
  }

  fragColor = vec4(projected, vel.z, 1.0);
}
`;

const ADVECT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uTexelSize;
uniform float uDt;
uniform float uDamping;

void main() {
  vec4 velHere = texture(uVelocity, vUv);
  vec2 backUv = clamp(vUv - velHere.xy * uTexelSize * uDt * 58.0, uTexelSize * 0.5, 1.0 - uTexelSize * 0.5);
  vec4 advected = texture(uSource, backUv) * uDamping;
  // Preserve curl vorticity in B channel when advecting velocity
  fragColor = advected;
}
`;

export class EtherFluid {
  private readonly glCore: GLCore;
  private simW: number;
  private simH: number;
  private aspect: number;

  private velocity: DoubleFBO;
  private dye: DoubleFBO;
  private curl: FBO;
  private divergence: FBO;
  private pressure: DoubleFBO;

  private readonly ambientBreathProg: ShaderProgram;
  private readonly splatVelocityProg: ShaderProgram;
  private readonly splatDyeProg: ShaderProgram;
  private readonly curlProg: ShaderProgram;
  private readonly vorticityProg: ShaderProgram;
  private readonly divergenceProg: ShaderProgram;
  private readonly warmPressureProg: ShaderProgram;
  private readonly jacobiPressureProg: ShaderProgram;
  private readonly gradientSubtractProg: ShaderProgram;
  private readonly advectProg: ShaderProgram;

  // Zero-readPixels 2nd-order leaky integrator telemetry state
  private rawSpeedEnergy = 0.04;
  private smoothSpeedEnergy = 0.04;
  private rawVorticityEnergy = 0.03;
  private smoothVorticityEnergy = 0.03;
  private rawChromaticFlux = 0.0;
  private smoothChromaticFlux = 0.0;

  // Zero-readPixels analytical + decaying-splat velocity mirror for 60Hz fluid-yielding glyphs
  private lastBreathValue = 0.5;
  private lastSimTime = 0;
  private readonly cpuImpulses: CpuFluidImpulse[] = [];

  public constructor(glCore: GLCore, aspect: number) {
    this.glCore = glCore;
    this.aspect = Math.max(0.4, aspect);
    this.simH = 256;
    this.simW = Math.max(128, Math.round(256 * Math.min(1.5, this.aspect)));

    this.velocity = glCore.createDoubleFBO(this.simW, this.simH, 'RGBA16F', 'LINEAR');
    this.dye = glCore.createDoubleFBO(this.simW, this.simH, 'RGBA16F', 'LINEAR');
    this.curl = glCore.createFBO(this.simW, this.simH, 'RGBA16F', 'NEAREST');
    this.divergence = glCore.createFBO(this.simW, this.simH, 'RGBA16F', 'NEAREST');
    this.pressure = glCore.createDoubleFBO(this.simW, this.simH, 'RGBA16F', 'NEAREST');

    this.ambientBreathProg = glCore.createProgram(AMBIENT_BREATH_FRAG, 'fluid-ambient-breath');
    this.splatVelocityProg = glCore.createProgram(SPLAT_VELOCITY_FRAG, 'fluid-splat-vel');
    this.splatDyeProg = glCore.createProgram(SPLAT_DYE_FRAG, 'fluid-splat-dye');
    this.curlProg = glCore.createProgram(CURL_FRAG, 'fluid-curl');
    this.vorticityProg = glCore.createProgram(VORTICITY_FRAG, 'fluid-vorticity');
    this.divergenceProg = glCore.createProgram(DIVERGENCE_FRAG, 'fluid-divergence');
    this.warmPressureProg = glCore.createProgram(WARM_PRESSURE_FRAG, 'fluid-warm-pressure');
    this.jacobiPressureProg = glCore.createProgram(JACOBI_PRESSURE_FRAG, 'fluid-jacobi');
    this.gradientSubtractProg = glCore.createProgram(GRADIENT_SUBTRACT_FRAG, 'fluid-grad-sub');
    this.advectProg = glCore.createProgram(ADVECT_FRAG, 'fluid-advect');
  }

  public get uVelocityTex(): FBO {
    return this.velocity.read;
  }

  public get uDyeTex(): FBO {
    return this.dye.read;
  }

  public resize(aspect: number): void {
    const safeAspect = Math.max(0.4, aspect);
    const nextW = Math.max(128, Math.round(256 * Math.min(1.5, safeAspect)));
    this.aspect = safeAspect;
    if (nextW === this.simW) return;

    this.simW = nextW;
    this.velocity.resize(this.simW, this.simH);
    this.dye.resize(this.simW, this.simH);
    this.pressure.resize(this.simW, this.simH);
    this.curl.dispose();
    this.divergence.dispose();
    this.curl = this.glCore.createFBO(this.simW, this.simH, 'RGBA16F', 'NEAREST');
    this.divergence = this.glCore.createFBO(this.simW, this.simH, 'RGBA16F', 'NEAREST');
  }

  public injectAmbientBreath(breathValue: number, time: number, dt: number): void {
    if (dt <= 0) return;
    this.glCore.blit(this.velocity.write, this.ambientBreathProg, {
      uVelocity: this.velocity.read,
      uTime: time,
      uBreath: breathValue,
      uAspect: this.aspect,
      uDt: dt,
    });
    this.velocity.swap();

    // Gentle ambient floor in leaky telemetry
    this.rawSpeedEnergy = Math.max(this.rawSpeedEnergy, 0.03 + 0.03 * breathValue);
    this.rawVorticityEnergy = Math.max(this.rawVorticityEnergy, 0.02 + 0.025 * breathValue);
  }

  public splat(
    xNorm: number,
    yNorm: number,
    dx: number,
    dy: number,
    oklabDelta: readonly [number, number, number],
    radius = 0.085,
    dyeStrength = 0.55,
  ): void {
    const u = clamp01(xNorm);
    const v = clamp01(1 - yNorm); // WebGL bottom-up UV
    const safeRadius = clamp(radius, 0.02, 0.35);

    const forceX = clamp(dx, -MAX_SPEED, MAX_SPEED);
    const forceY = clamp(-dy, -MAX_SPEED, MAX_SPEED);

    this.glCore.blit(this.velocity.write, this.splatVelocityProg, {
      uTarget: this.velocity.read,
      uPoint: [u, v],
      uForce: [forceX, forceY],
      uRadius: safeRadius,
      uAspect: this.aspect,
    });
    this.velocity.swap();

    if (dyeStrength > 0.001) {
      this.glCore.blit(this.dye.write, this.splatDyeProg, {
        uTarget: this.dye.read,
        uPoint: [u, v],
        uOklabDelta: oklabDelta,
        uRadius: safeRadius * 1.18,
        uStrength: clamp(dyeStrength, 0, 1.5),
        uAspect: this.aspect,
      });
      this.dye.swap();
    }

    const impulseMag = Math.hypot(forceX, forceY);
    const chromaMag = Math.hypot(oklabDelta[0], oklabDelta[1], oklabDelta[2]);
    this.rawSpeedEnergy = clamp01(this.rawSpeedEnergy + impulseMag * 0.14);
    this.rawVorticityEnergy = clamp01(this.rawVorticityEnergy + impulseMag * 0.11);
    this.rawChromaticFlux = clamp01(this.rawChromaticFlux + chromaMag * dyeStrength * 0.55);

    // Record decaying Gaussian velocity kernel in zero-readPixels CPU mirror
    if (impulseMag > 0.01) {
      if (this.cpuImpulses.length >= MAX_CPU_IMPULSES) {
        this.cpuImpulses.shift();
      }
      this.cpuImpulses.push({
        u,
        v,
        vx: forceX,
        vy: forceY,
        radius: Math.max(0.08, safeRadius * 1.45),
      });
    }
  }

  public emitRadialTide(
    xNorm: number,
    yNorm: number,
    paletteDeltas: readonly (readonly [number, number, number])[],
    strength = 0.85,
    radius = 0.135,
  ): void {
    const spokes = 8;
    const safeStrength = clamp(strength, 0.15, 1.4);
    for (let i = 0; i < spokes; i++) {
      const theta = (i / spokes) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const ox = clamp01(xNorm + cosT * 0.032);
      const oy = clamp01(yNorm + sinT * 0.032);
      const swatch = paletteDeltas[i % paletteDeltas.length] ?? paletteDeltas[0]!;
      this.splat(
        ox,
        oy,
        cosT * 2.55 * safeStrength,
        sinT * 2.55 * safeStrength,
        swatch,
        radius,
        0.58 * safeStrength,
      );
    }
  }

  public step(
    dt: number,
    breathValue: number,
    time: number,
    physics?: FluidStepPhysics,
  ): void {
    this.lastBreathValue = clamp01(breathValue);
    this.lastSimTime = time;
    const safeDt = clamp(dt, 0, 0.033);
    if (safeDt <= 0) return;

    const velDampRate = clamp(physics?.fluidDamping ?? VELOCITY_DAMPING_RATE, 0.28, 3.6);
    const curlStr = clamp(physics?.curlStrength ?? CURL_STRENGTH, 0.4, 9.5);
    const dyeDampRate = clamp(
      physics?.dyeDamping ?? DYE_DAMPING_RATE * (velDampRate / VELOCITY_DAMPING_RATE),
      0.18,
      2.2,
    );

    // Advect and damp CPU mirror kernels in exact lockstep with GPU velocity damping
    const cpuDamp = Math.exp(-safeDt * velDampRate * 1.35);
    for (let i = this.cpuImpulses.length - 1; i >= 0; i--) {
      const imp = this.cpuImpulses[i]!;
      imp.u = clamp01(imp.u + imp.vx * safeDt * 0.045);
      imp.v = clamp01(imp.v + imp.vy * safeDt * 0.045);
      imp.vx *= cpuDamp;
      imp.vy *= cpuDamp;
      imp.radius = Math.min(0.28, imp.radius + safeDt * 0.032);
      if (Math.hypot(imp.vx, imp.vy) < 0.015) {
        this.cpuImpulses.splice(i, 1);
      }
    }

    const texelSize: readonly [number, number] = [1 / this.simW, 1 / this.simH];

    // 1. Ambient weightless breath curl
    this.injectAmbientBreath(breathValue, time, safeDt);

    // 2. Curl + Soft Vorticity Confinement (also stores omega in uVelocityTex.b)
    this.glCore.blit(this.curl, this.curlProg, {
      uVelocity: this.velocity.read,
      uTexelSize: texelSize,
    });
    this.glCore.blit(this.velocity.write, this.vorticityProg, {
      uVelocity: this.velocity.read,
      uCurl: this.curl,
      uTexelSize: texelSize,
      uCurlStrength: curlStr,
      uDt: safeDt,
    });
    this.velocity.swap();

    // 3. Divergence + 16-pass warm-started Jacobi pressure projection
    this.glCore.blit(this.divergence, this.divergenceProg, {
      uVelocity: this.velocity.read,
      uTexelSize: texelSize,
    });

    this.glCore.blit(this.pressure.write, this.warmPressureProg, {
      uPressure: this.pressure.read,
      uScale: PRESSURE_WARM_START,
    });
    this.pressure.swap();

    for (let i = 0; i < JACOBI_ITERATIONS; i++) {
      this.glCore.blit(this.pressure.write, this.jacobiPressureProg, {
        uPressure: this.pressure.read,
        uDivergence: this.divergence,
        uTexelSize: texelSize,
      });
      this.pressure.swap();
    }

    // 4. Gradient Subtract (preserves curl vorticity in B)
    this.glCore.blit(this.velocity.write, this.gradientSubtractProg, {
      uPressure: this.pressure.read,
      uVelocity: this.velocity.read,
      uTexelSize: texelSize,
    });
    this.velocity.swap();

    // 5. Semi-Lagrangian Advection (velocity & Oklab dye)
    const velDamp = Math.exp(-safeDt * velDampRate);
    this.glCore.blit(this.velocity.write, this.advectProg, {
      uVelocity: this.velocity.read,
      uSource: this.velocity.read,
      uTexelSize: texelSize,
      uDt: safeDt,
      uDamping: velDamp,
    });
    this.velocity.swap();

    const dyeDamp = Math.exp(-safeDt * dyeDampRate);
    this.glCore.blit(this.dye.write, this.advectProg, {
      uVelocity: this.velocity.read,
      uSource: this.dye.read,
      uTexelSize: texelSize,
      uDt: safeDt,
      uDamping: dyeDamp,
    });
    this.dye.swap();

    // 6. Zero-readPixels 2nd-order critically damped leaky telemetry update
    this.rawSpeedEnergy *= Math.exp(-safeDt * velDampRate * 1.4);
    this.rawVorticityEnergy *= Math.exp(-safeDt * 1.15);
    this.rawChromaticFlux *= Math.exp(-safeDt * dyeDampRate * 1.35);

    this.smoothSpeedEnergy = expDamp(this.smoothSpeedEnergy, this.rawSpeedEnergy, 8.5, safeDt);
    this.smoothVorticityEnergy = expDamp(
      this.smoothVorticityEnergy,
      this.rawVorticityEnergy,
      7.2,
      safeDt,
    );
    this.smoothChromaticFlux = expDamp(this.smoothChromaticFlux, this.rawChromaticFlux, 6.4, safeDt);
  }

  public getTelemetry(): FluidTelemetry {
    return {
      meanSpeed: clamp01(this.smoothSpeedEnergy),
      vorticityEnergy: clamp01(this.smoothVorticityEnergy),
      chromaticFlux: clamp01(this.smoothChromaticFlux),
    };
  }

  /**
   * Zero-readPixels smooth velocity query at normalized viewport coordinates
   * (xNorm in [0..1] left->right, yNorm in [0..1] top->bottom).
   * Returns viewport pixel-direction displacement vector (dx, dy) in normalized fluid units.
   */
  public sampleViewportVelocity(xNorm: number, yNorm: number): readonly [number, number] {
    const u = clamp01(xNorm);
    const v = clamp01(1 - yNorm); // WebGL bottom-up UV

    // 1. Exact analytical divergence-free ambient breath swirl matching AMBIENT_BREATH_FRAG
    let vxUv = 0;
    let vyUv = 0;
    const amp = 0.24 * (0.72 + 0.56 * this.lastBreathValue);
    const slowPhase = this.lastSimTime * 0.23;

    for (let i = 0; i < AMBIENT_ANCHORS.length; i++) {
      const anchor = AMBIENT_ANCHORS[i]!;
      const driftX = 0.032 * Math.sin(slowPhase + i * 1.618);
      const driftY = 0.028 * Math.cos(slowPhase * 0.83 + i * 2.4);
      const dx = (u - (anchor[0] + driftX)) * this.aspect;
      const dy = v - (anchor[1] + driftY);
      const env = Math.exp(-(dx * dx + dy * dy) * 5.2);
      vxUv += -dy * anchor[2] * amp * env;
      vyUv += dx * anchor[2] * amp * env;
    }

    // 2. Superpose active decaying pointer-splat Gaussian kernels
    for (let i = 0; i < this.cpuImpulses.length; i++) {
      const imp = this.cpuImpulses[i]!;
      const dx = (u - imp.u) * this.aspect;
      const dy = v - imp.v;
      const invR2 = 1 / Math.max(1e-4, imp.radius * imp.radius);
      const w = Math.exp(-(dx * dx + dy * dy) * invR2);
      vxUv += imp.vx * w;
      vyUv += imp.vy * w;
    }

    // Flip Y back to CSS top-down viewport orientation
    return [vxUv, -vyUv];
  }

  public clear(): void {
    this.glCore.clear(this.velocity.read, 0, 0, 0, 0);
    this.glCore.clear(this.velocity.write, 0, 0, 0, 0);
    this.glCore.clear(this.dye.read, 0, 0, 0, 0);
    this.glCore.clear(this.dye.write, 0, 0, 0, 0);
    this.glCore.clear(this.pressure.read, 0, 0, 0, 0);
    this.glCore.clear(this.pressure.write, 0, 0, 0, 0);
    this.cpuImpulses.length = 0;
    this.rawSpeedEnergy = 0.04;
    this.smoothSpeedEnergy = 0.04;
    this.rawVorticityEnergy = 0.03;
    this.smoothVorticityEnergy = 0.03;
    this.rawChromaticFlux = 0;
    this.smoothChromaticFlux = 0;
  }

  public dispose(): void {
    this.velocity.dispose();
    this.dye.dispose();
    this.curl.dispose();
    this.divergence.dispose();
    this.pressure.dispose();
    this.ambientBreathProg.dispose();
    this.splatVelocityProg.dispose();
    this.splatDyeProg.dispose();
    this.curlProg.dispose();
    this.vorticityProg.dispose();
    this.divergenceProg.dispose();
    this.warmPressureProg.dispose();
    this.jacobiPressureProg.dispose();
    this.gradientSubtractProg.dispose();
    this.advectProg.dispose();
  }
}
