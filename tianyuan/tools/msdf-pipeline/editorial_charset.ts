import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { editorialStaticStrings } from "../../packages/app-instrument/src/guide/guideCopy.ts";
import { depthStaticStrings } from "../../packages/app-instrument/src/modes/depthCopy.ts";
import { COUNTING_ROD_CODEPOINTS } from "../../packages/app-instrument/src/modes/countingRods.ts";
import { ARCHITECTURAL_PRESETS } from "../../packages/gpu-optics/src/architecturalPresets.ts";

/**
 * Round 13 editorial charset: every codepoint the guide layer may typeset.
 *
 * Static copy comes from `guideCopy.ts` and the architecture preset names.
 * Live astronomy strings (节气, 元会运世 hexagrams, 干支 pillars) are produced
 * by the Rust snapshot from its const name tables, so those tables are read
 * from the Rust source itself instead of being copied here.
 */

const RUST_ASTRONOMY_SOURCE = fileURLToPath(new URL("../../packages/sim-wasm/src/astronomy_jing_shi.rs", import.meta.url));
const RUST_NAME_TABLES = ["SOLAR_TERM_NAMES", "HEAVENLY_STEMS", "EARTHLY_BRANCHES", "FUXI_TRIGRAMS", "FUXI_HEXAGRAM_NAMES"] as const;
/** Typographic marks used by live readouts: minus sign, middle dot, degree, times. */
const EDITORIAL_EXTRA_CHARACTERS = "−·°×";

export function rustNameTableStrings(source: string): string[] {
  const out: string[] = [];
  for (const name of RUST_NAME_TABLES) {
    const match = new RegExp(`pub const ${name}: \\[&str; (\\d+)\\] = \\[([\\s\\S]*?)\\];`).exec(source);
    if (match === null) throw new Error(`Rust name table ${name} not found in astronomy_jing_shi.rs`);
    const count = Number(match[1]);
    const body = (match[2] ?? "").replace(/\/\/[^\n]*/g, "");
    const values = [...body.matchAll(/"([^"]*)"/g)].map((entry) => entry[1] ?? "");
    if (values.length !== count) throw new Error(`Rust name table ${name}: declared ${count} entries, parsed ${values.length}`);
    out.push(...values);
  }
  return out;
}

/** Sorted, de-duplicated codepoints of the editorial inventory. */
export function editorialCharset(): number[] {
  const set = new Set<number>();
  const add = (text: string): void => {
    for (const char of text) set.add(char.codePointAt(0) ?? 0);
  };
  for (let codepoint = 0x20; codepoint <= 0x7e; codepoint += 1) set.add(codepoint);
  for (const text of editorialStaticStrings()) add(text);
  for (const text of depthStaticStrings()) add(text);
  for (const preset of ARCHITECTURAL_PRESETS) add(preset.name);
  for (const text of rustNameTableStrings(readFileSync(RUST_ASTRONOMY_SOURCE, "utf8"))) add(text);
  add(EDITORIAL_EXTRA_CHARACTERS);
  // Round 14: the supplementary-plane counting-rod block is baked from the
  // vendored Noto Sans Symbols 2 face.
  for (const codepoint of COUNTING_ROD_CODEPOINTS) set.add(codepoint);
  return [...set].sort((a, b) => a - b);
}
