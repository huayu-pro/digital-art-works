import { EXHIBITION_REALM_LOG10, encodeQ8_8Signed, q8_8ToFloat } from "@tianyuan/shared-abi";

/**
 * Round 13 realm flight: a smoothstep camera flight between curated
 * `SCALE_LOG10` residence points.
 *
 * Pure clock-driven logic. Every frame it writes one continuous log10 value
 * (never a snapped R12 decade), and on the arrival frame it writes the exact
 * Q8.8 quantization of the target so a second arrival cannot re-fire. The
 * flight advances on the injected wall clock, so a paused VM does not stall it.
 */

export const REALM_FLIGHT_BASE_SEC = 0.85;
export const REALM_FLIGHT_SEC_PER_DECADE = 0.55;
export const REALM_FLIGHT_MAX_SEC = 3.05;

export interface RealmFlightSnapshot {
  realm: number;
  fromLog10: number;
  toLog10: number;
  durationSec: number;
  progress: number;
  active: boolean;
  arrivalSerial: number;
}

/** The exact value a `SCALE_LOG10` write carries after Q8.8 quantization. */
export function quantizeLog10(log10: number): number {
  return q8_8ToFloat(encodeQ8_8Signed(log10));
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

export class RealmFlightDirector {
  private active = false;
  private realm = 0;
  private fromLog10 = 0;
  private toLog10 = 0;
  private durationSec = REALM_FLIGHT_BASE_SEC;
  private startMs = 0;
  private progress = 0;
  private arrivedSerial = 0;
  private readonly snapshotState: RealmFlightSnapshot = {
    realm: 0,
    fromLog10: 0,
    toLog10: 0,
    durationSec: REALM_FLIGHT_BASE_SEC,
    progress: 0,
    active: false,
    arrivalSerial: 0,
  };

  public get isActive(): boolean {
    return this.active;
  }

  public get targetRealm(): number {
    return this.realm;
  }

  public get arrivalSerial(): number {
    return this.arrivedSerial;
  }

  /**
   * Starts (or redirects) a flight. `fromLog10` is the currently displayed
   * scale, so a redirected flight always departs from where the camera is.
   */
  public begin(fromLog10: number, realm: number, nowMs: number): void {
    const target = EXHIBITION_REALM_LOG10[realm];
    if (target === undefined) throw new RangeError(`Realm ${realm} is outside the five exhibitions`);
    this.realm = realm;
    this.fromLog10 = Number.isFinite(fromLog10) ? fromLog10 : target;
    this.toLog10 = target;
    this.durationSec = Math.min(
      REALM_FLIGHT_MAX_SEC,
      REALM_FLIGHT_BASE_SEC + REALM_FLIGHT_SEC_PER_DECADE * Math.min(4, Math.abs(target - this.fromLog10)),
    );
    this.startMs = nowMs;
    this.progress = 0;
    this.active = true;
  }

  /**
   * Advances the flight and writes the current continuous scale through
   * `apply`. Returns the realm on the single arrival frame, otherwise -1.
   */
  public update(nowMs: number, apply: (log10: number) => void): number {
    if (!this.active) return -1;
    const elapsedSec = (nowMs - this.startMs) / 1000;
    const u = clamp01(elapsedSec / this.durationSec);
    this.progress = u;
    if (u >= 1) {
      this.active = false;
      this.progress = 1;
      this.arrivedSerial += 1;
      // Write the value that will be read back from `SCALE_LOG10`, so the
      // next frame cannot detect a residual difference and fire again.
      apply(quantizeLog10(this.toLog10));
      return this.realm;
    }
    const smooth = u * u * (3 - 2 * u);
    apply(this.fromLog10 + (this.toLog10 - this.fromLog10) * smooth);
    return -1;
  }

  /** Cancels the flight without applying the target or announcing arrival. */
  public interrupt(): boolean {
    const wasActive = this.active;
    this.active = false;
    this.progress = 0;
    return wasActive;
  }

  public snapshot(out: RealmFlightSnapshot = this.snapshotState): RealmFlightSnapshot {
    out.realm = this.realm;
    out.fromLog10 = this.fromLog10;
    out.toLog10 = this.toLog10;
    out.durationSec = this.durationSec;
    out.progress = this.progress;
    out.active = this.active;
    out.arrivalSerial = this.arrivedSerial;
    return out;
  }
}
