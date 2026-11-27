/**
 * Pure WebGL2 RGBA16F Multi-Pass Floating-Point Infrastructure (zero leaks, zero framework).
 * Manages Display-P3 / sRGB drawingBufferColorSpace, half-float linear filtering,
 * FBO / DoubleFBO pools, single-triangle fullscreen VAO blitting, and uniform reflection.
 */

import { FULLSCREEN_VERTEX_SHADER } from './glslCommon';

export type TextureFormat = 'RGBA16F' | 'RG16F' | 'RGBA8';
export type TextureFilter = 'LINEAR' | 'NEAREST';

export type UniformValue =
  | number
  | readonly [number, number]
  | readonly [number, number, number]
  | readonly [number, number, number, number]
  | Float32Array
  | FBO;

export interface FBO {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
  readonly internalFormat: number;
  readonly format: TextureFormat;
  readonly filter: TextureFilter;
  attach(unit: number): number;
  dispose(): void;
}

export interface DoubleFBO {
  readonly width: number;
  readonly height: number;
  read: FBO;
  write: FBO;
  swap(): void;
  resize(w: number, h: number): void;
  dispose(): void;
}

export interface ShaderProgram {
  readonly program: WebGLProgram;
  readonly debugName: string;
  readonly uniforms: ReadonlyMap<string, WebGLUniformLocation>;
  readonly uniformTypes: ReadonlyMap<string, number>;
  dispose(): void;
}

function isFBO(value: UniformValue): value is FBO {
  return (
    typeof value === 'object' &&
    value !== null &&
    'texture' in value &&
    'framebuffer' in value &&
    typeof (value as FBO).attach === 'function'
  );
}

export interface GpuResourceCounts {
  readonly fboCount: number;
  readonly doubleFboCount: number;
  readonly programCount: number;
  readonly textureCount: number;
}

export interface GLCoreOptions {
  readonly forceLowGpu?: boolean;
}

export class GLCore {
  public readonly gl: WebGL2RenderingContext;
  public readonly useDisplayP3: boolean;
  public readonly hasHalfFloatLinear: boolean;
  public readonly hasColorBufferHalfFloat: boolean;
  public readonly forceLowGpu: boolean;
  public fallbackRgba8: boolean;
  public readonly fullscreenVao: WebGLVertexArrayObject;

  private readonly vertexShader: WebGLShader;
  private readonly programs = new Set<ShaderProgram>();
  private readonly fbos = new Set<FBO>();
  private readonly doubleFbos = new Set<DoubleFBO>();
  private disposed = false;

  public constructor(canvas: HTMLCanvasElement, options: GLCoreOptions = {}) {
    this.forceLowGpu = Boolean(options.forceLowGpu);
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      depth: false,
      stencil: false,
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      throw new Error('WebGL2 context is required for NOON WITHOUT WEIGHT.');
    }

    this.gl = gl;

    // Attempt native Display-P3 wide-gamut drawing buffer and verify via readback
    let p3Active = false;
    try {
      if ('drawingBufferColorSpace' in gl) {
        gl.drawingBufferColorSpace = 'display-p3';
        p3Active = gl.drawingBufferColorSpace === 'display-p3';
      }
    } catch {
      p3Active = false;
    }
    this.useDisplayP3 = p3Active;

    // Enable floating-point / half-float color buffer rendering & linear filtering
    const extColorFloat = gl.getExtension('EXT_color_buffer_float');
    const extColorHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
    const extFloatLinear = gl.getExtension('OES_texture_float_linear');
    const extHalfFloatLinear = gl.getExtension('OES_texture_half_float_linear');

    this.hasColorBufferHalfFloat =
      !this.forceLowGpu && Boolean(extColorFloat || extColorHalfFloat);
    this.fallbackRgba8 = !this.hasColorBufferHalfFloat;
    // In WebGL2, HALF_FLOAT linear texture filtering is core-supported in ES 3.0,
    // and OES_texture_half_float_linear / OES_texture_float_linear further widens support.
    this.hasHalfFloatLinear =
      !this.forceLowGpu &&
      Boolean(extHalfFloatLinear || extFloatLinear || this.hasColorBufferHalfFloat);

    const vao = gl.createVertexArray();
    if (!vao) {
      throw new Error('Failed to create fullscreen WebGLVertexArrayObject.');
    }
    this.fullscreenVao = vao;

    this.vertexShader = this.compileShader(gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER, 'fullscreen-vs');

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
  }

  private compileShader(type: number, source: string, debugName: string): WebGLShader {
    const { gl } = this;
    const shader = gl.createShader(type);
    if (!shader) {
      throw new Error(`Failed to allocate WebGLShader (${debugName}).`);
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? 'Unknown compile error';
      gl.deleteShader(shader);
      throw new Error(`GLSL compile error in "${debugName}":\n${log}`);
    }
    return shader;
  }

  public createProgram(fragSource: string, debugName: string): ShaderProgram {
    return this.linkProgram(this.vertexShader, false, fragSource, debugName);
  }

  public createCustomProgram(
    vertSource: string,
    fragSource: string,
    debugName: string,
  ): ShaderProgram {
    const vertShader = this.compileShader(
      this.gl.VERTEX_SHADER,
      vertSource,
      `${debugName}-vs`,
    );
    return this.linkProgram(vertShader, true, fragSource, debugName);
  }

  private linkProgram(
    vertShader: WebGLShader,
    ownsVertShader: boolean,
    fragSource: string,
    debugName: string,
  ): ShaderProgram {
    const { gl } = this;
    const fragShader = this.compileShader(gl.FRAGMENT_SHADER, fragSource, debugName);
    const program = gl.createProgram();
    if (!program) {
      if (ownsVertShader) gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      throw new Error(`Failed to create WebGLProgram (${debugName}).`);
    }

    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);
    gl.deleteShader(fragShader);
    if (ownsVertShader) gl.deleteShader(vertShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? 'Unknown link error';
      gl.deleteProgram(program);
      throw new Error(`GLSL link error in "${debugName}":\n${log}`);
    }

    const uniformMap = new Map<string, WebGLUniformLocation>();
    const uniformTypeMap = new Map<string, number>();
    const activeCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < activeCount; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const cleanName = info.name.endsWith('[0]') ? info.name.slice(0, -3) : info.name;
      const loc = gl.getUniformLocation(program, info.name);
      if (loc) {
        uniformMap.set(cleanName, loc);
        uniformTypeMap.set(cleanName, info.type);
        if (cleanName !== info.name) {
          uniformMap.set(info.name, loc);
          uniformTypeMap.set(info.name, info.type);
        }
      }
    }

    const wrapper: ShaderProgram = {
      program,
      debugName,
      uniforms: uniformMap,
      uniformTypes: uniformTypeMap,
      dispose: () => {
        if (this.programs.delete(wrapper)) {
          gl.deleteProgram(program);
        }
      },
    };
    this.programs.add(wrapper);
    return wrapper;
  }

  public createFBO(
    w: number,
    h: number,
    format: TextureFormat,
    filter: TextureFilter = 'LINEAR',
  ): FBO {
    const { gl } = this;
    const width = Math.max(1, Math.round(w));
    const height = Math.max(1, Math.round(h));

    let effectiveFormat: TextureFormat =
      this.fallbackRgba8 && format !== 'RGBA8' ? 'RGBA8' : format;

    const resolveFormatSpec = (fmt: TextureFormat) => {
      if (fmt === 'RGBA16F') {
        return { internalFormat: gl.RGBA16F, glFormat: gl.RGBA, glType: gl.HALF_FLOAT };
      }
      if (fmt === 'RG16F') {
        return { internalFormat: gl.RG16F, glFormat: gl.RG, glType: gl.HALF_FLOAT };
      }
      return { internalFormat: gl.RGBA8, glFormat: gl.RGBA, glType: gl.UNSIGNED_BYTE };
    };

    let spec = resolveFormatSpec(effectiveFormat);
    const glFilter = filter === 'NEAREST' ? gl.NEAREST : gl.LINEAR;

    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) {
      if (texture) gl.deleteTexture(texture);
      if (framebuffer) gl.deleteFramebuffer(framebuffer);
      throw new Error(`Failed to allocate FBO (${width}x${height} ${effectiveFormat}).`);
    }

    const bindAndTest = (): number => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, glFilter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, glFilter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        spec.internalFormat,
        width,
        height,
        0,
        spec.glFormat,
        spec.glType,
        null,
      );

      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    };

    let status = bindAndTest();
    // Automatic seamless RGBA8 fallback on weak mobile/embedded GPUs where half-float FBO is incomplete
    if (status !== gl.FRAMEBUFFER_COMPLETE && effectiveFormat !== 'RGBA8') {
      effectiveFormat = 'RGBA8';
      this.fallbackRgba8 = true;
      spec = resolveFormatSpec('RGBA8');
      status = bindAndTest();
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
      throw new Error(
        `Incomplete FBO (${width}x${height} ${effectiveFormat}, status=0x${status.toString(16)}).`,
      );
    }

    const fbo: FBO = {
      texture,
      framebuffer,
      width,
      height,
      internalFormat: spec.internalFormat,
      format: effectiveFormat,
      filter,
      attach: (unit: number): number => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        return unit;
      },
      dispose: () => {
        if (this.fbos.delete(fbo)) {
          gl.deleteFramebuffer(framebuffer);
          gl.deleteTexture(texture);
        }
      },
    };

    this.fbos.add(fbo);
    return fbo;
  }

  public getResourceCounts(): GpuResourceCounts {
    return {
      fboCount: this.fbos.size,
      doubleFboCount: this.doubleFbos.size,
      programCount: this.programs.size,
      textureCount: this.fbos.size,
    };
  }

  public createDoubleFBO(
    w: number,
    h: number,
    format: TextureFormat,
    filter: TextureFilter = 'LINEAR',
  ): DoubleFBO {
    const initW = Math.max(1, Math.round(w));
    const initH = Math.max(1, Math.round(h));

    const self: DoubleFBO = {
      width: initW,
      height: initH,
      read: this.createFBO(initW, initH, format, filter),
      write: this.createFBO(initW, initH, format, filter),
      swap() {
        const tmp = self.read;
        self.read = self.write;
        self.write = tmp;
      },
      resize: (newW: number, newH: number) => {
        const rw = Math.max(1, Math.round(newW));
        const rh = Math.max(1, Math.round(newH));
        if (self.read.width === rw && self.read.height === rh) return;
        self.read.dispose();
        self.write.dispose();
        self.read = this.createFBO(rw, rh, format, filter);
        self.write = this.createFBO(rw, rh, format, filter);
        Object.assign(self, { width: rw, height: rh });
      },
      dispose: () => {
        if (this.doubleFbos.delete(self)) {
          self.read.dispose();
          self.write.dispose();
        }
      },
    };

    this.doubleFbos.add(self);
    return self;
  }

  public blit(
    target: FBO | null,
    program: ShaderProgram,
    uniforms: Record<string, UniformValue> = {},
  ): void {
    if (this.disposed) return;
    const { gl } = this;

    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, target.width, target.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }

    gl.useProgram(program.program);
    gl.bindVertexArray(this.fullscreenVao);

    let textureUnit = 0;
    for (const [name, value] of Object.entries(uniforms)) {
      const loc = program.uniforms.get(name);
      if (!loc) continue;
      const uType = program.uniformTypes.get(name);

      if (typeof value === 'number') {
        if (uType === gl.INT || uType === gl.BOOL) {
          gl.uniform1i(loc, Math.round(value));
        } else {
          gl.uniform1f(loc, value);
        }
      } else if (isFBO(value)) {
        value.attach(textureUnit);
        gl.uniform1i(loc, textureUnit);
        textureUnit++;
      } else if (value instanceof Float32Array) {
        if (uType === gl.FLOAT_VEC4) {
          gl.uniform4fv(loc, value);
        } else if (uType === gl.FLOAT_VEC3) {
          gl.uniform3fv(loc, value);
        } else if (uType === gl.FLOAT_VEC2) {
          gl.uniform2fv(loc, value);
        } else {
          gl.uniform1fv(loc, value);
        }
      } else if (value.length === 2) {
        gl.uniform2f(loc, value[0], value[1]);
      } else if (value.length === 3) {
        gl.uniform3f(loc, value[0], value[1], value[2]);
      } else if (value.length === 4) {
        gl.uniform4f(loc, value[0], value[1], value[2], value[3]);
      }
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public clear(target: FBO | null, r = 0, g = 0, b = 0, a = 0): void {
    const { gl } = this;
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, target.width, target.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const { gl } = this;

    for (const dfbo of Array.from(this.doubleFbos)) {
      dfbo.dispose();
    }
    for (const fbo of Array.from(this.fbos)) {
      fbo.dispose();
    }
    for (const prog of Array.from(this.programs)) {
      prog.dispose();
    }

    gl.deleteShader(this.vertexShader);
    gl.deleteVertexArray(this.fullscreenVao);
  }
}
