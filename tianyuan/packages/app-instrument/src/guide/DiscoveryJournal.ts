import { EXHIBITION_REALM_COUNT } from "@tianyuan/shared-abi";
import { COMPASS_GESTURE_COUNT, GUIDE_ACTION_COUNT, type CompassGesture, type GuideAction } from "./guideCopy.ts";

/**
 * Round 13 progressive discovery state ("步步生莲").
 *
 * Three bitmasks: the five compass gestures, the five realms and the
 * realm-local actions the halo whisper suggests. Kept in memory and mirrored
 * to one small `localStorage` record so a returning visitor's lit seals stay
 * lit. Never raises UI by itself; callers decide how quietly to react.
 */

export const DISCOVERY_STORAGE_KEY = "tianyuan.discovery.v1";
const DISCOVERY_VERSION = 1;

export interface DiscoveryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DiscoverySnapshot {
  readonly gestures: number;
  readonly realms: number;
  readonly actions: number;
  readonly gesturesLit: number;
  readonly realmsVisited: number;
  readonly persistent: boolean;
}

const GESTURE_MASK = (1 << COMPASS_GESTURE_COUNT) - 1;
const REALM_MASK = (1 << EXHIBITION_REALM_COUNT) - 1;
const ACTION_MASK = (1 << GUIDE_ACTION_COUNT) - 1;

function popcount(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n += 1;
  return n;
}

function bitField(value: unknown, mask: number): number {
  return typeof value === "number" && Number.isInteger(value) ? value & mask : 0;
}

export class DiscoveryJournal {
  private gestures = 0;
  private realms = 0;
  private actions = 0;
  /** `performance.now()` at which each compass gesture was first lit (for the bloom). */
  private readonly litAtMs = new Float64Array(COMPASS_GESTURE_COUNT).fill(-Infinity);
  private storage: DiscoveryStorage | null;

  public constructor(storage: DiscoveryStorage | null) {
    this.storage = storage;
    if (storage === null) return;
    try {
      const raw = storage.getItem(DISCOVERY_STORAGE_KEY);
      if (raw === null) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed.v !== DISCOVERY_VERSION) return;
      this.gestures = bitField(parsed.gestures, GESTURE_MASK);
      this.realms = bitField(parsed.realms, REALM_MASK);
      this.actions = bitField(parsed.actions, ACTION_MASK);
    } catch (err) {
      this.dropStorage(err);
    }
  }

  /** The browser's `localStorage` when it can be used, otherwise memory only. */
  public static fromBrowser(): DiscoveryJournal {
    let storage: DiscoveryStorage | null = null;
    try {
      storage = typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      storage = null;
    }
    return new DiscoveryJournal(storage);
  }

  private dropStorage(err: unknown): void {
    // Private browsing or a full quota: discovery still works for this visit.
    console.info("[R13 discovery] localStorage unavailable; keeping discovery in memory:", err);
    this.storage = null;
  }

  private persist(): void {
    if (this.storage === null) return;
    try {
      this.storage.setItem(
        DISCOVERY_STORAGE_KEY,
        JSON.stringify({ v: DISCOVERY_VERSION, gestures: this.gestures, realms: this.realms, actions: this.actions }),
      );
    } catch (err) {
      this.dropStorage(err);
    }
  }

  /** Marks a compass gesture; returns true the first time. */
  public markGesture(gesture: CompassGesture, nowMs: number): boolean {
    const bit = 1 << gesture;
    if ((this.gestures & bit) !== 0) return false;
    this.gestures |= bit;
    this.litAtMs[gesture] = nowMs;
    this.persist();
    return true;
  }

  public markRealm(realm: number): boolean {
    if (realm < 0 || realm >= EXHIBITION_REALM_COUNT) return false;
    const bit = 1 << realm;
    if ((this.realms & bit) !== 0) return false;
    this.realms |= bit;
    this.persist();
    return true;
  }

  public markAction(action: GuideAction): boolean {
    const bit = 1 << action;
    if ((this.actions & bit) !== 0) return false;
    this.actions |= bit;
    this.persist();
    return true;
  }

  public hasGesture(gesture: CompassGesture): boolean {
    return (this.gestures & (1 << gesture)) !== 0;
  }

  public hasRealm(realm: number): boolean {
    return (this.realms & (1 << realm)) !== 0;
  }

  public hasAction(action: GuideAction): boolean {
    return (this.actions & (1 << action)) !== 0;
  }

  /** When the gesture was lit during this visit; -Infinity if lit earlier or never. */
  public litAt(gesture: CompassGesture): number {
    return this.litAtMs[gesture] ?? -Infinity;
  }

  public get gestureMask(): number {
    return this.gestures;
  }

  /** Per-gesture first-lit times, read directly for the compass bloom. */
  public get gestureLitTimes(): Float64Array {
    return this.litAtMs;
  }

  public get actionMask(): number {
    return this.actions;
  }

  public get realmMask(): number {
    return this.realms;
  }

  public snapshot(): DiscoverySnapshot {
    return {
      gestures: this.gestures,
      realms: this.realms,
      actions: this.actions,
      gesturesLit: popcount(this.gestures),
      realmsVisited: popcount(this.realms),
      persistent: this.storage !== null,
    };
  }

  /** Forgets everything, in memory and in storage. */
  public reset(): void {
    this.gestures = 0;
    this.realms = 0;
    this.actions = 0;
    this.litAtMs.fill(-Infinity);
    if (this.storage === null) return;
    try {
      this.storage.removeItem(DISCOVERY_STORAGE_KEY);
    } catch (err) {
      this.dropStorage(err);
    }
  }
}
