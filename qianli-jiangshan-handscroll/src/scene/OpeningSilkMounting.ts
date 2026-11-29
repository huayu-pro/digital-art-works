// 第三轮：北宋制式右端素绢「引首」装裱布局、竖排大题与石刻双朱印

export class OpeningSilkMounting {
  public readonly rootEl: HTMLDivElement;
  public readonly openSealButton: HTMLButtonElement;

  constructor(container: HTMLElement, onOpenScroll: () => void) {
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'opening-silk-overlay';
    this.rootEl.setAttribute('data-testid', 'opening-silk-mounting');

    // Right-hand Northern Song Silk Mounting ("引首")
    const rightCol = document.createElement('div');
    rightCol.className = 'opening-mounting-right';

    const titleCol = document.createElement('h1');
    titleCol.className = 'opening-title-col';
    titleCol.textContent = '千里江山';

    const metaCol = document.createElement('div');
    metaCol.className = 'opening-meta-col';

    const reignText = document.createElement('span');
    reignText.textContent = '政和三年 · 希孟写';

    const sealsWrap = document.createElement('div');
    sealsWrap.className = 'opening-seals-col';
    sealsWrap.setAttribute('aria-hidden', 'true');

    const sealXuanHe = document.createElement('span');
    sealXuanHe.className = 'cinnabar-seal-mark';
    sealXuanHe.style.width = '28px';
    sealXuanHe.style.height = '52px';
    sealXuanHe.style.fontSize = '17px';
    sealXuanHe.textContent = '宣和';

    const sealShenPin = document.createElement('span');
    sealShenPin.className = 'cinnabar-seal-hollow';
    sealShenPin.style.width = '28px';
    sealShenPin.style.height = '52px';
    sealShenPin.style.fontSize = '17px';
    sealShenPin.textContent = '神品';

    sealsWrap.appendChild(sealXuanHe);
    sealsWrap.appendChild(sealShenPin);
    metaCol.appendChild(reignText);
    metaCol.appendChild(sealsWrap);

    rightCol.appendChild(titleCol);
    rightCol.appendChild(metaCol);

    // Center-bottom carved stone "启" cinnabar seal button
    const actionWrap = document.createElement('div');
    actionWrap.className = 'opening-action-wrap';

    this.openSealButton = document.createElement('button');
    this.openSealButton.type = 'button';
    this.openSealButton.className = 'cinnabar-seal-btn';
    this.openSealButton.setAttribute('aria-label', '启卷赏画');
    this.openSealButton.setAttribute('data-testid', 'open-scroll-seal');

    const sealMark = document.createElement('span');
    sealMark.className = 'cinnabar-seal-mark';
    sealMark.style.width = '56px';
    sealMark.style.height = '56px';
    sealMark.style.fontSize = '30px';
    sealMark.textContent = '启';
    this.openSealButton.appendChild(sealMark);

    this.openSealButton.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenScroll();
    });

    const hint = document.createElement('span');
    hint.className = 'opening-hint';
    hint.textContent = '轻叩朱印 · 展卷卧游';

    actionWrap.appendChild(this.openSealButton);
    actionWrap.appendChild(hint);

    this.rootEl.appendChild(rightCol);
    this.rootEl.appendChild(actionWrap);
    container.appendChild(this.rootEl);
  }

  public beginDissolve(): void {
    this.rootEl.classList.add('is-dissolving');
    this.openSealButton.disabled = true;
  }

  public destroy(): void {
    this.rootEl.remove();
  }
}
