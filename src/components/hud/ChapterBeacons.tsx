import { CHAPTERS } from '@/data/exhibition';
import { useI18n } from '@/i18n';
import { useMindscapeStore, type ActIndex } from '@/store/useMindscapeStore';

interface ChapterBeaconsProps {
  onSelectAct: (index: ActIndex) => void;
}

/**
 * 左侧边缘垂直章节光点（去方框化 + 五语重构）：
 * - 悬停/聚焦时于无框羽化背衬内横向滑出多语幕名与发丝底线，零矩形描边盒子
 */
export function ChapterBeacons({ onSelectAct }: ChapterBeaconsProps) {
  const { t } = useI18n();
  const activeAct = useMindscapeStore((state) => state.activeAct);
  const mode = useMindscapeStore((state) => state.mode);

  const activeColor =
    mode === 'BLOOM'
      ? '#FF441A'
      : mode === 'ABYSS'
        ? '#EDEBE4'
        : '#F2B872';

  return (
    <nav
      aria-label={t.hud.navAria}
      data-no-ignite="true"
      className="pointer-events-auto fixed top-1/2 left-[clamp(10px,1.1vw,18px)] z-40 hidden -translate-y-1/2 flex-col items-start gap-4 sm:flex"
    >
      {CHAPTERS.map((chapter) => {
        const isActive = activeAct === chapter.index;
        const localized = t.common.chapters[chapter.index];

        return (
          <button
            key={chapter.id}
            type="button"
            data-cursor="interactive"
            onClick={() => onSelectAct(chapter.index)}
            aria-current={isActive ? 'location' : undefined}
            aria-label={localized.ariaJump}
            className="group relative flex cursor-pointer items-center gap-2 py-1 focus:outline-none"
          >
            {/* 呼吸光点 / 激活态纵向细光丝 */}
            <span className="relative flex w-3 items-center justify-center">
              <span
                className={`block rounded-full transition-all duration-500 ${
                  isActive
                    ? 'h-6 w-[2px]'
                    : 'animate-qiwu-breathe h-1.5 w-1.5 group-hover:h-3 group-hover:w-[2px]'
                }`}
                style={{
                  backgroundColor: isActive ? activeColor : 'rgba(237, 235, 228, 0.56)',
                  boxShadow: isActive ? `0 0 12px ${activeColor}` : 'none',
                }}
              />
            </span>

            {/* 序号 01–04（>= 13px，默态不透明度 >= 0.70） */}
            <span
              className="font-hud-mono text-[13px] tracking-[0.16em] transition-colors duration-300"
              style={{
                color: isActive ? '#EDEBE4' : 'rgba(237, 235, 228, 0.72)',
                textShadow: '0 1px 10px rgba(7, 7, 9, 0.92)',
              }}
            >
              0{chapter.index + 1}
            </span>

            {/* 无框悬浮章节名浮签（径向柔光背衬 + 底部微光细线，彻底告别方框） */}
            <span
              className="pointer-events-none absolute top-1/2 left-full ml-3 flex -translate-x-2 -translate-y-1/2 items-baseline gap-3 whitespace-nowrap px-4 py-2 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
              style={{
                background:
                  'radial-gradient(ellipse at 32% 50%, rgba(7,7,9,0.92) 0%, rgba(7,7,9,0.68) 62%, rgba(7,7,9,0) 100%)',
                textShadow: '0 2px 14px rgba(7, 7, 9, 0.94)',
              }}
            >
              <span className="font-zh-display text-[15px] tracking-[0.18em] text-[#EDEBE4]">
                {localized.title}
              </span>
              <span className="font-hand hidden text-[14px] tracking-[0.06em] text-[#F2B872]/86 lg:inline">
                {localized.subtitle}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}
