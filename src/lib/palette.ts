import { clamp, lerp, smoothstep } from './math';

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

/**
 * 严格锁定 AGENTS.md 宪章双极色板（严禁常规 SaaS 紫蓝渐变或廉价赛博霓虹）
 */
export const DUAL_POLE_HEX = {
  // 深渊/秩序极 (0.0)
  abyssCarbon: '#070709', // 胶片碳黑
  abyssSilver: '#9BA0AB', // 银盐灰雾
  abyssIron: '#141923', // 冷铁蓝黑

  // 热烈/自由极 (1.0)
  bloomCobalt: '#1238B5', // Charles Lopez 钴蓝
  bloomFlame: '#FF441A', // 炽焰橙红
  bloomAmber: '#F2B872', // 琥珀丁达尔光
  bloomPaper: '#EDEBE4', // 旧相纸暖白
  bloomPine: '#2C4035', // 东方松烟青
} as const;

const RGB = {
  abyssCarbon: hexToRgb(DUAL_POLE_HEX.abyssCarbon),
  abyssSilver: hexToRgb(DUAL_POLE_HEX.abyssSilver),
  abyssIron: hexToRgb(DUAL_POLE_HEX.abyssIron),
  bloomCobalt: hexToRgb(DUAL_POLE_HEX.bloomCobalt),
  bloomFlame: hexToRgb(DUAL_POLE_HEX.bloomFlame),
  bloomAmber: hexToRgb(DUAL_POLE_HEX.bloomAmber),
  bloomPaper: hexToRgb(DUAL_POLE_HEX.bloomPaper),
  bloomPine: hexToRgb(DUAL_POLE_HEX.bloomPine),
};

export function hexToRgb(hex: string): RgbTuple {
  const cleaned = hex.replace('#', '');
  const int = Number.parseInt(cleaned, 16);
  return {
    r: (int >> 16) & 255,
    g: (int >> 8) & 255,
    b: int & 255,
  };
}

export function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const k = clamp(t, 0, 1);
  return {
    r: Math.round(lerp(a.r, b.r, k)),
    g: Math.round(lerp(a.g, b.g, k)),
    b: Math.round(lerp(a.b, b.b, k)),
  };
}

export function rgbToCss(rgb: RgbTuple, alpha?: number): string {
  if (alpha === undefined) {
    return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
  }
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

export interface AtmosphereTokens {
  bgDeep: string;
  bgMid: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  accentPrimary: string;
  accentSecondary: string;
  accentGlow: string;
  accentCobalt: string;
  accentFlame: string;
  accentPine: string;
  grainOpacity: number;
  vignetteStrength: number;
  halationOpacity: number;
  tyndallOpacity: number;
  hairlineColor: string;
  scrimStrength: number;
}

/**
 * 将全局物理量 tension (0.0 ~ 1.0) 连续映射为双极大气视觉变量。
 * - 0.00：胶片碳黑 + 银盐灰雾 + 强烈暗角收束与粗糙颗粒
 * - 0.42：临界黄昏态（冷铁蓝黑与微暗钴蓝基底，边缘微渗琥珀微光）
 * - 1.00：Charles Lopez 钴蓝 × 炽焰橙红剧烈撞色 + 琥珀丁达尔逆光 + 暗角裂解
 */
export function computeAtmosphereTokens(rawTension: number): AtmosphereTokens {
  const t = clamp(rawTension, 0, 1);
  const duskCurve = smoothstep(0.18, 0.72, t);
  const bloomIgnite = smoothstep(0.42, 1.0, t);

  // 背景深层：碳黑 -> 冷铁 -> 深钴蓝调（始终保留沉稳基底避免文字过曝）
  const deepCobaltBase = mixRgb(RGB.abyssCarbon, RGB.bloomCobalt, 0.34);
  const bgDeepRgb =
    t < 0.42
      ? mixRgb(RGB.abyssCarbon, RGB.abyssIron, t / 0.42 * 0.48)
      : mixRgb(mixRgb(RGB.abyssCarbon, RGB.abyssIron, 0.48), deepCobaltBase, (t - 0.42) / 0.58);

  const bgMidRgb =
    t < 0.42
      ? mixRgb(RGB.abyssIron, mixRgb(RGB.abyssIron, RGB.bloomCobalt, 0.36), t / 0.42)
      : mixRgb(mixRgb(RGB.abyssIron, RGB.bloomCobalt, 0.36), RGB.bloomCobalt, (t - 0.42) / 0.58 * 0.72);

  // 前景文字始终锁定高对比度（银盐灰白 -> 旧相纸暖白），强化弱级标注可读性
  const inkPrimaryRgb = mixRgb(
    mixRgb(RGB.abyssSilver, RGB.bloomPaper, 0.72),
    RGB.bloomPaper,
    duskCurve,
  );
  const inkSecondaryRgb = mixRgb(
    mixRgb(RGB.abyssSilver, RGB.bloomPaper, 0.25),
    mixRgb(RGB.bloomPaper, RGB.bloomAmber, 0.2),
    duskCurve * 0.78,
  );
  const inkMutedRgb = mixRgb(
    mixRgb(RGB.abyssSilver, RGB.abyssIron, 0.16),
    mixRgb(RGB.bloomPaper, RGB.bloomAmber, 0.26),
    duskCurve * 0.65,
  );

  // 点睛主色：银盐灰 -> 琥珀丁达尔 -> 炽焰橙红
  const accentPrimaryRgb =
    t < 0.52
      ? mixRgb(RGB.abyssSilver, RGB.bloomAmber, smoothstep(0.12, 0.55, t))
      : mixRgb(RGB.bloomAmber, RGB.bloomFlame, smoothstep(0.52, 0.96, t));

  const accentSecondaryRgb = mixRgb(RGB.abyssIron, RGB.bloomCobalt, smoothstep(0.15, 0.9, t));

  // 光场与质感参数
  const cobaltAlpha = lerp(0.04, 0.58, smoothstep(0.2, 0.95, t));
  const flameAlpha = lerp(0.0, 0.46, bloomIgnite);
  const amberAlpha = lerp(0.03, 0.42, smoothstep(0.22, 0.88, t));
  const pineAlpha = lerp(0.06, 0.38, Math.sin(t * Math.PI)); // 中段临界与山野松烟青隐约流转

  // 低 tension 颗粒粗粝且暗角强烈收束；高 tension 暗角裂解、晕光与丁达尔逆光增强
  const grainOpacity = lerp(0.22, 0.085, t);
  const vignetteStrength = lerp(0.88, 0.24, smoothstep(0.05, 0.92, t));
  const halationOpacity = lerp(0.06, 0.68, smoothstep(0.25, 1.0, t));
  const tyndallOpacity = lerp(0.02, 0.54, smoothstep(0.28, 0.96, t));

  // 当背景撞色剧烈（尤其 tension > 0.75）时，柔和递进加强局部文字遮罩（配合 WebGL 中央阅读走廊，避免生硬暗斑）
  const extremeBloomGuard = smoothstep(0.75, 0.96, t) * 0.06;
  const scrimStrength = clamp(
    lerp(0.38, 0.68, smoothstep(0.22, 0.96, t)) + extremeBloomGuard,
    0.38,
    0.74,
  );

  return {
    bgDeep: rgbToCss(bgDeepRgb),
    bgMid: rgbToCss(bgMidRgb),
    inkPrimary: rgbToCss(inkPrimaryRgb),
    inkSecondary: rgbToCss(inkSecondaryRgb),
    inkMuted: rgbToCss(inkMutedRgb),
    accentPrimary: rgbToCss(accentPrimaryRgb),
    accentSecondary: rgbToCss(accentSecondaryRgb),
    accentGlow: rgbToCss(RGB.bloomAmber, amberAlpha),
    accentCobalt: rgbToCss(RGB.bloomCobalt, cobaltAlpha),
    accentFlame: rgbToCss(RGB.bloomFlame, flameAlpha),
    accentPine: rgbToCss(RGB.bloomPine, pineAlpha),
    grainOpacity,
    vignetteStrength,
    halationOpacity,
    tyndallOpacity,
    hairlineColor: rgbToCss(inkPrimaryRgb, lerp(0.11, 0.22, t)),
    scrimStrength,
  };
}

/**
 * 将实时大气色板直接写入根节点 CSS 变量，避免 React 在 60fps 阻尼过程中频繁重渲染
 */
export function applyAtmosphereToRoot(tension: number): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const t = clamp(tension, 0, 1);
  const tokens = computeAtmosphereTokens(t);

  root.style.setProperty('--tension', t.toFixed(4));
  root.style.setProperty('--abyss-weight', (1 - t).toFixed(4));
  root.style.setProperty('--bloom-weight', t.toFixed(4));
  root.style.setProperty('--bg-deep', tokens.bgDeep);
  root.style.setProperty('--bg-mid', tokens.bgMid);
  root.style.setProperty('--ink-primary', tokens.inkPrimary);
  root.style.setProperty('--ink-secondary', tokens.inkSecondary);
  root.style.setProperty('--ink-muted', tokens.inkMuted);
  root.style.setProperty('--accent-primary', tokens.accentPrimary);
  root.style.setProperty('--accent-secondary', tokens.accentSecondary);
  root.style.setProperty('--accent-glow', tokens.accentGlow);
  root.style.setProperty('--accent-cobalt', tokens.accentCobalt);
  root.style.setProperty('--accent-flame', tokens.accentFlame);
  root.style.setProperty('--accent-pine', tokens.accentPine);
  root.style.setProperty('--grain-opacity', tokens.grainOpacity.toFixed(3));
  root.style.setProperty('--vignette-strength', tokens.vignetteStrength.toFixed(3));
  root.style.setProperty('--halation-opacity', tokens.halationOpacity.toFixed(3));
  root.style.setProperty('--tyndall-opacity', tokens.tyndallOpacity.toFixed(3));
  root.style.setProperty('--hairline-color', tokens.hairlineColor);
  root.style.setProperty('--scrim-strength', tokens.scrimStrength.toFixed(3));
}
