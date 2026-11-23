import { useId } from 'react';
import { useI18n } from '@/i18n';
import {
  buildSealFrameOctagonPath,
  type ProceduralSealSpec,
} from '@/lib/proceduralSealEngine';

export interface ProceduralSealCarverProps {
  spec: ProceduralSealSpec;
  /** 是否已完成钤印落款 */
  isImpressed: boolean;
  /** 是否正处于 0.6s 重力按压与宣纸朱砂晕染过程中 */
  isPressing: boolean;
  /** 每次点击钤印递增的脉冲 key，用于重播 0.6s 落印动画 */
  pressPulseKey: number;
  /** 印泥色调模式：cinnabar 古典八宝朱砂 (#B83B28) | cold-ink 冷灰松烟墨印 */
  inkTone?: 'cinnabar' | 'cold-ink';
  /** 点击印章本体也可直接触发钤印 */
  onImpress?: () => void;
}

/**
 * 算法金石篆刻组件（ProceduralSealCarver — 72×72px 唯一专属数字印章）：
 * 1. 阴文（白文，meanTension < 0.40）与阳文（朱文，meanTension >= 0.40）随心境自动择定；
 * 2. 融合“栖梧”小篆几何变体与观者本次漫游星图拓扑；
 * 3. 叠加 SVG feTurbulence + feDisplacementMap 金石边缘微崩裂滤镜与随机击边残缺/飞白砂眼；
 * 4. 0.6s 重力按压缓动与宣纸纤维朱砂晕染定色微仪式。
 */
export function ProceduralSealCarver({
  spec,
  isImpressed,
  isPressing,
  pressPulseKey,
  inkTone = 'cinnabar',
  onImpress,
}: ProceduralSealCarverProps) {
  const { t } = useI18n();
  const rawUid = useId().replace(/:/g, '');
  const filterId = `qiwu-seal-erosion-${rawUid}`;
  const maskId = `qiwu-seal-feibai-mask-${rawUid}`;

  const stylePool = spec.polarity === 'yin' ? t.colophon.sealStyles.yin : t.colophon.sealStyles.yang;
  const localizedSealStyle = stylePool[spec.turbulenceSeed % stylePool.length] ?? spec.styleLabelZh;

  const framePathD = buildSealFrameOctagonPath(spec.frame);

  // 考究的古典印泥色：八宝朱砂 #B83B28（初落 0.6s 内由湿润 #D24A34 渗入定色）或冷灰墨印 #8C919C
  const settledInkHex =
    inkTone === 'cold-ink' ? '#8C919C' : spec.cinnabarHex;
  const activeInkHex = isPressing
    ? inkTone === 'cold-ink'
      ? '#AEB4C0'
      : spec.wetCinnabarHex
    : settledInkHex;

  // 未钤印前呈现暗房青田石素刻浅浮雕刀路，钤印后显影饱满朱砂印泥肌理
  const effectiveStrokeOrFill = isImpressed ? activeInkHex : 'rgba(237, 235, 228, 0.38)';

  return (
    <div
      data-procedural-seal="true"
      data-seal-polarity={spec.polarity}
      data-seal-seed={spec.seedHex}
      data-seal-impressed={isImpressed ? 'true' : 'false'}
      className="relative inline-flex flex-col items-center select-none"
    >
      {/* 72×72px 核心算法金石印章容器 */}
      <button
        type="button"
        data-cursor="interactive"
        onClick={onImpress}
        title={t.colophon.sealTitle(localizedSealStyle, spec.seedHex)}
        aria-label={t.colophon.sealAria(localizedSealStyle, spec.seedHex, isImpressed)}
        className={`group relative flex h-[72px] w-[72px] cursor-pointer items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872] ${
          isImpressed ? '' : 'opacity-82 hover:opacity-100'
        }`}
      >
        {/* 宣纸纤维微晕底环（仅在钤印后显影，0.6s 渗墨扩散） */}
        {isImpressed && (
          <span
            key={`bleed-aura-${pressPulseKey}`}
            aria-hidden="true"
            className="animate-qiwu-cinnabar-bleed pointer-events-none absolute inset-1"
            style={{
              background:
                inkTone === 'cold-ink'
                  ? 'radial-gradient(circle, rgba(140, 145, 156, 0.22) 0%, rgba(140, 145, 156, 0.05) 64%, transparent 100%)'
                  : 'radial-gradient(circle, rgba(184, 59, 40, 0.26) 0%, rgba(184, 59, 40, 0.07) 66%, transparent 100%)',
            }}
          />
        )}

        {/* 四角 1px 极细金石印谱定位准星 */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 -left-1.5 h-2 w-2 border-t border-l border-[#EDEBE4]/24 transition-colors duration-500 group-hover:border-[#F2B872]/65"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 -right-1.5 h-2 w-2 border-t border-r border-[#EDEBE4]/24 transition-colors duration-500 group-hover:border-[#F2B872]/65"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1.5 -left-1.5 h-2 w-2 border-b border-l border-[#EDEBE4]/24 transition-colors duration-500 group-hover:border-[#F2B872]/65"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-1.5 -bottom-1.5 h-2 w-2 border-r border-b border-[#EDEBE4]/24 transition-colors duration-500 group-hover:border-[#F2B872]/65"
        />

        <svg
          key={`seal-svg-${pressPulseKey}`}
          width="72"
          height="72"
          viewBox="0 0 72 72"
          className={`block h-[72px] w-[72px] overflow-visible transition-colors duration-500 ${
            pressPulseKey > 0 ? 'animate-qiwu-seal-press' : ''
          }`}
          style={{
            filter: isImpressed
              ? inkTone === 'cold-ink'
                ? 'drop-shadow(0 0 6px rgba(140, 145, 156, 0.24))'
                : 'drop-shadow(0 0 7px rgba(184, 59, 40, 0.32))'
              : 'none',
          }}
          aria-hidden="true"
        >
          <defs>
            {/* Wabi-Sabi Stone Erosion: feTurbulence + feDisplacementMap 石料崩裂与宣纸印泥毛边滤镜 */}
            <filter
              id={filterId}
              x="-12%"
              y="-12%"
              width="124%"
              height="124%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.075 0.085"
                numOctaves="3"
                seed={spec.turbulenceSeed}
                result="stoneNoise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="stoneNoise"
                scale={isImpressed ? '1.85' : '1.15'}
                xChannelSelector="R"
                yChannelSelector="G"
                result="displacedSeal"
              />
            </filter>

            {/* 金石残破遮罩：白色保留印泥，黑色凿出击边残缺、飞白砂眼（在白文印中同时凿出阴刻白线） */}
            <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="72" height="72">
              <rect x="0" y="0" width="72" height="72" fill="#FFFFFF" />

              {/* 若为白文印（阴文），内部界格与篆书笔画作为刀刻阴线从实心朱砂底中凿空 */}
              {spec.polarity === 'yin' && (
                <g stroke="#000000" fill="none" strokeLinecap="square" strokeLinejoin="miter">
                  {spec.partitionLines.map((p) => (
                    <path
                      key={p.id}
                      d={p.d}
                      strokeWidth={p.strokeWidth * 0.94}
                    />
                  ))}
                  {spec.glyphStrokes.map((s) => (
                    <path
                      key={s.id}
                      d={s.d}
                      strokeWidth={s.strokeWidth * 1.06}
                      strokeLinecap={s.cap ?? 'square'}
                    />
                  ))}
                  {spec.starNodes.map((n, idx) => (
                    <rect
                      key={`yin-star-${idx}`}
                      x={n.x - n.size * 0.5}
                      y={n.y - n.size * 0.5}
                      width={n.size}
                      height={n.size}
                      fill="#000000"
                      stroke="none"
                    />
                  ))}
                </g>
              )}

              {/* 击边残破与印面飞白砂眼多边形 */}
              {spec.erosions.map((er) => (
                <polygon
                  key={er.id}
                  points={er.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                  fill="#000000"
                />
              ))}
            </mask>
          </defs>

          {/* 主印面层：外层应用金石崩裂滤镜，内层应用飞白残破遮罩，使白文阴刻刀路同具石料边缘颗粒感 */}
          <g filter={`url(#${filterId})`}>
            <g mask={`url(#${maskId})`}>
              {spec.polarity === 'yin' ? (
                /* 阴文（白文印）：实心朱砂印底，笔画由上方 mask 刀刻镂空 */
                <path
                  d={framePathD}
                  fill={effectiveStrokeOrFill}
                  fillOpacity={isImpressed ? 0.95 : 0.42}
                  className="transition-[fill,fill-opacity] duration-500"
                />
              ) : (
                /* 阳文（朱文印）：细劲朱砂外框 + 留白飞白 + 朱砂阳线 */
                <g
                  stroke={effectiveStrokeOrFill}
                  strokeOpacity={isImpressed ? 0.96 : 0.62}
                  fill="none"
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                  className="transition-[stroke,stroke-opacity] duration-500"
                >
                  <path d={framePathD} strokeWidth={spec.frame.borderWidth} />
                  {spec.partitionLines.map((p) => (
                    <path key={p.id} d={p.d} strokeWidth={p.strokeWidth} />
                  ))}
                  {spec.glyphStrokes.map((s) => (
                    <path
                      key={s.id}
                      d={s.d}
                      strokeWidth={s.strokeWidth}
                      strokeLinecap={s.cap ?? 'square'}
                    />
                  ))}
                  {spec.starNodes.map((n, idx) => (
                    <rect
                      key={`yang-star-${idx}`}
                      x={n.x - n.size * 0.5}
                      y={n.y - n.size * 0.5}
                      width={n.size}
                      height={n.size}
                      fill={effectiveStrokeOrFill}
                      stroke="none"
                    />
                  ))}
                </g>
              )}
            </g>
          </g>
        </svg>
      </button>
    </div>
  );
}
