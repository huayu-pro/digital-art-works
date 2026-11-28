/** An SVG path in a source viewBox; geometry is preserved and only transformed once. */
export interface GlyphOutline {
  readonly commands: readonly OutlineCommand[];
  readonly advance: number;
}

export interface OutlineCommand {
  readonly type: "M" | "L" | "Q" | "C" | "Z";
  readonly values: readonly number[];
}

export interface GeneratedGlyph {
  readonly rgba: Uint8Array;
  readonly advance: number;
  readonly translateX: number;
  readonly translateY: number;
  readonly range: number;
}

export interface MsdfFont {
  generateGlyph(codepoint: number, size: number, range: number): GeneratedGlyph | null;
  delete(): void;
}

export interface MsdfEngine {
  loadFont(data: Uint8Array): MsdfFont | null;
}
