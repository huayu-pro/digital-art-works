import type { PreludePhase } from "../boot/PoeticPreludeFSM.ts";
import { HIT_NONE, hitKind, HIT_SPINE, HIT_VERNIER, hitRealm } from "./ExhibitionGuide.ts";

/**
 * Round 13 input routing: one fixed priority for every physical input.
 *
 *   F12 / Ctrl+S  >  atlas toggle  >  open atlas  >  prelude  >
 *   guide hit  >  HUD hit  >  flight wheel interrupt  >  five-realm
 *   gesture  >  legacy mode shortcuts
 *
 * The router is pure: the host asks it where an event belongs, then performs
 * the one action itself. Nothing here allocates.
 */

export type KeyboardRoute = "system" | "atlas-toggle" | "atlas" | "prelude" | "legacy";
export type PointerRoute = "atlas" | "prelude" | "guide-spine" | "guide-vernier" | "world";
export type WheelRoute = "atlas" | "prelude" | "interrupt-zoom" | "w-slice" | "scale";

export interface GuideHitResolution {
  readonly route: PointerRoute;
  readonly realm: number;
}

export class GuideInputRouter {
  private phase: PreludePhase = "PRELUDE";
  private atlasOpen = false;

  public setPreludePhase(phase: PreludePhase): void {
    this.phase = phase;
  }

  public setAtlasOpen(open: boolean): void {
    this.atlasOpen = open;
  }

  public get preludeActive(): boolean {
    return this.phase === "ACTIVE";
  }

  public get isAtlasOpen(): boolean {
    return this.atlasOpen;
  }

  public keyboard(ev: { ctrlKey: boolean; metaKey: boolean; key: string }): KeyboardRoute {
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === "s" || ev.key === "S")) return "system";
    if (ev.key === "?") return "atlas-toggle";
    if (this.atlasOpen) return "atlas";
    if (this.phase !== "ACTIVE") return "prelude";
    return "legacy";
  }

  /** Pointer route for the event that already passed the prelude check. */
  public pointer(guideHit: number): GuideHitResolution {
    if (this.atlasOpen) return { route: "atlas", realm: -1 };
    if (this.phase !== "ACTIVE") return { route: "prelude", realm: -1 };
    if (guideHit !== HIT_NONE) {
      const kind = hitKind(guideHit);
      if (kind === HIT_SPINE) return { route: "guide-spine", realm: hitRealm(guideHit) };
      if (kind === HIT_VERNIER) return { route: "guide-vernier", realm: hitRealm(guideHit) };
    }
    return { route: "world", realm: -1 };
  }

  /** Wheel route, including the 4D rule that a plain wheel only slices w. */
  public wheel(input: { shiftKey: boolean; realm: number; flying: boolean }): WheelRoute {
    if (this.atlasOpen) return "atlas";
    if (this.phase !== "ACTIVE") return "prelude";
    if (input.flying) return "interrupt-zoom";
    if (input.realm === 3 && !input.shiftKey) return "w-slice";
    return input.shiftKey ? "w-slice" : "scale";
  }
}
