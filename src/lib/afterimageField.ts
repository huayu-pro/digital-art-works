import { clamp, lerp, smoothstep } from '@/lib/math';

export const AFTERIMAGE_GRID_COLS = 12;
export const AFTERIMAGE_GRID_ROWS = 12;
const GRID_CELLS = AFTERIMAGE_GRID_COLS * AFTERIMAGE_GRID_ROWS;

/** 记忆余晖轨迹非线性消散寿命区间：快扫 2.5s ~ 慢移凝视 4.0s */
export const MIN_TRAIL_LIFETIME_MS = 2500;
export const MAX_TRAIL_LIFETIME_MS = 4000;

const MAX_TRAIL_NODES = 156;
const STAMP_SPACING_NORM = 0.03;
const DWELL_PULSE_INTERVAL_MS = 180;
/** 单次造访累计照亮 >= 62% 格点视为“完整照亮”一次 */
const FULL_ILLUMINATION_THRESHOLD = 0.62;
/** 指针离开且实时显影回落低于 16% 后重置单次造访锁存，允许下一轮完整凝视继续累加 */
const REARM_COVERAGE_THRESHOLD = 0.16;

const STORAGE_KEY = 'qiwu:memory-plate-gaze:v1';

export interface TrailNode {
  x: number;
  y: number;
  createdAt: number;
  lifetimeMs: number;
  baseRadius: number;
  peakAlpha: number;
}

export interface PlateGazeRecord {
  fullIlluminationCount: number;
  totalDwellSec: number;
  heatGrid: number[];
}

export interface AfterimageStepParams {
  nowMs: number;
  dtSec: number;
  hovered: boolean;
  cursorX: number;
  cursorY: number;
  fullExpand: number;
}

export interface AfterimageStepResult {
  /** 当前帧实时显影面积占比 [0..1]（由活跃光束 + 滞留余晖轨迹 + fullExpand 共同决定） */
  liveCoverage: number;
  /** 活跃轨迹节点数 */
  trailCount: number;
  /** 是否仍有尚未完全消散的余晖轨迹 */
  hasActiveTrail: boolean;
  /** 当前发光区域水平与垂直加权重心 [0..1] */
  focusX: number;
  focusY: number;
  /** 累计被完整照亮的次数（不可逆） */
  fullIlluminationCount: number;
  /** 累计有效凝视停留时长（秒，不可逆） */
  totalDwellSec: number;
  /** 不可逆明暗轮廓微痕透明度 [0..0.14]（达完整凝视后稳定落于 0.08~0.14） */
  imprintAlpha: number;
  /** 归一化微痕深度 [0..1]（0.14 对应 1.0，供光敏排版与装裱微光使用） */
  imprintRatio: number;
  /** 本帧是否刚刚跨过完整照亮门槛 */
  justCompletedFullIllumination: boolean;
}

const memoryGazeStore = new Map<string, PlateGazeRecord>();

function createEmptyRecord(): PlateGazeRecord {
  return {
    fullIlluminationCount: 0,
    totalDwellSec: 0,
    heatGrid: new Array<number>(GRID_CELLS).fill(0),
  };
}

function readAllStoredRecords(): Record<string, PlateGazeRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<PlateGazeRecord>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, PlateGazeRecord> = {};
    for (const [id, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const heat =
        Array.isArray(entry.heatGrid) && entry.heatGrid.length === GRID_CELLS
          ? entry.heatGrid.map((v) => clamp(Number(v) || 0, 0, 1))
          : new Array<number>(GRID_CELLS).fill(0);
      out[id] = {
        fullIlluminationCount: Math.max(0, Math.floor(Number(entry.fullIlluminationCount) || 0)),
        totalDwellSec: Math.max(0, Number(entry.totalDwellSec) || 0),
        heatGrid: heat,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function loadGazeRecord(plateId: string): PlateGazeRecord {
  const cached = memoryGazeStore.get(plateId);
  if (cached) {
    return {
      fullIlluminationCount: cached.fullIlluminationCount,
      totalDwellSec: cached.totalDwellSec,
      heatGrid: [...cached.heatGrid],
    };
  }
  const all = readAllStoredRecords();
  const stored = all[plateId];
  if (stored) {
    memoryGazeStore.set(plateId, stored);
    return {
      fullIlluminationCount: stored.fullIlluminationCount,
      totalDwellSec: stored.totalDwellSec,
      heatGrid: [...stored.heatGrid],
    };
  }
  const fresh = createEmptyRecord();
  memoryGazeStore.set(plateId, fresh);
  return {
    fullIlluminationCount: 0,
    totalDwellSec: 0,
    heatGrid: [...fresh.heatGrid],
  };
}

function saveGazeRecord(plateId: string, record: PlateGazeRecord): void {
  const snapshot: PlateGazeRecord = {
    fullIlluminationCount: record.fullIlluminationCount,
    totalDwellSec: Number(record.totalDwellSec.toFixed(2)),
    heatGrid: record.heatGrid.map((v) => Number(clamp(v, 0, 1).toFixed(2))),
  };
  memoryGazeStore.set(plateId, snapshot);

  if (typeof window === 'undefined') return;
  try {
    const all = readAllStoredRecords();
    all[plateId] = snapshot;
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // 隐私模式或存储受限时静默保留内存态，绝不抛错
  }
}

/**
 * 计算多次凝视的不可逆微痕透明度：
 * - 未凝视：0
 * - 首次轻扫 (< 3.5s 且未完整照亮)：0 ~ 0.075 极淡潜影
 * - 达成 >= 1 次完整照亮或累计停留 >= 3.5s：单调进入 [0.08, 0.14] 诗意明暗轮廓区间
 */
export function computeImprintAlpha(fullIlluminationCount: number, totalDwellSec: number): number {
  if (fullIlluminationCount <= 0 && totalDwellSec <= 0.05) {
    return 0;
  }
  const countScore = clamp(fullIlluminationCount / 3, 0, 1);
  const dwellScore = clamp(totalDwellSec / 14, 0, 1);
  const combined = clamp(countScore * 0.65 + dwellScore * 0.35, 0, 1);
  if (fullIlluminationCount >= 1 || totalDwellSec >= 3.5) {
    return lerp(0.08, 0.14, combined);
  }
  return lerp(0, 0.075, clamp(totalDwellSec / 3.5, 0, 1));
}

/**
 * 单节点视网膜暂留与非线性显影衰减曲线：
 * - 0.00 ~ 0.22：显影高明度暂留平台（肉眼清晰感知轨迹余晖）
 * - 0.22 ~ 1.00：非线性幂次平滑沉退至 0，同时光斑外缘柔和扩散
 */
function evaluateNodeCurve(ageMs: number, lifetimeMs: number): { alphaFactor: number; radiusScale: number } {
  const u = clamp(ageMs / Math.max(lifetimeMs, 1), 0, 1);
  if (u >= 1) {
    return { alphaFactor: 0, radiusScale: 1.24 };
  }
  const rise = smoothstep(0, 0.035, u);
  const decay = u < 0.24 ? 1.0 : Math.pow(1 - smoothstep(0.2, 1.0, u), 1.55);
  const radiusScale = 1 + 0.24 * smoothstep(0.2, 1.0, u);
  return {
    alphaFactor: clamp(rise * decay, 0, 1),
    radiusScale,
  };
}

/**
 * 暗房时间残像与凝视记忆场（AfterimageField）：
 * - 维护与帧率无关的轨迹留痕队列（2.5s ~ 4.0s 非线性梯度消散）
 * - 维护 12×12 解析覆盖格网，零回读计算实时显影面积、光束重心与不可逆凝视微痕
 */
export class AfterimageField {
  private readonly plateId: string;
  private trail: TrailNode[] = [];
  private liveGrid = new Float32Array(GRID_CELLS);
  private visitMask = new Uint8Array(GRID_CELLS);
  private heatGrid = new Float32Array(GRID_CELLS);

  private visitCoveredCount = 0;
  private visitCountedFull = false;

  private fullIlluminationCount = 0;
  private totalDwellSec = 0;

  private lastStampX = -1;
  private lastStampY = -1;
  private lastStampMs = 0;
  private lastDwellPulseMs = 0;
  private lastBreathPulseMs = 0;
  private lastPersistMs = 0;
  private heatDirty = true;

  private lastFocusX = 0.5;
  private lastFocusY = 0.5;

  constructor(plateId: string) {
    this.plateId = plateId;
    const loaded = loadGazeRecord(plateId);
    this.fullIlluminationCount = loaded.fullIlluminationCount;
    this.totalDwellSec = loaded.totalDwellSec;
    for (let i = 0; i < GRID_CELLS; i++) {
      this.heatGrid[i] = clamp(loaded.heatGrid[i] ?? 0, 0, 1);
    }
    this.heatDirty = true;
  }

  public getImprintAlpha(): number {
    return computeImprintAlpha(this.fullIlluminationCount, this.totalDwellSec);
  }

  public getFullIlluminationCount(): number {
    return this.fullIlluminationCount;
  }

  public getTotalDwellSec(): number {
    return this.totalDwellSec;
  }

  public hasActiveTrail(): boolean {
    return this.trail.length > 0;
  }

  public isHeatDirty(): boolean {
    return this.heatDirty;
  }

  public resetPointerOrigin(): void {
    this.lastStampX = -1;
    this.lastStampY = -1;
  }

  /**
   * 具身呼气散雾（Breath Dispersion）：
   * 当测度到轻吹/深呼气（或松开空格键呼气）时，自中心向四周辐射吹散失焦雾气并显影底层记忆
   */
  public applyBreathDispersion(
    airflow: number,
    originX = 0.5,
    originY = 0.5,
    nowMs = performance.now(),
  ): void {
    const flow = clamp(airflow, 0, 1);
    if (flow <= 0.04) return;
    if (nowMs - this.lastBreathPulseMs < 115) return;
    this.lastBreathPulseMs = nowMs;

    const cx = clamp(lerp(0.5, originX, 0.35), 0.18, 0.82);
    const cy = clamp(lerp(0.5, originY, 0.35), 0.18, 0.82);
    const radialSpread = lerp(0.08, 0.35, flow);
    const baseAngle = (nowMs * 0.0022) % (Math.PI * 2);

    // 中心呼气瞬态开雾
    this.pushStamp(
      cx,
      cy,
      nowMs,
      lerp(2500, 3600, flow),
      lerp(0.24, 0.34, flow),
      clamp(0.42 + flow * 0.44, 0.38, 0.88),
    );

    // 四向气流扩散波瓣
    for (let i = 0; i < 4; i++) {
      const ang = baseAngle + (i * Math.PI) / 2;
      const sx = clamp(
        cx + Math.cos(ang) * radialSpread * (0.58 + (i % 2) * 0.32),
        0.06,
        0.94,
      );
      const sy = clamp(
        cy + Math.sin(ang) * radialSpread * (0.58 + ((i + 1) % 2) * 0.32),
        0.06,
        0.94,
      );
      this.pushStamp(
        sx,
        sy,
        nowMs - i * 16,
        lerp(2600, 3850, flow),
        lerp(0.21, 0.32, flow),
        clamp(0.38 + flow * 0.46, 0.36, 0.88),
      );
    }
  }

  /** 将指针划过路径写入轨迹留痕缓冲区，自动插值补点避免高速移动断层 */
  public stampPointer(normX: number, normY: number, nowMs: number, force = false): void {
    const nx = clamp(normX, 0, 1);
    const ny = clamp(normY, 0, 1);

    if (this.lastStampX < 0 || this.lastStampY < 0) {
      this.pushStamp(nx, ny, nowMs, 3550, 0.245, 0.92);
      this.lastStampX = nx;
      this.lastStampY = ny;
      this.lastStampMs = nowMs;
      this.lastDwellPulseMs = nowMs;
      return;
    }

    const dx = nx - this.lastStampX;
    const dy = ny - this.lastStampY;
    const dist = Math.hypot(dx, dy);

    if (!force && dist < STAMP_SPACING_NORM * 0.72) {
      return;
    }

    const dtSec = Math.max((nowMs - this.lastStampMs) / 1000, 0.008);
    const speed = dist / dtSec;
    // 慢移/常规细赏 => 寿命 3.4s ~ 4.0s 且光斑饱满；疾掠快扫 => 2.5s ~ 3.0s 轻灵拖尾
    const dwellFactor = 1 - smoothstep(0.35, 2.4, speed);
    const lifetimeMs = lerp(MIN_TRAIL_LIFETIME_MS, MAX_TRAIL_LIFETIME_MS, dwellFactor);
    const baseRadius = lerp(0.195, 0.265, dwellFactor);
    const peakAlpha = lerp(0.74, 0.94, dwellFactor);

    const steps = Math.min(6, Math.max(1, Math.ceil(dist / STAMP_SPACING_NORM)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = this.lastStampX + dx * t;
      const sy = this.lastStampY + dy * t;
      // 线性插值创建微时间戳梯度，使长路径尾端与前端按时间先后自然褪色
      const stampedAt = nowMs - (steps - s) * 8;
      this.pushStamp(sx, sy, stampedAt, lifetimeMs, baseRadius, peakAlpha);
    }

    this.lastStampX = nx;
    this.lastStampY = ny;
    this.lastStampMs = nowMs;
    this.lastDwellPulseMs = nowMs;
  }

  private pushStamp(
    x: number,
    y: number,
    createdAt: number,
    lifetimeMs: number,
    baseRadius: number,
    peakAlpha: number,
  ): void {
    this.trail.push({
      x,
      y,
      createdAt,
      lifetimeMs: clamp(lifetimeMs, MIN_TRAIL_LIFETIME_MS, MAX_TRAIL_LIFETIME_MS),
      baseRadius,
      peakAlpha,
    });

    if (this.trail.length > MAX_TRAIL_NODES) {
      this.trail.splice(0, this.trail.length - MAX_TRAIL_NODES);
    }

    this.accumulateVisitAndHeat(x, y, baseRadius * 0.95, 0.085);
  }

  private accumulateVisitAndHeat(cx: number, cy: number, radiusNorm: number, heatGain: number): void {
    const colMin = Math.max(0, Math.floor((cx - radiusNorm) * AFTERIMAGE_GRID_COLS));
    const colMax = Math.min(AFTERIMAGE_GRID_COLS - 1, Math.floor((cx + radiusNorm) * AFTERIMAGE_GRID_COLS));
    const rowMin = Math.max(0, Math.floor((cy - radiusNorm) * AFTERIMAGE_GRID_ROWS));
    const rowMax = Math.min(AFTERIMAGE_GRID_ROWS - 1, Math.floor((cy + radiusNorm) * AFTERIMAGE_GRID_ROWS));

    for (let r = rowMin; r <= rowMax; r++) {
      const cellY = (r + 0.5) / AFTERIMAGE_GRID_ROWS;
      for (let c = colMin; c <= colMax; c++) {
        const cellX = (c + 0.5) / AFTERIMAGE_GRID_COLS;
        const d = Math.hypot(cellX - cx, cellY - cy);
        if (d <= radiusNorm) {
          const idx = r * AFTERIMAGE_GRID_COLS + c;
          const falloff = 1 - d / Math.max(radiusNorm, 0.001);
          if (this.visitMask[idx] === 0 && falloff > 0.18) {
            this.visitMask[idx] = 1;
            this.visitCoveredCount += 1;
          }
          const nextHeat = clamp(this.heatGrid[idx] + heatGain * falloff, 0, 1);
          if (nextHeat > this.heatGrid[idx] + 0.002) {
            this.heatGrid[idx] = nextHeat;
            this.heatDirty = true;
          }
        }
      }
    }
  }

  /** 逐帧推进轨迹寿命、计算实时显影面积、追踪完整照亮次数与不可逆微痕 */
  public step(params: AfterimageStepParams): AfterimageStepResult {
    const { nowMs, dtSec, hovered, cursorX, cursorY, fullExpand } = params;

    // 1. 悬停驻足时定期注入 4.0s 深层凝视残像光斑并累加停留秒数
    if (hovered) {
      this.totalDwellSec += dtSec;
      if (nowMs - this.lastDwellPulseMs >= DWELL_PULSE_INTERVAL_MS) {
        this.pushStamp(cursorX, cursorY, nowMs, MAX_TRAIL_LIFETIME_MS, 0.275, 0.96);
        this.lastDwellPulseMs = nowMs;
      }
    } else if (fullExpand >= 0.85) {
      // 点击全幅展开定影态：记入整幅照亮并柔和累计凝视时长
      this.totalDwellSec += dtSec * 0.45;
      if (this.visitCoveredCount < GRID_CELLS) {
        this.visitMask.fill(1);
        this.visitCoveredCount = GRID_CELLS;
        for (let i = 0; i < GRID_CELLS; i++) {
          this.heatGrid[i] = Math.max(this.heatGrid[i], 0.42);
        }
        this.heatDirty = true;
      }
    }

    // 2. 清理已过期的余晖轨迹节点
    let writeIdx = 0;
    for (let i = 0; i < this.trail.length; i++) {
      const node = this.trail[i];
      if (nowMs - node.createdAt < node.lifetimeMs) {
        this.trail[writeIdx] = node;
        writeIdx += 1;
      }
    }
    this.trail.length = writeIdx;

    // 3. 在 12×12 格网解析评估当前实时显影面积 liveCoverage 与发光重心
    this.liveGrid.fill(clamp(fullExpand, 0, 1));

    const applySpotToLiveGrid = (cx: number, cy: number, radiusNorm: number, alpha: number) => {
      if (alpha <= 0.02) return;
      const colMin = Math.max(0, Math.floor((cx - radiusNorm) * AFTERIMAGE_GRID_COLS));
      const colMax = Math.min(AFTERIMAGE_GRID_COLS - 1, Math.floor((cx + radiusNorm) * AFTERIMAGE_GRID_COLS));
      const rowMin = Math.max(0, Math.floor((cy - radiusNorm) * AFTERIMAGE_GRID_ROWS));
      const rowMax = Math.min(AFTERIMAGE_GRID_ROWS - 1, Math.floor((cy + radiusNorm) * AFTERIMAGE_GRID_ROWS));

      for (let r = rowMin; r <= rowMax; r++) {
        const cellY = (r + 0.5) / AFTERIMAGE_GRID_ROWS;
        for (let c = colMin; c <= colMax; c++) {
          const cellX = (c + 0.5) / AFTERIMAGE_GRID_COLS;
          const d = Math.hypot(cellX - cx, cellY - cy);
          if (d < radiusNorm) {
            const idx = r * AFTERIMAGE_GRID_COLS + c;
            const local = alpha * (1 - smoothstep(0.12, 1.0, d / radiusNorm));
            // 叠加接近 1.0 的柔和饱和累加
            const prev = this.liveGrid[idx];
            this.liveGrid[idx] = Math.min(1, prev + local * (1 - prev * 0.55));
          }
        }
      }
    };

    for (let i = 0; i < this.trail.length; i++) {
      const node = this.trail[i];
      const { alphaFactor, radiusScale } = evaluateNodeCurve(nowMs - node.createdAt, node.lifetimeMs);
      applySpotToLiveGrid(node.x, node.y, node.baseRadius * radiusScale, node.peakAlpha * alphaFactor);
    }

    if (hovered) {
      applySpotToLiveGrid(cursorX, cursorY, 0.28, 1.0);
    }

    let sumCov = 0;
    let weightSum = 0;
    let weightedX = 0;
    let weightedY = 0;

    for (let r = 0; r < AFTERIMAGE_GRID_ROWS; r++) {
      const cellY = (r + 0.5) / AFTERIMAGE_GRID_ROWS;
      for (let c = 0; c < AFTERIMAGE_GRID_COLS; c++) {
        const v = this.liveGrid[r * AFTERIMAGE_GRID_COLS + c];
        sumCov += v;
        if (v > 0.05) {
          const cellX = (c + 0.5) / AFTERIMAGE_GRID_COLS;
          weightedX += cellX * v;
          weightedY += cellY * v;
          weightSum += v;
        }
      }
    }

    const liveCoverage = clamp(sumCov / GRID_CELLS, 0, 1);
    if (hovered) {
      this.lastFocusX = cursorX;
      this.lastFocusY = cursorY;
    } else if (weightSum > 0.05) {
      this.lastFocusX = clamp(weightedX / weightSum, 0, 1);
      this.lastFocusY = clamp(weightedY / weightSum, 0, 1);
    }

    // 4. 判定单次完整照亮与回落解锁
    let justCompletedFullIllumination = false;
    const visitRatio = this.visitCoveredCount / GRID_CELLS;
    if (!this.visitCountedFull && visitRatio >= FULL_ILLUMINATION_THRESHOLD) {
      this.visitCountedFull = true;
      this.fullIlluminationCount += 1;
      justCompletedFullIllumination = true;
      this.persistNow(nowMs);
    } else if (!hovered && fullExpand < 0.05 && liveCoverage < REARM_COVERAGE_THRESHOLD) {
      if (this.visitCoveredCount > 0 || this.visitCountedFull) {
        this.visitMask.fill(0);
        this.visitCoveredCount = 0;
        this.visitCountedFull = false;
        this.persistNow(nowMs);
      }
    } else if (hovered && nowMs - this.lastPersistMs > 1800) {
      this.persistNow(nowMs);
    }

    const imprintAlpha = this.getImprintAlpha();
    const imprintRatio = clamp(imprintAlpha / 0.14, 0, 1);

    return {
      liveCoverage,
      trailCount: this.trail.length,
      hasActiveTrail: this.trail.length > 0,
      focusX: this.lastFocusX,
      focusY: this.lastFocusY,
      fullIlluminationCount: this.fullIlluminationCount,
      totalDwellSec: this.totalDwellSec,
      imprintAlpha,
      imprintRatio,
      justCompletedFullIllumination,
    };
  }

  public persistNow(nowMs = performance.now()): void {
    this.lastPersistMs = nowMs;
    saveGazeRecord(this.plateId, {
      fullIlluminationCount: this.fullIlluminationCount,
      totalDwellSec: this.totalDwellSec,
      heatGrid: Array.from(this.heatGrid),
    });
  }

  /** 将当前活跃余晖轨迹与实时显影光束渲染至离屏低分辨率遮罩画布 */
  public renderMask(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    params: {
      nowMs: number;
      hovered: boolean;
      cursorX: number;
      cursorY: number;
      fullExpand: number;
    },
  ): void {
    const { nowMs, hovered, cursorX, cursorY, fullExpand } = params;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (fullExpand >= 0.995) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      return;
    }

    const maxDim = Math.max(w, h, 120);

    // 1. 点击展开全幅时的液面扩散显影波
    if (fullExpand > 0.004) {
      const cx = cursorX * w;
      const cy = cursorY * h;
      const floodR = lerp(maxDim * 0.28, maxDim * 1.55, fullExpand);
      const grad = ctx.createRadialGradient(cx, cy, floodR * 0.08, cx, cy, floodR);
      const coreA = clamp(fullExpand * 1.15, 0, 1);
      const midA = clamp(fullExpand * 0.88, 0, 1);
      const edgeA = clamp(Math.pow(fullExpand, 1.35), 0, 1);
      grad.addColorStop(0, `rgba(255,255,255,${coreA.toFixed(3)})`);
      grad.addColorStop(0.58, `rgba(255,255,255,${midA.toFixed(3)})`);
      grad.addColorStop(1, `rgba(255,255,255,${edgeA.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. 非线性延迟残像光迹（'lighter' 柔和累加，天然封顶 1.0 且绝无暗边接缝）
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < this.trail.length; i++) {
      const node = this.trail[i];
      const ageMs = nowMs - node.createdAt;
      if (ageMs >= node.lifetimeMs) continue;

      const { alphaFactor, radiusScale } = evaluateNodeCurve(ageMs, node.lifetimeMs);
      const alpha = clamp(node.peakAlpha * alphaFactor, 0, 1);
      if (alpha <= 0.008) continue;

      const px = node.x * w;
      const py = node.y * h;
      const radius = node.baseRadius * maxDim * radiusScale;

      const g = ctx.createRadialGradient(px, py, radius * 0.05, px, py, radius);
      g.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(3)})`);
      g.addColorStop(0.42, `rgba(255,255,255,${(alpha * 0.68).toFixed(3)})`);
      g.addColorStop(0.74, `rgba(255,255,255,${(alpha * 0.22).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');

      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. 当前指针实时显影光核：中心温润显影（0.94 银盐留白，保留一层极细微的暗房呼吸感，拒绝数码生硬刮除）
    if (hovered) {
      const px = cursorX * w;
      const py = cursorY * h;
      const coreR = maxDim * 0.295;
      const g = ctx.createRadialGradient(px, py, coreR * 0.08, px, py, coreR);
      g.addColorStop(0, 'rgba(255,255,255,0.94)');
      g.addColorStop(0.46, 'rgba(255,255,255,0.78)');
      g.addColorStop(0.78, 'rgba(255,255,255,0.26)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, coreR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** 绘制显影光束与近期余晖前沿的极克制暗房暖光微晕 */
  public renderFrontierGlow(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    params: {
      nowMs: number;
      hovered: boolean;
      cursorX: number;
      cursorY: number;
      fullExpand: number;
      accentRgb: string;
    },
  ): void {
    const { nowMs, hovered, cursorX, cursorY, fullExpand, accentRgb } = params;
    const damp = 1 - fullExpand * 0.62;
    if (damp <= 0.05) return;

    const maxDim = Math.max(w, h, 240);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // 近期余晖轨迹微弱暖晕（仅 1100ms 内的鲜活光迹保留温润暗房余光）
    const stride = this.trail.length > 36 ? 2 : 1;
    for (let i = 0; i < this.trail.length; i += stride) {
      const node = this.trail[i];
      const ageMs = nowMs - node.createdAt;
      if (ageMs >= 1150) continue;
      const freshness = Math.pow(1 - ageMs / 1150, 2.0);
      const glowA = freshness * 0.095 * damp;
      if (glowA <= 0.005) continue;

      const px = node.x * w;
      const py = node.y * h;
      const r = node.baseRadius * maxDim * 1.15;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(${accentRgb}, ${glowA.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(237, 235, 228, ${(glowA * 0.32).toFixed(3)})`);
      g.addColorStop(1, `rgba(${accentRgb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 实时光束焦点柔和暖晕
    if (hovered) {
      const px = cursorX * w;
      const py = cursorY * h;
      const r = maxDim * 0.38;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(${accentRgb}, ${(0.22 * damp).toFixed(3)})`);
      g.addColorStop(0.36, `rgba(237, 235, 228, ${(0.08 * damp).toFixed(3)})`);
      g.addColorStop(0.68, `rgba(255, 68, 26, ${(0.03 * damp).toFixed(3)})`);
      g.addColorStop(1, 'rgba(242, 184, 114, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** 将 12×12 不可逆凝视热力格网绘制到极小离屏画布，供明暗轮廓微痕做空间调制 */
  public paintHeatMask(canvas: HTMLCanvasElement): void {
    if (canvas.width !== AFTERIMAGE_GRID_COLS || canvas.height !== AFTERIMAGE_GRID_ROWS) {
      canvas.width = AFTERIMAGE_GRID_COLS;
      canvas.height = AFTERIMAGE_GRID_ROWS;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(AFTERIMAGE_GRID_COLS, AFTERIMAGE_GRID_ROWS);
    const data = img.data;
    for (let i = 0; i < GRID_CELLS; i++) {
      const v = clamp(this.heatGrid[i], 0, 1);
      const p = i * 4;
      data[p] = 255;
      data[p + 1] = 255;
      data[p + 2] = 255;
      data[p + 3] = Math.round(v * 255);
    }
    ctx.putImageData(img, 0, 0);
    this.heatDirty = false;
  }
}
