import { HISTORICAL_COLOPHONS, SONG_SEALS_CATALOG, type SongSealEntry } from '../config/curatorData';

export interface ViewerBehaviorProfile {
  avgEntropy: number;
  waterClicks: number;
  mountainClicks: number;
  diveSeconds: number;
  stillnessSeconds: number;
  nightSeconds: number;
  rainSeconds: number;
  mistSeconds: number;
  bonePeelSeconds: number;
  totalScrollTravel: number;
}

/** 纯函数：「千人千印」行为心境画像分类器，从 12 枚高雅宋式闲章中精准匹配专属四字印 */
export function selectPersonalSongSeal(profile: ViewerBehaviorProfile): SongSealEntry {
  const scores: Record<SongSealEntry['archetype'], number> = {
    mist: profile.mistSeconds * 1.4 + 0.5,
    moon: profile.nightSeconds * 1.9,
    still: profile.stillnessSeconds * 1.7 + (1 - profile.avgEntropy) * 4.0,
    wind: profile.avgEntropy * 9.0 + profile.totalScrollTravel * 1.5,
    travel: profile.totalScrollTravel * 2.4 + 1.2,
    dao: (1 - profile.avgEntropy) * 3.5 + profile.stillnessSeconds * 0.8,
    pine: profile.mountainClicks * 3.8,
    water: profile.waterClicks * 3.8,
    bone: profile.bonePeelSeconds * 2.2,
    rain: profile.rainSeconds * 2.1,
    deep: profile.diveSeconds * 2.5,
    vast: profile.diveSeconds * 1.2 + profile.totalScrollTravel * 1.6,
  };

  let best = SONG_SEALS_CATALOG[4]; // 默认「卧游神往」
  let bestScore = -1;
  for (const entry of SONG_SEALS_CATALOG) {
    const sc = scores[entry.archetype] ?? 0;
    if (sc > bestScore) {
      bestScore = sc;
      best = entry;
    }
  }
  return best;
}

/**
 * 第九轮：左端宣纸拖尾北宋蔡京与元代溥光真跋 + 「千人千印」润油落印 + 「留此一尺」出口
 */
export class ColophonSealSystem {
  private readonly rootEl: HTMLDivElement;
  private readonly stampBtn: HTMLButtonElement;
  private readonly keepsakeBtn: HTMLButtonElement;
  private readonly sealEl: HTMLDivElement;
  private readonly sealCaptionEl: HTMLSpanElement;

  private stampedSeal: SongSealEntry | null = null;
  private visible = false;

  constructor(
    container: HTMLElement,
    onRequestProfile: () => ViewerBehaviorProfile,
    onStamped: (seal: SongSealEntry) => void,
    onExportKeepsake: (seal: SongSealEntry) => void
  ) {
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'colophon-overlay';
    this.rootEl.setAttribute('data-testid', 'colophon-overlay');

    // Right side of tail: verified Northern Song Cai Jing & Yuan Pu Guang inscriptions
    const inscriptions = document.createElement('div');
    inscriptions.className = 'colophon-inscriptions';

    inscriptions.appendChild(this.buildColophonBlock(HISTORICAL_COLOPHONS.caiJing.title, HISTORICAL_COLOPHONS.caiJing.lines, HISTORICAL_COLOPHONS.caiJing.seal));
    inscriptions.appendChild(this.buildColophonBlock(HISTORICAL_COLOPHONS.puGuang.title, HISTORICAL_COLOPHONS.puGuang.lines, HISTORICAL_COLOPHONS.puGuang.seal));

    // Left side of tail: personal "千人千印" seal station
    const station = document.createElement('div');
    station.className = 'colophon-seal-station';

    this.sealEl = document.createElement('div');
    this.sealEl.className = 'colophon-personal-seal';
    this.sealEl.setAttribute('data-testid', 'personal-seal-mark');

    this.sealCaptionEl = document.createElement('span');
    this.sealCaptionEl.className = 'calli-btn-vertical';
    this.sealCaptionEl.style.fontSize = '17px';
    this.sealCaptionEl.style.color = 'rgba(42, 36, 29, 0.72)';

    this.stampBtn = document.createElement('button');
    this.stampBtn.type = 'button';
    this.stampBtn.className = 'calli-btn';
    this.stampBtn.textContent = '钤印留念';
    this.stampBtn.setAttribute('aria-label', '钤印留念');
    this.stampBtn.setAttribute('data-testid', 'stamp-seal-btn');
    this.stampBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stampPersonalSeal(onRequestProfile(), onStamped);
    });

    this.keepsakeBtn = document.createElement('button');
    this.keepsakeBtn.type = 'button';
    this.keepsakeBtn.className = 'calli-btn';
    this.keepsakeBtn.textContent = '留一尺';
    this.keepsakeBtn.setAttribute('aria-label', '留此一尺藏书票');
    this.keepsakeBtn.setAttribute('data-testid', 'export-keepsake-btn');
    this.keepsakeBtn.style.display = 'none';
    this.keepsakeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const seal = this.stampedSeal ?? selectPersonalSongSeal(onRequestProfile());
      onExportKeepsake(seal);
    });

    station.appendChild(this.sealEl);
    station.appendChild(this.sealCaptionEl);
    station.appendChild(this.stampBtn);
    station.appendChild(this.keepsakeBtn);

    this.rootEl.appendChild(inscriptions);
    this.rootEl.appendChild(station);
    container.appendChild(this.rootEl);
  }

  public stampPersonalSeal(profile: ViewerBehaviorProfile, onStamped: (seal: SongSealEntry) => void): SongSealEntry {
    const seal = selectPersonalSongSeal(profile);
    this.stampedSeal = seal;

    // 2x2 classical seal order (right-to-left columns: [0,1] on right, [2,3] on left)
    this.sealEl.innerHTML = '';
    const order = [seal.chars[2], seal.chars[0], seal.chars[3], seal.chars[1]];
    for (const ch of order) {
      const span = document.createElement('span');
      span.textContent = ch;
      this.sealEl.appendChild(span);
    }

    // 3-second real cinnabar oil soak animation: fresh bright vermilion -> settled antique cinnabar
    this.sealEl.style.backgroundColor = '#b83226';
    this.sealEl.classList.add('is-stamped');
    window.setTimeout(() => {
      this.sealEl.style.transition = 'background-color 3.0s ease, opacity 2.6s ease, transform 2.6s ease';
      this.sealEl.style.backgroundColor = '#9c2c23';
    }, 60);

    this.sealCaptionEl.textContent = seal.inscription;
    this.stampBtn.textContent = '重钤雅印';
    this.keepsakeBtn.style.display = 'inline-block';
    onStamped(seal);
    return seal;
  }

  public getCurrentSeal(): SongSealEntry | null {
    return this.stampedSeal;
  }

  public updateVisibility(scrollProgress: number, diveFactor: number): void {
    const shouldShow = scrollProgress > 0.905 && diveFactor < 0.25;
    if (shouldShow !== this.visible) {
      this.visible = shouldShow;
      this.rootEl.classList.toggle('is-visible', shouldShow);
    }
  }

  private buildColophonBlock(title: string, lines: readonly string[], sealText: string): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'colophon-block';

    const head = document.createElement('span');
    head.className = 'colophon-block-title';
    head.textContent = title;
    wrap.appendChild(head);

    for (const line of lines) {
      const p = document.createElement('span');
      p.textContent = line;
      p.style.marginLeft = '6px';
      wrap.appendChild(p);
    }

    const seal = document.createElement('span');
    seal.className = 'cinnabar-seal-mark';
    seal.style.width = '24px';
    seal.style.height = sealText.length > 2 ? '68px' : '42px';
    seal.style.fontSize = '15px';
    seal.style.marginTop = '12px';
    seal.textContent = sealText;
    wrap.appendChild(seal);

    return wrap;
  }

  public dispose(): void {
    this.rootEl.remove();
  }
}
