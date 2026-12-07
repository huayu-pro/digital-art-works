// 800ms Slow-Shutter Freeze State Machine + Pure .TXT Concrete Poem & Archival .SVG Poster Exporter

import { CONFIG, DRY_HALO_GLYPHS, THEME_PALETTES } from './config.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return {
    fileStamp: `${y}${m}${d}-${hh}${mm}`,
    displayStamp: `${y}.${m}.${d} ${hh}:${mm}`,
  };
}

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Pure .TXT poem generator (exported for unit tests and runtime export)
export function generateTxtPoem(engine, themeMode = 'afternoon', date = new Date()) {
  const cols = engine.cols;
  const rows = engine.rows;
  const chars = engine.chars;
  const ink = engine.inkPhysics;
  const dryBuf = ink ? ink.dry : null;
  const dryEdgeBuf = ink ? ink.dryEdge : null;

  const rawLines = [];
  let minCol = cols;
  let maxCol = -1;
  let minRow = rows;
  let maxRow = -1;

  for (let r = 0; r < rows; r++) {
    let line = '';
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const idx = rowOff + c;
      let ch = chars[idx] || ' ';
      if (dryEdgeBuf && dryEdgeBuf[idx] > 0.06) {
        ch = DRY_HALO_GLYPHS[(c + r) % DRY_HALO_GLYPHS.length];
      } else if (dryBuf && dryBuf[idx] > 0.06 && ch === ' ') {
        ch = dryBuf[idx] > 0.45 ? 'o' : ':';
      }
      line += ch;
      if (ch !== ' ') {
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
        if (r < minRow) minRow = r;
        if (r > maxRow) maxRow = r;
      }
    }
    rawLines.push(line);
  }

  const trimmed = [];
  if (maxRow >= minRow && maxCol >= minCol) {
    const padC = Math.max(0, minCol - 2);
    const endC = Math.min(cols, maxCol + 3);
    for (let r = Math.max(0, minRow - 1); r <= Math.min(rows - 1, maxRow + 1); r++) {
      trimmed.push(rawLines[r].slice(padC, endC));
    }
  } else {
    trimmed.push('                    ·                    ');
  }

  const palette = THEME_PALETTES[themeMode] || THEME_PALETTES.afternoon;
  const { displayStamp } = formatStamp(date);
  const width = Math.max(44, trimmed[0].length);
  const rule = '─'.repeat(width);
  const speed = engine.avgSpeed.toFixed(2);
  const header = `宣纸上的风场 · PAPER, INK & WIND · ${palette.label}`;
  const footer = `${displayStamp} · ${speed} m/s ${engine.compassArrow} ${engine.compassCode} · 0.4MM XUAN`;

  return [rule, header, rule, '', ...trimmed, '', rule, footer, rule].join('\n');
}

// Archival Gallery-Framed Vector .SVG Poster Generator (exported for unit tests and runtime export)
export function generateSvgPoster(
  engine,
  themeMode = 'afternoon',
  backlightAlpha = 0,
  date = new Date()
) {
  const palette = THEME_PALETTES[themeMode] || THEME_PALETTES.afternoon;
  const { displayStamp } = formatStamp(date);
  const [ir, ig, ib] = palette.inkRgb;
  const [wr, wg, wb] = palette.wetInkRgb;
  const [dr, dg, db] = palette.dryInkRgb;

  const innerW = Math.max(640, Math.round(engine.width));
  const innerH = Math.max(480, Math.round(engine.height));
  const margin = Math.round(Math.min(innerW, innerH) * 0.085);
  const svgW = innerW + margin * 2;
  const svgH = innerH + margin * 2 + 44;

  const bgColor = backlightAlpha > 0.45 ? palette.paperLit : palette.paperBg;
  const fontMono = escapeXml(CONFIG.FONT_MONO);
  const parts = [];

  parts.push(
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}">`,
    `  <title>宣纸上的风场 · Paper, Ink &amp; Wind (${displayStamp})</title>`,
    `  <rect width="${svgW}" height="${svgH}" fill="${bgColor}" />`,
    `  <rect x="${margin}" y="${margin}" width="${innerW}" height="${innerH}" fill="none" stroke="rgba(${ir},${ig},${ib},0.16)" stroke-width="1" />`
  );

  // Optional bamboo laid lines when captured under backlight
  if (backlightAlpha > 0.15) {
    const lineOp = (0.065 * backlightAlpha).toFixed(3);
    parts.push(`  <g id="laid-lines" stroke="rgba(${ir},${ig},${ib},${lineOp})" stroke-width="0.6">`);
    const step = Math.max(18, engine.cellH * 2);
    for (let y = margin + step; y < margin + innerH; y += step) {
      parts.push(`    <line x1="${margin}" y1="${y.toFixed(1)}" x2="${margin + innerW}" y2="${y.toFixed(1)}" />`);
    }
    parts.push(`  </g>`);
  }

  // Z = -2 Far Atmosphere
  parts.push(
    `  <g id="layer-far" font-family="${fontMono}" font-size="${CONFIG.LAYERS.far.fontSize}" fill="rgba(${ir},${ig},${ib},${CONFIG.LAYERS.far.opacity})">`
  );
  for (let r = 0; r < engine.farRows; r++) {
    const rowOff = r * engine.farCols;
    for (let c = 0; c < engine.farCols; c++) {
      const idx = rowOff + c;
      if (engine.farLevel[idx] === 0) continue;
      const x = (margin + c * engine.farCellW).toFixed(1);
      const y = (margin + (r + 0.85) * engine.farCellH).toFixed(1);
      parts.push(`    <text x="${x}" y="${y}">${escapeXml(engine.farChars[idx])}</text>`);
    }
  }
  parts.push(`  </g>`);

  // Z = 0 Main Field grouped into 4 ink buckets + wet/dry ink
  const buckets = [[], [], [], []];
  const wetItems = [];
  const dryItems = [];
  const ink = engine.inkPhysics;
  const wetBuf = ink ? ink.wet : null;
  const dryBuf = ink ? ink.dry : null;
  const dryEdgeBuf = ink ? ink.dryEdge : null;

  for (let r = 0; r < engine.rows; r++) {
    const rowOff = r * engine.cols;
    for (let c = 0; c < engine.cols; c++) {
      const idx = rowOff + c;
      const x = (margin + c * engine.cellW).toFixed(1);
      const y = (margin + (r + 0.82) * engine.cellH).toFixed(1);
      const ch = engine.chars[idx];

      if (wetBuf && wetBuf[idx] > 0.08) {
        wetItems.push(`<text x="${x}" y="${y}">${escapeXml(ch === ' ' ? '~' : ch)}</text>`);
      } else if (dryEdgeBuf && dryEdgeBuf[idx] > 0.06) {
        const hCh = DRY_HALO_GLYPHS[(c + r) % DRY_HALO_GLYPHS.length];
        dryItems.push(`<text x="${x}" y="${y}">${escapeXml(hCh)}</text>`);
      } else if (dryBuf && dryBuf[idx] > 0.06) {
        const dCh = dryBuf[idx] > 0.55 ? 'o' : dryBuf[idx] > 0.28 ? '~' : ':';
        dryItems.push(`<text x="${x}" y="${y}">${escapeXml(dCh)}</text>`);
      } else if (engine.level[idx] >= 1 && engine.level[idx] <= 4) {
        buckets[engine.level[idx] - 1].push(
          `<text x="${x}" y="${y}">${escapeXml(ch)}</text>`
        );
      }
    }
  }

  for (let b = 0; b < 4; b++) {
    if (buckets[b].length === 0) continue;
    const alpha = CONFIG.LAYERS.main.bucketAlphas[b];
    parts.push(
      `  <g id="layer-main-b${b + 1}" font-family="${fontMono}" font-size="${CONFIG.LAYERS.main.fontSize}" fill="rgba(${ir},${ig},${ib},${alpha})">`,
      `    ${buckets[b].join('')}`,
      `  </g>`
    );
  }

  if (dryItems.length > 0) {
    parts.push(
      `  <g id="layer-dry-ink" font-family="${fontMono}" font-size="${CONFIG.LAYERS.main.fontSize}" fill="rgba(${dr},${dg},${db},${CONFIG.LAYERS.main.dryAlpha})">`,
      `    ${dryItems.join('')}`,
      `  </g>`
    );
  }

  if (wetItems.length > 0) {
    parts.push(
      `  <g id="layer-wet-ink" font-family="${fontMono}" font-size="${CONFIG.LAYERS.main.fontSize}" fill="rgba(${wr},${wg},${wb},${CONFIG.LAYERS.main.wetAlpha})">`,
      `    ${wetItems.join('')}`,
      `  </g>`
    );
  }

  // Z = +1 Foreground Dust
  parts.push(
    `  <g id="layer-fg" font-family="${fontMono}" font-size="${CONFIG.LAYERS.fg.fontSize}" fill="rgba(${ir},${ig},${ib},${CONFIG.LAYERS.fg.opacity})">`
  );
  for (let i = 0; i < engine.dust.length; i++) {
    const p = engine.dust[i];
    if (p.x < 0 || p.x > innerW || p.y < 0 || p.y > innerH) continue;
    const x = (margin + p.x).toFixed(1);
    const y = (margin + p.y).toFixed(1);
    parts.push(`    <text x="${x}" y="${y}" opacity="${p.alpha.toFixed(2)}">${escapeXml(p.char)}</text>`);
  }
  parts.push(`  </g>`);

  // Colophon Coordinate Stamp (Bottom-Right)
  const footerY = margin + innerH + 28;
  const speed = engine.avgSpeed.toFixed(2);
  parts.push(
    `  <g id="colophon" font-family="${fontMono}" font-size="11" letter-spacing="1.4">`,
    `    <text x="${margin}" y="${footerY}" fill="rgba(${ir},${ig},${ib},0.55)">PAPER, INK &amp; WIND · ${escapeXml(palette.enLabel)}</text>`,
    `    <text x="${margin + innerW}" y="${footerY}" text-anchor="end" fill="${palette.accent}">${displayStamp} · ${speed} m/s ${escapeXml(engine.compassArrow)} ${engine.compassCode} · 0.4MM XUAN PAPER</text>`,
    `  </g>`,
    `</svg>`
  );

  return parts.join('\n');
}

export class PaperExporter {
  constructor({ engine, renderer, audio, getTheme }) {
    this.engine = engine;
    this.renderer = renderer;
    this.audio = audio;
    this.getTheme = getTheme;

    this.state = 'flowing'; // 'flowing' | 'slowing' | 'frozen' | 'resuming'
    this.animStart = 0;
    this.durationMs = CONFIG.CAPTURE_DURATION_MS;

    this.captureBar = document.getElementById('capture-bar');
    this.statusEl = document.getElementById('capture-status');
    this.btnCapture = document.getElementById('btn-capture');
    this.btnResume = document.getElementById('btn-resume');
    this.btnTxt = document.getElementById('btn-export-txt');
    this.btnSvg = document.getElementById('btn-export-svg');
    this.btnPng = document.getElementById('btn-export-png');
    this.btnPngBar = document.getElementById('btn-export-png-bar');
    this.statusTimer = null;
  }

  init() {
    if (this.btnCapture) {
      this.btnCapture.addEventListener('click', () => this.toggleCapture());
    }
    if (this.btnResume) {
      this.btnResume.addEventListener('click', () => this.resume());
    }
    if (this.btnTxt) {
      this.btnTxt.addEventListener('click', () => this.exportTxt());
    }
    if (this.btnSvg) {
      this.btnSvg.addEventListener('click', () => this.exportSvg());
    }
    if (this.btnPng) {
      this.btnPng.addEventListener('click', (e) => {
        e.stopPropagation();
        this.exportCompositePng();
      });
    }
    if (this.btnPngBar) {
      this.btnPngBar.addEventListener('click', (e) => {
        e.stopPropagation();
        this.exportCompositePng();
      });
    }

    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) {
        return;
      }
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Yield only on #btn-capture or #btn-resume so Space does not double-fire them
        if (e.target && (e.target.id === 'btn-capture' || e.target.id === 'btn-resume')) {
          return;
        }
        e.preventDefault();
        this.toggleCapture();
      }
    });
  }

  toggleCapture() {
    if (this.state === 'flowing' || this.state === 'resuming') {
      this.freeze();
    } else {
      this.resume();
    }
  }

  freeze() {
    this.state = 'slowing';
    this.animStart = performance.now();
    document.documentElement.setAttribute('data-state', 'slowing');
  }

  resume() {
    this.state = 'resuming';
    this.animStart = performance.now();
    document.documentElement.setAttribute('data-state', 'resuming');
    this._setBarVisible(false);
    this._setStatus('');
  }

  step(now) {
    if (this.state === 'slowing') {
      const p = Math.min(1, (now - this.animStart) / this.durationMs);
      // Cubic ease-out from 1.0 -> 0.0 over 800ms
      const scale = Math.pow(1 - p, 3);
      this.engine.setTimeScale(scale);
      if (p >= 1) {
        this.engine.setTimeScale(0);
        this.state = 'frozen';
        document.documentElement.setAttribute('data-state', 'frozen');
        this._setBarVisible(true);
      }
    } else if (this.state === 'resuming') {
      const p = Math.min(1, (now - this.animStart) / this.durationMs);
      const scale = 1 - Math.pow(1 - p, 3);
      this.engine.setTimeScale(scale);
      if (p >= 1) {
        this.engine.setTimeScale(1);
        this.state = 'flowing';
        document.documentElement.setAttribute('data-state', 'flowing');
      }
    }
  }

  _setBarVisible(visible) {
    if (!this.captureBar) return;
    this.captureBar.classList.toggle('is-open', visible);
    this.captureBar.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  _setStatus(text) {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    if (this.statusTimer) clearTimeout(this.statusTimer);
    if (text) {
      this.statusTimer = setTimeout(() => {
        if (this.statusEl) this.statusEl.textContent = '';
      }, 3200);
    }
  }

  _triggerDownload(filename, content, mimeType) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  exportCompositePng() {
    const now = new Date();
    const theme = this.getTheme ? this.getTheme() : 'afternoon';
    const palette = THEME_PALETTES[theme] || THEME_PALETTES.afternoon;
    const { fileStamp, displayStamp } = formatStamp(now);

    const farCanvas = document.getElementById('canvas-far');
    const mainCanvas = document.getElementById('canvas-main');
    const fgCanvas = document.getElementById('canvas-fg');
    if (!mainCanvas || mainCanvas.width === 0 || mainCanvas.height === 0) return;

    const w = mainCanvas.width;
    const h = mainCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = this.renderer && this.renderer.backlightAlpha > 0.45 ? palette.paperLit : palette.paperBg;
    ctx.fillRect(0, 0, w, h);
    if (farCanvas && farCanvas.width > 0) ctx.drawImage(farCanvas, 0, 0, w, h);
    ctx.drawImage(mainCanvas, 0, 0, w, h);
    if (fgCanvas && fgCanvas.width > 0) ctx.drawImage(fgCanvas, 0, 0, w, h);

    // Archival hairline border & colophon stamp along bottom edge
    const pad = Math.round(Math.min(w, h) * 0.035);
    const [ir, ig, ib] = palette.inkRgb;
    ctx.strokeStyle = `rgba(${ir}, ${ig}, ${ib}, 0.16)`;
    ctx.lineWidth = Math.max(1, w / 1200);
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    const fontPx = Math.max(12, Math.round(w * 0.0095));
    ctx.font = `${fontPx}px ${CONFIG.FONT_MONO}`;
    ctx.fillStyle = `rgba(${ir}, ${ig}, ${ib}, 0.56)`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText(`宣纸上的风场 · ${palette.label}`, pad + 8, h - pad * 0.32);
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.accent;
    ctx.fillText(
      `${displayStamp} · ${this.engine.avgSpeed.toFixed(2)} m/s ${this.engine.compassArrow} ${this.engine.compassCode}`,
      w - pad - 8,
      h - pad * 0.32
    );

    if (out.toBlob) {
      out.toBlob((blob) => {
        if (blob) {
          this._triggerDownload(`paper-wind-${fileStamp}.png`, blob, 'image/png');
          this._setStatus('已保存画卷 .PNG');
        }
      }, 'image/png');
    }
  }

  async exportTxt() {
    const now = new Date();
    const theme = this.getTheme ? this.getTheme() : 'afternoon';
    const txt = generateTxtPoem(this.engine, theme, now);
    const { fileStamp } = formatStamp(now);

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(txt);
        this._setStatus('已拓入剪贴板');
      } else {
        this._triggerDownload(`paper-wind-${fileStamp}.txt`, txt, 'text/plain;charset=utf-8');
        this._setStatus('已保存诗帖 .TXT');
      }
    } catch {
      this._triggerDownload(`paper-wind-${fileStamp}.txt`, txt, 'text/plain;charset=utf-8');
      this._setStatus('已保存诗帖 .TXT');
    }
  }

  exportSvg() {
    const now = new Date();
    const theme = this.getTheme ? this.getTheme() : 'afternoon';
    const svg = generateSvgPoster(this.engine, theme, this.renderer.backlightAlpha, now);
    const { fileStamp } = formatStamp(now);
    this._triggerDownload(`paper-wind-${fileStamp}.svg`, svg, 'image/svg+xml;charset=utf-8');
    this._setStatus('已裁取海报 .SVG');
  }
}
