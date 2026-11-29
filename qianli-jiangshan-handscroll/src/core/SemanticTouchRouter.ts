import { findNearestLandmark, type AuthenticMicroLandmark } from '../config/curatorData';
import type { MaterialSurface } from '../audio/SongSoundscapeEngine';

export interface SemanticHitEvent {
  surface: MaterialSurface;
  scrollU: number;
  scrollV: number;
  screenX01: number;
  screenY01: number;
  landmark: AuthenticMicroLandmark | null;
  isDoubleClick: boolean;
  isColophonTail: boolean;
}

export class SemanticTouchRouter {
  private lastClickTime = 0;
  private lastClickX = 0;
  private lastClickY = 0;

  // Behavior counters fed into Round 9 "千人千印" seal profiling
  public waterClicks = 0;
  public mountainClicks = 0;
  public villageClicks = 0;
  public skyClicks = 0;

  /**
   * Routes a click/tap on the scroll canvas into one of five authentic original-painting responses
   * based on inverse-projected scroll UV, vertical composition bands, and 16 authentic landmarks.
   */
  public routeClick(
    screenX01: number,
    screenY01BottomUp: number,
    scrollU: number,
    scrollV: number,
    scrollProgress: number,
    nowMs: number = performance.now()
  ): SemanticHitEvent {
    const isDoubleClick =
      nowMs - this.lastClickTime < 340
      && Math.hypot(screenX01 - this.lastClickX, screenY01BottomUp - this.lastClickY) < 0.04;
    this.lastClickTime = nowMs;
    this.lastClickX = screenX01;
    this.lastClickY = screenY01BottomUp;

    // 语义五：卷尾拖尾区直接路由至「千人千印」润油落印
    if (scrollProgress > 0.92 && screenX01 < 0.42) {
      return {
        surface: 'silk',
        scrollU,
        scrollV,
        screenX01,
        screenY01: screenY01BottomUp,
        landmark: null,
        isDoubleClick,
        isColophonTail: true,
      };
    }

    // 语义三：优先检查是否点中原画 16 处真实村舍 / 十字长桥 / 舟楫微景
    const landmark = findNearestLandmark(scrollU, scrollV, 1.35);
    if (landmark && (landmark.kind === 'village' || landmark.kind === 'bridge' || landmark.kind === 'boat' || landmark.kind === 'temple')) {
      this.villageClicks++;
      return {
        surface: 'village',
        scrollU,
        scrollV,
        screenX01,
        screenY01: screenY01BottomUp,
        landmark,
        isDoubleClick,
        isColophonTail: false,
      };
    }

    // 语义四：点原画天幕留白区 (上缘 26%)
    if (scrollV > 0.74) {
      this.skyClicks++;
      return {
        surface: 'sky',
        scrollU,
        scrollV,
        screenX01,
        screenY01: screenY01BottomUp,
        landmark: null,
        isDoubleClick,
        isColophonTail: false,
      };
    }

    // 语义一：点原画江水区 (下缘开阔水面带，或桥下水域)
    if (scrollV < 0.36) {
      this.waterClicks++;
      return {
        surface: 'water',
        scrollU,
        scrollV,
        screenX01,
        screenY01: screenY01BottomUp,
        landmark,
        isDoubleClick,
        isColophonTail: false,
      };
    }

    // 语义二：点原画青绿山峰主脉
    this.mountainClicks++;
    return {
      surface: 'mountain',
      scrollU,
      scrollV,
      screenX01,
      screenY01: screenY01BottomUp,
      landmark,
      isDoubleClick,
      isColophonTail: false,
    };
  }
}
