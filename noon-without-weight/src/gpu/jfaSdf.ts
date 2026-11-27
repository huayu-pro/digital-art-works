/**
 * 9-Pass Jump Flooding Algorithm (JFA) Real-Time Euclidean SDF (512x512 RGBA16F).
 *
 * Pipeline:
 *   1. Seed Init Pass  (512x512 NEAREST): reads uSceneOpticalA; if alpha > 0.12 writes (uv.x, uv.y, alpha, 1.0), else (-1, -1, 0, 0).
 *   2. 9 JFA Jump Passes (NEAREST): steps = [256, 128, 64, 32, 16, 8, 4, 2, 1], comparing aspect-corrected Euclidean distance.
 *   3. SDF Finalize Pass (512x512 LINEAR): outputs uSdfTex (R = exactAspectCorrectedDist, G = seedUV.x, B = seedUV.y, A = seedOpacity).
 */

import type { DoubleFBO, FBO, GLCore, ShaderProgram } from './glCore';

const JFA_SIZE = 512;
const JFA_STEPS = [256, 128, 64, 32, 16, 8, 4, 2, 1] as const;

const SEED_INIT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneOpticalA;

void main() {
  float alpha = texture(uSceneOpticalA, vUv).a;
  if (alpha > 0.09) {
    fragColor = vec4(vUv.x, vUv.y, alpha, 1.0);
  } else {
    fragColor = vec4(-1.0, -1.0, 0.0, 0.0);
  }
}
`;

const JFA_JUMP_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSeedTex;
uniform vec2 uTexelSize;
uniform float uStep;
uniform float uAspect;

void main() {
  vec4 bestSeed = vec4(-1.0, -1.0, 0.0, 0.0);
  float bestDist = 1e9;
  vec2 scale = vec2(uAspect, 1.0);

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 sampleUv = vUv + vec2(float(dx), float(dy)) * uStep * uTexelSize;
      if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) {
        continue;
      }
      vec4 candidate = texture(uSeedTex, sampleUv);
      if (candidate.a > 0.5 && candidate.x >= 0.0) {
        float d = length((vUv - candidate.xy) * scale);
        if (d < bestDist) {
          bestDist = d;
          bestSeed = candidate;
        }
      }
    }
  }

  fragColor = bestSeed;
}
`;

const SDF_FINALIZE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSeedTex;
uniform float uAspect;

void main() {
  vec4 seed = texture(uSeedTex, vUv);
  if (seed.a < 0.5 || seed.x < 0.0) {
    fragColor = vec4(2.0, -1.0, -1.0, 0.0);
    return;
  }
  float exactDist = length((vUv - seed.xy) * vec2(uAspect, 1.0));
  fragColor = vec4(exactDist, seed.x, seed.y, seed.z);
}
`;

export class JfaSdf {
  private readonly glCore: GLCore;
  private readonly jfaPingPong: DoubleFBO;
  private readonly finalSdf: FBO;

  private readonly seedInitProg: ShaderProgram;
  private readonly jumpProg: ShaderProgram;
  private readonly finalizeProg: ShaderProgram;

  public constructor(glCore: GLCore) {
    this.glCore = glCore;
    // NEAREST filtering during flooding prevents bilinear interpolation from corrupting seed UVs
    this.jfaPingPong = glCore.createDoubleFBO(JFA_SIZE, JFA_SIZE, 'RGBA16F', 'NEAREST');
    // LINEAR filtering on final uSdfTex for smooth SDF sampling in Radiance Cascades & lighting
    this.finalSdf = glCore.createFBO(JFA_SIZE, JFA_SIZE, 'RGBA16F', 'LINEAR');

    this.seedInitProg = glCore.createProgram(SEED_INIT_FRAG, 'jfa-seed-init');
    this.jumpProg = glCore.createProgram(JFA_JUMP_FRAG, 'jfa-jump');
    this.finalizeProg = glCore.createProgram(SDF_FINALIZE_FRAG, 'jfa-finalize');
  }

  public get uSdfTex(): FBO {
    return this.finalSdf;
  }

  public compute(sceneOpticalA: FBO, aspect: number): void {
    const safeAspect = Math.max(0.4, aspect);
    const texelSize: readonly [number, number] = [1 / JFA_SIZE, 1 / JFA_SIZE];

    // 1. Seed Init
    this.glCore.blit(this.jfaPingPong.write, this.seedInitProg, {
      uSceneOpticalA: sceneOpticalA,
    });
    this.jfaPingPong.swap();

    // 2. 9-Pass Jump Flooding (256 -> 1)
    for (const stepSize of JFA_STEPS) {
      this.glCore.blit(this.jfaPingPong.write, this.jumpProg, {
        uSeedTex: this.jfaPingPong.read,
        uTexelSize: texelSize,
        uStep: stepSize,
        uAspect: safeAspect,
      });
      this.jfaPingPong.swap();
    }

    // 3. Finalize to LINEAR RGBA16F uSdfTex
    this.glCore.blit(this.finalSdf, this.finalizeProg, {
      uSeedTex: this.jfaPingPong.read,
      uAspect: safeAspect,
    });
  }

  public dispose(): void {
    this.jfaPingPong.dispose();
    this.finalSdf.dispose();
    this.seedInitProg.dispose();
    this.jumpProg.dispose();
    this.finalizeProg.dispose();
  }
}
