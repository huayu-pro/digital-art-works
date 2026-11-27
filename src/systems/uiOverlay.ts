import { ERA_ORDER, type EraId, type EraLightingConfig } from '../config/eras';
import { CAMERA_ORDER, CAMERA_PRESETS, type CameraId } from '../config/worldLayout';
import type { PostViewMode } from '../post/PainterlyPipeline';
import type { QualityTier } from '../world/MonetWorld';
import type { NavigationMode } from './cameraRig';

export type DebugChannel = 'final' | 'raw' | 'splats' | 'tensor' | 'kuwahara' | 'split';

export interface UIOverlayCallbacks {
  onSelectEra: (era: EraId) => void;
  onSelectCamera: (cam: CameraId) => void;
  onSelectNavMode: (mode: NavigationMode) => void;
  onSelectViewChannel: (channel: DebugChannel) => void;
  onChangeKuwaharaRadius: (val: number) => void;
  onChangeLutStrength: (val: number) => void;
  onChangeCanvasStrength: (val: number) => void;
  onChangeWindSpeed: (val: number) => void;
  onSelectQuality: (tier: QualityTier) => void;
}

export class UIOverlay {
  private readonly root: HTMLDivElement;
  private readonly galleryBar: HTMLDivElement;
  private readonly captionCard: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly debugPanel: HTMLDivElement;
  private readonly statsEl: HTMLDivElement;

  private readonly eraButtons = new Map<EraId, HTMLButtonElement>();
  private readonly camButtons = new Map<CameraId, HTMLButtonElement>();
  private readonly navButtons = new Map<NavigationMode, HTMLButtonElement>();
  private readonly channelButtons = new Map<DebugChannel, HTMLButtonElement>();
  private readonly qualityButtons = new Map<QualityTier, HTMLButtonElement>();

  private debugOpen = false;
  private captionTimer: number | null = null;

  constructor(
    eras: Record<EraId, EraLightingConfig>,
    initialEra: EraId,
    initialCam: CameraId,
    callbacks: UIOverlayCallbacks
  ) {
    const style = document.createElement('style');
    style.textContent = `
      .monet-ui {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 20;
        color: #f4efe6;
        user-select: none;
      }
      .monet-pill-bar {
        position: fixed;
        left: 20px;
        bottom: 20px;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        padding: 10px 14px;
        background: rgba(24, 30, 42, 0.56);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 248, 235, 0.18);
        border-radius: 14px;
        box-shadow: 0 10px 30px rgba(10, 14, 24, 0.25);
        pointer-events: auto;
        max-width: calc(100vw - 40px);
      }
      .monet-group {
        display: flex;
        gap: 4px;
        align-items: center;
      }
      .monet-divider {
        width: 1px;
        height: 20px;
        background: rgba(255, 248, 235, 0.2);
        margin: 0 4px;
      }
      .monet-btn {
        background: transparent;
        color: rgba(244, 239, 230, 0.8);
        border: 1px solid transparent;
        border-radius: 8px;
        padding: 5px 9px;
        font-family: inherit;
        font-size: 12px;
        cursor: pointer;
        transition: all 0.2s ease;
        letter-spacing: 0.02em;
      }
      .monet-btn:hover {
        color: #fff;
        background: rgba(255, 248, 235, 0.1);
      }
      .monet-btn.active {
        color: #1f2633;
        background: rgba(243, 233, 212, 0.92);
        border-color: rgba(255, 255, 255, 0.5);
        font-weight: 600;
      }
      .monet-caption {
        position: fixed;
        top: 24px;
        left: 28px;
        pointer-events: none;
        transition: opacity 0.7s ease, transform 0.7s ease;
        text-shadow: 0 2px 12px rgba(16, 22, 34, 0.55);
      }
      .monet-caption.hidden {
        opacity: 0;
        transform: translateY(-6px);
      }
      .monet-caption-title {
        font-size: 22px;
        font-weight: 500;
        letter-spacing: 0.04em;
        color: #faf5eb;
      }
      .monet-caption-sub {
        font-size: 13px;
        font-style: italic;
        color: rgba(245, 238, 226, 0.85);
        margin-top: 2px;
      }
      .monet-ta-panel {
        position: fixed;
        top: 20px;
        right: 20px;
        width: 286px;
        padding: 14px 16px;
        background: rgba(20, 25, 36, 0.80);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 248, 235, 0.2);
        border-radius: 12px;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 12px;
        pointer-events: auto;
        display: none;
      }
      .monet-ta-panel.open {
        display: block;
      }
      .monet-ta-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 10px;
        font-weight: 600;
        color: #f4e8d1;
      }
      .monet-ta-section {
        margin-top: 10px;
      }
      .monet-ta-label {
        display: flex;
        justify-content: space-between;
        color: rgba(244, 239, 230, 0.82);
        margin-bottom: 4px;
      }
      .monet-ta-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 4px;
      }
      .monet-ta-panel input[type="range"] {
        width: 100%;
        accent-color: #d6b67d;
      }
      .monet-ta-stats {
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid rgba(255, 248, 235, 0.14);
        font-family: ui-monospace, monospace;
        font-size: 11px;
        color: #bfd1e5;
      }
    `;
    document.head.appendChild(style);

    this.root = document.createElement('div');
    this.root.className = 'monet-ui';

    // Top-left painting title caption
    this.captionCard = document.createElement('div');
    this.captionCard.className = 'monet-caption';
    this.titleEl = document.createElement('div');
    this.titleEl.className = 'monet-caption-title';
    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'monet-caption-sub';
    this.captionCard.appendChild(this.titleEl);
    this.captionCard.appendChild(this.subtitleEl);
    this.root.appendChild(this.captionCard);

    // Bottom-left frosted-glass gallery bar
    this.galleryBar = document.createElement('div');
    this.galleryBar.className = 'monet-pill-bar';

    const eraGroup = document.createElement('div');
    eraGroup.className = 'monet-group';
    for (const id of ERA_ORDER) {
      const btn = document.createElement('button');
      btn.className = 'monet-btn';
      btn.textContent = `${eras[id].label}`;
      btn.title = `${eras[id].label} (${eras[id].years})`;
      btn.onclick = () => {
        this.setActiveEra(id);
        callbacks.onSelectEra(id);
      };
      eraGroup.appendChild(btn);
      this.eraButtons.set(id, btn);
    }
    this.galleryBar.appendChild(eraGroup);

    const d1 = document.createElement('div');
    d1.className = 'monet-divider';
    this.galleryBar.appendChild(d1);

    const camGroup = document.createElement('div');
    camGroup.className = 'monet-group';
    const camLabels: Record<CameraId, string> = {
      cam1: '日本桥',
      cam2: '花圃',
      cam3: '垂柳',
      cam4: '玫瑰径',
      cam5: '鸟瞰',
    };
    for (const id of CAMERA_ORDER) {
      const btn = document.createElement('button');
      btn.className = 'monet-btn';
      btn.textContent = camLabels[id];
      btn.title = CAMERA_PRESETS[id].title;
      btn.onclick = () => {
        this.setActiveCam(id);
        this.setActiveNavMode('tour');
        this.showCaption(CAMERA_PRESETS[id].title, CAMERA_PRESETS[id].subtitle);
        callbacks.onSelectCamera(id);
      };
      camGroup.appendChild(btn);
      this.camButtons.set(id, btn);
    }
    this.galleryBar.appendChild(camGroup);

    const d2 = document.createElement('div');
    d2.className = 'monet-divider';
    this.galleryBar.appendChild(d2);

    const navGroup = document.createElement('div');
    navGroup.className = 'monet-group';
    for (const [m, label] of [
      ['tour', '巡礼'],
      ['walk', '漫游'],
    ] as const) {
      const btn = document.createElement('button');
      btn.className = 'monet-btn';
      btn.textContent = label;
      btn.title = m === 'walk' ? 'WASD 步行 / 鼠标环顾 (可走上日本桥)' : '大师机位巡礼';
      btn.onclick = () => {
        this.setActiveNavMode(m);
        callbacks.onSelectNavMode(m);
      };
      navGroup.appendChild(btn);
      this.navButtons.set(m, btn);
    }
    this.galleryBar.appendChild(navGroup);

    const hintBtn = document.createElement('button');
    hintBtn.className = 'monet-btn';
    hintBtn.textContent = 'TA [H]';
    hintBtn.onclick = () => this.toggleDebugPanel();
    this.galleryBar.appendChild(hintBtn);

    this.root.appendChild(this.galleryBar);

    // Top-right Technical Artist Debug Panel (toggled via H key)
    this.debugPanel = document.createElement('div');
    this.debugPanel.className = 'monet-ta-panel';
    this.debugPanel.innerHTML = `<div class="monet-ta-header"><span>TA 渲染调试面板</span><span style="opacity:0.6">[H] 关闭</span></div>`;

    const chSection = document.createElement('div');
    chSection.className = 'monet-ta-section';
    chSection.innerHTML = `<div class="monet-ta-label"><span>渲染通道视图</span></div>`;
    const chGrid = document.createElement('div');
    chGrid.className = 'monet-ta-grid';
    const channels: Array<[DebugChannel, string]> = [
      ['final', 'Final Monet'],
      ['raw', 'Raw 3D'],
      ['splats', 'Brush Splats'],
      ['tensor', 'Structure Tensor'],
      ['kuwahara', 'Kuwahara'],
      ['split', 'Raw | Final'],
    ];
    for (const [ch, label] of channels) {
      const btn = document.createElement('button');
      btn.className = 'monet-btn';
      btn.textContent = label;
      btn.onclick = () => {
        this.setActiveChannel(ch);
        callbacks.onSelectViewChannel(ch);
      };
      chGrid.appendChild(btn);
      this.channelButtons.set(ch, btn);
    }
    chSection.appendChild(chGrid);
    this.debugPanel.appendChild(chSection);

    const addSlider = (
      label: string,
      min: number,
      max: number,
      step: number,
      init: number,
      onChange: (v: number) => void
    ) => {
      const wrap = document.createElement('div');
      wrap.className = 'monet-ta-section';
      const head = document.createElement('div');
      head.className = 'monet-ta-label';
      const valSpan = document.createElement('span');
      valSpan.textContent = init.toFixed(2);
      head.innerHTML = `<span>${label}</span>`;
      head.appendChild(valSpan);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(init);
      input.oninput = () => {
        const v = Number(input.value);
        valSpan.textContent = v.toFixed(2);
        onChange(v);
      };
      wrap.appendChild(head);
      wrap.appendChild(input);
      this.debugPanel.appendChild(wrap);
    };

    addSlider('Kuwahara 笔触半径', 1.5, 8.0, 0.25, 3.2, callbacks.onChangeKuwaharaRadius);
    addSlider('3D LUT 颜料强度', 0.0, 1.0, 0.05, 0.85, callbacks.onChangeLutStrength);
    addSlider('亚麻画布肌理强度', 0.0, 1.0, 0.05, 0.38, callbacks.onChangeCanvasStrength);
    addSlider('微风摇曳速度', 0.0, 2.5, 0.1, 1.0, callbacks.onChangeWindSpeed);

    const qSection = document.createElement('div');
    qSection.className = 'monet-ta-section';
    qSection.innerHTML = `<div class="monet-ta-label"><span>笔触密度画质档位</span></div>`;
    const qGrid = document.createElement('div');
    qGrid.className = 'monet-ta-grid';
    for (const [tier, label] of [
      ['low', '低'],
      ['medium', '中'],
      ['high', '高'],
    ] as const) {
      const btn = document.createElement('button');
      btn.className = 'monet-btn';
      btn.textContent = label;
      btn.onclick = () => {
        this.setActiveQuality(tier);
        callbacks.onSelectQuality(tier);
      };
      qGrid.appendChild(btn);
      this.qualityButtons.set(tier, btn);
    }
    qSection.appendChild(qGrid);
    this.debugPanel.appendChild(qSection);

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'monet-ta-stats';
    this.debugPanel.appendChild(this.statsEl);
    this.root.appendChild(this.debugPanel);

    document.body.appendChild(this.root);

    this.setActiveEra(initialEra);
    this.setActiveCam(initialCam);
    this.setActiveNavMode('tour');
    this.setActiveChannel('final');
    this.setActiveQuality('high');
    this.showCaption(CAMERA_PRESETS[initialCam].title, CAMERA_PRESETS[initialCam].subtitle);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH') {
        this.toggleDebugPanel();
      }
    });
  }

  public setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
  }

  public toggleDebugPanel(): void {
    this.debugOpen = !this.debugOpen;
    this.debugPanel.classList.toggle('open', this.debugOpen);
  }

  public setActiveEra(era: EraId): void {
    for (const [id, btn] of this.eraButtons) {
      btn.classList.toggle('active', id === era);
    }
  }

  public setActiveCam(cam: CameraId): void {
    for (const [id, btn] of this.camButtons) {
      btn.classList.toggle('active', id === cam);
    }
  }

  public setActiveNavMode(mode: NavigationMode): void {
    for (const [id, btn] of this.navButtons) {
      btn.classList.toggle('active', id === mode);
    }
  }

  public setActiveChannel(ch: DebugChannel): void {
    for (const [id, btn] of this.channelButtons) {
      btn.classList.toggle('active', id === ch);
    }
  }

  public setActiveQuality(tier: QualityTier): void {
    for (const [id, btn] of this.qualityButtons) {
      btn.classList.toggle('active', id === tier);
    }
  }

  public showCaption(title: string, subtitle: string): void {
    this.titleEl.textContent = title;
    this.subtitleEl.textContent = subtitle;
    this.captionCard.classList.remove('hidden');
    if (this.captionTimer !== null) {
      window.clearTimeout(this.captionTimer);
    }
    this.captionTimer = window.setTimeout(() => {
      this.captionCard.classList.add('hidden');
    }, 4500);
  }

  public updateStats(info: {
    drawCalls: number;
    triangles: number;
    instances: number;
    fps: number;
  }): void {
    if (!this.debugOpen) return;
    this.statsEl.textContent =
      `FPS: ${info.fps.toFixed(0)} | Draw Calls: ${info.drawCalls}\n` +
      `Triangles: ${info.triangles.toLocaleString()} | Splats: ${info.instances.toLocaleString()}`;
  }
}

export function channelToPostViewMode(channel: DebugChannel): PostViewMode {
  if (channel === 'splats') return 'raw';
  return channel;
}
