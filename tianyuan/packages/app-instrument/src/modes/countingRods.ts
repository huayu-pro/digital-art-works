/**
 * Unicode Counting Rod Numerals (U+1D360..U+1D371).
 *
 * These 18 supplementary-plane codepoints are the real 算筹 digits used by the
 * Mode 3 活字剧场: 1–9 (units) followed by 10–90 (tens). They are baked into the
 * editorial MSDF atlas from Noto Sans Symbols 2 (OFL), which is the only
 * vendored face with outline coverage for this block.
 */
export const COUNTING_ROD_MIN = 0x1d360;
export const COUNTING_ROD_MAX = 0x1d371;
export const COUNTING_ROD_CODEPOINTS: readonly number[] = Array.from(
  { length: COUNTING_ROD_MAX - COUNTING_ROD_MIN + 1 },
  (_unused, index) => COUNTING_ROD_MIN + index,
);
/** Unicode annotations: U+1D360..U+1D368 are 1..9, U+1D369..U+1D371 are 10..90. */
export const COUNTING_ROD_VALUES: readonly number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90,
];

export function countingRodValueLabel(codepoint: number): string {
  const index = codepoint - COUNTING_ROD_MIN;
  return String(COUNTING_ROD_VALUES[index] ?? 0);
}
