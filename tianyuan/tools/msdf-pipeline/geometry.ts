import type { GlyphOutline, OutlineCommand } from "./types.ts";

function commandsToSvg(commands: readonly OutlineCommand[]): string {
  return commands.map((command) => `${command.type}${command.values.map((value) => value.toFixed(5)).join(" ")}`).join(" ");
}

export function transformOutline(outline: GlyphOutline, scale: number, x: number, y: number): GlyphOutline {
  return { advance: outline.advance * scale, commands: outline.commands.map((command) => {
    const values = command.values.map((value, index) => index % 2 === 0 ? value * scale + x : value * scale + y);
    return { type: command.type, values };
  }) };
}

export function circleOutline(cx: number, cy: number, radius: number): OutlineCommand[] {
  const k = radius * 0.552284749831;
  return [
    { type: "M", values: [cx + radius, cy] },
    { type: "C", values: [cx + radius, cy + k, cx + k, cy + radius, cx, cy + radius] },
    { type: "C", values: [cx - k, cy + radius, cx - radius, cy + k, cx - radius, cy] },
    { type: "C", values: [cx - radius, cy - k, cx - k, cy - radius, cx, cy - radius] },
    { type: "C", values: [cx + k, cy - radius, cx + radius, cy - k, cx + radius, cy] },
    { type: "Z", values: [] },
  ];
}

export function brailleOutline(codepoint: number): GlyphOutline {
  if (codepoint < 0x2800 || codepoint > 0x28ff) throw new RangeError("Not a Braille pattern");
  const mask = codepoint - 0x2800;
  const bitPositions = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]];
  const commands: OutlineCommand[] = [];
  for (let bit = 0; bit < 8; bit++) {
    if ((mask & (1 << bit)) !== 0) {
      const position = bitPositions[bit];
      if (position !== undefined) commands.push(...circleOutline(280 + position[0] * 440, 830 - position[1] * 230, 86));
    }
  }
  return { commands, advance: 0.5 };
}

export function rectangle(x0: number, y0: number, x1: number, y1: number): OutlineCommand[] {
  return [{ type: "M", values: [x0, y0] }, { type: "L", values: [x1, y0] }, { type: "L", values: [x1, y1] }, { type: "L", values: [x0, y1] }, { type: "Z", values: [] }];
}

/** Exact single/double strokes for the fifteen specified box connectors. */
export function boxDrawingOutline(codepoint: number): GlyphOutline {
  const x = 250, top = 1000, bottom = 0;
  const single = 42, doubleInner = 25, doubleOuter = 105;
  const commands: OutlineCommand[] = [];
  const h = (a: number, b: number, half: number): void => { commands.push(...rectangle(a, x - half, b, x + half)); };
  const v = (a: number, b: number, half: number): void => { commands.push(...rectangle(x - half, a, x + half, b)); };
  const singleEdges: Record<number, [boolean, boolean, boolean, boolean]> = {
    0x250c: [false, true, true, false], 0x2510: [false, false, true, true],
    0x2514: [true, true, false, false], 0x2518: [true, false, false, true],
    0x251c: [true, true, true, false], 0x2524: [true, false, true, true],
    0x252c: [false, true, true, true], 0x2534: [true, true, false, true], 0x253c: [true, true, true, true], 0x2500: [false, true, false, true], 0x2502: [true, false, false, false],
  };
  const doubleEdges: Record<number, [boolean, boolean, boolean, boolean]> = {
    0x2554: [false, true, true, false], 0x2557: [false, false, true, true],
    0x255a: [true, true, false, false], 0x255d: [true, false, false, true], 0x2551: [true, false, false, false], 0x2550: [false, true, false, true],
  };
  const singleEdge = singleEdges[codepoint];
  const doubleEdge = doubleEdges[codepoint];
  if (singleEdge !== undefined) {
    if (singleEdge[0]) v(x, top, single);
    if (singleEdge[1]) h(x, 500, single);
    if (singleEdge[2]) v(bottom, x, single);
    if (singleEdge[3]) h(0, x, single);
  } else if (doubleEdge !== undefined) {
    if (codepoint === 0x2551) {
      for (const offset of [-(doubleInner + doubleOuter) / 2, (doubleInner + doubleOuter) / 2]) commands.push(...rectangle(x + offset - (doubleOuter - doubleInner) / 2, bottom, x + offset + (doubleOuter - doubleInner) / 2, top));
    } else if (codepoint === 0x2550) {
      for (const offset of [-(doubleInner + doubleOuter) / 2, (doubleInner + doubleOuter) / 2]) commands.push(...rectangle(0, x + offset - (doubleOuter - doubleInner) / 2, 500, x + offset + (doubleOuter - doubleInner) / 2));
    } else {
      if (doubleEdge[0]) { commands.push(...rectangle(x - doubleOuter, x + doubleInner, x - doubleInner, top)); commands.push(...rectangle(x + doubleInner, x + doubleInner, x + doubleOuter, top)); }
      if (doubleEdge[2]) { commands.push(...rectangle(x - doubleOuter, bottom, x - doubleInner, x - doubleInner)); commands.push(...rectangle(x + doubleInner, bottom, x + doubleOuter, x - doubleInner)); }
      if (doubleEdge[1]) { commands.push(...rectangle(x - doubleInner, x + doubleInner, 500, x + doubleOuter)); commands.push(...rectangle(x + doubleInner, x - doubleOuter, 500, x - doubleInner)); }
      if (doubleEdge[3]) { commands.push(...rectangle(0, x + doubleInner, x + doubleInner, x + doubleOuter)); commands.push(...rectangle(0, x - doubleOuter, x - doubleInner, x - doubleInner)); }
    }
  } else throw new Error(`Unsupported box connector U+${codepoint.toString(16)}`);
  return { commands, advance: 0.5 };
}

export function geometryToSvg(commands: readonly OutlineCommand[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 1000"><path d="${commandsToSvg(commands)}" fill="#000"/></svg>`;
}
