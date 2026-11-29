// 古法书法字体预载与运行时纯度守卫（绝不允许现代字体、数字、西文侵入可见画面）

export const CALLIGRAPHY_FONT_STACK =
  "'Ma Shan Zheng', 'Zhi Mang Xing', 'Long Cang', 'Liu Jian Mao Cao', 'STXingkai', 'Xingkai SC', 'Weibei SC', 'STKaiti', 'Kaiti SC', 'KaiTi', cursive";

const BANNED_FONT_PATTERN = /\b(sans-serif|serif|system-ui|pingfang|microsoft yahei|arial|helvetica|inter|roboto|geist)\b/i;
const FORBIDDEN_VISIBLE_CHAR_PATTERN = /[0-9A-Za-z]/;

export interface PurityAuditResult {
  passed: boolean;
  violations: string[];
}

export async function initCalligraphyFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const fontQueries = [
      "400 28px 'Ma Shan Zheng'",
      "400 22px 'Zhi Mang Xing'",
      "400 20px 'Long Cang'",
      "400 22px 'Liu Jian Mao Cao'",
    ];
    await Promise.race([
      Promise.allSettled(fontQueries.map((q) => document.fonts.load(q, '千里江山图启晓午暮夜晴岚雨'))),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
    ]);
  } catch {
    // 离线自动平滑回落本地传统楷行隶魏体
  }
}

export function assertAncientFontsOnly(root: HTMLElement = document.body, throwOnViolation = false): PurityAuditResult {
  const violations: string[] = [];
  if (typeof document === 'undefined') return { passed: true, violations };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode() as HTMLElement | null;
  while (node) {
    const tag = node.tagName;
    if (tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'SVG' && tag !== 'DEFS' && tag !== 'INPUT') {
      const style = window.getComputedStyle(node);
      if (style.display !== 'none' && style.visibility !== 'hidden') {
        if (BANNED_FONT_PATTERN.test(style.fontFamily)) {
          violations.push(`Modern font detected on <${tag.toLowerCase()}>: ${style.fontFamily}`);
        }
        // Check direct text nodes of this element
        for (let i = 0; i < node.childNodes.length; i++) {
          const child = node.childNodes[i];
          if (child.nodeType === Node.TEXT_NODE) {
            const text = (child.textContent ?? '').trim();
            if (text.length > 0 && FORBIDDEN_VISIBLE_CHAR_PATTERN.test(text)) {
              violations.push(`Forbidden ASCII/digit visible text on <${tag.toLowerCase()}>: "${text}"`);
            }
          }
        }
      }
    }
    node = walker.nextNode() as HTMLElement | null;
  }

  const passed = violations.length === 0;
  if (!passed && throwOnViolation) {
    throw new Error(`FontPurityGuard violation:\n${violations.join('\n')}`);
  }
  return { passed, violations };
}
