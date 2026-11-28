import type { GlyphOutline } from "./types.ts";

export function rasterizeOutline(outline: GlyphOutline, width: number, height: number, supersample = 4): Uint8Array {
  const pixels = new Float32Array(width * height);
  const polygons: number[][][] = [];
  let polygon: number[][] = [], x = 0, y = 0, startX = 0, startY = 0;
  const finish = (): void => { if (polygon.length >= 3) polygons.push(polygon); polygon = []; };
  for (const command of outline.commands) {
    const v = command.values;
    if (command.type === "M") { finish(); x = v[0] ?? 0; y = v[1] ?? 0; startX = x; startY = y; polygon.push([x, y]); }
    else if (command.type === "L") { x = v[0] ?? 0; y = v[1] ?? 0; polygon.push([x, y]); }
    else if (command.type === "Q" || command.type === "C") {
      const initialX = x, initialY = y;
      const segments = command.type === "Q" ? 12 : 16;
      for (let i = 1; i <= segments; i++) {
        const t = i / segments, s = 1 - t;
        if (command.type === "Q") {
          x = s * s * initialX + 2 * s * t * (v[0] ?? 0) + t * t * (v[2] ?? 0);
          y = s * s * initialY + 2 * s * t * (v[1] ?? 0) + t * t * (v[3] ?? 0);
        } else {
          x = s ** 3 * initialX + 3 * s * s * t * (v[0] ?? 0) + 3 * s * t * t * (v[2] ?? 0) + t ** 3 * (v[4] ?? 0);
          y = s ** 3 * initialY + 3 * s * s * t * (v[1] ?? 0) + 3 * s * t * t * (v[3] ?? 0) + t ** 3 * (v[5] ?? 0);
        }
        polygon.push([x, y]);
      }
    } else if (command.type === "Z") { x = startX; y = startY; finish(); }
  }
  finish();
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    let coverage = 0;
    for (let sy = 0; sy < supersample; sy++) for (let sx = 0; sx < supersample; sx++) {
      const pxSample = (px + (sx + 0.5) / supersample) / width * 500;
      const pySample = (1 - (py + (sy + 0.5) / supersample) / height) * 1000;
      let winding = 0;
      for (const path of polygons) {
        for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
          const a = path[i], b = path[j];
          if (a === undefined || b === undefined) continue;
          if ((a[1] ?? 0) <= pySample) {
            if ((b[1] ?? 0) > pySample && ((b[0] ?? 0) - (a[0] ?? 0)) * (pySample - (a[1] ?? 0)) - (pxSample - (a[0] ?? 0)) * ((b[1] ?? 0) - (a[1] ?? 0)) > 0) winding++;
          } else if ((b[1] ?? 0) <= pySample && ((b[0] ?? 0) - (a[0] ?? 0)) * (pySample - (a[1] ?? 0)) - (pxSample - (a[0] ?? 0)) * ((b[1] ?? 0) - (a[1] ?? 0)) < 0) winding--;
        }
      }
      coverage += winding !== 0 ? 1 : 0;
    }
    pixels[py * width + px] = coverage / (supersample * supersample);
  }
  return Uint8Array.from(pixels, (value) => Math.round(value * 255));
}
