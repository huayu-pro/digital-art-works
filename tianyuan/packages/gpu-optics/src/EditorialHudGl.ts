import { EDITORIAL_INSTANCE_BYTES, EDITORIAL_INSTANCE_FLOATS, EDITORIAL_MAX_INSTANCES } from "@tianyuan/shared-abi";
import { EditorialChangeTracker, type EditorialFrameUniforms } from "./EditorialHudLayer.ts";
import type { EditorialBatch, EditorialFont } from "./editorialAtlas.ts";
import { shaderSource } from "./msdfWear.ts";

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) throw new Error("Editorial WebGL2 shader allocation failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) throw new Error(gl.getShaderInfoLog(shader) ?? "Editorial GLSL compile error");
  return shader;
}

/**
 * WebGL2 editorial layer: the same instance batch and coverage maths as the
 * WebGPU layer, drawn with instanced per-instance attributes on a separate
 * premultiplied-alpha canvas.
 */
export class EditorialHudGl {
  public drawCount = 0;
  public presentedFrames = 0;
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly instanceBuffer: WebGLBuffer;
  private readonly atlas: WebGLTexture;
  private readonly viewportLocation: WebGLUniformLocation | null;
  private readonly revealLocation: WebGLUniformLocation | null;
  private readonly miscLocation: WebGLUniformLocation | null;
  private readonly tracker = new EditorialChangeTracker();
  private readonly maxDimension: number;
  private disposed = false;

  public constructor(canvas: HTMLCanvasElement, font: EditorialFont, atlasPixels: Uint8Array) {
    if (atlasPixels.byteLength !== font.atlasWidth * font.atlasHeight * 4) throw new Error("Editorial atlas pixels do not match the manifest size");
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (gl === null) throw new Error("Editorial canvas has no WebGL2 context");
    this.gl = gl;
    this.canvas = canvas;
    this.maxDimension = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const vertex = compileShader(gl, gl.VERTEX_SHADER, shaderSource("glsl/guide_editorial_hud.vert"));
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, shaderSource("glsl/guide_editorial_hud.frag"));
    const program = gl.createProgram();
    if (program === null) throw new Error("Editorial WebGL2 program allocation failed");
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) throw new Error(gl.getProgramInfoLog(program) ?? "Editorial GLSL link error");
    this.program = program;
    this.viewportLocation = gl.getUniformLocation(program, "u_viewport");
    this.revealLocation = gl.getUniformLocation(program, "u_reveal");
    this.miscLocation = gl.getUniformLocation(program, "u_misc");

    const atlas = gl.createTexture();
    if (atlas === null) throw new Error("Editorial WebGL2 atlas allocation failed");
    this.atlas = atlas;
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, font.atlasWidth, font.atlasHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlasPixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (vao === null || buffer === null) throw new Error("Editorial WebGL2 buffer allocation failed");
    this.vao = vao;
    this.instanceBuffer = buffer;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, EDITORIAL_MAX_INSTANCES * EDITORIAL_INSTANCE_BYTES, gl.DYNAMIC_DRAW);
    for (let attribute = 0; attribute < 4; attribute += 1) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 4, gl.FLOAT, false, EDITORIAL_INSTANCE_BYTES, attribute * 16);
      gl.vertexAttribDivisor(attribute, 1);
    }
    gl.bindVertexArray(null);
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "u_atlas"), 0);
  }

  public resize(cssWidth: number, cssHeight: number, dpr: number): number {
    const limit = this.maxDimension;
    const effective = Math.max(0.5, Math.min(dpr, limit / Math.max(1, cssWidth), limit / Math.max(1, cssHeight)));
    const width = Math.max(1, Math.round(cssWidth * effective));
    const height = Math.max(1, Math.round(cssHeight * effective));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.tracker.invalidate();
    }
    return effective;
  }

  public render(batch: EditorialBatch, frame: EditorialFrameUniforms, cssWidth: number, cssHeight: number): boolean {
    if (this.disposed) return false;
    if (!this.tracker.update(batch, frame, cssWidth, cssHeight)) return false;
    const gl = this.gl;
    const u = this.tracker.uniforms;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (batch.count > 0) {
      gl.useProgram(this.program);
      gl.uniform4f(this.viewportLocation, u[0] ?? 1, u[1] ?? 1, u[2] ?? 1, u[3] ?? 0);
      gl.uniform4f(this.revealLocation, u[4] ?? 0, u[5] ?? 0, u[6] ?? 1, u[7] ?? 0);
      gl.uniform4f(this.miscLocation, u[8] ?? 1, 0, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.data, 0, batch.count * EDITORIAL_INSTANCE_FLOATS);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
      gl.bindVertexArray(null);
      this.drawCount += 1;
    }
    this.presentedFrames += 1;
    return true;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteBuffer(this.instanceBuffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.atlas);
    gl.deleteProgram(this.program);
  }
}
