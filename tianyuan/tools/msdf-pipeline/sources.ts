import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SOURCE_REVISION = "46d80fdc33f596a8c010965852ce28256a761f0a";
export const SOURCE_ORIGIN = `https://raw.githubusercontent.com/zhouyongh/hanzi-glyphs-svg/${SOURCE_REVISION}`;
export interface GlyphSource { readonly file: string; readonly sha256: string; readonly source_id: string; readonly source_path: string }
export interface SelectedCharacter { readonly codepoint: number; readonly char: string; readonly seal: GlyphSource; readonly bronze: GlyphSource; readonly oracle: GlyphSource }
export interface SourceRecord extends SelectedCharacter { readonly sources: Record<"seal" | "bronze" | "oracle", string> }

function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted;
    } else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); if (row.some((value) => value !== "")) rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function parseSourceIndex(text: string): Map<number, GlyphSource[]> {
  const [header, ...records] = csvRows(text);
  if (header === undefined) throw new Error("Empty glyph source index");
  const output = new Map<number, GlyphSource[]>();
  for (const values of records) {
    const row = Object.fromEntries(header.map((key, i) => [key, values[i] ?? ""]));
    const codepoint = Number.parseInt(row.unicode ?? "", 16);
    if (!Number.isInteger(codepoint) || row.file === undefined || row.sha256 === undefined) continue;
    const item = { file: row.file, sha256: row.sha256, source_id: row.source_id ?? "", source_path: row.source_path ?? "" };
    const old = output.get(codepoint) ?? [];
    old.push(item); output.set(codepoint, old);
  }
  return output;
}

export function createCharacterSelection(indexes: readonly ["seal", "bronze", "oracle"], corpus: string, count = 512): SelectedCharacter[] {
  const sets = indexes.map((index) => new Set(index.keys()));
  const common = [...sets[0] ?? []].filter((codepoint) => sets.every((set) => set.has(codepoint)));
  const priority: number[] = [];
  for (const char of corpus) {
    const codepoint = char.codePointAt(0) ?? 0;
    if (sets.every((set) => set.has(codepoint)) && !priority.includes(codepoint)) priority.push(codepoint);
  }
  const chosen = [...priority, ...common.filter((codepoint) => !priority.includes(codepoint)).sort((a, b) => a - b)].slice(0, count);
  if (chosen.length !== count) throw new Error(`Only ${chosen.length} authentic four-script glyphs available`);
  return chosen.map((codepoint) => ({
    codepoint, char: String.fromCodePoint(codepoint),
    seal: indexes[0].get(codepoint)?.[0] as GlyphSource,
    bronze: indexes[1].get(codepoint)?.[0] as GlyphSource,
    oracle: indexes[2].get(codepoint)?.[0] as GlyphSource,
  }));
}

export async function fetchVerifiedSvg(root: string, layer: "seal" | "bronze" | "oracle", source: GlyphSource): Promise<string> {
  const folder = resolve(root, layer);
  const target = resolve(folder, source.file);
  mkdirSync(folder, { recursive: true });
  const hash = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");
  if (existsSync(target)) {
    const cached = new Uint8Array(readFileSync(target));
    if (hash(cached) === source.sha256) return new TextDecoder().decode(cached);
    throw new Error(`Glyph cache hash mismatch: ${layer}/${source.file}`);
  }
  const response = await fetch(`${SOURCE_ORIGIN}/glyphs/${layer}/${source.file}`);
  if (!response.ok) throw new Error(`Unable to fetch authentic ${layer} U+${source.file}: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (hash(bytes) !== source.sha256) throw new Error(`Authentic glyph SHA-256 mismatch: ${layer}/${source.file}`);
  writeFileSync(target, bytes);
  return new TextDecoder().decode(bytes);
}

export function localFile(path: string): string { return resolve(dirname(fileURLToPath(import.meta.url)), path); }
