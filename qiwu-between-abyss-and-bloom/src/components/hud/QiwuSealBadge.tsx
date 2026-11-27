import { useI18n } from '@/i18n';
import { useMindscapeStore } from '@/store/useMindscapeStore';

interface QiwuSealBadgeProps {
  onReturnTop: () => void;
}

/**
 * 左上角无框悬浮印记（去方框化重构）：
 * - 去除旧实线小方框，以悬浮手绘梧桐细线微印 + 柔和径向背衬承载品牌署名
 * - 随五语动态切换署名与副题，严格遵守 >= 13px 字号硬底线
 */
export function QiwuSealBadge({ onReturnTop }: QiwuSealBadgeProps) {
  const mode = useMindscapeStore((state) => state.mode);
  const { t } = useI18n();

  const sealAccent =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#9BA0AB'
        : '#F2B872';

  const subtitleColor =
    mode === 'BLOOM'
      ? '#F2B872'
      : mode === 'ABYSS'
        ? '#B3B8C2'
        : '#F2B872';

  return (
    <button
      type="button"
      onClick={onReturnTop}
      data-no-ignite="true"
      data-cursor="interactive"
      aria-label={t.hud.sealAria}
      className="scrim-floating group pointer-events-auto fixed top-[clamp(20px,2.8vw,44px)] left-[clamp(20px,2.8vw,44px)] z-40 flex cursor-pointer items-center gap-2.5 text-left transition-opacity duration-500 hover:opacity-100 sm:gap-3.5"
      style={{
        textShadow: '0 2px 16px rgba(7, 7, 9, 0.92)',
      }}
    >
      {/* 无框悬浮梧桐羽印 SVG（无闭合法兰方框，呈开放式不闭合圆势与枝干） */}
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center">
        <svg
          viewBox="0 0 36 36"
          fill="none"
          className="h-8 w-8 transition-transform duration-700 group-hover:scale-105"
          aria-hidden="true"
        >
          {/* 不闭合微光圆弧 */}
          <path
            d="M 8 27 A 13.5 13.5 0 1 1 28 27"
            stroke={sealAccent}
            strokeWidth="0.95"
            strokeOpacity="0.72"
            strokeLinecap="round"
          />
          {/* 中轴立干（梧桐干） */}
          <line
            x1="18"
            y1="7"
            x2="18"
            y2="29"
            stroke="#EDEBE4"
            strokeWidth="1.05"
            strokeOpacity="0.92"
          />
          {/* 左右舒展枝羽（栖凤临界平衡弧） */}
          <path
            d="M10.5 14.5C13.2 14.5 15.6 15.8 18 18.2C20.4 15.8 22.8 14.5 25.5 14.5"
            stroke="#EDEBE4"
            strokeWidth="0.95"
            strokeOpacity="0.88"
            strokeLinecap="round"
          />
          <path
            d="M12.2 22.4C14.3 20.6 16.2 19.6 18 19.6C19.8 19.6 21.7 20.6 23.8 22.4"
            stroke={sealAccent}
            strokeWidth="0.95"
            strokeOpacity="0.92"
            strokeLinecap="round"
          />
          {/* 临界微光原点 */}
          <circle cx="18" cy="11.5" r="1.5" fill={sealAccent} />
        </svg>
      </span>

      <span className="flex flex-col">
        <span className="flex items-baseline gap-2.5">
          <span className="font-zh-display text-[17px] tracking-[0.22em] text-[#EDEBE4] sm:text-[18px] sm:tracking-[0.26em]">
            {t.common.brandName}
          </span>
          <span className="font-hud-mono hidden text-[13px] tracking-[0.2em] text-[#EDEBE4]/78 sm:inline">
            {t.common.brandRoman}
          </span>
        </span>
        <span
          className="font-zh-body mt-0.5 hidden text-[13px] tracking-[0.14em] transition-colors duration-500 sm:inline"
          style={{ color: subtitleColor }}
        >
          {t.common.brandTagline}
        </span>
      </span>
    </button>
  );
}
