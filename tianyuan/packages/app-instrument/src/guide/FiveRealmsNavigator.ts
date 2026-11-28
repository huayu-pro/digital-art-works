import {
  EXHIBITION_REALM_COUNT,
  EXHIBITION_REALM_LOG10,
  nearestExhibitionRealm,
} from "@tianyuan/shared-abi";
import { RealmFlightDirector, type RealmFlightSnapshot } from "./RealmFlightDirector.ts";

/**
 * Round 13 five-realm navigator: the single owner of scale transitions.
 *
 * Free wheel input feeds `observeScale`, which adopts the nearest curated
 * realm once the 650 ms lock has elapsed. An explicit bookmark feeds
 * `requestRealm`, which delegates the moving camera to `RealmFlightDirector`.
 * Interrupting a flight keeps the continuous scale on screen and re-derives
 * the nearest realm without announcing an arrival.
 */

export const REALM_SWITCH_LOCK_MS = 650;

export interface NavigatorSnapshot {
  realm: number;
  targetRealm: number;
  flightActive: boolean;
  arrivalSerial: number;
  lastTransitionMs: number;
  lastScaleLog10: number;
  lastArrivalExplicit: boolean;
  flight: RealmFlightSnapshot;
}

export type ScaleReader = () => number;
export type ScaleWriter = (log10: number) => void;

export class FiveRealmsNavigator {
  private realm = 0;
  private target = 0;
  private lastTransitionMs = -Infinity;
  private lastScaleLog10 = 0;
  private arrivedSerial = 0;
  private arrivalExplicit = false;
  private readonly flightDirector = new RealmFlightDirector();
  private readonly readScale: ScaleReader;
  private readonly snapshotState: NavigatorSnapshot;

  public constructor(readScale: ScaleReader) {
    this.readScale = readScale;
    this.lastScaleLog10 = readScale();
    this.realm = nearestExhibitionRealm(this.lastScaleLog10);
    this.target = this.realm;
    this.snapshotState = {
      realm: this.realm,
      targetRealm: this.target,
      flightActive: false,
      arrivalSerial: 0,
      lastTransitionMs: this.lastTransitionMs,
      lastScaleLog10: this.lastScaleLog10,
      lastArrivalExplicit: false,
      flight: this.flightDirector.snapshot(),
    };
  }

  public get currentRealm(): number {
    return this.realm;
  }

  public get targetRealm(): number {
    return this.target;
  }

  public get flightActive(): boolean {
    return this.flightDirector.isActive;
  }

  public get arrivalSerial(): number {
    return this.arrivedSerial;
  }

  public get lastArrivalExplicit(): boolean {
    return this.arrivalExplicit;
  }

  /**
   * Begins a bookmark flight. Returns false when the request is a no-op
   * (already in that realm and not flying).
   */
  public requestRealm(realm: number, nowMs: number): boolean {
    if (!Number.isInteger(realm) || realm < 0 || realm >= EXHIBITION_REALM_COUNT) return false;
    const from = this.readScale();
    this.lastScaleLog10 = from;
    if (!this.flightDirector.isActive && realm === this.realm) return false;
    this.target = realm;
    this.flightDirector.begin(from, realm, nowMs);
    return true;
  }

  /**
   * Adopts the nearest curated realm when free navigation crosses a boundary
   * outside the lock. Returns the new realm, or -1 when nothing changed.
   */
  public observeScale(log10: number, nowMs: number): number {
    this.lastScaleLog10 = log10;
    if (this.flightDirector.isActive) return -1;
    if (nowMs - this.lastTransitionMs < REALM_SWITCH_LOCK_MS) return -1;
    const nearest = nearestExhibitionRealm(log10);
    if (nearest === this.realm) return -1;
    this.realm = nearest;
    this.target = nearest;
    this.lastTransitionMs = nowMs;
    this.arrivedSerial += 1;
    this.arrivalExplicit = false;
    return nearest;
  }

  /** Cancels a flight, keeping the displayed continuous scale and re-deriving the realm. */
  public interrupt(nowMs: number): boolean {
    const scale = this.readScale();
    this.lastScaleLog10 = scale;
    const wasActive = this.flightDirector.interrupt();
    if (!wasActive) return false;
    this.realm = nearestExhibitionRealm(scale);
    this.target = this.realm;
    this.lastTransitionMs = nowMs;
    return true;
  }

  /**
   * Adopts an externally restored scale (Polyglot cold restore, Time Travel)
   * without animating or announcing an arrival.
   */
  public adoptScale(log10: number, nowMs: number): number {
    this.flightDirector.interrupt();
    this.lastScaleLog10 = log10;
    this.realm = nearestExhibitionRealm(log10);
    this.target = this.realm;
    this.lastTransitionMs = nowMs;
    return this.realm;
  }

  /**
   * Advances the flight. Returns the arrived realm on its single arrival
   * frame, otherwise -1. `apply` is the only scale writer during a flight.
   */
  public update(nowMs: number, apply: ScaleWriter): number {
    const arrived = this.flightDirector.update(nowMs, (log10) => {
      this.lastScaleLog10 = log10;
      apply(log10);
    });
    if (arrived < 0) return -1;
    this.lastScaleLog10 = EXHIBITION_REALM_LOG10[arrived] ?? this.lastScaleLog10;
    this.realm = arrived;
    this.target = arrived;
    this.lastTransitionMs = nowMs;
    this.arrivedSerial += 1;
    this.arrivalExplicit = true;
    return arrived;
  }

  public snapshot(out: NavigatorSnapshot = this.snapshotState): NavigatorSnapshot {
    out.realm = this.realm;
    out.targetRealm = this.target;
    out.flightActive = this.flightDirector.isActive;
    out.arrivalSerial = this.arrivedSerial;
    out.lastTransitionMs = this.lastTransitionMs;
    out.lastScaleLog10 = this.lastScaleLog10;
    out.lastArrivalExplicit = this.arrivalExplicit;
    this.flightDirector.snapshot(out.flight);
    return out;
  }
}
