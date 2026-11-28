import { DEFAULT_LAMBDA_EDGE, DEFAULT_LAMBDA_RATE, FDTD_GRID_HEIGHT, FDTD_GRID_WIDTH, RD_BUCKET_STRIDE, SCREEN_COLS, SCREEN_ROWS, decodePolarityWord } from "@tianyuan/shared-abi";
import { buildBucketShellPool, type OpticsAssetData } from "./assets.ts";
import type { OpticsDevice } from "./device.ts";
import { shaderSource } from "./msdfWear.ts";
import { dutyResolution, type AcousticWearUniforms, type OpticsFrame } from "./renderer.ts";

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) throw new Error("WebGL2 shader allocation failed");
  gl.shaderSource(shader, source); gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) throw new Error(gl.getShaderInfoLog(shader) ?? "GLSL compile error");
  return shader;
}

function program(gl: WebGL2RenderingContext, fragment: string): WebGLProgram {
  const vertex = compile(gl, gl.VERTEX_SHADER, shaderSource("glsl/fullscreen.vert"));
  const pixel = compile(gl, gl.FRAGMENT_SHADER, fragment);
  const output = gl.createProgram();
  if (output === null) throw new Error("WebGL2 program allocation failed");
  gl.attachShader(output, vertex); gl.attachShader(output, pixel); gl.linkProgram(output); gl.deleteShader(vertex); gl.deleteShader(pixel);
  if (gl.getProgramParameter(output, gl.LINK_STATUS) !== true) throw new Error(gl.getProgramInfoLog(output) ?? "GLSL link error");
  return output;
}

interface TextureOptions { readonly internal: number; readonly format: number; readonly type: number; readonly width: number; readonly height: number; readonly depth?: number; readonly target?: number }
function texture(gl: WebGL2RenderingContext, options: TextureOptions): WebGLTexture {
  const result = gl.createTexture();
  if (result === null) throw new Error("WebGL2 texture allocation failed");
  gl.bindTexture(options.target ?? (options.depth === undefined ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY), result);
  if (options.depth === undefined) gl.texImage2D(gl.TEXTURE_2D, 0, options.internal, options.width, options.height, 0, options.format, options.type, null);
  else gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, options.internal, options.width, options.height, options.depth, 0, options.format, options.type, null);
  gl.texParameteri(options.target ?? (options.depth === undefined ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY), gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(options.target ?? (options.depth === undefined ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY), gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(options.target ?? (options.depth === undefined ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY), gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(options.target ?? (options.depth === undefined ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY), gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return result;
}

interface WebGlTimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
  readonly QUERY_RESULT_AVAILABLE_EXT: number;
  readonly QUERY_RESULT_EXT: number;
  createQueryEXT?(): WebGLQuery | null;
  beginQueryEXT(target: number, query: WebGLQuery): void;
  endQueryEXT(target: number): void;
  getQueryObjectEXT(query: WebGLQuery, parameter: number): number;
}

export class WebGl2Optics {
  private readonly gl: WebGL2RenderingContext;
  private readonly quantizeProgram: WebGLProgram;
  private readonly renderProgram: WebGLProgram;
  private readonly dutyProgram: WebGLProgram;
  private readonly source: WebGLTexture;
  private readonly lut: WebGLTexture;
  private readonly buckets: WebGLTexture;
  private readonly cells: WebGLTexture;
  private readonly wear: WebGLTexture;
  private readonly atlas: WebGLTexture;
  private readonly pigment: WebGLTexture;
  private readonly color: WebGLTexture;
  private readonly duty: WebGLTexture;
  // Round 12: full-resolution FDTD pressure field, uploaded per frame.
  private readonly pressure: WebGLTexture;
  private readonly pressureBytes: Float32Array;
  // Round 12: 256x128 scratch mask, used to read the same numbers the
  // WebGPU sidecar produces.
  private readonly scratch: WebGLTexture;
  private readonly scratchFbo: WebGLFramebuffer;
  private readonly scratchBytes: Uint8Array;
  private readonly quantizeFbo: WebGLFramebuffer;
  private readonly renderFbo: WebGLFramebuffer;
  private readonly vao: WebGLVertexArrayObject;
  private readonly cellBytes = new Uint32Array(SCREEN_COLS * SCREEN_ROWS * 4);
  private readonly wearBytes = new Uint32Array(SCREEN_COLS * SCREEN_ROWS * 4);
  private readonly sourceBytes: Uint8Array;
  private readonly dutyBytes: Uint8Array;
  private readonly timer: WebGlTimerExtension | null;
  private disposed = false;

  private readonly dutyFbo: WebGLFramebuffer;
  private readonly atlasWidth: number;
  private readonly atlasHeight: number;
  private readonly dutyWidth: number;
  private readonly dutyHeight: number;
  private readonly uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private lastAcoustic: AcousticWearUniforms | null = null;
  private readonly queryPool: [WebGLQuery | null, WebGLQuery | null] = [null, null];
  private querySlot = 0;
  private pendingQuery: WebGLQuery | null = null;
  private lastElapsedMs: number | null = null;

  public constructor(device: OpticsDevice, assets: OpticsAssetData, private readonly width: number, private readonly height: number) {
    const gl = device.gl;
    if (gl === null) throw new Error("WebGL2 renderer requires a WebGL2 context");
    this.gl = gl; this.timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as WebGlTimerExtension | null;
    if (this.timer !== null) {
      this.queryPool[0] = gl.createQuery();
      this.queryPool[1] = gl.createQuery();
    }
    this.sourceBytes = new Uint8Array(width * height * 4);
    const whitePigment = new Uint8Array(width * height * 4).fill(255);
    const [dutyWidth, dutyHeight] = dutyResolution(width, height);
    this.dutyWidth = dutyWidth; this.dutyHeight = dutyHeight;
    this.dutyBytes = new Uint8Array(dutyWidth * dutyHeight);
    this.quantizeProgram = program(gl, shaderSource("glsl/rd_ascii_quantize.frag"));
    this.renderProgram = program(gl, shaderSource("glsl/msdf_wear_render.frag"));
    this.dutyProgram = program(gl, shaderSource("glsl/msdf_wear_duty.frag"));
    this.source = texture(gl, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, width, height });
    const lutWidth = Math.min(8192, Math.ceil(assets.lut.byteLength / 4));
    const lutHeight = Math.ceil(assets.lut.byteLength / 4 / lutWidth);
    if (lutHeight > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error("GLSL LUT exceeds WebGL2 texture limits");
    this.lut = texture(gl, { internal: gl.RGBA32UI, format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT, width: lutWidth, height: lutHeight });
    const packedLut = new Uint32Array(lutWidth * lutHeight * 4);
    packedLut.set(new Uint32Array(assets.lut));
    gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, lutWidth, lutHeight, gl.RGBA_INTEGER, gl.UNSIGNED_INT, packedLut);
    const shellPool = buildBucketShellPool(assets.buckets);
    const bucketTexels = new Uint32Array(128 * RD_BUCKET_STRIDE + shellPool.length);
    bucketTexels.set(assets.buckets);
    bucketTexels.set(shellPool, 128 * RD_BUCKET_STRIDE);
    const RD_BUCKET_TEXELS = bucketTexels.length / 4;
    this.buckets = texture(gl, { internal: gl.RGBA32UI, format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT, width: RD_BUCKET_TEXELS, height: 1 });
    gl.bindTexture(gl.TEXTURE_2D, this.buckets); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RD_BUCKET_TEXELS, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, bucketTexels);
    this.cells = texture(gl, { internal: gl.RGBA32UI, format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT, width: SCREEN_COLS, height: SCREEN_ROWS });
    this.wear = texture(gl, { internal: gl.RGBA32UI, format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT, width: SCREEN_COLS, height: SCREEN_ROWS });
    this.atlasWidth = assets.atlasWidth;
    this.atlasHeight = assets.atlasHeight;
    this.atlas = texture(gl, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, width: assets.atlasWidth, height: assets.atlasHeight, depth: 6 });
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (let layer = 0; layer < 6; layer++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, assets.atlasWidth, assets.atlasHeight, 1, gl.RGBA, gl.UNSIGNED_BYTE, assets.atlas[layer] ?? new Uint8Array());
    this.pigment = texture(gl, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, width, height });
    gl.bindTexture(gl.TEXTURE_2D, this.pigment);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, whitePigment);
    this.color = texture(gl, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, width, height });
    this.duty = texture(gl, { internal: gl.R8UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_BYTE, width: dutyWidth, height: dutyHeight });
    this.pressureBytes = new Float32Array(FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT);
    this.pressure = texture(gl, { internal: gl.R32F, format: gl.RED, type: gl.FLOAT, width: FDTD_GRID_WIDTH, height: FDTD_GRID_HEIGHT });
    gl.bindTexture(gl.TEXTURE_2D, this.pressure);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FDTD_GRID_WIDTH, FDTD_GRID_HEIGHT, gl.RED, gl.FLOAT, this.pressureBytes);
    const quantizeFbo = gl.createFramebuffer(), renderFbo = gl.createFramebuffer(), dutyFbo = gl.createFramebuffer(), vao = gl.createVertexArray();
    if (quantizeFbo === null || renderFbo === null || dutyFbo === null || vao === null) throw new Error("WebGL2 framebuffer allocation failed");
    this.quantizeFbo = quantizeFbo; this.renderFbo = renderFbo; this.dutyFbo = dutyFbo; this.vao = vao;    gl.bindFramebuffer(gl.FRAMEBUFFER, this.quantizeFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.cells, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.renderFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.color, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Incomplete WebGL2 optical framebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dutyFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.duty, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Incomplete WebGL2 duty framebuffer");
    // Round 12: scratch mask target, one texel per screen cell.
    this.scratchBytes = new Uint8Array(SCREEN_COLS * SCREEN_ROWS * 4);
    this.scratch = texture(gl, { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, width: SCREEN_COLS, height: SCREEN_ROWS });
    const scratchFbo = gl.createFramebuffer();
    if (scratchFbo === null) throw new Error("WebGL2 scratch framebuffer allocation failed");
    this.scratchFbo = scratchFbo;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scratchFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.scratch, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Incomplete WebGL2 scratch framebuffer");
    device.ledger.reserve("webgl-atlas", assets.atlasWidth * assets.atlasHeight * 24, "texture");
    device.ledger.reserve("webgl-targets", width * height * 9, "texture");
    device.ledger.reserve("webgl-acoustic", FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT * 4 + SCREEN_COLS * SCREEN_ROWS * 4, "texture");
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); this.check("initialization");
  }

  private check(label: string): void { const error = this.gl.getError(); if (error !== this.gl.NO_ERROR) throw new Error(`WebGL2 ${label}: 0x${error.toString(16)}`); }

  private uniformLocation(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let table = this.uniformCache.get(program);
    if (table === undefined) {
      table = new Map();
      this.uniformCache.set(program, table);
    }
    let location = table.get(name);
    if (location === undefined) {
      location = this.gl.getUniformLocation(program, name);
      table.set(name, location);
    }
    return location;
  }

  private uniform(program: WebGLProgram, name: string, value: number | readonly number[]): void {
    const gl = this.gl, location = this.uniformLocation(program, name);
    if (location === null) throw new Error(`GLSL uniform ${name} is not declared`);
    if (typeof value === "number") gl.uniform1f(location, value);
    else gl.uniform2f(location, value[0] ?? 0, value[1] ?? 0);
  }

  private uniformUint(program: WebGLProgram, name: string, value: number): void {
    const gl = this.gl, location = this.uniformLocation(program, name);
    if (location === null) throw new Error(`GLSL uniform ${name} is not declared`);
    gl.uniform1ui(location, value >>> 0);
  }

  private uniform2i(program: WebGLProgram, name: string, x: number, y: number): void {
    const gl = this.gl, location = this.uniformLocation(program, name);
    if (location === null) throw new Error(`GLSL uniform ${name} is not declared`);
    gl.uniform2i(location, x | 0, y | 0);
  }

  private bind(program: WebGLProgram, name: string, texture: WebGLTexture, unit: number, target: number = this.gl.TEXTURE_2D): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, texture); gl.uniform1i(this.uniformLocation(program, name), unit);
  }

  public render(frame: OpticsFrame): void {
    if (this.disposed) throw new Error("WebGL2 renderer has been disposed");
    const gl = this.gl;
    let query: WebGLQuery | null = null;
    if (this.timer !== null && !frame.skipQuantize) {
      query = this.queryPool[this.querySlot] ?? null;
      this.querySlot ^= 1;
      if (query !== null) gl.beginQuery(this.timer.TIME_ELAPSED_EXT, query);
    }
    gl.bindVertexArray(this.vao);
    if (!(frame.skipQuantize && frame.cells !== undefined)) {
      this.sourceBytes.set(frame.source);
      gl.bindTexture(gl.TEXTURE_2D, this.source); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, this.sourceBytes);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.quantizeFbo); gl.viewport(0, 0, SCREEN_COLS, SCREEN_ROWS);
      gl.useProgram(this.quantizeProgram);
      this.bind(this.quantizeProgram, "source_texture", this.source, 0);
      this.bind(this.quantizeProgram, "glyph_lut", this.lut, 1);
      this.bind(this.quantizeProgram, "glyph_buckets", this.buckets, 2);
      this.uniform(this.quantizeProgram, "source_dimensions", [this.width, this.height]);
      this.uniform(this.quantizeProgram, "lambda_edge", frame.lambdaEdge ?? DEFAULT_LAMBDA_EDGE);
      this.uniform(this.quantizeProgram, "lambda_rate", frame.lambdaRate ?? DEFAULT_LAMBDA_RATE);
      gl.drawArrays(gl.TRIANGLES, 0, 3); this.check("quantization");
    }
    for (let i = 0; i < SCREEN_COLS * SCREEN_ROWS; i++) {
      this.wearBytes[i * 4] = 65535;
      this.wearBytes[i * 4 + 1] = frame.cells?.[i * 4 + 2] ?? 0;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.wear); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCREEN_COLS, SCREEN_ROWS, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.wearBytes);
    if (frame.cells !== undefined) {
      gl.bindTexture(gl.TEXTURE_2D, this.cells); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCREEN_COLS, SCREEN_ROWS, gl.RGBA_INTEGER, gl.UNSIGNED_INT, frame.cells);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.renderFbo); gl.viewport(0, 0, this.width, this.height); gl.useProgram(this.renderProgram);
    this.bind(this.renderProgram, "atlas", this.atlas, 0, gl.TEXTURE_2D_ARRAY);
    this.bind(this.renderProgram, "cells", this.cells, 1); this.bind(this.renderProgram, "wear_cells", this.wear, 2);
    this.bind(this.renderProgram, "paper_ink", this.pigment, 3);
    this.bind(this.renderProgram, "glyph_lut", this.lut, 4);
    // Round 12: the same pressure field the WebGPU sidecar consumes.
    this.bind(this.renderProgram, "acoustic_pressure", this.pressure, 5);
    this.uniform2i(this.renderProgram, "acoustic_grid", FDTD_GRID_WIDTH, FDTD_GRID_HEIGHT);
    const acoustic = frame.acousticWear;
    this.lastAcoustic = acoustic ?? null;
    this.uniform(this.renderProgram, "wear_coc_t", acoustic?.cocT ?? 0);
    this.uniform(this.renderProgram, "wear_envelope", acoustic?.impulseEnvelope ?? 0);
    this.uniform(this.renderProgram, "wear_intensity", acoustic?.intensity ?? 1);
    this.uniform(this.renderProgram, "wear_threshold", acoustic?.pressureThreshold ?? 2e-4);
    this.uniform(this.renderProgram, "wear_pixel_size", acoustic?.pixelSize ?? 1);
    this.uniformUint(this.renderProgram, "wear_salt", acoustic?.salt ?? 0x6d2b79f5);
    this.uniform(this.renderProgram, "scratch_mask_mode", 0);
    this.uniform(this.renderProgram, "polarity", decodePolarityWord(frame.polarity)); this.uniform(this.renderProgram, "wear_scale", frame.wear);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.check("wear render");
    // The duty pass reuses the same glyph field at half resolution; it is inside the timed interval.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dutyFbo); gl.viewport(0, 0, this.dutyWidth, this.dutyHeight);
    gl.useProgram(this.dutyProgram);
    this.bind(this.dutyProgram, "atlas", this.atlas, 0, gl.TEXTURE_2D_ARRAY);
    this.bind(this.dutyProgram, "cells", this.cells, 1);
    this.bind(this.dutyProgram, "wear_cells", this.wear, 2);
    this.bind(this.dutyProgram, "glyph_lut", this.lut, 3);
    this.uniform(this.dutyProgram, "polarity", decodePolarityWord(frame.polarity));
    this.uniform(this.dutyProgram, "wear_scale", frame.wear);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (query !== null && this.timer !== null) {
      gl.endQuery(this.timer.TIME_ELAPSED_EXT);
      this.pendingQuery = query;
    }
    if (!frame.skipQuantize) this.check("duty render");
  }

  /** Blit rendered MSDF + wear optical surface directly onto the host canvas framebuffer. */
  public presentToCanvas(dstWidth = this.width, dstHeight = this.height): void {
    if (this.disposed) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.renderFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(
      0,
      this.height,
      this.width,
      0,
      0,
      0,
      dstWidth,
      dstHeight,
      gl.COLOR_BUFFER_BIT,
      gl.LINEAR,
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  /** Waits without blocking GPU pipeline until the latest timer query resolves or reports disjoint. */
  public async timings(): Promise<number | null> {
    const gl = this.gl, timer = this.timer, query = this.pendingQuery;
    if (timer === null || query === null) return null;
    gl.flush();
    for (let attempt = 0; attempt < 200; attempt++) {
      if (Number(gl.getParameter(timer.GPU_DISJOINT_EXT)) !== 0) return null;
      if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) === true) {
        this.lastElapsedMs = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
        return this.lastElapsedMs;
      }
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    return this.lastElapsedMs;
  }

  public readCells(): Uint32Array {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, this.quantizeFbo); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, SCREEN_COLS, SCREEN_ROWS, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.cellBytes); return this.cellBytes;
  }

  public readDutyMask(): Uint8Array {
    const gl = this.gl, output = this.dutyBytes;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dutyFbo); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, this.dutyWidth, this.dutyHeight, gl.RED_INTEGER, gl.UNSIGNED_BYTE, output); return output;
  }

  /**
   * Upload the Round 12 full-resolution pressure field.
   *
   * The WebGL2 fallback has no compute pass, so the fragment shader evaluates
   * the identical scratch formula from the same field the WebGPU sidecar uses.
   */
  public uploadAcousticPressure(field: Float32Array): void {
    if (this.disposed) return;
    const count = FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT;
    if (field.length < count) throw new RangeError("Acoustic pressure field must cover the whole FDTD grid");
    const gl = this.gl;
    if (field.length === count) this.pressureBytes.set(field);
    else this.pressureBytes.set(field.subarray(0, count));
    gl.bindTexture(gl.TEXTURE_2D, this.pressure);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FDTD_GRID_WIDTH, FDTD_GRID_HEIGHT, gl.RED, gl.FLOAT, this.pressureBytes);
  }

  /**
   * Round 12 acoustic-wear statistics.
   *
   * The scratch mask is rendered into a 256x128 target and read back, so the
   * WebGL2 fallback reports the same numbers as the WebGPU sidecar: the count
   * of non-silent cells, the peak scratch and the mean scratch.
   */
  public readAcousticWearStats(): { nonzero: number; max: number; mean: number } {
    const gl = this.gl;
    if (this.disposed) return { nonzero: 0, max: 0, mean: 0 };
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scratchFbo);
    gl.viewport(0, 0, SCREEN_COLS, SCREEN_ROWS);
    gl.useProgram(this.renderProgram);
    this.bind(this.renderProgram, "atlas", this.atlas, 0, gl.TEXTURE_2D_ARRAY);
    this.bind(this.renderProgram, "cells", this.cells, 1);
    this.bind(this.renderProgram, "wear_cells", this.wear, 2);
    this.bind(this.renderProgram, "paper_ink", this.pigment, 3);
    this.bind(this.renderProgram, "glyph_lut", this.lut, 4);
    this.bind(this.renderProgram, "acoustic_pressure", this.pressure, 5);
    this.uniform2i(this.renderProgram, "acoustic_grid", FDTD_GRID_WIDTH, FDTD_GRID_HEIGHT);
    this.uniform(this.renderProgram, "wear_coc_t", this.lastAcoustic?.cocT ?? 0);
    this.uniform(this.renderProgram, "wear_envelope", this.lastAcoustic?.impulseEnvelope ?? 0);
    this.uniform(this.renderProgram, "wear_intensity", this.lastAcoustic?.intensity ?? 1);
    this.uniform(this.renderProgram, "wear_threshold", this.lastAcoustic?.pressureThreshold ?? 2e-4);
    this.uniform(this.renderProgram, "wear_pixel_size", this.lastAcoustic?.pixelSize ?? 1);
    this.uniformUint(this.renderProgram, "wear_salt", this.lastAcoustic?.salt ?? 0x6d2b79f5);
    this.uniform(this.renderProgram, "scratch_mask_mode", 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.uniform(this.renderProgram, "scratch_mask_mode", 0);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, SCREEN_COLS, SCREEN_ROWS, gl.RGBA, gl.UNSIGNED_BYTE, this.scratchBytes);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.check("scratch readback");
    let nonzero = 0;
    let max = 0;
    let sum = 0;
    for (let cell = 0; cell < SCREEN_COLS * SCREEN_ROWS; cell += 1) {
      const value = (this.scratchBytes[cell * 4] ?? 0) / 255;
      if (value > 0) nonzero += 1;
      if (value > max) max = value;
      sum += value;
    }
    return { nonzero, max, mean: sum / (SCREEN_COLS * SCREEN_ROWS) };
  }

  public uploadAtlasLayer(layer: number, pixels: Uint8Array): void {
    if (this.disposed || layer < 0 || layer >= 6) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      0,
      0,
      layer,
      this.atlasWidth,
      this.atlasHeight,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels,
    );
  }

  public dispose(): void {
    if (this.disposed) return;
    const gl = this.gl;
    for (const texture of [this.source, this.lut, this.buckets, this.cells, this.wear, this.atlas, this.pigment, this.color, this.duty, this.pressure, this.scratch]) gl.deleteTexture(texture);
    gl.deleteProgram(this.quantizeProgram); gl.deleteProgram(this.renderProgram); gl.deleteProgram(this.dutyProgram); gl.deleteFramebuffer(this.quantizeFbo); gl.deleteFramebuffer(this.renderFbo); gl.deleteFramebuffer(this.dutyFbo); gl.deleteFramebuffer(this.scratchFbo); gl.deleteVertexArray(this.vao);
    for (const q of this.queryPool) if (q !== null) gl.deleteQuery(q);
    this.pendingQuery = null;
    this.disposed = true;
  }
}
