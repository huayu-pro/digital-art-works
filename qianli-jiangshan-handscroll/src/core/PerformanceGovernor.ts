// 60帧滚动 EMA 性能稳压器、Software-WebGL 检测、动态 DPR 与 WebGL 上下文无损恢复守卫

export type QualityTier = 'high' | 'medium' | 'mobile' | 'software';

export interface QualityProfile {
  tier: QualityTier;
  maxDpr: number;
  jacobiIterations: number;
  fluidSize: readonly [number, number];
  waveSize: readonly [number, number];
  reliefSegments: readonly [number, number];
  pomSteps: number;
  enableDoF: boolean;
}

const PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    maxDpr: 2.0,
    jacobiIterations: 20,
    fluidSize: [384, 192],
    waveSize: [256, 128],
    reliefSegments: [384, 56],
    pomSteps: 8,
    enableDoF: true,
  },
  medium: {
    tier: 'medium',
    maxDpr: 1.5,
    jacobiIterations: 14,
    fluidSize: [320, 160],
    waveSize: [224, 112],
    reliefSegments: [256, 40],
    pomSteps: 6,
    enableDoF: true,
  },
  mobile: {
    tier: 'mobile',
    maxDpr: 1.25,
    jacobiIterations: 10,
    fluidSize: [256, 128],
    waveSize: [192, 96],
    reliefSegments: [192, 32],
    pomSteps: 4,
    enableDoF: true,
  },
  software: {
    tier: 'software',
    maxDpr: 1.0,
    jacobiIterations: 4,
    fluidSize: [128, 64],
    waveSize: [128, 64],
    reliefSegments: [128, 24],
    pomSteps: 3,
    enableDoF: false,
  },
};

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class PerformanceGovernor {
  public readonly isSoftwareGl: boolean;
  public readonly isMobile: boolean;
  private emaFrameMs = 16.6;
  private overBudgetFrames = 0;
  private underBudgetFrames = 0;
  private currentDpr = 1.0;
  private currentTier: QualityTier;
  private readonly alpha = 0.05;
  private readonly onDprChange?: (dpr: number, tier: QualityTier) => void;

  constructor(onDprChange?: (dpr: number, tier: QualityTier) => void) {
    this.onDprChange = onDprChange;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobile = typeof window !== 'undefined' && (window.innerWidth < 768 || navigator.maxTouchPoints > 1);

    if (this.isSoftwareGl) {
      this.currentTier = 'software';
    } else if (this.isMobile) {
      this.currentTier = 'mobile';
    } else {
      this.currentTier = 'high';
    }

    const hwDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.currentDpr = Math.min(hwDpr, PROFILES[this.currentTier].maxDpr);
  }

  public getProfile(): QualityProfile {
    return PROFILES[this.currentTier];
  }

  public getDpr(): number {
    return this.currentDpr;
  }

  public getTier(): QualityTier {
    return this.currentTier;
  }

  public getEmaFrameMs(): number {
    return this.emaFrameMs;
  }

  /** 每帧调用（零堆分配），60 帧滚动 EMA 自动稳压 */
  public recordFrame(frameMs: number): void {
    if (this.isSoftwareGl) return;
    const clamped = Math.max(4, Math.min(80, frameMs));
    this.emaFrameMs = this.emaFrameMs * (1 - this.alpha) + clamped * this.alpha;

    if (this.emaFrameMs > 18.5) {
      this.overBudgetFrames++;
      this.underBudgetFrames = 0;
      if (this.overBudgetFrames >= 60) {
        this.overBudgetFrames = 0;
        this.stepDown();
      }
    } else if (this.emaFrameMs < 13.5) {
      this.underBudgetFrames++;
      this.overBudgetFrames = 0;
      if (this.underBudgetFrames >= 180) {
        this.underBudgetFrames = 0;
        this.stepUp();
      }
    }
  }

  private stepDown(): void {
    let changed = false;
    if (this.currentDpr > 1.05) {
      this.currentDpr = Math.max(1.0, Number((this.currentDpr - 0.25).toFixed(2)));
      changed = true;
    } else if (this.currentTier === 'high') {
      this.currentTier = 'medium';
      changed = true;
    } else if (this.currentTier === 'medium') {
      this.currentTier = 'mobile';
      changed = true;
    }
    if (changed && this.onDprChange) {
      this.onDprChange(this.currentDpr, this.currentTier);
    }
  }

  private stepUp(): void {
    const hwDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetMax = Math.min(hwDpr, PROFILES[this.currentTier].maxDpr);
    if (this.currentDpr < targetMax - 0.05) {
      this.currentDpr = Math.min(targetMax, Number((this.currentDpr + 0.2).toFixed(2)));
      if (this.onDprChange) {
        this.onDprChange(this.currentDpr, this.currentTier);
      }
    }
  }

  public bindContextRecovery(
    canvas: HTMLCanvasElement,
    onLost: () => void,
    onRestored: () => void
  ): () => void {
    const handleLost = (e: Event) => {
      e.preventDefault();
      onLost();
    };
    const handleRestored = () => {
      onRestored();
    };
    canvas.addEventListener('webglcontextlost', handleLost, false);
    canvas.addEventListener('webglcontextrestored', handleRestored, false);
    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost, false);
      canvas.removeEventListener('webglcontextrestored', handleRestored, false);
    };
  }
}
