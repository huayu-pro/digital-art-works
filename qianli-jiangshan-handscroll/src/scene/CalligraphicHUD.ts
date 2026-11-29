import { CIRCADIAN_OKLAB_STOPS, WEATHER_MODES, type WeatherModeId } from '../config/oklabPalette';

export interface CalligraphicHUDCallbacks {
  onSelectTime: (id: 'dawn' | 'noon' | 'dusk' | 'night') => void;
  onSelectWeather: (id: WeatherModeId) => void;
  onToggleCruise: () => boolean;
  onToggleBrushBone: () => boolean;
  onCyclePigmentPeel: () => string;
  onToggleAudio: () => Promise<boolean>;
  onOpenRemount: () => void;
  onTogglePureView: () => void;
}

/**
 * 第九轮：四角极隐落款器用（零实体方框、零圆角卡片、零阴影、零现代字、无操作四秒自动隐入空无）
 */
export class CalligraphicHUD {
  public readonly rootEl: HTMLDivElement;
  private readonly timeButtons = new Map<string, HTMLButtonElement>();
  private readonly weatherButtons = new Map<string, HTMLButtonElement>();
  private readonly cruiseBtn: HTMLButtonElement;
  private readonly boneBtn: HTMLButtonElement;
  private readonly peelBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly pureSealBtn: HTMLButtonElement;
  private readonly realmCaptionEl: HTMLDivElement;

  private pureViewLocked = false;
  private lastRealmText = '';

  constructor(container: HTMLElement, cb: CalligraphicHUDCallbacks) {
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'silk-ui-layer';
    this.rootEl.setAttribute('data-testid', 'calligraphic-hud');

    // Top-Right: Circadian four times (晓 · 午 · 暮 · 夜)
    const tr = document.createElement('nav');
    tr.className = 'silk-corner silk-corner-tr';
    tr.setAttribute('aria-label', '四时天光');
    CIRCADIAN_OKLAB_STOPS.forEach((stop, idx) => {
      if (idx > 0) tr.appendChild(this.makeSep());
      const btn = this.makeBtn(stop.label, stop.poeticName, () => {
        cb.onSelectTime(stop.id);
        this.setActiveTime(stop.id);
      });
      this.timeButtons.set(stop.id, btn);
      tr.appendChild(btn);
    });

    // Top-Left: Weather continuum (晴 · 岚 · 雨)
    const tl = document.createElement('nav');
    tl.className = 'silk-corner silk-corner-tl';
    tl.setAttribute('aria-label', '烟雨气象');
    WEATHER_MODES.forEach((w, idx) => {
      if (idx > 0) tl.appendChild(this.makeSep());
      const btn = this.makeBtn(w.label, `${w.label}景`, () => {
        cb.onSelectWeather(w.id);
        this.setActiveWeather(w.id);
      });
      this.weatherButtons.set(w.id, btn);
      tl.appendChild(btn);
    });

    // Top-Center: Quiet vertical/horizontal realm calligraphy caption
    this.realmCaptionEl = document.createElement('div');
    this.realmCaptionEl.className = 'realm-caption';
    this.realmCaptionEl.setAttribute('aria-live', 'polite');

    // Bottom-Left: Tools (行舟 · 见骨 · 析彩 · 听泉 · 换卷)
    const bl = document.createElement('nav');
    bl.className = 'silk-corner silk-corner-bl';
    bl.setAttribute('aria-label', '赏卷器用');

    this.cruiseBtn = this.makeBtn('行舟', '启停行舟', () => {
      const on = cb.onToggleCruise();
      this.cruiseBtn.classList.toggle('is-active', on);
      this.cruiseBtn.setAttribute('aria-pressed', String(on));
    });
    this.cruiseBtn.classList.add('is-active');
    this.cruiseBtn.setAttribute('aria-pressed', 'true');

    this.boneBtn = this.makeBtn('见骨', '拂尘见骨', () => {
      const on = cb.onToggleBrushBone();
      this.boneBtn.classList.toggle('is-active', on);
      this.boneBtn.setAttribute('aria-pressed', String(on));
    });
    this.boneBtn.setAttribute('aria-pressed', 'false');

    this.peelBtn = this.makeBtn('析彩', '丹青析彩', () => {
      const stageLabel = cb.onCyclePigmentPeel();
      this.peelBtn.textContent = stageLabel;
      this.peelBtn.classList.toggle('is-active', stageLabel !== '满青');
    });

    this.audioBtn = this.makeBtn('听泉', '启停真声稀韵', () => {
      void cb.onToggleAudio().then((on) => {
        this.audioBtn.classList.toggle('is-active', on);
        this.audioBtn.setAttribute('aria-pressed', String(on));
      });
    });
    this.audioBtn.setAttribute('aria-pressed', 'false');

    const remountBtn = this.makeBtn('换卷', '本地换卷重裱', () => {
      cb.onOpenRemount();
    });

    bl.appendChild(this.cruiseBtn);
    bl.appendChild(this.makeSep());
    bl.appendChild(this.boneBtn);
    bl.appendChild(this.makeSep());
    bl.appendChild(this.peelBtn);
    bl.appendChild(this.makeSep());
    bl.appendChild(this.audioBtn);
    bl.appendChild(this.makeSep());
    bl.appendChild(remountBtn);

    // Bottom-Right: Cinnabar carved seal "清赏" (pure appreciation stillness toggle)
    const br = document.createElement('div');
    br.className = 'silk-corner silk-corner-br';

    this.pureSealBtn = document.createElement('button');
    this.pureSealBtn.type = 'button';
    this.pureSealBtn.className = 'cinnabar-seal-btn';
    this.pureSealBtn.setAttribute('aria-label', '清赏隐器');
    const sealMark = document.createElement('span');
    sealMark.className = 'cinnabar-seal-mark';
    sealMark.style.width = '32px';
    sealMark.style.height = '58px';
    sealMark.style.fontSize = '18px';
    sealMark.textContent = '清赏';
    this.pureSealBtn.appendChild(sealMark);
    this.pureSealBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.pureViewLocked = !this.pureViewLocked;
      this.rootEl.classList.toggle('is-still', this.pureViewLocked);
      cb.onTogglePureView();
    });
    br.appendChild(this.pureSealBtn);

    this.rootEl.appendChild(tl);
    this.rootEl.appendChild(this.realmCaptionEl);
    this.rootEl.appendChild(tr);
    this.rootEl.appendChild(bl);
    this.rootEl.appendChild(br);

    container.appendChild(this.rootEl);
    this.setActiveWeather('clear');
  }

  public setVisible(visible: boolean): void {
    this.rootEl.style.display = visible ? 'block' : 'none';
  }

  public setActiveTime(id: 'dawn' | 'noon' | 'dusk' | 'night'): void {
    this.timeButtons.forEach((btn, key) => {
      btn.classList.toggle('is-active', key === id);
      btn.setAttribute('aria-pressed', String(key === id));
    });
  }

  public setActiveWeather(id: WeatherModeId): void {
    this.weatherButtons.forEach((btn, key) => {
      btn.classList.toggle('is-active', key === id);
      btn.setAttribute('aria-pressed', String(key === id));
    });
  }

  public setCruiseActive(active: boolean): void {
    this.cruiseBtn.classList.toggle('is-active', active);
    this.cruiseBtn.setAttribute('aria-pressed', String(active));
  }

  public updateRealmAndStillness(realmName: string, guoXiMode: string, stillnessFactor: number, diveFactor: number): void {
    const caption = `${realmName} · 可${guoXiMode}`;
    if (caption !== this.lastRealmText) {
      this.lastRealmText = caption;
      this.realmCaptionEl.textContent = caption;
    }

    const hideUI = this.pureViewLocked || stillnessFactor > 0.72 || diveFactor > 0.35;
    this.rootEl.classList.toggle('is-still', hideUI);
  }

  public wakeFromPureView(): void {
    if (this.pureViewLocked) {
      this.pureViewLocked = false;
      this.rootEl.classList.remove('is-still');
    }
  }

  private makeBtn(label: string, ariaLabel: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'calli-btn';
    btn.textContent = label;
    btn.setAttribute('aria-label', ariaLabel);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private makeSep(): HTMLSpanElement {
    const s = document.createElement('span');
    s.className = 'calli-sep';
    s.setAttribute('aria-hidden', 'true');
    s.textContent = '·';
    return s;
  }

  public dispose(): void {
    this.rootEl.remove();
  }
}
