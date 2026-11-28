// Round 12 numerical evidence: acoustic scratch statistics, the double-click
// envelope and the f/8 -> f/11.4 depth-of-field response.
//
// Run with: node --experimental-strip-types scripts/round12-evidence.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ACOUSTIC_WEAR_CELL_BYTES,
  ACOUSTIC_WEAR_ENVELOPE_FRAMES,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
} from "../packages/shared-abi/src/index.ts";
import {
  DEFAULT_ACOUSTIC_WEAR,
  apertureRadius,
  acousticScratch,
  cocFraction,
  computeAcousticWearField,
  countActiveScratches,
  doubleClickEnvelope,
  scratchStats,
} from "../packages/gpu-optics/src/AcousticWear.ts";

const OUT = resolve("verification/round12/dof-response.txt");

const FOCUS_DEPTH = 420;
const INK_DEPTH = 210;

/** Scratch statistics over the whole screen for one pressure level. */
function scratchField(pressure: number, cocT: number, envelope: number) {
  const field = new Float32Array(FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT);
  field.fill(pressure);
  const sidecar = new Float32Array((256 * 128 * 4));
  computeAcousticWearField(
    {
      pressure: field,
      frameIndex: 0,
      framesSinceDoubleClick: envelope > 0 ? 0 : -1,
      cocT,
      pixelSize: 1,
      options: DEFAULT_ACOUSTIC_WEAR,
    },
    sidecar,
  );
  return { active: countActiveScratches(sidecar), ...scratchStats(sidecar) };
}

const lines: string[] = [];
lines.push("Round 12 acoustic scratch numerical evidence (CPU reference model)");
lines.push(`sidecar bytes: ${256 * 128 * ACOUSTIC_WEAR_CELL_BYTES}`);
lines.push(`double-click envelope frames: ${ACOUSTIC_WEAR_ENVELOPE_FRAMES}`);
lines.push("");
lines.push("[1] silent field (pressure 0, no envelope)");
for (const fNumber of [8, 11.4]) {
  const cocT = cocFraction(INK_DEPTH, FOCUS_DEPTH, fNumber, 18);
  const stats = scratchField(0, cocT, 0);
  lines.push(
    `  f/${fNumber}: cocT=${cocT.toFixed(6)} activeCells=${stats.active} max=${stats.max.toFixed(9)} mean=${stats.mean.toFixed(12)}`,
  );
}
lines.push("");
lines.push("[2] sounding field (pressure 0.05, no envelope)");
for (const fNumber of [8, 11.4]) {
  const cocT = cocFraction(INK_DEPTH, FOCUS_DEPTH, fNumber, 18);
  const stats = scratchField(0.05, cocT, 0);
  lines.push(
    `  f/${fNumber}: cocT=${cocT.toFixed(6)} activeCells=${stats.active} max=${stats.max.toFixed(9)} mean=${stats.mean.toFixed(12)}`,
  );
}
lines.push("");
lines.push("[3] f/8 vs f/11.4 depth response (pressure 0.05, envelope 0)");
for (const depth of [8, 210, 420, 2600, 12000]) {
  const at8 = scratchField(0.05, cocFraction(depth, FOCUS_DEPTH, 8, 18), 0).max;
  const at114 = scratchField(0.05, cocFraction(depth, FOCUS_DEPTH, 11.4, 18), 0).max;
  lines.push(
    `  depth=${depth}: f/8 max=${at8.toFixed(9)} f/11.4 max=${at114.toFixed(9)} ratio(f11.4/f8)=${(at114 / Math.max(at8, 1e-12)).toFixed(4)}`,
  );
}
lines.push("");
lines.push("[4] aperture radius");
for (const fNumber of [8, 11.4]) {
  lines.push(
    `  f/${fNumber}: apertureRadius=${apertureRadius(fNumber).toFixed(9)} (f/8 -> f/11.4 is ${(apertureRadius(8) / apertureRadius(11.4)).toFixed(4)}x wider)`,
  );
}
lines.push("");
lines.push("[5] double-click envelope (pressure 0, f/8)");
for (const frame of [0, 1, 7, 15, 29, 30, 31, 60]) {
  const envelope = doubleClickEnvelope(frame);
  const stats = scratchField(0, cocFraction(INK_DEPTH, FOCUS_DEPTH, 8, 18), envelope);
  lines.push(
    `  frame=${frame}: envelope=${envelope.toFixed(6)} activeCells=${stats.active} max=${stats.max.toFixed(9)}`,
  );
}
lines.push("");
lines.push("[6] per-cell scratch sample (pressure 0.05, f/8, envelope 0)");
{
  const cocT = cocFraction(INK_DEPTH, FOCUS_DEPTH, 8, 18);
  const values: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    values.push(acousticScratch(0.05, 0x1234 + i, i - 3.5, i - 7.5, cocT, 0, 1, DEFAULT_ACOUSTIC_WEAR));
  }
  lines.push(`  scratch samples: ${values.map((value) => value.toFixed(6)).join(", ")}`);
}

mkdirSync(resolve("verification/round12"), { recursive: true });
writeFileSync(OUT, `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
console.log(`\nwrote ${OUT}`);
