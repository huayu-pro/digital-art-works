import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createMsdfgen } from "@playcanvas/msdfgen-wasm";
import * as opentype from "opentype.js";
import type { GlyphOutline, MsdfEngine, MsdfFont, OutlineCommand } from "./types.ts";

const local = (path: string): string => resolve(dirname(fileURLToPath(import.meta.url)), path);

export async function loadMsdfEngine(): Promise<MsdfEngine> {
  return await createMsdfgen();
}

export function loadFont(data: Uint8Array): opentype.Font {
  return opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
}

export function vendoredFont(name: "NotoSerifSC-Regular.ttf" | "RobotoMono-Regular.ttf" | "NotoSansSymbols2-Regular.ttf"): Uint8Array {
  return new Uint8Array(readFileSync(local(`vendor/fonts/${name}`)));
}

export function fontGlyphOutline(font: opentype.Font, codepoint: number): GlyphOutline {
  const char = String.fromCodePoint(codepoint);
  const glyph = font.charToGlyph(char);
  const path = glyph.getPath(0, font.unitsPerEm, font.unitsPerEm);
  const commands = path.commands.flatMap((command): OutlineCommand[] => {
    if (command.type === "M" || command.type === "L") return [{ type: command.type, values: [command.x, command.y] }];
    if (command.type === "Q") return [{ type: "Q", values: [command.x1, command.y1, command.x, command.y] }];
    if (command.type === "C") return [{ type: "C", values: [command.x1, command.y1, command.x2, command.y2, command.x, command.y] }];
    if (command.type === "Z") return [{ type: "Z", values: [] }];
    return [];
  });
  return { commands, advance: glyph.advanceWidth / font.unitsPerEm };
}

export function outlineFont(glyphs: ReadonlyMap<number, GlyphOutline>, family: string): Uint8Array {
  const fontGlyphs = [new opentype.Glyph({ name: ".notdef", unicode: 0, advanceWidth: 1000, path: new opentype.Path() })];
  for (const [codepoint, outline] of [...glyphs].sort(([a], [b]) => a - b)) {
    const path = new opentype.Path();
    for (const command of outline.commands) {
      const v = command.values;
      if (command.type === "M") path.moveTo(v[0] ?? 0, v[1] ?? 0);
      if (command.type === "L") path.lineTo(v[0] ?? 0, v[1] ?? 0);
      if (command.type === "Q") path.quadTo(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
      if (command.type === "C") path.curveTo(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0, v[4] ?? 0, v[5] ?? 0);
      if (command.type === "Z") path.close();
    }
    fontGlyphs.push(new opentype.Glyph({ name: `u${codepoint.toString(16).padStart(6, "0")}`, unicode: codepoint, advanceWidth: outline.advance * 1000, path }));
  }
  return new Uint8Array(new opentype.Font({ familyName: family, styleName: "Regular", unitsPerEm: 1000, ascender: 1000, descender: 0, glyphs: fontGlyphs }).toArrayBuffer());
}

export function fontGlyphs(engine: MsdfEngine, data: Uint8Array): MsdfFont {
  const font = engine.loadFont(data);
  if (font === null) throw new Error("msdfgen could not load the supplied real glyph outlines");
  return font;
}
