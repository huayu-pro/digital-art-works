import { useHudIdleRetreat } from '@/hooks/useHudIdleRetreat';
import type { ActIndex } from '@/store/useMindscapeStore';
import { ChapterBeacons } from './ChapterBeacons';
import { LiminalDial } from './LiminalDial';
import { QiwuSealBadge } from './QiwuSealBadge';
import { RoamImprintStar } from './RoamImprintStar';
import { TensionTelemetry } from './TensionTelemetry';

interface CoordinateHUDProps {
  onSelectAct: (index: ActIndex) => void;
  onReturnTop: () => void;
  /** Preloader 是否已揭幕，确保 4s 静默隐退从展厅开启时刻起算 */
  isRevealed?: boolean;
}

/**
 * 全局极简无框坐标 HUD（严禁常规顶部 Navbar 与生硬方框）：
 * - 仅在视口四角与左右留白边缘悬浮策展仪器与五语切换刻度
 * - 静止超过 4s 且未悬停 HUD 时优雅隐退，微动或滚动时 0.4s 平滑唤醒
 */
export function CoordinateHUD({
  onSelectAct,
  onReturnTop,
  isRevealed = true,
}: CoordinateHUDProps) {
  const { isRetreated, opacity, transition, hudInteractionProps } = useHudIdleRetreat({
    isRevealed,
  });

  return (
    <div
      data-coordinate-hud="true"
      data-hud-retreated={isRetreated ? 'true' : 'false'}
      style={{ opacity, transition }}
      {...hudInteractionProps}
      className="pointer-events-none fixed inset-0 z-40 will-change-[opacity]"
    >
      {/* 顶部极轻暗房气韵渐变遮罩：无实体边界，避免滚动字幕与顶部悬浮刻度硬撞 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-24 bg-gradient-to-b from-[#070709]/76 via-[#070709]/30 to-transparent"
      />
      <QiwuSealBadge onReturnTop={onReturnTop} />
      <TensionTelemetry />
      <ChapterBeacons onSelectAct={onSelectAct} />
      <RoamImprintStar />
      <LiminalDial />
    </div>
  );
}
