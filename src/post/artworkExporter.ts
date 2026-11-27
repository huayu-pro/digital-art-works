/**
 * Museum Fine-Art Print Edition Exporter (`src/post/artworkExporter.ts`)
 * for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Captures the live WebGL2 Display-P3 artwork canvas into an archival 2400x3200 fine-art
 * print plate framed in warm `--ether-milk-sun` cotton-rag margins, debossed in the lower-right
 * corner using miniature procedural 《流曦体 / LUMAIA 3.0》 vector paths:
 *     NOON WITHOUT WEIGHT  ·  EDITION HH:MM
 *
 * Strictly 100% Zero-Font Law compliant (zero OS fonts, zero native canvas text API calls).
 */

import { formatCanvasP3, oklchToDisplayP3, PALETTE } from '../core/colorScore';
import { lumaiaEngine } from '../typeface/lumaiaEngine';

export const EDITION_WIDTH = 2400;
export const EDITION_HEIGHT = 3200;
export const EDITION_FILENAME = 'noon-without-weight-edition.png';

export interface EditionExportMetadata {
  readonly width: number;
  readonly height: number;
  readonly colophon: string;
  readonly filename: string;
  readonly byteLength: number;
  readonly hasValidPngHeader: boolean;
  readonly deadBlackSampleCount: number;
}

function formatEditionTimestamp(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function oklchToSrgbCss(l: number, c: number, h: number, alpha = 1): string {
  const p3 = oklchToDisplayP3({ l, c, h });
  const r = Math.round(p3.r * 255);
  const g = Math.round(p3.g * 255);
  const b = Math.round(p3.b * 255);
  return alpha >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/**
 * Renders the live WebGL2 canvas onto an archival 2400x3200 fine-art print offscreen canvas
 * with golden-ratio museum mat margins and a miniature LUMAIA 3.0 vector-embossed colophon.
 */
export function renderMuseumEditionCanvas(
  sourceCanvas: HTMLCanvasElement,
  now = new Date(),
): { readonly canvas: HTMLCanvasElement; readonly colophon: string } {
  const plate = document.createElement('canvas');
  plate.width = EDITION_WIDTH;
  plate.height = EDITION_HEIGHT;

  let ctx: CanvasRenderingContext2D | null = null;
  let supportsP3 = false;
  try {
    ctx = plate.getContext('2d', { colorSpace: 'display-p3' });
    supportsP3 = Boolean(ctx && ctx.getContextAttributes?.().colorSpace === 'display-p3');
  } catch {
    ctx = null;
  }
  if (!ctx) {
    ctx = plate.getContext('2d');
  }
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for 2400x3200 archival print export.');
  }

  // 1. Warm archival museum cotton-rag paper ground (`--ether-milk-sun`)
  const paperFill = supportsP3
    ? formatCanvasP3(PALETTE.etherMilkSun, 1)
    : oklchToSrgbCss(PALETTE.etherMilkSun.l, PALETTE.etherMilkSun.c, PALETTE.etherMilkSun.h, 1);
  ctx.fillStyle = paperFill;
  ctx.fillRect(0, 0, EDITION_WIDTH, EDITION_HEIGHT);

  // Subtle warm gallery plate sheen (ultra-soft radial lift matching sunlit paper)
  const paperGrad = ctx.createRadialGradient(
    EDITION_WIDTH * 0.48,
    EDITION_HEIGHT * 0.36,
    120,
    EDITION_WIDTH * 0.5,
    EDITION_HEIGHT * 0.48,
    EDITION_HEIGHT * 0.78,
  );
  paperGrad.addColorStop(
    0,
    supportsP3
      ? formatCanvasP3({ l: 0.996, c: 0.008, h: 88 }, 0.6)
      : oklchToSrgbCss(0.996, 0.008, 88, 0.6),
  );
  paperGrad.addColorStop(
    1,
    supportsP3
      ? formatCanvasP3({ l: 0.978, c: 0.018, h: 82 }, 0.55)
      : oklchToSrgbCss(0.978, 0.018, 82, 0.55),
  );
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, EDITION_WIDTH, EDITION_HEIGHT);

  // 2. Golden-ratio centered museum artwork aperture (generous archival margins, bottom-weighted)
  const sideMargin = 192;
  const topMargin = 228;
  const bottomReserve = 420;
  const apertureW = EDITION_WIDTH - sideMargin * 2; // 2016 px
  const apertureH = EDITION_HEIGHT - topMargin - bottomReserve; // 2552 px

  const srcW = Math.max(1, sourceCanvas.width);
  const srcH = Math.max(1, sourceCanvas.height);
  const srcAspect = srcW / srcH;

  // Frame the live optical universe gracefully inside the archival aperture preserving composition
  let drawW = apertureW;
  let drawH = drawW / srcAspect;
  if (drawH > apertureH) {
    drawH = apertureH;
    drawW = drawH * srcAspect;
  }
  // For wide desktop frames (16:10), enlarge gently to a balanced gallery print rectangle via centered crop
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect > 1.25) {
    const targetPrintAspect = 1.08;
    drawW = apertureW;
    drawH = Math.round(apertureW / targetPrintAspect); // ~1867 px tall, majestic centered museum plate
    const desiredSrcW = Math.min(srcW, srcH * targetPrintAspect * 1.18);
    if (desiredSrcW < srcW) {
      // Gentle artistic horizontal trim (keeps full central composition without awkward thin letterboxing)
      const trimAspect = desiredSrcW / srcH;
      drawH = Math.round(apertureW / trimAspect);
      sx = (srcW - desiredSrcW) * 0.5;
      sw = desiredSrcW;
    }
  }

  const drawX = Math.round((EDITION_WIDTH - drawW) * 0.5);
  const drawY = Math.round(topMargin + (apertureH - drawH) * 0.42);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
  ctx.restore();

  // 3. Delicate sunlit debossed gallery plate impression border (zero gray/black!)
  const borderPad = 14;
  ctx.save();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = supportsP3
    ? formatCanvasP3({ l: 0.905, c: 0.036, h: 78 }, 0.65)
    : oklchToSrgbCss(0.905, 0.036, 78, 0.65);
  ctx.strokeRect(
    drawX - borderPad,
    drawY - borderPad,
    drawW + borderPad * 2,
    drawH + borderPad * 2,
  );

  // Subtle upper-left sunlit bevel highlight on the recessed print plate
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = supportsP3
    ? formatCanvasP3({ l: 0.996, c: 0.008, h: 88 }, 0.85)
    : oklchToSrgbCss(0.996, 0.008, 88, 0.85);
  ctx.strokeRect(
    drawX - borderPad + 2,
    drawY - borderPad + 2,
    drawW + borderPad * 2 - 4,
    drawH + borderPad * 2 - 4,
  );
  ctx.restore();

  // 4. Miniature procedural 《流曦体 / LUMAIA 3.0》 blind-embossed colophon in bottom-right corner
  const stamp = formatEditionTimestamp(now);
  const colophon = `NOON WITHOUT WEIGHT  ·  EDITION ${stamp}`;
  const colophonX = drawX + drawW;
  const colophonY = EDITION_HEIGHT - 168;
  const colophonSizePx = 28;

  // Soft sunlit deboss highlight pass (shifted +1.5px down-right)
  lumaiaEngine.drawVectorCalligraphy2D(ctx, colophon, colophonX + 1.5, colophonY + 1.8, colophonSizePx, {
    align: 'right',
    letterSpacingEm: 0.16,
    strokeStyle: supportsP3
      ? formatCanvasP3({ l: 0.998, c: 0.005, h: 88 }, 0.85)
      : oklchToSrgbCss(0.998, 0.005, 88, 0.85),
    strokeWidthScale: 0.66,
  });

  // Delicate velvety lapis-saffron pressed pigment pass (ZERO native font calls!)
  lumaiaEngine.drawVectorCalligraphy2D(ctx, colophon, colophonX, colophonY, colophonSizePx, {
    align: 'right',
    letterSpacingEm: 0.16,
    strokeStyle: supportsP3
      ? formatCanvasP3({ l: 0.56, c: 0.085, h: 254 }, 0.56)
      : oklchToSrgbCss(0.56, 0.085, 254, 0.56),
    beadStyle: supportsP3
      ? formatCanvasP3(PALETTE.persimmonGlow, 0.52)
      : oklchToSrgbCss(PALETTE.persimmonGlow.l, PALETTE.persimmonGlow.c, PALETTE.persimmonGlow.h, 0.52),
    strokeWidthScale: 0.62,
  });

  return { canvas: plate, colophon };
}

/**
 * Generates and downloads a lossless 2400x3200 museum edition PNG (`noon-without-weight-edition.png`).
 */
export async function exportMuseumEditionPng(
  sourceCanvas: HTMLCanvasElement,
  triggerDownload = true,
): Promise<EditionExportMetadata> {
  const { canvas, colophon } = renderMuseumEditionCanvas(sourceCanvas);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png');
  });
  if (!blob) {
    throw new Error('Failed to encode 2400x3200 museum edition PNG.');
  }

  const headerBytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const hasValidPngHeader =
    headerBytes.length === 8 && PNG_SIG.every((b, idx) => headerBytes[idx] === b);

  // Sample border & plate luminance via downsampled offscreen check when auditing (zero dead black borders)
  let deadBlackSampleCount = 0;
  if (!triggerDownload) {
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 240;
    sampleCanvas.height = 320;
    const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, 240, 320);
      const { data } = sCtx.getImageData(0, 0, 240, 320);
      for (let i = 0; i < data.length; i += 4) {
        const r = (data[i] ?? 255) / 255;
        const g = (data[i + 1] ?? 255) / 255;
        const b = (data[i + 2] ?? 255) / 255;
        const y = 0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b;
        if (y < 0.08) deadBlackSampleCount++;
      }
    }
  }

  if (triggerDownload && typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = EDITION_FILENAME;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return {
    width: canvas.width,
    height: canvas.height,
    colophon,
    filename: EDITION_FILENAME,
    byteLength: blob.size,
    hasValidPngHeader,
    deadBlackSampleCount,
  };
}
