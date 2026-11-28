import type { GlyphOutline, OutlineCommand } from "./types.ts";

export function parseSvgOutline(svg: string): GlyphOutline {
  const viewBox = /viewBox\s*=\s*["']\s*([\d.eE+-]+)[ ,]+([\d.eE+-]+)[ ,]+([\d.eE+-]+)[ ,]+([\d.eE+-]+)/.exec(svg);
  if (viewBox === null) throw new Error("Authentic SVG lacks a viewBox");
  const height = Number(viewBox[4]), top = Number(viewBox[2]);
  const paths = [...svg.matchAll(/<path\b[^>]*\bd\s*=\s*["']([^"']*)["'][^>]*>/g)];
  if (paths.length === 0) throw new Error("Authentic SVG contains no vector path");
  const commands: OutlineCommand[] = [];
  for (const path of paths) {
    const tokens = (path[1] ?? "").match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[Ee][-+]?\d+)?/g) ?? [];
    let index = 0, x = 0, y = 0, startX = 0, startY = 0, active = "M";
    let previousControl: [number, number] | undefined;
    const point = (relative: boolean): [number, number] => {
      const nx = Number(tokens[index++]), ny = Number(tokens[index++]);
      x = relative ? x + nx : nx; y = relative ? y + ny : ny;
      return [(x - 200) * 2.5, (height - (y - top)) * 2.5];
    };
    while (index < tokens.length) {
      const token = tokens[index] ?? "";
      if (/[A-Za-z]/.test(token)) { active = token; index++; }
      const relative = active === active.toLowerCase(), kind = active.toUpperCase();
      if (kind === "M" || kind === "L") {
        commands.push({ type: kind, values: point(relative) });
        if (kind === "M") { startX = x; startY = y; active = relative ? "l" : "L"; }
      } else if (kind === "C") {
        const c1 = point(relative), c2 = point(relative), end = point(relative);
        commands.push({ type: "C", values: [...c1, ...c2, ...end] });
        previousControl = c2;
      } else if (kind === "S") {
        const current: [number, number] = [(x - 200) * 2.5, (height - (y - top)) * 2.5];
        const c2 = point(relative), end = point(relative);
        const c1: [number, number] = previousControl === undefined ? current : [2 * current[0] - previousControl[0], 2 * current[1] - previousControl[1]];
        commands.push({ type: "C", values: [...c1, ...c2, ...end] });
        previousControl = c2;
      } else if (kind === "Q") {
        const c1 = point(relative), end = point(relative);
        commands.push({ type: "Q", values: [...c1, ...end] });
      } else if (kind === "H") {
        const nx = Number(tokens[index++]); x = relative ? x + nx : nx;
        commands.push({ type: "L", values: [(x - 200) * 2.5, (height - (y - top)) * 2.5] });
      } else if (kind === "V") {
        const ny = Number(tokens[index++]); y = relative ? y + ny : ny;
        commands.push({ type: "L", values: [(x - 200) * 2.5, (height - (y - top)) * 2.5] });
      } else if (kind === "Z") {
        commands.push({ type: "Z", values: [] }); x = startX; y = startY;
      } else throw new Error(`Unsupported authentic SVG command ${active}`);
      if (kind !== "C" && kind !== "S") previousControl = undefined;
      if (commands.some((command) => command.values.some((value) => !Number.isFinite(value)))) throw new Error("Non-finite authentic path geometry");
    }
  }
  return { commands, advance: 1 };
}
