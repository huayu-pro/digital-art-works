import {
  PERCEPTION_F32,
  PERCEPTION_I32,
  PERCEPTION_SAB_BYTES,
  encodeQ4_12Signed,
} from "@tianyuan/shared-abi";

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface KooimaScreenPlane {
  /** Bottom-left corner of the physical/virtual screen in world coordinates. */
  readonly pa: Vec3;
  /** Bottom-right corner of the physical/virtual screen in world coordinates. */
  readonly pb: Vec3;
  /** Top-left corner of the physical/virtual screen in world coordinates. */
  readonly pc: Vec3;
}

export interface KooimaProjectionResult {
  /** Column-major 4x4 projection * view-rotation * eye-translation matrix. */
  readonly matrix: Float32Array;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly distanceToScreen: number;
}

export interface OneEuroOptions {
  readonly minCutoff?: number;
  readonly beta?: number;
  readonly dCutoff?: number;
}

function lowPassAlpha(cutoffHz: number, dtSec: number): number {
  const tau = 1.0 / (2.0 * Math.PI * Math.max(1e-4, cutoffHz));
  return 1.0 / (1.0 + tau / Math.max(1e-5, dtSec));
}

/**
 * Casiez et al. (2012) One-Euro adaptive low-pass filter.
 * Zero heap allocations per sample.
 */
export class OneEuroFilter {
  public readonly minCutoff: number;
  public readonly beta: number;
  public readonly dCutoff: number;

  private initialized = false;
  private xHat = 0;
  private dxHat = 0;
  private lastTimeSec = 0;

  public constructor(options: OneEuroOptions = {}) {
    this.minCutoff = options.minCutoff ?? 1.0;
    this.beta = options.beta ?? 0.05;
    this.dCutoff = options.dCutoff ?? 1.0;
  }

  public reset(value = 0): void {
    this.initialized = false;
    this.xHat = value;
    this.dxHat = 0;
    this.lastTimeSec = 0;
  }

  public get value(): number {
    return this.xHat;
  }

  public get velocity(): number {
    return this.dxHat;
  }

  public filter(x: number, timestampSec: number): number {
    if (!Number.isFinite(x)) return this.xHat;
    if (!this.initialized) {
      this.initialized = true;
      this.xHat = x;
      this.dxHat = 0;
      this.lastTimeSec = timestampSec;
      return x;
    }

    const dt = Math.max(1e-4, timestampSec - this.lastTimeSec);
    this.lastTimeSec = timestampSec;

    const dx = (x - this.xHat) / dt;
    const alphaD = lowPassAlpha(this.dCutoff, dt);
    this.dxHat = alphaD * dx + (1.0 - alphaD) * this.dxHat;

    const cutoff = this.minCutoff + this.beta * Math.abs(this.dxHat);
    const alpha = lowPassAlpha(cutoff, dt);
    this.xHat = alpha * x + (1.0 - alpha) * this.xHat;
    return this.xHat;
  }
}

/**
 * Three-axis independent One-Euro filter (`minCutoff=1.0, beta=0.05` by default).
 */
export class Vec3OneEuroFilter {
  public readonly fx: OneEuroFilter;
  public readonly fy: OneEuroFilter;
  public readonly fz: OneEuroFilter;

  public constructor(options: OneEuroOptions = {}) {
    const opts = {
      minCutoff: options.minCutoff ?? 1.0,
      beta: options.beta ?? 0.05,
      dCutoff: options.dCutoff ?? 1.0,
    };
    this.fx = new OneEuroFilter(opts);
    this.fy = new OneEuroFilter(opts);
    this.fz = new OneEuroFilter(opts);
  }

  public reset(x = 0, y = 0, z = 0): void {
    this.fx.reset(x);
    this.fy.reset(y);
    this.fz.reset(z);
  }

  public filterInto(
    x: number,
    y: number,
    z: number,
    timestampSec: number,
    outPos: Float32Array,
    outVel?: Float32Array,
  ): void {
    outPos[0] = this.fx.filter(x, timestampSec);
    outPos[1] = this.fy.filter(y, timestampSec);
    outPos[2] = this.fz.filter(z, timestampSec);
    if (outVel !== undefined) {
      outVel[0] = this.fx.velocity;
      outVel[1] = this.fy.velocity;
      outVel[2] = this.fz.velocity;
    }
  }
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(v: Vec3): Vec3 {
  const inv = 1.0 / Math.max(1e-8, Math.hypot(v.x, v.y, v.z));
  return { x: v.x * inv, y: v.y * inv, z: v.z * inv };
}

/**
 * Robert Kooima (2009) Generalized Off-Axis Perspective Projection Matrix.
 * Computes `P_offaxis * M^T * T(-pe)` in column-major order.
 * Supports WebGPU `[0, 1]` NDC depth (`depthZeroToOne = true`) and OpenGL `[-1, 1]`.
 */
export function computeKooimaProjection(
  screen: KooimaScreenPlane,
  eye: Vec3,
  near = 0.05,
  far = 100.0,
  depthZeroToOne = true,
  outMatrix = new Float32Array(16),
): KooimaProjectionResult {
  const vr = norm3(sub3(screen.pb, screen.pa));
  const vu = norm3(sub3(screen.pc, screen.pa));
  const vn = norm3(cross3(vr, vu));

  const va = sub3(screen.pa, eye);
  const vb = sub3(screen.pb, eye);
  const vc = sub3(screen.pc, eye);

  const d = Math.max(1e-4, -dot3(va, vn));
  const nOverD = near / d;

  const left = dot3(vr, va) * nOverD;
  const right = dot3(vr, vb) * nOverD;
  const bottom = dot3(vu, va) * nOverD;
  const top = dot3(vu, vc) * nOverD;

  const invRL = 1.0 / Math.max(1e-7, right - left);
  const invTB = 1.0 / Math.max(1e-7, top - bottom);
  const invFN = 1.0 / Math.max(1e-7, far - near);

  // Off-axis perspective matrix P (column-major)
  const p00 = 2.0 * near * invRL;
  const p11 = 2.0 * near * invTB;
  const p02 = (right + left) * invRL;
  const p12 = (top + bottom) * invTB;
  const p22 = depthZeroToOne ? -far * invFN : -(far + near) * invFN;
  const p23 = depthZeroToOne ? -far * near * invFN : -2.0 * far * near * invFN;

  // M^T rows are vr, vu, vn. Compute P * M^T (3x3 upper + col 2/3)
  const m00 = p00 * vr.x + p02 * vn.x;
  const m01 = p00 * vr.y + p02 * vn.y;
  const m02 = p00 * vr.z + p02 * vn.z;

  const m10 = p11 * vu.x + p12 * vn.x;
  const m11 = p11 * vu.y + p12 * vn.y;
  const m12 = p11 * vu.z + p12 * vn.z;

  const m20 = p22 * vn.x;
  const m21 = p22 * vn.y;
  const m22 = p22 * vn.z;

  const m30 = -vn.x;
  const m31 = -vn.y;
  const m32 = -vn.z;

  // Multiply by T(-eye)
  outMatrix[0] = m00;
  outMatrix[1] = m10;
  outMatrix[2] = m20;
  outMatrix[3] = m30;

  outMatrix[4] = m01;
  outMatrix[5] = m11;
  outMatrix[6] = m21;
  outMatrix[7] = m31;

  outMatrix[8] = m02;
  outMatrix[9] = m12;
  outMatrix[10] = m22;
  outMatrix[11] = m32;

  outMatrix[12] = -(m00 * eye.x + m01 * eye.y + m02 * eye.z);
  outMatrix[13] = -(m10 * eye.x + m11 * eye.y + m12 * eye.z);
  outMatrix[14] = -(m20 * eye.x + m21 * eye.y + m22 * eye.z) + p23;
  outMatrix[15] = -(m30 * eye.x + m31 * eye.y + m32 * eye.z);

  return {
    matrix: outMatrix,
    left,
    right,
    bottom,
    top,
    distanceToScreen: d,
  };
}

/**
 * Estimate 3D eye center in meters relative to screen center from MediaPipe FaceLandmarker
 * normalized landmarks (indices 33 = left eye outer, 263 = right eye outer, 1 = nose tip).
 */
export function estimateEyeFromFaceLandmarks(
  landmarks: readonly { readonly x: number; readonly y: number; readonly z?: number }[],
): Vec3 | null {
  const leftOuter = landmarks[33];
  const rightOuter = landmarks[263];
  if (!leftOuter || !rightOuter) return null;
  const dx = rightOuter.x - leftOuter.x;
  const dy = rightOuter.y - leftOuter.y;
  const span = Math.hypot(dx, dy);
  if (span < 1e-4) return null;
  const cx = 0.5 * (leftOuter.x + rightOuter.x);
  const cy = 0.5 * (leftOuter.y + rightOuter.y);
  // Mirror horizontally for webcam perspective, physical IOD ~ 0.063m at focal ~ 1.15
  const zMeters = Math.max(0.25, Math.min(1.5, 0.11 / span));
  const xMeters = (0.5 - cx) * zMeters * 0.9;
  const yMeters = (0.5 - cy) * zMeters * 0.7;
  return { x: xMeters, y: yMeters, z: zMeters };
}

export type PerceptionStatus = "idle" | "starting" | "active" | "degraded";

export interface KooimaTrackerOptions {
  readonly modelAssetPath?: string;
  readonly wasmRoot?: string;
  readonly minCutoff?: number;
  readonly beta?: number;
  readonly screenHalfWidth?: number;
  readonly screenHalfHeight?: number;
  readonly neutralEyeZ?: number;
  readonly onStatusChanged?: (status: PerceptionStatus, reason?: string) => void;
}

export interface HeadPoseSample {
  readonly active: boolean;
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  readonly headDxQ412: number;
  readonly headDyQ412: number;
  readonly headDzQ412: number;
  readonly confidence: number;
  readonly matrix: Float32Array;
}

/**
 * Main-thread coordinator for 100% local offline MediaPipe FaceLandmarker (WebGPU Delegate, 30Hz)
 * running in an isolated Web Worker, 60Hz One-Euro interpolation, and Robert Kooima
 * generalized off-axis perspective projection.
 */
export class KooimaHeadTracker {
  private readonly options: KooimaTrackerOptions;
  private readonly sab: SharedArrayBuffer;
  private readonly sabI32: Int32Array;
  private readonly sabF32: Float32Array;
  private readonly projMatrix = new Float32Array(16);
  private readonly screenPlane: KooimaScreenPlane;
  private readonly neutralZ: number;

  private worker: Worker | null = null;
  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private pumpTimer: ReturnType<typeof setInterval> | null = null;
  private status: PerceptionStatus = "idle";
  private lastReason = "";

  // Zero-alloc cached sample
  private currentEyeX = 0;
  private currentEyeY = 0;
  private currentEyeZ: number;
  private currentConfidence = 0;

  public constructor(options: KooimaTrackerOptions = {}) {
    this.options = options;
    this.neutralZ = options.neutralEyeZ ?? 0.6;
    this.currentEyeZ = this.neutralZ;
    const hw = options.screenHalfWidth ?? 0.3;
    const hh = options.screenHalfHeight ?? 0.17;
    this.screenPlane = {
      pa: { x: -hw, y: -hh, z: 0 },
      pb: { x: hw, y: -hh, z: 0 },
      pc: { x: -hw, y: hh, z: 0 },
    };

    this.sab =
      typeof SharedArrayBuffer !== "undefined"
        ? new SharedArrayBuffer(PERCEPTION_SAB_BYTES)
        : (new ArrayBuffer(PERCEPTION_SAB_BYTES) as unknown as SharedArrayBuffer);
    this.sabI32 = new Int32Array(this.sab);
    this.sabF32 = new Float32Array(this.sab);
    this.sabF32[PERCEPTION_F32.EYE_Z] = this.neutralZ;
    computeKooimaProjection(
      this.screenPlane,
      { x: 0, y: 0, z: this.neutralZ },
      0.05,
      100.0,
      true,
      this.projMatrix,
    );
  }

  public get currentStatus(): PerceptionStatus {
    return this.status;
  }

  public get statusReason(): string {
    return this.lastReason;
  }

  public get sharedBuffer(): SharedArrayBuffer {
    return this.sab;
  }

  private setStatus(status: PerceptionStatus, reason = ""): void {
    this.status = status;
    this.lastReason = reason;
    this.options.onStatusChanged?.(status, reason);
  }

  /**
   * Explicitly enable webcam head tracking.
   * NEVER called automatically; requires `{ userGesture: true }` and silently degrades on denial/absence.
   */
  public async enable(opts: { readonly userGesture: boolean }): Promise<PerceptionStatus> {
    if (!opts.userGesture) {
      this.setStatus("degraded", "explicit user gesture required");
      return this.status;
    }
    if (this.status === "active" || this.status === "starting") {
      return this.status;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      this.setStatus("degraded", "mediaDevices.getUserMedia unavailable");
      return this.status;
    }

    this.setStatus("starting");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 } },
        audio: false,
      });
    } catch (err) {
      this.setStatus(
        "degraded",
        err instanceof Error ? err.message : "camera permission denied",
      );
      return this.status;
    }

    try {
      this.spawnWorker();
      if (typeof document !== "undefined") {
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = this.stream;
        await video.play().catch(() => undefined);
        this.videoEl = video;

        // 30 Hz frame pump to Worker via transferable ImageBitmap
        let busy = false;
        this.pumpTimer = setInterval(() => {
          if (busy || !this.worker || !this.videoEl || this.videoEl.readyState < 2) return;
          busy = true;
          void createImageBitmap(this.videoEl)
            .then((bitmap) => {
              this.worker?.postMessage(
                { type: "frame", bitmap, timestampMs: performance.now() },
                [bitmap],
              );
            })
            .catch(() => undefined)
            .finally(() => {
              busy = false;
            });
        }, 33);
      }
      this.setStatus("active");
    } catch (err) {
      this.disable();
      this.setStatus(
        "degraded",
        err instanceof Error ? err.message : "head tracking worker init failed",
      );
    }
    return this.status;
  }

  /**
   * Spawn only the Worker (without opening a physical camera) for synthetic/offline 60Hz pose testing.
   */
  public spawnWorker(): void {
    if (this.worker !== null || typeof Worker === "undefined") return;
    const worker = new Worker(new URL("./headTrackWorker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (ev: MessageEvent<{ readonly type: string; readonly reason?: string }>) => {
      if (ev.data?.type === "degraded") {
        this.lastReason = ev.data.reason ?? "worker degraded";
      }
    };
    worker.postMessage({
      type: "init",
      sab: this.sab,
      minCutoff: this.options.minCutoff ?? 1.0,
      beta: this.options.beta ?? 0.05,
      modelAssetPath: this.options.modelAssetPath ?? "/models/face_landmarker.task",
      wasmRoot: this.options.wasmRoot ?? "",
    });
    this.worker = worker;
  }

  /** Push a synthetic pose sample (useful in E2E/CI without webcam hardware). */
  public pushSyntheticPose(x: number, y: number, z: number, timestampMs: number): void {
    if (this.worker !== null) {
      this.worker.postMessage({ type: "synthetic_pose", x, y, z, timestampMs });
    } else {
      const seq0 = Atomics.load(this.sabI32, PERCEPTION_I32.SEQ);
      Atomics.store(this.sabI32, PERCEPTION_I32.SEQ, (seq0 + 1) | 0);
      this.sabI32[PERCEPTION_I32.STATUS] = 1;
      this.sabI32[PERCEPTION_I32.TIMESTAMP_LO] = timestampMs >>> 0;
      this.sabF32[PERCEPTION_F32.EYE_X] = x;
      this.sabF32[PERCEPTION_F32.EYE_Y] = y;
      this.sabF32[PERCEPTION_F32.EYE_Z] = z;
      this.sabF32[PERCEPTION_F32.VEL_X] = 0;
      this.sabF32[PERCEPTION_F32.VEL_Y] = 0;
      this.sabF32[PERCEPTION_F32.VEL_Z] = 0;
      this.sabF32[PERCEPTION_F32.CONFIDENCE] = 1;
      Atomics.store(this.sabI32, PERCEPTION_I32.SEQ, (seq0 + 2) | 0);
    }
    if (this.status !== "active") {
      this.setStatus("active", "synthetic");
    }
  }

  /**
   * Zero-allocation 60Hz read & velocity-damped interpolation from the 30Hz Worker SAB,
   * updating the Robert Kooima off-axis projection matrix and MMIO Q4.12 offsets.
   */
  public sample60Hz(nowMs = performance.now()): HeadPoseSample {
    let x = 0;
    let y = 0;
    let z = this.neutralZ;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let conf = 0;
    let ts = nowMs;
    let workerStatus = 0;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const s0 = Atomics.load(this.sabI32, PERCEPTION_I32.SEQ);
      if ((s0 & 1) !== 0) continue;
      workerStatus = this.sabI32[PERCEPTION_I32.STATUS] ?? 0;
      ts = this.sabI32[PERCEPTION_I32.TIMESTAMP_LO] ?? nowMs;
      x = this.sabF32[PERCEPTION_F32.EYE_X] ?? 0;
      y = this.sabF32[PERCEPTION_F32.EYE_Y] ?? 0;
      z = this.sabF32[PERCEPTION_F32.EYE_Z] ?? this.neutralZ;
      vx = this.sabF32[PERCEPTION_F32.VEL_X] ?? 0;
      vy = this.sabF32[PERCEPTION_F32.VEL_Y] ?? 0;
      vz = this.sabF32[PERCEPTION_F32.VEL_Z] ?? 0;
      conf = this.sabF32[PERCEPTION_F32.CONFIDENCE] ?? 0;
      const s1 = Atomics.load(this.sabI32, PERCEPTION_I32.SEQ);
      if (s0 === s1) break;
    }

    const active = this.status === "active" && (workerStatus !== 0 || conf > 0);
    if (active) {
      // Bounded 30Hz -> 60Hz forward velocity prediction (max 25ms)
      const dtSec = Math.max(0, Math.min(0.025, (nowMs - ts) * 0.001));
      this.currentEyeX = Math.max(-0.45, Math.min(0.45, x + vx * dtSec * 0.5));
      this.currentEyeY = Math.max(-0.35, Math.min(0.35, y + vy * dtSec * 0.5));
      this.currentEyeZ = Math.max(0.25, Math.min(1.5, z + vz * dtSec * 0.5));
      this.currentConfidence = conf;
    } else {
      this.currentEyeX = 0;
      this.currentEyeY = 0;
      this.currentEyeZ = this.neutralZ;
      this.currentConfidence = 0;
    }

    computeKooimaProjection(
      this.screenPlane,
      { x: this.currentEyeX, y: this.currentEyeY, z: this.currentEyeZ },
      0.05,
      100.0,
      true,
      this.projMatrix,
    );

    return {
      active,
      eyeX: this.currentEyeX,
      eyeY: this.currentEyeY,
      eyeZ: this.currentEyeZ,
      headDxQ412: encodeQ4_12Signed(this.currentEyeX),
      headDyQ412: encodeQ4_12Signed(this.currentEyeY),
      headDzQ412: encodeQ4_12Signed(this.currentEyeZ - this.neutralZ),
      confidence: this.currentConfidence,
      matrix: this.projMatrix,
    };
  }

  public disable(): void {
    if (this.pumpTimer !== null) {
      clearInterval(this.pumpTimer);
      this.pumpTimer = null;
    }
    if (this.videoEl !== null) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    if (this.stream !== null) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.worker !== null) {
      this.worker.terminate();
      this.worker = null;
    }
    this.setStatus("idle");
  }
}
