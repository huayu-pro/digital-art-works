import {
  SCALE_LOG10_MAX,
  SCALE_LOG10_MIN,
  SCALE_LOG10_STOPS,
  SCALE_LOG10_STOP_COUNT,
  encodeQ8_8Signed,
  nearestScaleStopIndex,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";
import type { ScaleRenormalizer } from "@tianyuan/gpu-physics";

/**
 * Round 12 SO(4) camera controller.
 *
 * Owns yaw/pitch/pan and the 18-stop scale index in one pre-allocated
 * `Float32Array`, then writes the six SO(4) plane angles into the renormalizer.
 * Snapshot/restore exist for E2E and Time Travel; transient DOM gestures are
 * never captured. No method allocates in the steady state.
 */

export const CAMERA_STATE_WORDS = 9;
export const CAMERA_ORBIT_SENSITIVITY = 0.005;
export const CAMERA_PAN_SENSITIVITY = 0.0025;
export const CAMERA_ZOOM_STEP = 0.001;
export const CAMERA_PITCH_LIMIT = Math.PI / 2 - 0.08;

// State layout.
const YAW = 0;
const PITCH = 1;
const PAN_X = 2;
const PAN_Y = 3;
const SCALE_INDEX = 4;
const SCALE_LOG10 = 5;
const FOV_Y = 6;
const OMEGA_TIME_SCALE = 7;
const W_SLICE_BIAS = 8;

export interface CameraViewMetrics {
  readonly width: number;
  readonly height: number;
}

export interface CameraParams {
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  fovYRad: number;
  omegaTimeScale: number;
  wSliceBias: number;
}

export interface CameraAnchor {
  /** Pointer offset from the viewport centre, in screen cells. */
  readonly offsetXCell: number;
  readonly offsetYCell: number;
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** World units per screen cell at a given `10^log10` scale. */
export function worldPerCell(log10Scale: number): number {
  return Math.pow(10, log10Scale);
}

/** `anchorWorld = centerWorld + offsetCells * oldScale`. */
export function anchorWorld(
  centerX: number,
  centerY: number,
  anchor: CameraAnchor,
  log10Scale: number,
): { x: number; y: number } {
  const unit = worldPerCell(log10Scale);
  return { x: centerX + anchor.offsetXCell * unit, y: centerY + anchor.offsetYCell * unit };
}

/** `centerWorld' = anchorWorld - offsetCells * newScale`. */
export function centerAfterZoom(
  anchorX: number,
  anchorY: number,
  anchor: CameraAnchor,
  newLog10Scale: number,
): { x: number; y: number } {
  const unit = worldPerCell(newLog10Scale);
  return { x: anchorX - anchor.offsetXCell * unit, y: anchorY - anchor.offsetYCell * unit };
}

export class So4CameraController {
  private readonly state = new Float32Array(CAMERA_STATE_WORDS);
  private readonly so4Angles = new Float32Array(6);
  private readonly cameraPos: [number, number, number] = [0, 0.35, 3.6];
  private readonly cameraTarget: [number, number, number] = [0, 0, 0];
  private readonly params: CameraParams = {
    cameraPos: this.cameraPos,
    cameraTarget: this.cameraTarget,
    fovYRad: 0.85,
    omegaTimeScale: 1,
    wSliceBias: 0,
  };

  public constructor(initialLog10Scale = 0) {
    this.state[YAW] = 0;
    this.state[PITCH] = 0;
    this.state[PAN_X] = 0;
    this.state[PAN_Y] = 0;
    this.state[SCALE_LOG10] = clamp(initialLog10Scale, SCALE_LOG10_MIN, SCALE_LOG10_MAX);
    this.state[SCALE_INDEX] = nearestScaleStopIndex(this.state[SCALE_LOG10]!);
    this.state[FOV_Y] = 0.85;
    this.state[OMEGA_TIME_SCALE] = 1;
    this.state[W_SLICE_BIAS] = 0;
    this.syncSo4Angles();
  }

  public get yaw(): number {
    return this.state[YAW]!;
  }
  public get pitch(): number {
    return this.state[PITCH]!;
  }
  public get scaleIndex(): number {
    return this.state[SCALE_INDEX]!;
  }
  public get scaleLog10(): number {
    return this.state[SCALE_LOG10]!;
  }

  private syncSo4Angles(): void {
    const yaw = this.state[YAW]!;
    const pitch = this.state[PITCH]!;
    // xy, xz, xw, yz, yw, zw
    this.so4Angles[0] = wrapAngle(yaw);
    this.so4Angles[1] = wrapAngle(pitch);
    this.so4Angles[2] = wrapAngle(yaw * 0.5);
    this.so4Angles[3] = wrapAngle(pitch * 0.5);
    this.so4Angles[4] = wrapAngle(yaw * 0.25);
    this.so4Angles[5] = wrapAngle(pitch * 0.25);
  }

  /** Orbit by a pixel delta. Yaw wraps, pitch is clamped away from gimbal lock. */
  public orbit(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.state[YAW] = wrapAngle(this.state[YAW]! + dx * CAMERA_ORBIT_SENSITIVITY);
    this.state[PITCH] = clamp(
      this.state[PITCH]! + dy * CAMERA_ORBIT_SENSITIVITY,
      -CAMERA_PITCH_LIMIT,
      CAMERA_PITCH_LIMIT,
    );
    this.syncSo4Angles();
  }

  /** Pan by a pixel delta, compensated by the current world scale. */
  public pan(dx: number, dy: number, view: CameraViewMetrics): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const height = Math.max(1, view.height);
    const worldPerPixel = worldPerCell(this.state[SCALE_LOG10]!) / height;
    this.state[PAN_X] = this.state[PAN_X]! + dx * worldPerPixel;
    this.state[PAN_Y] = this.state[PAN_Y]! - dy * worldPerPixel;
    // zw / yw follow the pan, and the w-slice bias tracks vertical pan.
    this.so4Angles[5] = wrapAngle(this.state[PAN_X]! * 0.01);
    this.so4Angles[4] = wrapAngle(this.state[PAN_Y]! * 0.01);
    this.state[W_SLICE_BIAS] = clamp(this.state[PAN_Y]! * 0.5, -2, 2);
  }

  /** Wheel zoom: exponent only, fixed `deltaY * 0.001` step, no DOM dependency. */
  public zoomWheel(deltaY: number): number {
    if (!Number.isFinite(deltaY)) return this.state[SCALE_LOG10]!;
    return this.addLog10Scale(deltaY * CAMERA_ZOOM_STEP);
  }

  /** Free navigation: add a decade delta without snapping to an R12 stop. */
  public addLog10Scale(deltaDecades: number): number {
    if (!Number.isFinite(deltaDecades)) return this.state[SCALE_LOG10]!;
    const next = clamp(this.state[SCALE_LOG10]! + deltaDecades, SCALE_LOG10_MIN, SCALE_LOG10_MAX);
    this.state[SCALE_LOG10] = next;
    this.state[SCALE_INDEX] = nearestScaleStopIndex(next);
    return next;
  }

  /**
   * Round 13 realm flight: write one continuous log10 value without snapping
   * to the 18 discrete stops. The index only follows for diagnostics.
   */
  public setContinuousLog10Scale(log10Scale: number): number {
    if (!Number.isFinite(log10Scale)) return this.state[SCALE_LOG10]!;
    const next = clamp(log10Scale, SCALE_LOG10_MIN, SCALE_LOG10_MAX);
    this.state[SCALE_LOG10] = next;
    this.state[SCALE_INDEX] = nearestScaleStopIndex(next);
    return next;
  }

  /**
   * Snap to an 18-stop scale target and keep the world point under the anchor
   * fixed. Returns the new continuous log10 scale.
   */
  public zoomAt(deltaIndex: number, anchor: CameraAnchor): number {
    const oldLog = this.state[SCALE_LOG10]!;
    const current = clamp(Math.round(this.state[SCALE_INDEX]!), 0, SCALE_LOG10_STOP_COUNT - 1);
    const target = clamp(current + Math.trunc(deltaIndex), 0, SCALE_LOG10_STOP_COUNT - 1);
    const newLog = SCALE_LOG10_STOPS[target]!;
    const anchorPoint = anchorWorld(this.state[PAN_X]!, this.state[PAN_Y]!, anchor, oldLog);
    const center = centerAfterZoom(anchorPoint.x, anchorPoint.y, anchor, newLog);
    this.state[PAN_X] = center.x;
    this.state[PAN_Y] = center.y;
    this.state[SCALE_LOG10] = newLog;
    this.state[SCALE_INDEX] = target;
    return newLog;
  }

  /** Apply the current state to the renormalizer (angles + w-slice). */
  public applyToRenormalizer(renormalizer: ScaleRenormalizer): void {
    renormalizer.jumpToLog10Scale(this.state[SCALE_LOG10]!);
    renormalizer.setSo4Angles(this.so4Angles);
    renormalizer.setSo4WSlice(this.state[W_SLICE_BIAS]!);
  }

  /** Write the Q8.8 signed scale word into a RAM view (`0x2008`). */
  public writeScaleWord(ram: Uint16Array, address: number): void {
    ram[address] = encodeQ8_8Signed(this.state[SCALE_LOG10]!);
  }

  /** Adopt a scale word written by the host or VM. */
  public readScaleWord(ram: Uint16Array, address: number): number {
    const log = clamp(q8_8ToFloat(ram[address] ?? 0), SCALE_LOG10_MIN, SCALE_LOG10_MAX);
    this.state[SCALE_LOG10] = log;
    this.state[SCALE_INDEX] = nearestScaleStopIndex(log);
    return log;
  }

  public getSo4Angles(): Float32Array {
    return this.so4Angles;
  }

  /** Reused params object for `MacroSpacePipeline`; fields are updated in place. */
  public getParams(): CameraParams {
    const yaw = this.state[YAW]!;
    const pitch = this.state[PITCH]!;
    const distance = 3.6;
    this.cameraPos[0] = Math.sin(yaw) * Math.cos(pitch) * distance;
    this.cameraPos[1] = Math.sin(pitch) * distance + 0.35;
    this.cameraPos[2] = Math.cos(yaw) * Math.cos(pitch) * distance;
    this.cameraTarget[0] = this.state[PAN_X]!;
    this.cameraTarget[1] = this.state[PAN_Y]!;
    this.cameraTarget[2] = 0;
    this.params.fovYRad = this.state[FOV_Y]!;
    this.params.omegaTimeScale = this.state[OMEGA_TIME_SCALE]!;
    this.params.wSliceBias = this.state[W_SLICE_BIAS]!;
    return this.params;
  }

  public snapshot(out: Float32Array): Float32Array {
    out.set(this.state.subarray(0, Math.min(out.length, CAMERA_STATE_WORDS)));
    return out;
  }

  public restore(snapshot: ArrayLike<number>): void {
    for (let i = 0; i < CAMERA_STATE_WORDS; i += 1) {
      const value = snapshot[i];
      if (value !== undefined && Number.isFinite(value)) this.state[i] = value;
    }
    this.state[PITCH] = clamp(this.state[PITCH]!, -CAMERA_PITCH_LIMIT, CAMERA_PITCH_LIMIT);
    this.state[SCALE_LOG10] = clamp(this.state[SCALE_LOG10]!, SCALE_LOG10_MIN, SCALE_LOG10_MAX);
    this.state[SCALE_INDEX] = clamp(
      Math.round(this.state[SCALE_INDEX]!),
      0,
      SCALE_LOG10_STOP_COUNT - 1,
    );
    this.syncSo4Angles();
  }
}
