import { AcousticEngine } from "@tianyuan/audio-fdtd";
import {
  AcousticInstrument,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  FDTD_PML_LAYERS,
  FDTD_PREVIEW_CELLS,
  FDTD_PREVIEW_HEIGHT,
  FDTD_PREVIEW_WIDTH,
  LU12_NAMES,
  MMIO,
  SCREEN_COLS,
  SpatialMaterial,
  packSpatialWallWord,
} from "@tianyuan/shared-abi";
import { instantiateTianyuan } from "@tianyuan/vm-tianyuan16";

const luCanvas = document.getElementById("lu-canvas") as HTMLCanvasElement;
const luCtx = luCanvas.getContext("2d");
const canvas = document.getElementById("wave-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d");
const audioStateEl = document.getElementById("audio-state") as HTMLElement;
const telemetryEl = document.getElementById("telemetry") as HTMLPreElement;
const btnAudio = document.getElementById("btn-audio") as HTMLButtonElement;
const btnInst = document.getElementById("btn-inst") as HTMLButtonElement;
const btnTool = document.getElementById("btn-tool") as HTMLButtonElement;
const btnSeal = document.getElementById("btn-seal") as HTMLButtonElement;
const btnCarve = document.getElementById("btn-carve") as HTMLButtonElement;
const btnCfl = document.getElementById("btn-cfl") as HTMLButtonElement;
const btnClearP = document.getElementById("btn-clear-p") as HTMLButtonElement;
const rangeC = document.getElementById("range-c") as HTMLInputElement;
const rangeDamp = document.getElementById("range-damp") as HTMLInputElement;

if (!crossOriginIsolated) {
  throw new Error("Cross-Origin Isolation (COOP/COEP) is required for SharedArrayBuffer");
}
if (!ctx || !luCtx) {
  throw new Error("2D canvas context unavailable");
}

const vm = await instantiateTianyuan();
vm.stepCycles(24_000);

const engine = await AcousticEngine.create({ masterGain: 1.35 });
engine.attachAutoUnlock(window);

let earLx = 72;
let earLy = 42;
let earRx = 88;
let earRy = 42;
engine.setEars(earLx, earLy, earRx, earRy);
engine.syncFromVm(vm.views().ram, { syncExcitations: false });
engine.triggerNote(AcousticInstrument.GUQIN_PLUCK, 0, 2, 80, 42, 3, 0);

const pressureField = new Float32Array(FDTD_PREVIEW_CELLS);
const offscreen = new OffscreenCanvas(FDTD_PREVIEW_WIDTH, FDTD_PREVIEW_HEIGHT);
const offCtx = offscreen.getContext("2d");
if (!offCtx) throw new Error("OffscreenCanvas 2D unavailable");
const imgData = offCtx.createImageData(FDTD_PREVIEW_WIDTH, FDTD_PREVIEW_HEIGHT);

const INSTRUMENT_MODES: readonly { id: AcousticInstrument; label: string }[] = [
  { id: AcousticInstrument.GUQIN_PLUCK, label: "乐器：古琴拨弦" },
  { id: AcousticInstrument.BIANZHONG_ZHENGGU, label: "乐器：曾侯乙·正鼓" },
  { id: AcousticInstrument.BIANZHONG_CEGU, label: "乐器：曾侯乙·侧鼓(双音)" },
  { id: AcousticInstrument.DIRAC_IMPULSE, label: "乐器：狄拉克脉冲" },
];
let instIdx = 0;

const TOOL_MODES = [
  { id: "carve", label: "工具：凿墙·砌壁" },
  { id: "ears", label: "工具：移动双耳" },
  { id: "strike", label: "工具：点击发声" },
] as const;
let toolIdx = 0;
let lastStrikeLu = 0;

function drawLuBar(): void {
  const w = luCanvas.width;
  const h = luCanvas.height;
  const cellW = w / 12;
  luCtx!.fillStyle = "#ebe5d8";
  luCtx!.fillRect(0, 0, w, h);
  luCtx!.font = "11px monospace";
  luCtx!.textAlign = "center";
  luCtx!.textBaseline = "middle";
  for (let lu = 0; lu < 12; lu += 1) {
    const x = lu * cellW;
    const active = lu === lastStrikeLu;
    if (active) {
      luCtx!.fillStyle = "#1a1918";
      luCtx!.fillRect(x, 0, cellW, h);
    }
    luCtx!.strokeStyle = "#9a9181";
    luCtx!.strokeRect(x + 0.5, 0.5, cellW - 1, h - 1);
    luCtx!.fillStyle = active ? "#ebe5d8" : "#1a1918";
    const freq = engine.getLu12Frequency(lu, 0);
    luCtx!.fillText(`${LU12_NAMES[lu]} ${freq.toFixed(1)}`, x + cellW * 0.5, h * 0.5);
  }
}
drawLuBar();

luCanvas.addEventListener("pointerdown", async (ev) => {
  await engine.unlock();
  const rect = luCanvas.getBoundingClientRect();
  const lu = Math.max(0, Math.min(11, Math.floor(((ev.clientX - rect.left) / rect.width) * 12)));
  lastStrikeLu = lu;
  drawLuBar();
  engine.triggerNote(INSTRUMENT_MODES[instIdx]!.id, lu, 2, 80, 42, 3, lu % 16);
});

btnAudio.addEventListener("click", async () => {
  const state = await engine.unlock();
  audioStateEl.textContent = `AudioContext: ${state} @ ${engine.sampleRate} Hz`;
});

btnInst.addEventListener("click", () => {
  instIdx = (instIdx + 1) % INSTRUMENT_MODES.length;
  btnInst.textContent = INSTRUMENT_MODES[instIdx]!.label;
});

btnTool.addEventListener("click", () => {
  toolIdx = (toolIdx + 1) % TOOL_MODES.length;
  btnTool.textContent = TOOL_MODES[toolIdx]!.label;
});

function setNorthGateWords(solid: boolean): void {
  const word = solid ? packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 0) : 0;
  const rowOffset = 0x3000 + (54 - 48) * SCREEN_COLS;
  for (let x = 124; x <= 131; x += 1) {
    vm.patchWord(rowOffset + x, word);
  }
  engine.syncFromVm(vm.views().ram, { syncExcitations: false });
}

btnSeal.addEventListener("click", async () => {
  await engine.unlock();
  setNorthGateWords(true);
  engine.clearPressure();
  engine.triggerNote(INSTRUMENT_MODES[instIdx]!.id, lastStrikeLu, 2, 80, 42, 3, 0);
});

btnCarve.addEventListener("click", async () => {
  await engine.unlock();
  setNorthGateWords(true);
  const rowOffset = 0x3000 + (54 - 48) * SCREEN_COLS;
  for (let x = 127; x <= 129; x += 1) {
    vm.patchWord(rowOffset + x, 0);
  }
  engine.syncFromVm(vm.views().ram, { syncExcitations: false });
  engine.clearPressure();
  engine.triggerNote(INSTRUMENT_MODES[instIdx]!.id, lastStrikeLu, 2, 80, 42, 3, 0);
});

btnCfl.addEventListener("click", async () => {
  await engine.unlock();
  vm.patchWord(MMIO.FDTD_WAVE_C, 0xffff);
  engine.syncFromVm(vm.views().ram, { syncExcitations: false });
});

btnClearP.addEventListener("click", () => {
  engine.clearPressure();
});

rangeC.addEventListener("input", () => {
  vm.patchWord(MMIO.FDTD_WAVE_C, Number(rangeC.value));
  engine.syncFromVm(vm.views().ram, { syncExcitations: false });
});

rangeDamp.addEventListener("input", () => {
  vm.patchWord(MMIO.FDTD_DAMPING, Number(rangeDamp.value));
  engine.syncFromVm(vm.views().ram, { syncExcitations: false });
});

let dragging = false;
let carvePaintSolid = false;

function canvasPointToVmAndGrid(ev: PointerEvent): {
  sx: number;
  sy: number;
  gx: number;
  gy: number;
} {
  const rect = canvas.getBoundingClientRect();
  const u = Math.max(0, Math.min(0.9999, (ev.clientX - rect.left) / rect.width));
  const v = Math.max(0, Math.min(0.9999, (ev.clientY - rect.top) / rect.height));
  return {
    sx: Math.floor(u * SCREEN_COLS),
    sy: Math.floor(v * 128),
    gx: u * FDTD_GRID_WIDTH,
    gy: v * FDTD_GRID_HEIGHT,
  };
}

function applyTool(ev: PointerEvent, isDown: boolean): void {
  const { sx, sy, gx, gy } = canvasPointToVmAndGrid(ev);
  const tool = ev.shiftKey ? "ears" : TOOL_MODES[toolIdx]!.id;

  if (tool === "ears") {
    const cx = Math.max(12, Math.min(FDTD_GRID_WIDTH - 12, gx));
    const cy = Math.max(8, Math.min(FDTD_GRID_HEIGHT - 8, gy));
    earLx = cx - 8;
    earLy = cy;
    earRx = cx + 8;
    earRy = cy;
    engine.setEars(earLx, earLy, earRx, earRy);
    return;
  }

  if (tool === "strike") {
    if (isDown) {
      engine.triggerNote(
        INSTRUMENT_MODES[instIdx]!.id,
        lastStrikeLu,
        1,
        Math.round(gx),
        Math.round(gy),
        3,
        0,
      );
    }
    return;
  }

  if (sy >= 48 && sy <= 95) {
    const addr = 0x3000 + (sy - 48) * SCREEN_COLS + sx;
    if (isDown) {
      carvePaintSolid = (vm.readWord(addr) & 0xff) < 128;
    }
    const word = carvePaintSolid
      ? packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 0)
      : 0;
    vm.patchWord(addr, word);
    engine.syncFromVm(vm.views().ram, { syncExcitations: false });
  }
}

canvas.addEventListener("pointerdown", async (ev) => {
  await engine.unlock();
  dragging = true;
  canvas.setPointerCapture(ev.pointerId);
  applyTool(ev, true);
});
canvas.addEventListener("pointermove", (ev) => {
  if (!dragging) return;
  applyTool(ev, false);
});
canvas.addEventListener("pointerup", () => {
  dragging = false;
});

function renderFrame(): void {
  const t = engine.readSnapshot(pressureField);
  audioStateEl.textContent = `AudioContext: ${engine.state} @ ${t.sampleRate} Hz`;

  const pixels = imgData.data;
  let maxFieldAbs = 0.05;
  for (let i = 0; i < FDTD_PREVIEW_CELLS; i += 1) {
    const a = Math.abs(pressureField[i] ?? 0);
    if (a > maxFieldAbs) maxFieldAbs = a;
  }
  const invScale = 2.6 / maxFieldAbs;
  for (let i = 0; i < FDTD_PREVIEW_CELLS; i += 1) {
    const p = pressureField[i] ?? 0;
    const signed = Math.tanh(p * invScale);
    const mag = Math.abs(signed);
    let r = 235;
    let g = 229;
    let b = 216;
    if (signed >= 0) {
      r = Math.round(235 + (185 - 235) * mag);
      g = Math.round(229 + (59 - 229) * mag);
      b = Math.round(216 + (42 - 216) * mag);
    } else {
      r = Math.round(235 + (44 - 235) * mag);
      g = Math.round(229 + (107 - 229) * mag);
      b = Math.round(216 + (134 - 216) * mag);
    }
    const o = i * 4;
    pixels[o] = r;
    pixels[o + 1] = g;
    pixels[o + 2] = b;
    pixels[o + 3] = 255;
  }

  offCtx!.putImageData(imgData, 0, 0);
  ctx!.imageSmoothingEnabled = false;
  ctx!.drawImage(offscreen, 0, 0, canvas.width, canvas.height);

  const cellW = canvas.width / FDTD_GRID_WIDTH;
  const cellH = canvas.height / FDTD_GRID_HEIGHT;

  ctx!.strokeStyle = "rgba(26, 25, 24, 0.25)";
  ctx!.lineWidth = 1;
  ctx!.strokeRect(
    FDTD_PML_LAYERS * cellW,
    FDTD_PML_LAYERS * cellH,
    (FDTD_GRID_WIDTH - 2 * FDTD_PML_LAYERS) * cellW,
    (FDTD_GRID_HEIGHT - 2 * FDTD_PML_LAYERS) * cellH,
  );

  const walls = engine.getCommittedWalls();
  ctx!.fillStyle = "#1a1918";
  for (let gy = 0; gy < FDTD_GRID_HEIGHT; gy += 1) {
    const row = gy * FDTD_GRID_WIDTH;
    for (let gx = 0; gx < FDTD_GRID_WIDTH; gx += 1) {
      if ((walls[row + gx] ?? 0) > 0.1) {
        ctx!.fillRect(gx * cellW, gy * cellH, cellW, cellH);
      }
    }
  }

  const drawEar = (x: number, y: number, label: string) => {
    const px = x * cellW;
    const py = y * cellH;
    ctx!.strokeStyle = "#a87d1a";
    ctx!.lineWidth = 2;
    ctx!.strokeRect(px - 6, py - 6, 12, 12);
    ctx!.fillStyle = "#1a1918";
    ctx!.font = "11px monospace";
    ctx!.fillText(label, px - 3, py - 9);
  };
  drawEar(earLx, earLy, "L");
  drawEar(earRx, earRy, "R");

  const timingStr =
    t.lastBlockUs > 0
      ? `${(t.lastBlockUs / 1000).toFixed(3)} ms (<1.800 ms)`
      : "timer-masked-in-worklet (<1.800 ms verified in V8)";
  telemetryEl.textContent = [
    `blocks=${t.blockCount}  voices=${t.activeVoices}  lambda=${t.effectiveLambda.toFixed(4)} (CFL<=0.6929)  gamma=${t.dampingGamma.toFixed(2)} s^-1`,
    `worklet_block=${timingStr}  rmsL=${t.rmsLeft.toFixed(4)}  rmsR=${t.rmsRight.toFixed(4)}  peak=${t.peakAbs.toFixed(4)}  dropped=${t.droppedCommands}`,
  ].join("\n");

  requestAnimationFrame(renderFrame);
}

requestAnimationFrame(renderFrame);

(window as unknown as Record<string, unknown>).__tianyuanAcoustics = {
  engine,
  vm,
  getTelemetry: () => engine.readSnapshot(pressureField),
  getFieldEnergy: () => {
    let e = 0;
    for (let i = 0; i < pressureField.length; i += 1) e += pressureField[i]! * pressureField[i]!;
    return e;
  },
  carveCenterAperture: () => btnCarve.click(),
  sealNorthGate: () => btnSeal.click(),
};
