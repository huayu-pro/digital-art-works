import * as THREE from 'three';
import * as Comlink from 'comlink';
import { SCROLL_SECTIONS } from '../config/curatorData';
import type { TileWorkerAPI } from './TileWorker';

export interface TileSlot {
  sectionIndex: number;
  lod: number;
  lastUsedTime: number;
  byteSize: number;
  loaded: boolean;
}

export class VirtualTileManager {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly worker: Worker;
  private readonly workerApi: Comlink.Remote<TileWorkerAPI>;
  private readonly isSoftwareGl: boolean;
  private readonly vramBudgetBytes: number;

  public readonly atlasTexture: THREE.Texture;
  public readonly atlasWidth: number;
  public readonly atlasHeight: number;
  private readonly tileWidth: number;

  private readonly slots: TileSlot[] = [];
  private readonly pendingKeys = new Set<string>();
  private currentVramBytes = 0;
  private isCustomScroll = false;
  private onAtlasUpdated?: () => void;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    isSoftwareGl: boolean,
    isMobile: boolean,
    onAtlasUpdated?: () => void
  ) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;
    this.onAtlasUpdated = onAtlasUpdated;
    this.vramBudgetBytes = isMobile ? 96 * 1024 * 1024 : 256 * 1024 * 1024;

    const maxTexSize = renderer.capabilities.maxTextureSize || 4096;
    const desiredAtlasW = isSoftwareGl ? 3072 : isMobile ? 3072 : Math.min(maxTexSize, 6144);
    this.tileWidth = Math.floor(desiredAtlasW / 6);
    this.atlasWidth = this.tileWidth * 6;
    this.atlasHeight = isSoftwareGl ? 512 : isMobile ? 512 : 768;

    // Clean warm aged-silk backing canvas for semantic analysis & user-dropped local scrolls (zero external image fetches)
    const backing = document.createElement('canvas');
    backing.width = this.atlasWidth;
    backing.height = this.atlasHeight;
    const ctx = backing.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.fillStyle = '#c8b38a';
      ctx.fillRect(0, 0, this.atlasWidth, this.atlasHeight);
    }

    this.atlasTexture = new THREE.CanvasTexture(backing);
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.atlasTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.atlasTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.atlasTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.atlasTexture.magFilter = THREE.LinearFilter;
    this.atlasTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.atlasTexture.generateMipmaps = true;
    this.atlasTexture.needsUpdate = true;

    for (let i = 0; i < SCROLL_SECTIONS.length; i++) {
      this.slots.push({
        sectionIndex: i,
        lod: 0,
        lastUsedTime: 0,
        byteSize: 0,
        loaded: true,
      });
    }

    this.worker = new Worker(new URL('./TileWorker.ts', import.meta.url), { type: 'module' });
    this.workerApi = Comlink.wrap<TileWorkerAPI>(this.worker);
  }

  /**
   * Velocity Frustum Prefetching hook (no-op when default 3D Three.js world is active; active for custom remounted scrolls)
   */
  public updateFrustum(_scrollProgress: number, _scrollVelocity: number, _diveFactor: number): void {
    if (this.disposed || this.isCustomScroll) return;
    this.enforceVramBudget();
  }

  /**
   * Remounts a user-dropped ultra-HD local handscroll image off-thread via TileWorker
   * and returns the new natural scroll aspect ratio.
   */
  public async remountLocalScroll(file: Blob): Promise<{ aspect: number }> {
    const sliced = await this.workerApi.sliceCustomScrollFile(file, 2048);
    this.isCustomScroll = true;

    const canvas = this.atlasTexture.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.fillStyle = '#c8b38a';
      ctx.fillRect(0, 0, this.atlasWidth, this.atlasHeight);
      const count = sliced.tiles.length;
      const sliceDrawW = this.atlasWidth / count;
      for (let i = 0; i < count; i++) {
        const tile = sliced.tiles[i];
        ctx.save();
        ctx.translate(i * sliceDrawW, this.atlasHeight);
        ctx.scale(1, -1);
        ctx.drawImage(tile.bitmap, 0, 0, sliceDrawW, this.atlasHeight);
        ctx.restore();
        tile.bitmap.close();
      }
    }
    this.atlasTexture.needsUpdate = true;
    this.onAtlasUpdated?.();
    const aspect = Math.max(2.0, sliced.totalWidth / Math.max(1, sliced.totalHeight));
    return { aspect };
  }

  /** Samples the opening-right mountain ridge silhouette directly from the live scroll atlas (Round 3) */
  public extractOpeningRidgePoints(count = 24, viewLeftU = 0.835, viewRightU = 1.0): Float32Array {
    const pts = new Float32Array(count * 2);
    const canvas = this.atlasTexture.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        pts[i * 2] = 0.06 + t * 0.62;
        pts[i * 2 + 1] = 0.56 + Math.sin(t * Math.PI * 1.8) * 0.14;
      }
      return pts;
    }

    // Account for Z3 frustum overscan (1.08) so screenUV [0..1] matches exact visible pixels of uSceneTex
    const overscan = 1.08;
    const midU = (viewLeftU + viewRightU) * 0.5;
    const visibleSpanU = (viewRightU - viewLeftU) / overscan;
    const visLeftU = midU - visibleSpanU * 0.5;
    const visRightU = midU + visibleSpanU * 0.5;

    // Measure unified top silk-sky baseline across the visible opening sky strip (top 4% of visible region)
    const skyStripX0 = Math.max(0, Math.floor(visLeftU * this.atlasWidth));
    const skyStripW = Math.max(8, Math.min(this.atlasWidth - skyStripX0, Math.floor(visibleSpanU * this.atlasWidth)));
    const skyStripY = Math.max(2, Math.floor(this.atlasHeight * 0.045));
    const skyRow = ctx.getImageData(skyStripX0, skyStripY, skyStripW, 4).data;
    let skySumR = 0;
    let skySumG = 0;
    let skySumB = 0;
    let skySamples = 0;
    for (let i = 0; i < skyRow.length; i += 16) {
      const r = skyRow[i];
      const g = skyRow[i + 1];
      const b = skyRow[i + 2];
      if (r > 120 && g > 95 && r >= g) {
        skySumR += r;
        skySumG += g;
        skySumB += b;
        skySamples++;
      }
    }
    const skyR = skySamples > 4 ? skySumR / skySamples : 178;
    const skyG = skySamples > 4 ? skySumG / skySamples : 150;
    const skyB = skySamples > 4 ? skySumB / skySamples : 112;

    const rawY = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const screenX = 0.06 + (i / (count - 1)) * 0.62;
      const sampleU = Math.max(0.001, Math.min(0.999, visLeftU + screenX * (visRightU - visLeftU)));
      const sampleX = Math.min(this.atlasWidth - 1, Math.floor(sampleU * this.atlasWidth));
      const colData = ctx.getImageData(sampleX, 0, 1, this.atlasHeight).data;

      let bestAtlasY = 0.52;
      let found = false;
      for (let y = Math.floor(this.atlasHeight * 0.055); y < Math.floor(this.atlasHeight * 0.78); y++) {
        const idx = y * 4;
        const dr = colData[idx] - skyR;
        const dg = colData[idx + 1] - skyG;
        const db = colData[idx + 2] - skyB;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        const darker = (skyR + skyG + skyB) - (colData[idx] + colData[idx + 1] + colData[idx + 2]);
        if (dist > 34 && darker > 26) {
          bestAtlasY = 1.0 - y / this.atlasHeight;
          found = true;
          break;
        }
      }
      // Map atlas V to screen V accounting for Z3 overscan, crowning 1.4% above the actual summit ridge
      const screenY = (bestAtlasY - 0.5) * overscan + 0.5 + 0.014;
      rawY[i] = found ? screenY : 0.52;
    }

    // 2-pass Gaussian smoothing preserving dramatic opening peak rhythm
    for (let pass = 0; pass < 2; pass++) {
      const prev = rawY.slice();
      for (let i = 1; i < count - 1; i++) {
        rawY[i] = prev[i - 1] * 0.25 + prev[i] * 0.5 + prev[i + 1] * 0.25;
      }
    }

    for (let i = 0; i < count; i++) {
      pts[i * 2] = 0.06 + (i / (count - 1)) * 0.62;
      pts[i * 2 + 1] = Math.max(0.28, Math.min(0.93, rawY[i]));
    }
    return pts;
  }

  /** Extracts 128-sample full-scroll skyline height profile for Round 9 InkRiverNav */
  public extractFullRidgeProfile(samples = 128): Float32Array {
    const out = new Float32Array(samples);
    const canvas = this.atlasTexture.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      out.fill(0.4);
      return out;
    }

    const skyRefY = Math.max(2, Math.floor(this.atlasHeight * 0.035));
    for (let i = 0; i < samples; i++) {
      const x = Math.min(this.atlasWidth - 1, Math.floor((i / (samples - 1)) * (this.atlasWidth - 1)));
      const col = ctx.getImageData(x, 0, 1, this.atlasHeight).data;
      const skyIdx = skyRefY * 4;
      const skyR = col[skyIdx];
      const skyG = col[skyIdx + 1];
      const skyB = col[skyIdx + 2];
      const skySum = skyR + skyG + skyB;

      let peakH = 0.18;
      for (let y = Math.floor(this.atlasHeight * 0.07); y < Math.floor(this.atlasHeight * 0.80); y++) {
        const idx = y * 4;
        const r = col[idx];
        const g = col[idx + 1];
        const b = col[idx + 2];
        const lumDrop = skySum - (r + g + b);
        const chromaDiff = Math.abs(r - skyR) + Math.abs(g - skyG) + Math.abs(b - skyB);
        if (lumDrop > 40 && chromaDiff > 52) {
          peakH = Math.max(0.16, Math.min(0.94, 1.0 - y / this.atlasHeight));
          break;
        }
      }
      out[i] = peakH;
    }
    return out;
  }

  private enforceVramBudget(): void {
    if (this.currentVramBytes <= this.vramBudgetBytes) return;
    let oldestIdx = -1;
    let oldestTime = Infinity;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].loaded && this.slots[i].lastUsedTime < oldestTime) {
        oldestTime = this.slots[i].lastUsedTime;
        oldestIdx = i;
      }
    }
    if (oldestIdx >= 0) {
      this.currentVramBytes = Math.max(0, this.currentVramBytes - this.slots[oldestIdx].byteSize);
      this.slots[oldestIdx].lod = 0;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.pendingKeys.forEach((k) => {
      void this.workerApi.abortTile(k);
    });
    this.pendingKeys.clear();
    this.atlasTexture.dispose();
    this.worker.terminate();
  }
}
