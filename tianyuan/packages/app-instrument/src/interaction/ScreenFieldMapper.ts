import {
  FDTD_INTERIOR_X_MAX,
  FDTD_INTERIOR_X_MIN,
  FDTD_INTERIOR_Y_MAX,
  FDTD_INTERIOR_Y_MIN,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  SCREEN_COLS,
  SCREEN_ROWS,
} from "@tianyuan/shared-abi";

/** Qi fluid / glyph field is a 2:1 decimation of the 256x128 screen grid. */
export const QI_FIELD_WIDTH = 96;
export const QI_FIELD_HEIGHT = 64;

/** TDSE measurement grid is 256 wide, 256 tall (`pendingMeasureCell` maps y*2). */
export const TDSE_FIELD_WIDTH = 256;
export const TDSE_FIELD_HEIGHT = 256;

export interface ViewMetrics {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ScreenCoord {
  /** Integer screen column `0..255`. */
  sx: number;
  /** Integer screen row `0..127`. */
  sy: number;
  /** Continuous screen column `[0,256)`. */
  fx: number;
  /** Continuous screen row `[0,128)`. */
  fy: number;
}

export interface QiCoord {
  qx: number;
  qy: number;
}

export interface FdtdCoord {
  gx: number;
  gy: number;
}

export interface NcaCoord {
  nx: number;
  ny: number;
}

export interface TdseCoord {
  tx: number;
  ty: number;
}

export function newScreenCoord(): ScreenCoord {
  return { sx: 0, sy: 0, fx: 0, fy: 0 };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Client (CSS px) → screen cell, clamped to the canvas. Writes into `out`. */
export function clientToScreen(
  clientX: number,
  clientY: number,
  metrics: ViewMetrics,
  out: ScreenCoord,
): ScreenCoord {
  const width = Math.max(1, metrics.width);
  const height = Math.max(1, metrics.height);
  const u = clamp((clientX - metrics.left) / width, 0, 0.999999);
  const v = clamp((clientY - metrics.top) / height, 0, 0.999999);
  out.fx = u * SCREEN_COLS;
  out.fy = v * SCREEN_ROWS;
  out.sx = Math.min(SCREEN_COLS - 1, Math.max(0, Math.floor(out.fx)));
  out.sy = Math.min(SCREEN_ROWS - 1, Math.max(0, Math.floor(out.fy)));
  return out;
}

/** Screen cell → Qi 96x64 cell, saturated at the boundary. */
export function screenToQi(sx: number, sy: number, out: QiCoord): QiCoord {
  out.qx = clamp(Math.floor((sx / SCREEN_COLS) * QI_FIELD_WIDTH), 0, QI_FIELD_WIDTH - 1);
  out.qy = clamp(Math.floor((sy / SCREEN_ROWS) * QI_FIELD_HEIGHT), 0, QI_FIELD_HEIGHT - 1);
  return out;
}

/**
 * Screen cell → FDTD physical cell, mapped only into the PML-free interior so
 * sources, probes and obstacles all share one transform.
 */
export function screenToFdtd(sx: number, sy: number, out: FdtdCoord): FdtdCoord {
  const spanX = FDTD_INTERIOR_X_MAX - FDTD_INTERIOR_X_MIN + 1;
  const spanY = FDTD_INTERIOR_Y_MAX - FDTD_INTERIOR_Y_MIN + 1;
  out.gx = clamp(
    FDTD_INTERIOR_X_MIN + Math.floor((sx / SCREEN_COLS) * spanX),
    FDTD_INTERIOR_X_MIN,
    FDTD_INTERIOR_X_MAX,
  );
  out.gy = clamp(
    FDTD_INTERIOR_Y_MIN + Math.floor((sy / SCREEN_ROWS) * spanY),
    FDTD_INTERIOR_Y_MIN,
    FDTD_INTERIOR_Y_MAX,
  );
  return out;
}

/** Screen cell → NCA 160x90 cell. */
export function screenToNca(sx: number, sy: number, out: NcaCoord): NcaCoord {
  out.nx = clamp(Math.floor((sx / SCREEN_COLS) * NCA_GRID_WIDTH), 0, NCA_GRID_WIDTH - 1);
  out.ny = clamp(Math.floor((sy / SCREEN_ROWS) * NCA_GRID_HEIGHT), 0, NCA_GRID_HEIGHT - 1);
  return out;
}

/** Screen cell → TDSE 256x256 grid, matching the legacy `[sx, sy*2]` mapping. */
export function screenToTdse(sx: number, sy: number, out: TdseCoord): TdseCoord {
  out.tx = clamp(Math.floor((sx / SCREEN_COLS) * TDSE_FIELD_WIDTH), 0, TDSE_FIELD_WIDTH - 1);
  out.ty = clamp(Math.floor((sy / SCREEN_ROWS) * TDSE_FIELD_HEIGHT), 0, TDSE_FIELD_HEIGHT - 1);
  return out;
}

/**
 * Stateful façade for the hot path: caches the canvas rect read and reuses its
 * output buffers. `rectProvider` is injected so tests can supply a fixed rect.
 */
export class ScreenFieldMapper {
  private readonly screenBuf = newScreenCoord();
  private readonly qiBuf: QiCoord = { qx: 0, qy: 0 };
  private readonly fdtdBuf: FdtdCoord = { gx: 0, gy: 0 };
  private readonly ncaBuf: NcaCoord = { nx: 0, ny: 0 };
  private readonly tdseBuf: TdseCoord = { tx: 0, ty: 0 };
  private readonly metrics: { left: number; top: number; width: number; height: number };

  public constructor(private readonly rectProvider: () => ViewMetrics) {
    const r = rectProvider();
    this.metrics = { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  private refresh(): ViewMetrics {
    const r = this.rectProvider();
    this.metrics.left = r.left;
    this.metrics.top = r.top;
    this.metrics.width = r.width;
    this.metrics.height = r.height;
    return this.metrics;
  }

  /** Update and return the shared screen coordinate for `clientX/Y`. */
  public screen(clientX: number, clientY: number): ScreenCoord {
    return clientToScreen(clientX, clientY, this.refresh(), this.screenBuf);
  }

  public qi(clientX: number, clientY: number): QiCoord {
    const s = this.screen(clientX, clientY);
    return screenToQi(s.sx, s.sy, this.qiBuf);
  }

  public fdtd(clientX: number, clientY: number): FdtdCoord {
    const s = this.screen(clientX, clientY);
    return screenToFdtd(s.sx, s.sy, this.fdtdBuf);
  }

  public nca(clientX: number, clientY: number): NcaCoord {
    const s = this.screen(clientX, clientY);
    return screenToNca(s.sx, s.sy, this.ncaBuf);
  }

  public tdse(clientX: number, clientY: number): TdseCoord {
    const s = this.screen(clientX, clientY);
    return screenToTdse(s.sx, s.sy, this.tdseBuf);
  }
}
