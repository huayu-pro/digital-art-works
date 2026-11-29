// 第九轮：「留此一尺」离线 2x DPI 古绢藏书票合成与本地下载器（纯古法书法与干支纪年，严禁阿拉伯数字与英文水印）

import { CALLIGRAPHY_FONT_STACK } from './FontPurityGuard';
import type { ScrollRealmSpec, SongSealEntry } from '../config/curatorData';

const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
const MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'] as const;

export function formatSexagenaryDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const offset = ((year - 4) % 60 + 60) % 60;
  const gz = STEMS[offset % 10] + BRANCHES[offset % 12];
  const month = MONTHS[date.getMonth()];
  return `岁次${gz}${month}`;
}

export class KeepsakeExporter {
  public exportKeepsake(
    sourceCanvas: HTMLCanvasElement,
    realm: ScrollRealmSpec,
    seal: SongSealEntry,
    renderBeforeCapture: () => void
  ): Promise<boolean> {
    return new Promise((resolve) => {
      // Ensure WebGL drawing buffer is freshly rendered right before capture
      renderBeforeCapture();

      const outW = 1600;
      const outH = 2200;
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(false);
        return;
      }

      // 1. Aged Song silk mounting base
      const grad = ctx.createLinearGradient(0, 0, 0, outH);
      grad.addColorStop(0, '#dfd2b5');
      grad.addColorStop(0.5, '#d4c4a2');
      grad.addColorStop(1, '#cbb993');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, outW, outH);

      // Subtle woven silk lines
      ctx.fillStyle = 'rgba(128, 106, 74, 0.035)';
      for (let y = 0; y < outH; y += 4) {
        ctx.fillRect(0, y, outW, 1);
      }

      // 2. Center live scroll slice (feathered cleanly onto silk without harsh modern drop shadows)
      const sliceX = 120;
      const sliceY = 260;
      const sliceW = outW - 240;
      const sliceH = 1040;
      ctx.save();
      ctx.beginPath();
      ctx.rect(sliceX, sliceY, sliceW, sliceH);
      ctx.clip();
      const srcAspect = sourceCanvas.width / Math.max(1, sourceCanvas.height);
      const dstAspect = sliceW / sliceH;
      let drawW = sliceW;
      let drawH = sliceH;
      let drawX = sliceX;
      let drawY = sliceY;
      if (srcAspect > dstAspect) {
        drawW = sliceH * srcAspect;
        drawX = sliceX - (drawW - sliceW) * 0.5;
      } else {
        drawH = sliceW / srcAspect;
        drawY = sliceY - (drawH - sliceH) * 0.5;
      }
      ctx.drawImage(sourceCanvas, drawX, drawY, drawW, drawH);
      ctx.restore();

      // Gentle silk feather along top & bottom of artwork slice
      const topMask = ctx.createLinearGradient(0, sliceY, 0, sliceY + 95);
      topMask.addColorStop(0, 'rgba(218, 204, 173, 1)');
      topMask.addColorStop(1, 'rgba(218, 204, 173, 0)');
      ctx.fillStyle = topMask;
      ctx.fillRect(sliceX, sliceY, sliceW, 95);

      const botMask = ctx.createLinearGradient(0, sliceY + sliceH - 95, 0, sliceY + sliceH);
      botMask.addColorStop(0, 'rgba(211, 194, 159, 0)');
      botMask.addColorStop(1, 'rgba(211, 194, 159, 1)');
      ctx.fillStyle = botMask;
      ctx.fillRect(sliceX, sliceY + sliceH - 95, sliceW, 95);

      // 3. Pure Classical Chinese Calligraphy Inscription below the slice
      ctx.fillStyle = 'rgba(37, 34, 29, 0.88)';
      ctx.font = `400 72px ${CALLIGRAPHY_FONT_STACK}`;
      this.drawVerticalText(ctx, `千里江山 · ${realm.name}`, outW - 200, 1410, 80);

      ctx.fillStyle = 'rgba(48, 42, 34, 0.78)';
      ctx.font = `400 44px ${CALLIGRAPHY_FONT_STACK}`;
      this.drawVerticalText(ctx, realm.poemLines[0], outW - 330, 1450, 54);
      this.drawVerticalText(ctx, realm.poemLines[1], outW - 410, 1480, 54);

      ctx.fillStyle = 'rgba(56, 48, 38, 0.65)';
      ctx.font = `400 34px ${CALLIGRAPHY_FONT_STACK}`;
      this.drawVerticalText(ctx, `${formatSexagenaryDate()} 卧游清赏`, 290, 1470, 44);

      // 4. Personal 4-character Song Cinnabar Seal (千人千印)
      const sealX = 160;
      const sealY = 1860;
      const sealS = 136;
      ctx.fillStyle = '#9c2c23';
      ctx.fillRect(sealX, sealY, sealS, sealS);
      ctx.fillStyle = '#f3ead7';
      ctx.font = `400 48px ${CALLIGRAPHY_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Traditional right-to-left 2x2 seal reading order
      ctx.fillText(seal.chars[0], sealX + sealS * 0.72, sealY + sealS * 0.30);
      ctx.fillText(seal.chars[1], sealX + sealS * 0.72, sealY + sealS * 0.72);
      ctx.fillText(seal.chars[2], sealX + sealS * 0.28, sealY + sealS * 0.30);
      ctx.fillText(seal.chars[3], sealX + sealS * 0.28, sealY + sealS * 0.72);

      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(false);
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `千里江山图·${realm.name}.png`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        resolve(true);
      }, 'image/png');
    });
  }

  private drawVerticalText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    startY: number,
    stepY: number
  ): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let y = startY;
    for (const ch of text) {
      ctx.fillText(ch, x, y);
      y += stepY;
    }
  }
}
