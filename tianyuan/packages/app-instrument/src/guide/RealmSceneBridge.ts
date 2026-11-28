import { EXHIBITION_REALM_COUNT, So4Shape } from "@tianyuan/shared-abi";
import {
  DEFAULT_DOUBLE_SLIT,
  DEFAULT_SO4_W_SLICE,
  writeDoubleSlitAsciiBarrier,
} from "@tianyuan/gpu-physics";

/**
 * Round 13 realm scene bridge: the one owner of the spatial wall field while
 * navigating the five exhibitions.
 *
 * Each realm gets one preallocated `0x3000..0x5FFF` snapshot. Leaving an
 * initialised realm saves the field; returning restores it, so the quantum
 * double slit never permanently replaces the stele hall and a user-carved
 * wall survives a round trip. The bridge never rewrites the whole field
 * outside these transitions.
 */

export const REALM_FIELD_START = 0x3000;
export const REALM_FIELD_END = 0x6000;
export const REALM_FIELD_WORDS = REALM_FIELD_END - REALM_FIELD_START;

/** GPU settle budgets, consumed one step per frame so the main thread never blocks. */
export const MPM_SETTLE_STEPS = 8;
export const TDSE_SETTLE_STEPS = 6;

export interface RealmScenePorts {
  /** Live TIANYUAN-16 linear memory (`0x0000..0x7FFF`). */
  readonly ram: Uint16Array;
  /** Re-sync optics, FDTD, Continuum and depth strata after a field change. */
  syncSpatialField(): void;
  /** Reset the MLS-MPM dual-material ink scroll (WebGPU only). */
  prepareInk(): void;
  /** Re-seed the double-slit wavepacket (WebGPU only). */
  prepareQuantum(): void;
  /** Apply the per-realm SO(4) shape and w-slice. */
  applySo4(shape: number, wSlice: number): void;
  /** Enable or drop the 巡天 lensing override. */
  setLensingOverride(active: boolean): void;
}

export interface RealmSceneSnapshot {
  realm: number;
  preparedMask: number;
  savedMask: number;
  mpmSettleRemaining: number;
  tdseSettleRemaining: number;
  preparing: boolean;
}

export class RealmSceneBridge {
  private readonly slots: Uint16Array[] = [];
  private preparedMask = 0;
  private savedMask = 0;
  private realm = -1;
  private mpmSettleRemaining = 0;
  private tdseSettleRemaining = 0;
  private readonly ports: RealmScenePorts;
  private readonly snapshotState: RealmSceneSnapshot = {
    realm: -1,
    preparedMask: 0,
    savedMask: 0,
    mpmSettleRemaining: 0,
    tdseSettleRemaining: 0,
    preparing: false,
  };

  public constructor(ports: RealmScenePorts) {
    this.ports = ports;
    for (let i = 0; i < EXHIBITION_REALM_COUNT; i += 1) {
      this.slots.push(new Uint16Array(REALM_FIELD_WORDS));
    }
  }

  public get currentRealm(): number {
    return this.realm;
  }

  public get preparing(): boolean {
    return this.mpmSettleRemaining > 0 || this.tdseSettleRemaining > 0;
  }

  /** Marks the booted realm without touching its scene. */
  public adoptBootRealm(realm: number): void {
    if (this.realm === realm) return;
    this.realm = realm;
    this.preparedMask |= 1 << realm;
  }

  /** After a Polyglot restore the RAM is authoritative; stale snapshots are dropped. */
  public adoptRestoredRealm(realm: number): void {
    this.realm = realm;
    this.preparedMask = 1 << realm;
    this.savedMask = 0;
    this.mpmSettleRemaining = 0;
    this.tdseSettleRemaining = 0;
  }

  /**
   * Navigates to `realm`. `explicit` is true for a bookmark flight, which may
   * replay that realm's showcase initialisation; automatic scale crossings
   * only seed an uninitialised realm once.
   */
  public enter(realm: number, explicit: boolean): boolean {
    if (!Number.isInteger(realm) || realm < 0 || realm >= EXHIBITION_REALM_COUNT) return false;
    if (realm === this.realm && !explicit) return false;
    const previous = this.realm;
    if (previous >= 0) {
      this.saveField(previous);
      if (previous === 4) this.ports.setLensingOverride(false);
    }
    const bit = 1 << realm;
    const visited = (this.savedMask & bit) !== 0;
    if (visited) {
      this.restoreField(realm);
    }
    switch (realm) {
      case 0:
        // The stele hall keeps whatever architecture preset the VM has built.
        if (visited) this.ports.syncSpatialField();
        break;
      case 1:
        if (!visited || explicit) {
          this.ports.prepareInk();
          this.mpmSettleRemaining = MPM_SETTLE_STEPS;
        }
        break;
      case 2:
        if (!visited) {
          writeDoubleSlitAsciiBarrier(this.ports.ram, DEFAULT_DOUBLE_SLIT);
          this.ports.syncSpatialField();
          this.ports.prepareQuantum();
          this.tdseSettleRemaining = TDSE_SETTLE_STEPS;
        } else if (explicit) {
          this.ports.prepareQuantum();
          this.tdseSettleRemaining = TDSE_SETTLE_STEPS;
        }
        break;
      case 3:
        this.ports.applySo4(So4Shape.CELL_24, DEFAULT_SO4_W_SLICE);
        break;
      case 4:
        this.ports.setLensingOverride(true);
        break;
      default:
        break;
    }
    this.preparedMask |= bit;
    this.realm = realm;
    return true;
  }

  /** Consumes at most `maxSteps` settle steps; returns the steps actually spent. */
  public consumeSettle(maxSteps = 1): number {
    let spent = 0;
    while (spent < maxSteps && (this.mpmSettleRemaining > 0 || this.tdseSettleRemaining > 0)) {
      if (this.mpmSettleRemaining > 0) this.mpmSettleRemaining -= 1;
      else this.tdseSettleRemaining -= 1;
      spent += 1;
    }
    return spent;
  }

  private saveField(realm: number): void {
    const slot = this.slots[realm];
    if (slot === undefined) return;
    slot.set(this.ports.ram.subarray(REALM_FIELD_START, REALM_FIELD_END));
    this.savedMask |= 1 << realm;
  }

  private restoreField(realm: number): void {
    const slot = this.slots[realm];
    if (slot === undefined) return;
    this.ports.ram.set(slot, REALM_FIELD_START);
    this.ports.syncSpatialField();
  }

  public snapshot(out: RealmSceneSnapshot = this.snapshotState): RealmSceneSnapshot {
    out.realm = this.realm;
    out.preparedMask = this.preparedMask;
    out.savedMask = this.savedMask;
    out.mpmSettleRemaining = this.mpmSettleRemaining;
    out.tdseSettleRemaining = this.tdseSettleRemaining;
    out.preparing = this.preparing;
    return out;
  }
}
