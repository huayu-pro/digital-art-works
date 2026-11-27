/**
 * GPU 3D Optical-Relief Scene Atlas Rasterizer & Semantic TextSceneManager (WebGL2 MRT).
 *
 * Directly rasterizes procedural LUMAIA 3.0 ribbon triangle strips, 8-segment spherical
 * Warm Droplet End-Caps, and 16-segment LightBeadAccents into dual RGBA16F floating-point
 * Multiple Render Targets (aspect-matched, longest side = 1024px):
 *
 *   - uSceneOpticalA (RGBA16F, LINEAR):
 *       RGB = linear Display-P3 / sRGB radiance or transmittance tint
 *       A   = materialClass * cov * opacity
 *             (0.25 = translucent refractive crystal glyph,
 *              0.75 = soft GI emitter word,
 *              1.00 = saturated pearl bead)
 *
 *   - uSceneOpticalB (RGBA16F, LINEAR):
 *       R   = H * cov * opacity          (smooth parabolic 3D optical thickness in [0, 1])
 *       G   = n_x * cov * opacity        (analytical Y-up surface normal X in [-1, 1])
 *       B   = n_y * cov * opacity        (analytical Y-up surface normal Y in [-1, 1])
 *       A   = cov * opacity              (sub-pixel antialiased optical coverage)
 *
 * Seam-free intersection craft:
 *   Uses a DEPTH_COMPONENT24 renderbuffer with `gl_FragDepth = 1.0 - H * cov * opacity` so
 *   the thicker liquid-crystal dome wins atomically with its exact signed normal (never
 *   corrupting negative normal components), followed by a discontinuity-masked optical
 *   meniscus polish pass that melts stroke intersections smoothly while preserving
 *   analytical crispness on isolated strokes.
 */

import { clamp } from '../core/motionPhysics';
import {
  LUMAIA_METRICS,
  LumaiaEngine,
  lumaiaEngine,
  OpticalMeshBuilder,
} from '../typeface/lumaiaEngine';
import type {
  FluidDisplacementSampler,
  OpticalMeshStats,
  TextRunSpec,
} from '../typeface/types';
import type { FBO, GLCore, ShaderProgram } from './glCore';

const OPTICAL_RELIEF_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in float aAcross;
layout(location = 2) in vec2 aNormal2D;
layout(location = 3) in vec3 aColorRGB;
layout(location = 4) in float aMaterialClass;
layout(location = 5) in float aOpacity;
layout(location = 6) in float aIsRadial;

uniform vec2 uViewportSize;

out float vAcross;
out vec2 vNormal2D;
out vec3 vColorRGB;
out float vMaterialClass;
out float vOpacity;
out float vIsRadial;

void main() {
  vec2 ndc = vec2(
    (aPos.x / max(uViewportSize.x, 1.0)) * 2.0 - 1.0,
    1.0 - (aPos.y / max(uViewportSize.y, 1.0)) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);

  vAcross = aAcross;
  // Convert pixel-space Y-down normal/radial vector to standard WebGL Y-up space
  vNormal2D = vec2(aNormal2D.x, -aNormal2D.y);
  vColorRGB = aColorRGB;
  vMaterialClass = aMaterialClass;
  vOpacity = aOpacity;
  vIsRadial = aIsRadial;
}
`;

const OPTICAL_RELIEF_FRAG = `#version 300 es
precision highp float;

in float vAcross;
in vec2 vNormal2D;
in vec3 vColorRGB;
in float vMaterialClass;
in float vOpacity;
in float vIsRadial;

layout(location = 0) out vec4 outOpticalA;
layout(location = 1) out vec4 outOpticalB;

void main() {
  float r;
  vec2 nxy;

  if (vIsRadial > 0.5) {
    // 8-segment semicircular Warm Droplet End-Cap OR 16-segment spherical LightBeadAccent
    // vNormal2D interpolates exact Euclidean offset / radius -> mathematically perfect circle!
    r = length(vNormal2D);
    float rClamped = clamp(r, 0.0, 1.0);
    vec2 radialDir = r > 1e-4 ? (vNormal2D / r) : vec2(0.0);
    nxy = rClamped * radialDir * smoothstep(0.0, 0.92, rClamped);
  } else {
    // Parametric calligraphic ribbon cross-section: r = |vAcross|
    r = abs(vAcross);
    float rClamped = clamp(r, 0.0, 1.0);
    vec2 nDir = length(vNormal2D) > 1e-4 ? normalize(vNormal2D) : vec2(0.0);
    nxy = clamp(vAcross, -1.0, 1.0) * nDir * smoothstep(0.0, 0.92, rClamped);
  }

  // Sub-pixel silky antialiasing using screen-space derivatives
  float aa = clamp(fwidth(r), 0.012, 0.35);
  float cov = 1.0 - smoothstep(1.0 - aa * 1.05, 1.0 + aa * 0.25, r);
  float effCov = cov * clamp(vOpacity, 0.0, 1.0);

  if (effCov <= 0.002) {
    discard;
  }

  // Exact parabolic liquid-crystal dome thickness H = sqrt(max(0, 1 - r^2))
  float rInside = clamp(r, 0.0, 1.0);
  float H = sqrt(max(0.0, 1.0 - rInside * rInside));

  // Atomic height-priority depth write: thicker crystal dome wins cleanly along with its
  // exact signed (n_x, n_y) normal and linear color without MAX-blend sign corruption.
  // Outer AA fringes (low H) naturally yield behind overlapping thicker strokes.
  float depthPriority = clamp(H * effCov + effCov * 0.004, 0.0, 0.999);
  gl_FragDepth = 1.0 - depthPriority;

  // MRT Target 0 -> uSceneOpticalA: RGB = linear radiance/tint, A = materialClass * cov
  outOpticalA = vec4(vColorRGB, clamp(vMaterialClass * effCov, 0.0, 1.0));

  // MRT Target 1 -> uSceneOpticalB: R = H * cov, G = n_x * cov, B = n_y * cov, A = cov
  outOpticalB = vec4(H * effCov, nxy.x * effCov, nxy.y * effCov, effCov);
}
`;

/**
 * Discontinuity-masked optical meniscus polish pass:
 * Softly melts normal & height ridges strictly inside solid overlapping stroke crossings
 * while preserving 100% analytical crispness on isolated strokes and delicate small text.
 */
const MENISCUS_POLISH_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uRawOpticalB;
uniform vec2 uTexelSize;

void main() {
  vec4 c = texture(uRawOpticalB, vUv);
  if (c.a <= 0.002) {
    fragColor = vec4(0.0);
    return;
  }

  vec2 stepUv = uTexelSize * 1.25;
  vec4 nL = texture(uRawOpticalB, vUv - vec2(stepUv.x, 0.0));
  vec4 nR = texture(uRawOpticalB, vUv + vec2(stepUv.x, 0.0));
  vec4 nB = texture(uRawOpticalB, vUv - vec2(0.0, stepUv.y));
  vec4 nT = texture(uRawOpticalB, vUv + vec2(0.0, stepUv.y));

  float minNbCov = min(min(nL.a, nR.a), min(nB.a, nT.a));
  // Guard thin strokes and outer rims so analytical AA & profile stay razor-clean
  if (c.a < 0.75 || minNbCov < 0.72) {
    fragColor = c;
    return;
  }

  float hC = c.r / c.a;
  vec2 normC = c.gb / c.a;

  float hAvg = 0.25 * (nL.r / nL.a + nR.r / nR.a + nB.r / nB.a + nT.r / nT.a);
  vec2 normAvg = 0.25 * (nL.gb / nL.a + nR.gb / nR.a + nB.gb / nB.a + nT.gb / nT.a);

  float normalJump = length(normC - normAvg);
  float seamMask = smoothstep(0.28, 0.85, normalJump) * smoothstep(0.72, 0.96, minNbCov);

  // Soft liquid meniscus fusion exclusively along interior stroke crossings
  float hOut = mix(hC, max(hC, mix(hC, hAvg, 0.55) + 0.03), seamMask * 0.65);
  vec2 normOut = mix(normC, normAvg, seamMask * 0.62);
  float nLen = length(normOut);
  if (nLen > 1.0) {
    normOut /= nLen;
  }

  fragColor = vec4(clamp(hOut, 0.0, 1.0) * c.a, normOut.x * c.a, normOut.y * c.a, c.a);
}
`;

export class OpticalSceneAtlas {
  private readonly glCore: GLCore;
  private atlasW: number;
  private atlasH: number;
  private aspect: number;

  private opticalA: FBO;
  private rawOpticalB: FBO;
  private opticalB: FBO;
  private mrtFbo: WebGLFramebuffer;
  private depthRb: WebGLRenderbuffer;

  private readonly reliefProg: ShaderProgram;
  private readonly meniscusProg: ShaderProgram;

  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly ibo: WebGLBuffer;
  private vboByteCapacity = 0;
  private iboByteCapacity = 0;

  private lastStats: OpticalMeshStats = {
    strokeCount: 0,
    beadCount: 0,
    vertexCount: 0,
    triangleCount: 0,
    maxFluidDispPx: 0,
  };

  public constructor(glCore: GLCore, aspect: number) {
    this.glCore = glCore;
    this.aspect = Math.max(0.4, aspect);
    const dims = this.computeAtlasDims(this.aspect);
    this.atlasW = dims.w;
    this.atlasH = dims.h;

    this.opticalA = glCore.createFBO(this.atlasW, this.atlasH, 'RGBA16F', 'LINEAR');
    this.rawOpticalB = glCore.createFBO(this.atlasW, this.atlasH, 'RGBA16F', 'LINEAR');
    this.opticalB = glCore.createFBO(this.atlasW, this.atlasH, 'RGBA16F', 'LINEAR');

    const { gl } = glCore;
    const mrtFbo = gl.createFramebuffer();
    const depthRb = gl.createRenderbuffer();
    if (!mrtFbo || !depthRb) {
      throw new Error('Failed to allocate MRT framebuffer/depth renderbuffer for OpticalSceneAtlas.');
    }
    this.mrtFbo = mrtFbo;
    this.depthRb = depthRb;
    this.configureMrtFramebuffer();

    this.reliefProg = glCore.createCustomProgram(
      OPTICAL_RELIEF_VERT,
      OPTICAL_RELIEF_FRAG,
      'lumaia-optical-relief-mrt',
    );
    this.meniscusProg = glCore.createProgram(
      MENISCUS_POLISH_FRAG,
      'lumaia-meniscus-polish',
    );

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const ibo = gl.createBuffer();
    if (!vao || !vbo || !ibo) {
      throw new Error('Failed to allocate VAO/VBO/IBO for OpticalSceneAtlas.');
    }
    this.vao = vao;
    this.vbo = vbo;
    this.ibo = ibo;
    this.configureVao();
  }

  private computeAtlasDims(aspect: number): { w: number; h: number } {
    if (aspect >= 1) {
      return {
        w: 1024,
        h: clamp(Math.round(1024 / aspect), 320, 1024),
      };
    }
    return {
      w: clamp(Math.round(1024 * aspect), 320, 1024),
      h: 1024,
    };
  }

  private configureMrtFramebuffer(): void {
    const { gl } = this.glCore;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.atlasW, this.atlasH);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.opticalA.texture,
      0,
    );
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT1,
      gl.TEXTURE_2D,
      this.rawOpticalB.texture,
      0,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      this.depthRb,
    );
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(
        `OpticalSceneAtlas MRT framebuffer incomplete (${this.atlasW}x${this.atlasH}, status=0x${status.toString(16)}).`,
      );
    }
  }

  private configureVao(): void {
    const { gl } = this.glCore;
    const stride = LUMAIA_METRICS.vertexStrideFloats * 4;

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);

    // loc 0: aPos (vec2)
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    // loc 1: aAcross (float)
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, stride, 8);
    // loc 2: aNormal2D (vec2)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 12);
    // loc 3: aColorRGB (vec3)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 20);
    // loc 4: aMaterialClass (float)
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 32);
    // loc 5: aOpacity (float)
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 36);
    // loc 6: aIsRadial (float)
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, stride, 40);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  public get uSceneOpticalA(): FBO {
    return this.opticalA;
  }

  public get uSceneOpticalB(): FBO {
    return this.opticalB;
  }

  public get width(): number {
    return this.atlasW;
  }

  public get height(): number {
    return this.atlasH;
  }

  public getStats(): OpticalMeshStats {
    return this.lastStats;
  }

  public resize(aspect: number): void {
    this.aspect = Math.max(0.4, aspect);
    const next = this.computeAtlasDims(this.aspect);
    if (next.w === this.atlasW && next.h === this.atlasH) return;

    this.atlasW = next.w;
    this.atlasH = next.h;

    this.opticalA.dispose();
    this.rawOpticalB.dispose();
    this.opticalB.dispose();

    this.opticalA = this.glCore.createFBO(this.atlasW, this.atlasH, 'RGBA16F', 'LINEAR');
    this.rawOpticalB = this.glCore.createFBO(this.atlasW, this.atlasH, 'RGBA16F', 'LINEAR');
    this.opticalB = this.glCore.createFBO(this.atlasW, this.atlasH, 'RGBA16F', 'LINEAR');
    this.configureMrtFramebuffer();
  }

  /**
   * Uploads the batched optical-relief mesh and renders uSceneOpticalA + uSceneOpticalB
   * in a single WebGL2 MRT pass, followed by the discontinuity-masked meniscus polish.
   */
  public renderMesh(mesh: OpticalMeshBuilder, viewportW: number, viewportH: number): void {
    const { gl } = this.glCore;
    this.lastStats = mesh.getStats();

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo);
    gl.viewport(0, 0, this.atlasW, this.atlasH);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);

    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (mesh.indexCount > 0 && mesh.vertexCount > 0) {
      const floatCount = mesh.vertexCount * LUMAIA_METRICS.vertexStrideFloats;
      const vertView = mesh.vertices.subarray(0, floatCount);
      const idxView = mesh.indices.subarray(0, mesh.indexCount);

      gl.bindVertexArray(this.vao);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      if (vertView.byteLength > this.vboByteCapacity) {
        this.vboByteCapacity = Math.max(vertView.byteLength, this.vboByteCapacity * 2, 65536);
        gl.bufferData(gl.ARRAY_BUFFER, this.vboByteCapacity, gl.STREAM_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertView);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      if (idxView.byteLength > this.iboByteCapacity) {
        this.iboByteCapacity = Math.max(idxView.byteLength, this.iboByteCapacity * 2, 32768);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.iboByteCapacity, gl.STREAM_DRAW);
      }
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, idxView);

      gl.useProgram(this.reliefProg.program);
      const vpLoc = this.reliefProg.uniforms.get('uViewportSize');
      if (vpLoc) {
        gl.uniform2f(vpLoc, Math.max(1, viewportW), Math.max(1, viewportH));
      }

      gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
    }

    // Restore clean WebGL2 state for fullscreen physics/composite passes
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Discontinuity-masked optical meniscus polish into final uSceneOpticalB
    this.glCore.blit(this.opticalB, this.meniscusProg, {
      uRawOpticalB: this.rawOpticalB,
      uTexelSize: [1 / this.atlasW, 1 / this.atlasH],
    });
  }

  public dispose(): void {
    const { gl } = this.glCore;
    this.opticalA.dispose();
    this.rawOpticalB.dispose();
    this.opticalB.dispose();
    this.reliefProg.dispose();
    this.meniscusProg.dispose();
    gl.deleteFramebuffer(this.mrtFbo);
    gl.deleteRenderbuffer(this.depthRb);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.vbo);
    gl.deleteBuffer(this.ibo);
  }
}

/**
 * Synchronized Semantic + GPU Optical Text Scene Manager.
 *
 * Builds the live LUMAIA 3.0 optical-relief mesh for all active text runs, rasterizes
 * them into OpticalSceneAtlas (uSceneOpticalA & uSceneOpticalB), and automatically
 * mirrors active semantic text into the hidden .sr-only DOM region (ZERO visible OS fonts).
 */
export class TextSceneManager {
  private readonly atlas: OpticalSceneAtlas;
  private readonly engine: LumaiaEngine;
  private readonly mesh = new OpticalMeshBuilder(24576, 73728);
  private readonly srElement: HTMLElement | null;
  private lastSrSnapshot = '';
  private activeRuns: readonly TextRunSpec[] = [];

  public constructor(
    atlas: OpticalSceneAtlas,
    srElement: HTMLElement | null = null,
    engine: LumaiaEngine = lumaiaEngine,
  ) {
    this.atlas = atlas;
    this.srElement = srElement;
    this.engine = engine;
  }

  public setRuns(runs: readonly TextRunSpec[]): void {
    this.activeRuns = runs;
    this.syncSemanticLayer();
  }

  private syncSemanticLayer(): void {
    if (!this.srElement) return;
    const parts: string[] = [];
    for (const run of this.activeRuns) {
      if (run.srHidden) continue;
      const opacity = run.opacity ?? 1;
      const unfurl = run.unfurl ?? 1;
      if (opacity > 0.05 && unfurl > 0.05 && run.text.trim().length > 0) {
        parts.push(run.text.trim());
      }
    }
    const nextText = parts.join(' — ');
    if (nextText !== this.lastSrSnapshot) {
      this.lastSrSnapshot = nextText;
      this.srElement.textContent = nextText;
    }
  }

  public render(params: {
    readonly viewportW: number;
    readonly viewportH: number;
    readonly breathValue: number;
    readonly useDisplayP3: boolean;
    readonly sampleFluidDisplacement?: FluidDisplacementSampler;
    readonly emitExtraGeometry?: (mesh: OpticalMeshBuilder, aaPadPx: number) => void;
  }): OpticalMeshStats {
    this.mesh.reset();
    // Compute ~1.45 atlas texels in CSS px so fwidth(r) AA skirt never clips on triangle borders
    const texelPx = Math.max(
      params.viewportW / Math.max(1, this.atlas.width),
      params.viewportH / Math.max(1, this.atlas.height),
    );
    const aaPadPx = Math.max(1.1, texelPx * 1.45);

    if (params.emitExtraGeometry) {
      params.emitExtraGeometry(this.mesh, aaPadPx);
    }

    for (const run of this.activeRuns) {
      this.engine.emitTextRunMesh(run, this.mesh, {
        breathValue: params.breathValue,
        useDisplayP3: params.useDisplayP3,
        aaPadPx,
        sampleFluidDisplacement: params.sampleFluidDisplacement,
      });
    }

    this.atlas.renderMesh(this.mesh, params.viewportW, params.viewportH);
    return this.atlas.getStats();
  }

  public getStats(): OpticalMeshStats {
    return this.atlas.getStats();
  }
}
