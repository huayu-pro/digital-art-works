import type { AuthenticMicroLandmark } from '../config/curatorData';

/**
 * 第七轮：「芥子须弥」原画十六处真实微景古法小楷墨签
 * 深潜命中或轻点原画亭桥村舍时侧旁渗现，退镜随烟散。
 */
export class MicroDetailWhisper {
  private readonly rootEl: HTMLDivElement;
  private readonly titleEl: HTMLSpanElement;
  private readonly poemEl: HTMLSpanElement;
  private currentId: string | null = null;
  private hideTimer: number | null = null;

  constructor(container: HTMLElement) {
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'micro-whisper';
    this.rootEl.setAttribute('aria-live', 'polite');

    this.titleEl = document.createElement('span');
    this.titleEl.className = 'micro-whisper-title micro-whisper-text';

    this.poemEl = document.createElement('span');
    this.poemEl.className = 'micro-whisper-poem micro-whisper-text';

    this.rootEl.appendChild(this.titleEl);
    this.rootEl.appendChild(this.poemEl);
    container.appendChild(this.rootEl);
  }

  public show(landmark: AuthenticMicroLandmark, autoHideMs?: number): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.currentId !== landmark.id) {
      this.currentId = landmark.id;
      this.titleEl.textContent = landmark.title;
      this.poemEl.textContent = landmark.poem;
    }
    this.rootEl.classList.add('is-visible');

    if (autoHideMs && autoHideMs > 0) {
      this.hideTimer = window.setTimeout(() => {
        this.hide();
      }, autoHideMs);
    }
  }

  public hide(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.rootEl.classList.remove('is-visible');
    this.currentId = null;
  }

  public dispose(): void {
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    this.rootEl.remove();
  }
}
