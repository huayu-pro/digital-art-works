import { readFileSync } from "node:fs";
import { CORE_HANZI_COUNT } from "@tianyuan/shared-abi";
import { createCharacterSelection, parseSourceIndex } from "./sources.ts";
import { GLYPH_CORPUS } from "./corpus.ts";

export function selectionFromIndexes(): ReturnType<typeof createCharacterSelection> {
  const local = "/tmp/tianyuan-glyph-source/hanzi-glyphs-svg/glyphs";
  const seal = parseSourceIndex(readFileSync(`${local}/seal/index.csv`, "utf8"));
  const bronze = parseSourceIndex(readFileSync(`${local}/bronze/index.csv`, "utf8"));
  const oracle = parseSourceIndex(readFileSync(`${local}/oracle/index.csv`, "utf8"));
  return createCharacterSelection([seal, bronze, oracle], GLYPH_CORPUS, CORE_HANZI_COUNT);
}
