import { clamp } from '@/lib/math';
import { RD_SIM_FRAG, RD_SIM_VERT } from '@/shaders/reactionDiffusion.glsl';

export type ReactionDiffusionMode =
  | 'webgl2-fbo'
  | 'webgl1-fbo'
  | 'single-pass-fallback';

export interface ReactionDiffusionStepInput {
  dt: number;
  time: number;
  tension: number;
  mouseX: number;
  mouseY: number;
  mouseSpeed: number;
  holdCharge: number;
  holdOriginX: number;
  holdOriginY: number;
  shockwaveAge: number;
  shockwaveOriginX: number;
  shockwaveOriginY: number;
  shockwaveStrength: number;
  scrollVelocity: number;
  breathWind?: number;
  breathOriginX?: number;
  breathOriginY?: number;
  reducedMotion: boolean;
  forceFallback: boolean;
  desiredResolution: 256 | 384;
}

export interface InkTrailFallbackNode {
  x: number;
  y: number;
  age: number;
  strength: number;
}

interface PingPongSlot {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
}

interface FboFormatSpec {
  mode: 'webgl2-fbo' | 'webgl1-fbo';
  internalFormat: number;
  format: number;
  type: number;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[ReactionDiffusionInkPass] Shader compile failed:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[ReactionDiffusionInkPass] Program link failed:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/**
 * 检测 WebGL2 / WebGL1 是否具备可用于 Ping-Pong 反应-扩散的浮点/半浮点可渲染纹理 FBO 能力
 */
function detectFboFormat(
  gl: WebGLRenderingContext,
  isWebGL2: boolean,
): FboFormatSpec | null {
  if (isWebGL2) {
    const gl2 = gl as WebGL2RenderingContext;
    const hasHalfFloatRender =
      Boolean(gl2.getExtension('EXT_color_buffer_half_float')) ||
      Boolean(gl2.getExtension('EXT_color_buffer_float'));

    if (hasHalfFloatRender) {
      return {
        mode: 'webgl2-fbo',
        internalFormat: gl2.RGBA16F,
        format: gl2.RGBA,
        type: gl2.HALF_FLOAT,
      };
    }

    // WebGL2 无半浮点可渲染扩展时，仍可检测 RGBA8 线性滤波 FBO（保守兜底）
    return {
      mode: 'webgl2-fbo',
      internalFormat: gl2.RGBA8,
      format: gl2.RGBA,
      type: gl2.UNSIGNED_BYTE,
    };
  }

  // WebGL1 检测半浮点纹理 + 线性采样扩展
  const halfFloatExt = gl.getExtension('OES_texture_half_float');
  const halfFloatLinear = gl.getExtension('OES_texture_half_float_linear');
  if (halfFloatExt && halfFloatLinear) {
    return {
      mode: 'webgl1-fbo',
      internalFormat: gl.RGBA,
      format: gl.RGBA,
      type: halfFloatExt.HALF_FLOAT_OES,
    };
  }

  return null;
}

/**
 * 具有物理记忆的宣纸墨迹场（ReactionDiffusionInkPass）
 * - WebGL2 / WebGL1 Ping-Pong FBO（256x256 ~ 384x384 纹理双线性放大）
 * - 自动硬件检测与单 Pass 8 节点残像优雅降级，确保 60fps 与零报错
 */
export class ReactionDiffusionInkPass {
  private readonly gl: WebGLRenderingContext;
  private readonly quadBuffer: WebGLBuffer;
  private readonly isWebGL2: boolean;

  private program: WebGLProgram | null = null;
  private formatSpec: FboFormatSpec | null = null;
  private slots: [PingPongSlot, PingPongSlot] | null = null;
  private readIdx = 0;
  private resolution = 384;
  private mode: ReactionDiffusionMode = 'single-pass-fallback';
  private needsSeedClear = true;

  private prevMouseX = 0.5;
  private prevMouseY = 0.54;
  private hasPrevMouse = false;

  // 单 Pass 轻量降级环形队列（最多 8 个风干墨迹节点，供不支持浮点 FBO 或 low 档使用）
  private readonly fallbackNodes: InkTrailFallbackNode[] = [];
  private lastFallbackStampTime = -10;
  private lastFallbackShockAge = -1;

  private posLoc = -1;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  constructor(
    gl: WebGLRenderingContext,
    quadBuffer: WebGLBuffer,
    isWebGL2: boolean,
    initialResolution: 256 | 384 = 384,
  ) {
    this.gl = gl;
    this.quadBuffer = quadBuffer;
    this.isWebGL2 = isWebGL2;
    this.resolution = initialResolution;
    this.initFboPipeline(initialResolution);
  }

  private initFboPipeline(size: 256 | 384): void {
    const gl = this.gl;
    const spec = detectFboFormat(gl, this.isWebGL2);
    if (!spec) {
      this.mode = 'single-pass-fallback';
      return;
    }

    const program = linkProgram(gl, RD_SIM_VERT, RD_SIM_FRAG);
    if (!program) {
      this.mode = 'single-pass-fallback';
      return;
    }

    const createSlot = (): PingPongSlot | null => {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) {
        if (tex) gl.deleteTexture(tex);
        if (fbo) gl.deleteFramebuffer(fbo);
        return null;
      }

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        spec.internalFormat,
        size,
        size,
        0,
        spec.format,
        spec.type,
        null,
      );

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0,
      );

      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);

      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        return null;
      }
      return { fbo, tex };
    };

    const slotA = createSlot();
    const slotB = createSlot();
    if (!slotA || !slotB) {
      if (slotA) {
        gl.deleteFramebuffer(slotA.fbo);
        gl.deleteTexture(slotA.tex);
      }
      if (slotB) {
        gl.deleteFramebuffer(slotB.fbo);
        gl.deleteTexture(slotB.tex);
      }
      gl.deleteProgram(program);
      this.mode = 'single-pass-fallback';
      return;
    }

    this.program = program;
    this.formatSpec = spec;
    this.slots = [slotA, slotB];
    this.resolution = size;
    this.mode = spec.mode;
    this.readIdx = 0;
    this.needsSeedClear = true;

    this.posLoc = gl.getAttribLocation(program, 'a_position');
    const names = [
      'u_prevState',
      'u_texelSize',
      'u_dt',
      'u_time',
      'u_tension',
      'u_mouse',
      'u_prevMouse',
      'u_mouseSpeed',
      'u_holdCharge',
      'u_holdOrigin',
      'u_shockwaveAge',
      'u_shockwaveOrigin',
      'u_shockwaveStrength',
      'u_scrollVelocity',
      'u_breathWind',
      'u_breathOrigin',
      'u_is8Bit',
      'u_seedClear',
    ];
    this.uniforms = {};
    for (const name of names) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
  }

  public getMode(forceFallback = false): ReactionDiffusionMode {
    if (forceFallback || !this.slots || !this.program) {
      return 'single-pass-fallback';
    }
    return this.mode;
  }

  public getResolution(): number {
    return this.slots ? this.resolution : 0;
  }

  public getOutputTexture(): WebGLTexture | null {
    if (!this.slots) return null;
    return this.slots[this.readIdx].tex;
  }

  /**
   * 填充单 Pass 降级模式使用的 8 节点平坦浮点数组（每节点 vec4: x, y, ageNorm, strength）
   */
  public fillFallbackTrailArray(out: Float32Array): void {
    out.fill(0);
    const len = Math.min(this.fallbackNodes.length, 8);
    for (let i = 0; i < len; i++) {
      const node = this.fallbackNodes[i];
      const base = i * 4;
      out[base + 0] = node.x;
      out[base + 1] = node.y;
      out[base + 2] = clamp(node.age / 4.4, 0, 1);
      out[base + 3] = node.strength;
    }
  }

  private stepFallbackNodes(input: ReactionDiffusionStepInput): void {
    const dt = input.dt;
    const wind = clamp(input.breathWind ?? 0, 0, 1);
    const ageRate = 1 + wind * 2.4;
    // 老化并移除超过 4.4s 风干周期的节点（呼气时加速向外吹散消逝）
    for (let i = this.fallbackNodes.length - 1; i >= 0; i--) {
      const node = this.fallbackNodes[i];
      node.age += dt * ageRate;
      if (wind > 0.04) {
        const bx = input.breathOriginX ?? 0.5;
        const by = input.breathOriginY ?? 0.5;
        const dx = node.x - bx;
        const dy = node.y - by;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.002) {
          const push = wind * dt * 0.24 * Math.exp(-dist * 1.4);
          node.x = clamp(node.x + (dx / dist) * push, 0, 1);
          node.y = clamp(node.y + (dy / dist) * push, 0, 1);
        }
      }
      if (node.age >= 4.4) {
        this.fallbackNodes.splice(i, 1);
      }
    }

    const canStampPointer =
      input.mouseSpeed > 0.08 && input.time - this.lastFallbackStampTime > 0.24;
    if (canStampPointer) {
      this.lastFallbackStampTime = input.time;
      this.fallbackNodes.push({
        x: input.mouseX,
        y: input.mouseY,
        age: 0,
        strength: clamp(0.45 + input.mouseSpeed * 0.25, 0.35, 0.95),
      });
    }

    if (
      input.shockwaveAge >= 0 &&
      input.shockwaveAge < 0.25 &&
      (this.lastFallbackShockAge < 0 || input.shockwaveAge < this.lastFallbackShockAge)
    ) {
      this.fallbackNodes.push({
        x: input.shockwaveOriginX,
        y: input.shockwaveOriginY,
        age: 0,
        strength: 1.0,
      });
    }
    this.lastFallbackShockAge = input.shockwaveAge;

    if (this.fallbackNodes.length > 8) {
      this.fallbackNodes.splice(0, this.fallbackNodes.length - 8);
    }
  }

  private resizeFboIfNeeded(nextSize: 256 | 384): void {
    if (!this.slots || !this.formatSpec || this.resolution === nextSize) return;
    const gl = this.gl;
    const spec = this.formatSpec;
    this.resolution = nextSize;
    for (const slot of this.slots) {
      gl.bindTexture(gl.TEXTURE_2D, slot.tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        spec.internalFormat,
        nextSize,
        nextSize,
        0,
        spec.format,
        spec.type,
        null,
      );
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.needsSeedClear = true;
  }

  /**
   * 推进一帧反应-扩散模拟；返回当前可读的 FBO 纹理（降级模式返回 null）
   */
  public step(input: ReactionDiffusionStepInput): WebGLTexture | null {
    this.stepFallbackNodes(input);

    if (
      input.forceFallback ||
      input.reducedMotion ||
      !this.slots ||
      !this.program ||
      this.posLoc < 0
    ) {
      return null;
    }

    this.resizeFboIfNeeded(input.desiredResolution);

    if (!this.hasPrevMouse) {
      this.prevMouseX = input.mouseX;
      this.prevMouseY = input.mouseY;
      this.hasPrevMouse = true;
    }

    const gl = this.gl;
    const size = this.resolution;
    const u = this.uniforms;

    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(this.posLoc);
    gl.vertexAttribPointer(this.posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, size, size);

    const runPass = (dtStep: number, clearPass: boolean) => {
      if (!this.slots) return;
      const writeIdx = 1 - this.readIdx;
      const readSlot = this.slots[this.readIdx];
      const writeSlot = this.slots[writeIdx];

      gl.bindFramebuffer(gl.FRAMEBUFFER, writeSlot.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, readSlot.tex);

      gl.uniform1i(u.u_prevState, 0);
      gl.uniform2f(u.u_texelSize, 1.0 / size, 1.0 / size);
      gl.uniform1f(u.u_dt, dtStep);
      gl.uniform1f(u.u_time, input.time);
      gl.uniform1f(u.u_tension, input.tension);
      gl.uniform2f(u.u_mouse, input.mouseX, input.mouseY);
      gl.uniform2f(u.u_prevMouse, this.prevMouseX, this.prevMouseY);
      gl.uniform1f(u.u_mouseSpeed, input.mouseSpeed);
      gl.uniform1f(u.u_holdCharge, input.holdCharge);
      gl.uniform2f(u.u_holdOrigin, input.holdOriginX, input.holdOriginY);
      gl.uniform1f(u.u_shockwaveAge, input.shockwaveAge);
      gl.uniform2f(u.u_shockwaveOrigin, input.shockwaveOriginX, input.shockwaveOriginY);
      gl.uniform1f(u.u_shockwaveStrength, input.shockwaveStrength);
      gl.uniform1f(u.u_scrollVelocity, input.scrollVelocity);
      gl.uniform1f(u.u_breathWind, clamp(input.breathWind ?? 0, 0, 1));
      gl.uniform2f(u.u_breathOrigin, input.breathOriginX ?? 0.5, input.breathOriginY ?? 0.5);
      const is8Bit =
        this.formatSpec !== null &&
        this.formatSpec.type === gl.UNSIGNED_BYTE;
      gl.uniform1f(u.u_is8Bit, is8Bit ? 1.0 : 0.0);
      gl.uniform1f(u.u_seedClear, clearPass ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.readIdx = writeIdx;
    };

    if (this.needsSeedClear) {
      runPass(0.016, true);
      runPass(0.016, true);
      this.needsSeedClear = false;
    }

    // 每帧执行 2 次半步迭代，兼顾图灵分叉生长速率与低开销
    const subDt = clamp(input.dt * 0.5, 0.004, 0.025);
    runPass(subDt, false);
    runPass(subDt, false);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disableVertexAttribArray(this.posLoc);

    this.prevMouseX = input.mouseX;
    this.prevMouseY = input.mouseY;

    return this.slots[this.readIdx].tex;
  }

  public dispose(contextLost = false): void {
    const gl = this.gl;
    if (!contextLost) {
      if (this.slots) {
        for (const slot of this.slots) {
          gl.deleteFramebuffer(slot.fbo);
          gl.deleteTexture(slot.tex);
        }
      }
      if (this.program) {
        gl.deleteProgram(this.program);
      }
    }
    this.slots = null;
    this.program = null;
  }
}
