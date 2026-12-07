// True-3D Spatial Camera, Living Monument Interaction & Controllable Prism Stream Controller:
// 1. Multi-Directional 3D Realm Flight (Wheel, Rail, Chapters, Arrow Keys) + Free Right-Drag / Shift-Drag 3D Orbit
// 2. Interactive Living 3D Monument Wind-Scattering (sweeping cursor blows ASCII calligraphy apart & reforms it!)
// 3. Controllable Fluid Iridescent Prism Painting ([P] / [✦ 驭光] toggle, Alt-drag, branch stirring, 霓/碧/霞 palettes)
// 4. "投字入风" High-Res Flowing ASCII Caster + Draggable 3D Stone Gorge (Realm II) + 3D Shoji Screen (Realm III)

import { CONFIG, IMPRINT_META, THEME_PALETTES, TIME_MODES } from './config.js';
import { MAX_REALM_INDEX } from './camera3d.js';
import { SCROLL_LENGTH_METERS } from './qianliAscii.js';

const ROMAN_ACTS = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const FALLBACK_CAST_CHARS = ['风', '雨', '山', '月', '鹤', '梦', '岚', '雾'];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class InteractionController {
  constructor({ engine, renderer, camera, imprints, obstacles, audio, exporter }) {
    this.engine = engine;
    this.renderer = renderer;
    this.camera = camera;
    this.imprints = imprints;
    this.obstacles = obstacles;
    this.audio = audio;
    this.exporter = exporter;

    // 3D Spatial Camera Flight & Orbit State
    this.journeyT = 0;
    this.targetJourneyT = 0;
    this.is3DDiorama = false;
    this.isOrbitDragging = false;
    this.orbitLastX = 0;
    this.orbitLastY = 0;
    this.camX = 0;
    this.camY = 0;
    this.camZ = 0;
    this.scrollX = 0;
    this.scrollY = 0;
    this._lastCamCss = '';
    this.activeRealmIdx = 0;
    this.isAutoCruising = false;
    this.cruiseDir = 1;

    // Brush Mode ('ink' | 'prism')
    this.brushMode = 'ink';

    // Backlight state
    this.backlightHeldKey = false;
    this.backlightLocked = false;
    this.backlightAlpha = 0;
    this.lightX = window.innerWidth * 0.5;
    this.lightY = window.innerHeight * 0.5;
    this._lastBlStr = '';
    this._lastLxStr = '';
    this._lastLyStr = '';
    this._lastShojiRx = '';
    this._lastShojiRy = '';

    // Pointer / brush / ink charge state
    this.lastPx = this.lightX;
    this.lastPy = this.lightY;
    this.pointerVx = 0;
    this.pointerVy = 0;
    this.isPointerDown = false;
    this.pointerDownTime = 0;
    this.pointerMovedDist = 0;
    this.inkSoundThrottle = 0;
    this.sparkThrottle = 0;
    this.warpSwirlThrottle = 0;
    this.vortexSpinToggle = 1;
    this._castFallbackIdx = 0;

    // Touch state
    this.touchStartX = 0;
    this.touchStartY = 0;
    this.lastTouchX = 0;
    this.lastTouchY = 0;

    // Draggable Realm II Stone Gorge State (2D X & Y)
    this.gorgeWidth = 148;
    this.leftSteleY = -26;
    this.rightSteleY = 0;
    this.draggingStele = null;
    this.steleDragStartX = 0;
    this.steleDragStartY = 0;
    this.steleDragStartWidth = 148;
    this.steleDragStartOffsetY = 0;

    // Draggable Realm III Shoji Lantern State
    this.isDraggingLantern = false;

    // Semantic weather state
    this.lockedSemantic = 'ambient';
    this.hoveredSemantic = null;

    // Kinetic spring characters
    this.kChars = [];
    this._windScratch = new Float32Array(2);
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Ruler dragging
    this.isDraggingRuler = false;

    // Cached DOM refs
    this.html = document.documentElement;
    this.hudWindReadout = document.getElementById('hud-wind-readout');
    this.glyphSizeSlider = document.getElementById('glyph-size-slider');
    this.glyphSizeReadout = document.getElementById('glyph-size-readout');
    this.btnInkDragon = document.getElementById('btn-ink-dragon');
    this.btnDragonRoar = document.getElementById('btn-dragon-roar');
    this.btnAutoCruise = document.getElementById('btn-auto-cruise');
    this.btnPrismMode = document.getElementById('btn-prism-mode');
    this.btnGoldVein = document.getElementById('btn-gold-vein');
    this.btnReliefLight = document.getElementById('btn-relief-light');
    this.btnSpatial3D = document.getElementById('btn-spatial-3d');
    this.btnBacklight = document.getElementById('btn-backlight');
    this.btnAudio = document.getElementById('btn-audio');
    this.btnClearInk = document.getElementById('btn-clear-ink');
    this.prismSwatches = Array.from(document.querySelectorAll('.prism-swatch[data-prism-palette]'));
    this.btnPrismSurge = document.getElementById('btn-prism-surge');
    this.dialButtons = Array.from(document.querySelectorAll('[data-time-stop]'));
    this.dialSlider = document.getElementById('circadian-slider');
    this.windWords = Array.from(document.querySelectorAll('.wind-word[data-wind]'));
    this.castSeeds = Array.from(document.querySelectorAll('.cast-seed[data-cast-char]'));
    this.castPhrases = Array.from(document.querySelectorAll('.cast-phrase[data-cast-phrase]'));
    this.castForm = document.getElementById('cast-form');
    this.castInput = document.getElementById('cast-input');

    // Realm II Waterfall Refs
    this.wfModeButtons = Array.from(document.querySelectorAll('.wf-mode-btn[data-wf-mode]'));
    this.btnWfSplash = document.getElementById('btn-wf-splash');

    // Realm III Wind-Tunnel Refs
    this.venturiStage = document.getElementById('venturi-stage');
    this.steleLeft = document.getElementById('stele-left');
    this.steleRight = document.getElementById('stele-right');
    this.gorgeSpeedReadout = document.getElementById('gorge-speed-readout');
    this.btnAddStone = document.getElementById('btn-add-stone');
    this.btnClearStones = document.getElementById('btn-clear-stones');
    this.btnTunnelTracer = document.getElementById('btn-tunnel-tracer');

    // Realm IV Morphing Vortex Sculpture Refs
    this.vortexShapeButtons = Array.from(document.querySelectorAll('.vortex-shape-btn[data-vortex-shape]'));
    this.btnVortexSpin = document.getElementById('btn-vortex-spin');
    this.btnVortexBurst = document.getElementById('btn-vortex-burst');

    // Realm V Lantern & Poetry Refs
    this.imprintButtons = Array.from(document.querySelectorAll('.imprint-item[data-imprint]'));
    this.imprintStage = document.getElementById('imprint-stage');
    this.imprintCaption = document.getElementById('imprint-caption');
    this.shojiLantern = document.getElementById('shoji-lantern');
    this.btnNextVerse = document.getElementById('btn-next-verse');
    this.verseForm = document.getElementById('verse-form');
    this.verseInput = document.getElementById('verse-input');

    // Chapter III Fuchun River Controls
    this.btnFuchunRoar = document.getElementById('btn-fuchun-roar');
    this.btnFuchunPrism = document.getElementById('btn-fuchun-prism');

    // Chapter IV Seal Carver Atelier Refs
    this.sealTextInput = document.getElementById('seal-text-input');
    this.sealPreviewChop = document.getElementById('seal-preview-chop');
    this.captureSealChop = document.getElementById('capture-seal-chop');
    this.sealStyleButtons = Array.from(document.querySelectorAll('.seal-style-btn[data-seal-style]'));
    this.sealShapeButtons = Array.from(document.querySelectorAll('.seal-shape-btn[data-seal-shape]'));
    this.btnStampMode = document.getElementById('btn-stamp-mode');
    this.btnUndoSeal = document.getElementById('btn-undo-seal');

    // Bottom Dock Refs
    this.rulerEl = document.getElementById('margin-ruler');
    this.rulerActEl = document.getElementById('ruler-act');
    this.rulerThumbEl = document.getElementById('ruler-thumb');
    this.rulerArrowEl = document.getElementById('ruler-arrow');
    this.rulerInkEl = document.getElementById('ruler-ink');
    this.chapterButtons = Array.from(document.querySelectorAll('.chapter-btn[data-goto-realm]'));
    this.realmEls = Array.from(document.querySelectorAll('.realm[data-realm-index]'));

    this.currentTheme = 'afternoon';
  }

  init(initialTheme) {
    this.setTheme(initialTheme);
    this.camera.update(0.016, this.journeyT, 0, 0);
    this._syncCameraToDom(true);
    this._initKineticChars();
    this._bindSpatialNavigation();
    this._bindSpatial3DToggle();
    this._bindGlyphSizeControl();
    this._bindAutoCruise();
    this._bindSpectacleControls();
    this._bindPrismControls();
    this._bindDomainWarpControls();
    this._bindPointerAndTouch();
    this._bindCastCharacter();
    this._bindDraggableSteles();
    this._bindWindTunnelControls();
    this._bindSemanticWords();
    this._bindImprints();
    this._bindShojiLanternAndVerse();
    this._bindSealAtelier();
    this._bindBacklight();
    this._bindCircadianDial();
    this._bindAudioToggle();
    this._bindMarginRuler();
    this._bindClearInk();
    this.engine.setActiveRealm(0);
    this.updateRuler();
  }

  getScrollX() {
    return this.camX;
  }

  getCamera() {
    return { x: this.camX, y: this.camY, z: this.camZ };
  }

  setAutoCruise(active) {
    this.isAutoCruising = Boolean(active);
    if (this.btnAutoCruise) {
      this.btnAutoCruise.setAttribute('aria-pressed', this.isAutoCruising ? 'true' : 'false');
      this.btnAutoCruise.textContent = this.isAutoCruising ? '漫游中' : '漫游';
    }
  }

  scrollToRealm(index, instant = false) {
    const idx = clamp(Math.round(index), 0, MAX_REALM_INDEX);
    this.targetJourneyT = idx;
    this.engine.refreshClarity();
    if (instant) {
      this.journeyT = this.targetJourneyT;
      this.camera.update(1.0, this.journeyT, 0, 0);
      this._syncCameraToDom(true);
      this.updateRuler();
    }
  }

  toggle3DDiorama(forceState = null) {
    this.is3DDiorama = forceState === null ? !this.is3DDiorama : Boolean(forceState);
    this.camera.setDiorama(this.is3DDiorama);
    if (!this.is3DDiorama) {
      this.camera.resetOrbit();
    }
    this.html.classList.toggle('is-3d-diorama', this.is3DDiorama);
    if (this.btnSpatial3D) {
      this.btnSpatial3D.setAttribute('aria-pressed', this.is3DDiorama ? 'true' : 'false');
      this.btnSpatial3D.textContent = this.is3DDiorama ? '俯瞰中' : '俯瞰';
    }
    this.engine.spawnRipple(window.innerWidth * 0.5, window.innerHeight * 0.5, 320, 1.15, true);
  }

  togglePrismMode(forceMode = null) {
    this.brushMode = forceMode ? (forceMode === 'prism' ? 'prism' : 'ink') : (this.brushMode === 'prism' ? 'ink' : 'prism');
    this.engine.setBrushMode(this.brushMode);
    if (this.brushMode === 'prism') {
      this._setStampModeUI(false);
    }
    if (this.btnPrismMode) {
      const isPrism = this.brushMode === 'prism';
      this.btnPrismMode.setAttribute('aria-pressed', isPrism ? 'true' : 'false');
      this.btnPrismMode.textContent = isPrism ? '流彩中' : '驭光';
    }
    if (this.brushMode === 'prism') {
      this.engine.dropPrismInk(this.lightX, this.lightY, 1.05);
    }
  }

  _syncCameraToDom(force = false) {
    const c = this.camera;
    this.camX = c.focusX;
    this.camY = c.focusY;
    this.camZ = c.focusZ;
    this.scrollX = c.focusX;
    this.scrollY = c.focusY;

    // Keep editorial DOM typography 100% crisp & level during normal browsing & transitions;
    // only tilt DOM into 3D space when user explicitly activates Diorama (俯瞰) or right-drag 3D orbit!
    const domTiltMix = clamp(
      c.dioramaMix + Math.abs(c.orbitYaw) * 2.2 + Math.abs(c.orbitPitch) * 2.2,
      0,
      1
    );
    const rxDeg = ((c.pitch * 180) / Math.PI) * domTiltMix;
    const ryDeg = ((-c.yaw * 180) / Math.PI) * domTiltMix;
    const dollyZ = -c.dollyOffset * domTiltMix;

    const key = `${c.focusX.toFixed(1)}|${c.focusY.toFixed(1)}|${c.focusZ.toFixed(1)}|${rxDeg.toFixed(2)}|${ryDeg.toFixed(2)}|${dollyZ.toFixed(1)}|${c.dioramaMix.toFixed(2)}`;
    if (!force && key === this._lastCamCss) return;
    this._lastCamCss = key;

    const st = this.html.style;
    st.setProperty('--scroll-x', `${c.focusX.toFixed(1)}px`);
    st.setProperty('--cam-x', `${c.focusX.toFixed(1)}px`);
    st.setProperty('--cam-y', `${c.focusY.toFixed(1)}px`);
    st.setProperty('--cam-z', `${c.focusZ.toFixed(1)}px`);
    st.setProperty('--cam-rx', `${rxDeg.toFixed(2)}deg`);
    st.setProperty('--cam-ry', `${ryDeg.toFixed(2)}deg`);
    st.setProperty('--cam-dolly', `${dollyZ.toFixed(1)}px`);

    // Attenuate distant DOM overlays cleanly so Realm II/III/IV UI never clutters behind Realm I
    for (let i = 0; i < this.realmEls.length; i++) {
      const el = this.realmEls[i];
      const idx = parseInt(el.dataset.realmIndex || '0', 10);
      const dist = Math.abs(c.journeyT - idx);
      const op = Math.max(c.dioramaMix * Math.max(0, 0.34 - dist * 0.12), Math.max(0, 1 - dist * 1.45));
      el.style.opacity = op.toFixed(2);
      el.style.visibility = op < 0.02 ? 'hidden' : 'visible';
    }
  }

  _bindSpatial3DToggle() {
    if (this.btnSpatial3D) {
      this.btnSpatial3D.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggle3DDiorama();
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === '3' && !e.repeat) {
        this.toggle3DDiorama();
      } else if ((e.key === '0' || (e.shiftKey && (e.key === 'r' || e.key === 'R'))) && !e.repeat) {
        this.camera.resetOrbit();
      }
    });
  }

  _bindGlyphSizeControl() {
    const applyFontSize = (rawPx) => {
      const nextPx = this.engine.setFontSizePx(rawPx);
      if (this.glyphSizeSlider) {
        this.glyphSizeSlider.value = String(nextPx);
      }
      if (this.glyphSizeReadout) {
        this.glyphSizeReadout.textContent = `${nextPx}px`;
      }
    };

    const initialPx = Math.round(this.engine.getMainFontSize());
    if (this.glyphSizeSlider) {
      this.glyphSizeSlider.value = String(initialPx);
    }
    if (this.glyphSizeReadout) {
      this.glyphSizeReadout.textContent = `${initialPx}px`;
    }

    if (this.glyphSizeSlider) {
      this.glyphSizeSlider.addEventListener('input', (e) => {
        e.stopPropagation();
        applyFontSize(parseInt(e.target.value, 10));
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === '[') {
        e.preventDefault();
        applyFontSize(Math.round(this.engine.getMainFontSize()) - 1);
      } else if (e.key === ']') {
        e.preventDefault();
        applyFontSize(Math.round(this.engine.getMainFontSize()) + 1);
      }
    });
  }

  _bindAutoCruise() {
    if (this.btnInkDragon) {
      const syncDragonBtn = (on) => {
        this.btnInkDragon.setAttribute('aria-pressed', on ? 'true' : 'false');
        this.btnInkDragon.textContent = on ? '墨鹤' : '隐鹤';
      };
      this.btnInkDragon.addEventListener('click', (e) => {
        e.stopPropagation();
        const on = this.engine.toggleInkDragon();
        syncDragonBtn(on);
        if (this.audio) this.audio.triggerInkDrop(on ? 1.15 : 0.65);
      });
      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if ((e.key === 'd' || e.key === 'D') && !e.repeat) {
          const on = this.engine.toggleInkDragon();
          syncDragonBtn(on);
        }
      });
    }

    if (this.btnDragonRoar) {
      this.btnDragonRoar.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.triggerDragonRoar(window.innerWidth * 0.5, window.innerHeight * 0.48);
        if (this.audio) this.audio.triggerInkDrop(1.35);
      });
    }

    if (!this.btnAutoCruise) return;
    this.btnAutoCruise.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = !this.isAutoCruising;
      if (next && this.journeyT >= MAX_REALM_INDEX - 0.05) {
        this.cruiseDir = -1;
      } else if (next) {
        this.cruiseDir = 1;
      }
      this.setAutoCruise(next);
    });
  }

  _bindSpectacleControls() {
    // Realm II: 3D Waterfall Controls
    for (let i = 0; i < this.wfModeButtons.length; i++) {
      const btn = this.wfModeButtons[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = btn.dataset.wfMode;
        this.engine.setWaterfallMode(mode);
        for (let k = 0; k < this.wfModeButtons.length; k++) {
          const active = this.wfModeButtons[k].dataset.wfMode === mode;
          this.wfModeButtons[k].classList.toggle('is-active', active);
          this.wfModeButtons[k].setAttribute('aria-pressed', active ? 'true' : 'false');
        }
      });
    }

    if (this.btnWfSplash) {
      this.btnWfSplash.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.triggerWaterfallSplash();
        if (this.audio) this.audio.triggerInkDrop(0.95);
      });
    }

    // Realm IV: 3D Morphing Vortex Sculpture Controls
    for (let i = 0; i < this.vortexShapeButtons.length; i++) {
      const btn = this.vortexShapeButtons[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const shape = btn.dataset.vortexShape;
        this.engine.setVortexShape(shape);
        for (let k = 0; k < this.vortexShapeButtons.length; k++) {
          const active = this.vortexShapeButtons[k].dataset.vortexShape === shape;
          this.vortexShapeButtons[k].classList.toggle('is-active', active);
          this.vortexShapeButtons[k].setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        if (this.audio) this.audio.triggerInkDrop(0.8);
      });
    }

    if (this.btnVortexSpin) {
      this.btnVortexSpin.addEventListener('click', (e) => {
        e.stopPropagation();
        const dir = this.engine.reverseVortexSpin();
        this.btnVortexSpin.textContent = dir > 0 ? '逆旋' : '顺旋';
      });
    }

    if (this.btnVortexBurst) {
      this.btnVortexBurst.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.pulseVortexBurst();
        if (this.audio) this.audio.triggerInkDrop(1.1);
      });
    }

    // Chapter III: Fuchun River Crane Roar & River Ink-in-Water Prism Bloom
    if (this.btnFuchunRoar) {
      this.btnFuchunRoar.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.triggerDragonRoar(window.innerWidth * 0.52, window.innerHeight * 0.44);
        if (this.audio) this.audio.triggerInkDrop(1.25);
      });
    }

    if (this.btnFuchunPrism) {
      this.btnFuchunPrism.addEventListener('click', (e) => {
        e.stopPropagation();
        const w = window.innerWidth;
        const h = window.innerHeight;
        for (let i = 0; i < 3; i++) {
          const bx = w * (0.34 + i * 0.16);
          const by = h * (0.64 + (i % 2) * 0.05);
          this.engine.dropPrismInk(bx, by, 1.05);
          this.engine.stirPrismAt(bx, by, 38, -8, 130);
        }
        if (this.audio) this.audio.triggerInkDrop(0.85);
      });
    }
  }

  _bindPrismControls() {
    if (this.btnPrismMode) {
      this.btnPrismMode.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePrismMode();
      });
    }

    for (let i = 0; i < this.prismSwatches.length; i++) {
      const btn = this.prismSwatches[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pal = btn.dataset.prismPalette;
        this.engine.setPrismPalette(pal);
        for (let k = 0; k < this.prismSwatches.length; k++) {
          const b = this.prismSwatches[k];
          const active = b.dataset.prismPalette === pal;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
      });
    }

    if (this.btnPrismSurge) {
      this.btnPrismSurge.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.triggerPrismPulse(1.45);
        // Drop staggered organic ink-in-water iridescent blooms along an arc from the plum branch!
        const sx = this.engine.prismCenterScreen.x > 0 ? this.engine.prismCenterScreen.x : window.innerWidth * 0.68;
        const sy = this.engine.prismCenterScreen.y > 0 ? this.engine.prismCenterScreen.y : window.innerHeight * 0.44;
        for (let i = 0; i < 4; i++) {
          const bx = sx - i * 95;
          const by = sy - Math.sin(i * 0.85) * 48 + i * 16;
          this.engine.dropPrismInk(bx, by, 1.15 - i * 0.12);
          this.engine.stirPrismAt(bx, by, -46, -16 + i * 12, 130);
        }
        if (this.audio) this.audio.triggerInkDrop(0.85);
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if ((e.key === 'p' || e.key === 'P') && !e.repeat) {
        this.togglePrismMode();
      }
    });
  }

  _bindDomainWarpControls() {
    const syncGoldBtn = (on) => {
      if (this.btnGoldVein) {
        this.btnGoldVein.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };
    const syncReliefBtn = (on) => {
      if (this.btnReliefLight) {
        this.btnReliefLight.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };

    if (this.engine.warpField) {
      syncGoldBtn(this.engine.warpField.goldVeinEnabled);
      syncReliefBtn(this.engine.warpField.reliefLightEnabled);
    }

    if (this.btnGoldVein) {
      this.btnGoldVein.addEventListener('click', (e) => {
        e.stopPropagation();
        const on = this.engine.toggleGoldVein();
        syncGoldBtn(on);
        if (on) {
          this.engine.spawnReliefRipple(window.innerWidth * 0.52, window.innerHeight * 0.56, 1.15);
        }
        if (this.audio) this.audio.triggerInkDrop(on ? 1.05 : 0.6);
      });
    }

    if (this.btnReliefLight) {
      this.btnReliefLight.addEventListener('click', (e) => {
        e.stopPropagation();
        const on = this.engine.toggleReliefLight();
        syncReliefBtn(on);
        if (this.audio) this.audio.triggerInkDrop(on ? 0.9 : 0.55);
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if ((e.key === 'g' || e.key === 'G') && !e.repeat) {
        const on = this.engine.toggleGoldVein();
        syncGoldBtn(on);
        if (on) {
          this.engine.spawnReliefRipple(this.lightX, this.lightY, 1.1);
        }
        if (this.audio) this.audio.triggerInkDrop(on ? 1.0 : 0.6);
      } else if (!e.shiftKey && (e.key === 'r' || e.key === 'R') && !e.repeat) {
        const on = this.engine.toggleReliefLight();
        syncReliefBtn(on);
        if (this.audio) this.audio.triggerInkDrop(on ? 0.85 : 0.55);
      }
    });
  }

  _initKineticChars() {
    const els = Array.from(document.querySelectorAll('.k-char'));
    this.kChars = els.map((el) => ({
      el,
      docX: 0,
      docY: 0,
      x: 0,
      y: 0,
      rot: 0,
      vx: 0,
      vy: 0,
      vrot: 0,
      lastTransform: '',
    }));
    this.measureKineticChars();

    let timer = null;
    window.addEventListener(
      'resize',
      () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          this._syncCameraToDom(true);
          this.measureKineticChars();
          if (this.obstacles) this.obstacles.measure(this.camX, this.camY);
          this.updateRuler();
        }, 140);
      },
      { passive: true }
    );
  }

  measureKineticChars() {
    for (let i = 0; i < this.kChars.length; i++) {
      const k = this.kChars[i];
      const rect = k.el.getBoundingClientRect();
      k.docX = rect.left + this.camX + rect.width * 0.5 - k.x;
      k.docY = rect.top + this.camY + rect.height * 0.5 - k.y;
    }
  }

  setTheme(mode, syncSlider = true) {
    if (!THEME_PALETTES[mode]) return;
    this.currentTheme = mode;
    const palette = THEME_PALETTES[mode];
    this.html.setAttribute('data-time', mode);
    this.html.style.setProperty('--sun-angle', `${palette.sunAngle}deg`);
    this.renderer.setTheme(mode);

    for (let i = 0; i < this.dialButtons.length; i++) {
      const btn = this.dialButtons[i];
      btn.setAttribute('aria-pressed', btn.dataset.timeStop === mode ? 'true' : 'false');
    }

    if (syncSlider && this.dialSlider) {
      const idx = TIME_MODES.indexOf(mode);
      if (idx >= 0) this.dialSlider.value = String(idx);
    }
  }

  _bindSpatialNavigation() {
    window.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) return;
        e.preventDefault();
        if (this.isAutoCruising) this.setAutoCruise(false);
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        // Generous long-scroll pacing across all 7 realms!
        this.targetJourneyT = clamp(this.targetJourneyT + delta / 1850, 0, MAX_REALM_INDEX);
        this.engine.injectHorizontalScrollVelocity(delta * 0.34);
        this.engine.injectScrollVelocity(delta * 0.2);
      },
      { passive: false }
    );

    for (let i = 0; i < this.chapterButtons.length; i++) {
      const btn = this.chapterButtons[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.isAutoCruising) this.setAutoCruise(false);
        const idx = parseInt(btn.dataset.gotoRealm || '0', 10);
        this.scrollToRealm(idx, false);
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        if (this.isAutoCruising) this.setAutoCruise(false);
        this.scrollToRealm(this.activeRealmIdx + 1, false);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        if (this.isAutoCruising) this.setAutoCruise(false);
        this.scrollToRealm(this.activeRealmIdx - 1, false);
      } else if (e.key === 'Home') {
        e.preventDefault();
        if (this.isAutoCruising) this.setAutoCruise(false);
        this.scrollToRealm(0, false);
      } else if (e.key === 'End') {
        e.preventDefault();
        if (this.isAutoCruising) this.setAutoCruise(false);
        this.scrollToRealm(MAX_REALM_INDEX, false);
      }
    });
  }

  _fireCastCharacter(rawText, sourceEl = null) {
    let text = String(rawText || '').trim().replace(/\s+/g, '').slice(0, 4);
    if (!text) {
      text = FALLBACK_CAST_CHARS[this._castFallbackIdx % FALLBACK_CAST_CHARS.length];
      this._castFallbackIdx++;
    }

    const cx = window.innerWidth * 0.48;
    const cy = window.innerHeight * 0.43;
    if (Array.from(text).length > 1) {
      this.engine.castPhraseIntoWind(text, cx, cy);
    } else {
      this.engine.castCharacterIntoWind(text, cx, cy);
    }

    if (this.audio) {
      this.audio.triggerInkDrop(1.1);
    }

    if (sourceEl) {
      sourceEl.classList.add('is-fired');
      setTimeout(() => sourceEl.classList.remove('is-fired'), 280);
    }
  }

  _bindCastCharacter() {
    for (let i = 0; i < this.castSeeds.length; i++) {
      const btn = this.castSeeds[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._fireCastCharacter(btn.dataset.castChar, btn);
      });
    }

    for (let i = 0; i < this.castPhrases.length; i++) {
      const btn = this.castPhrases[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._fireCastCharacter(btn.dataset.castPhrase, btn);
      });
    }

    if (this.castForm) {
      this.castForm.addEventListener('submit', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const val = this.castInput ? this.castInput.value : '';
        this._fireCastCharacter(val, this.castForm.querySelector('.cast-submit'));
        if (this.castInput) {
          this.castInput.value = '';
        }
      });
    }
  }

  // Realm II: 2D Draggable Pedestals sliding Living 3D '石' & '峡' Sculptures in X & Y!
  _bindDraggableSteles() {
    const steles = [this.steleLeft, this.steleRight].filter(Boolean);
    if (steles.length === 0 || !this.venturiStage) return;

    const applyGorgeGeometry = (w, leftY = this.leftSteleY, rightY = this.rightSteleY) => {
      this.gorgeWidth = clamp(w, 54, 280);
      this.leftSteleY = clamp(leftY, -110, 48);
      this.rightSteleY = clamp(rightY, -110, 48);
      this.venturiStage.style.setProperty('--gorge-width', `${Math.round(this.gorgeWidth)}px`);
      this.venturiStage.style.setProperty('--left-stele-y', `${Math.round(this.leftSteleY)}px`);
      this.venturiStage.style.setProperty('--right-stele-y', `${Math.round(this.rightSteleY)}px`);
      this.engine.setGorgeOffset(this.gorgeWidth, this.leftSteleY, this.rightSteleY);
      if (this.obstacles) {
        this.obstacles.measure(this.camX, this.camY);
      }
      this.measureKineticChars();
    };

    applyGorgeGeometry(this.gorgeWidth, this.leftSteleY, this.rightSteleY);

    for (let i = 0; i < steles.length; i++) {
      const stele = steles[i];
      const side = stele.dataset.stele;

      stele.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        e.stopPropagation();
        this.draggingStele = { el: stele, side };
        this.steleDragStartX = e.clientX;
        this.steleDragStartY = e.clientY;
        this.steleDragStartWidth = this.gorgeWidth;
        this.steleDragStartOffsetY = side === 'left' ? this.leftSteleY : this.rightSteleY;
        stele.classList.add('is-dragging');
        try {
          stele.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      });

      stele.addEventListener('pointermove', (e) => {
        if (!this.draggingStele || this.draggingStele.el !== stele) return;
        e.stopPropagation();
        const dx = e.clientX - this.steleDragStartX;
        const dy = e.clientY - this.steleDragStartY;
        const deltaWidth = side === 'left' ? -dx * 1.8 : dx * 1.8;
        const nextY = this.steleDragStartOffsetY + dy;
        if (side === 'left') {
          applyGorgeGeometry(this.steleDragStartWidth + deltaWidth, nextY, this.rightSteleY);
        } else {
          applyGorgeGeometry(this.steleDragStartWidth + deltaWidth, this.leftSteleY, nextY);
        }
      });

      const endDrag = (e) => {
        if (!this.draggingStele || this.draggingStele.el !== stele) return;
        stele.classList.remove('is-dragging');
        this.draggingStele = null;
        try {
          stele.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      };

      stele.addEventListener('pointerup', endDrag);
      stele.addEventListener('pointercancel', endDrag);
    }
  }

  _bindWindTunnelControls() {
    if (this.btnAddStone) {
      this.btnAddStone.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.addCustomStone();
        if (this.audio) this.audio.triggerInkDrop(0.9);
      });
    }

    if (this.btnClearStones) {
      this.btnClearStones.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.clearCustomStones();
      });
    }

    if (this.btnTunnelTracer) {
      this.btnTunnelTracer.addEventListener('click', (e) => {
        e.stopPropagation();
        const on = this.engine.toggleTunnelTracer();
        this.btnTunnelTracer.classList.toggle('is-active', on);
        this.btnTunnelTracer.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
  }

  _applySemantic(mode, el = null) {
    const activeMode = mode || 'ambient';
    let ox = window.innerWidth * 0.56;
    let oy = window.innerHeight * 0.46;
    if (el) {
      const rect = el.getBoundingClientRect();
      ox = rect.left + rect.width * 0.5;
      oy = rect.top + rect.height * 0.5;
    }

    for (let i = 0; i < this.windWords.length; i++) {
      const wEl = this.windWords[i];
      const isMatch = wEl.dataset.wind === activeMode;
      wEl.classList.toggle('is-active', isMatch);
      wEl.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }

    this.html.setAttribute('data-semantic', activeMode);
    this.engine.setSemanticMode(activeMode, ox, oy);
  }

  _bindSemanticWords() {
    for (let i = 0; i < this.windWords.length; i++) {
      const el = this.windWords[i];
      const mode = el.dataset.wind;
      const isDock = Boolean(el.closest('.weather-dock'));

      if (!isDock) {
        el.addEventListener('pointerenter', (e) => {
          if (e.pointerType === 'touch') return;
          this.hoveredSemantic = mode;
          this._applySemantic(mode, el);
        });

        el.addEventListener('pointerleave', (e) => {
          if (e.pointerType === 'touch') return;
          if (this.hoveredSemantic === mode) {
            this.hoveredSemantic = null;
            this._applySemantic(this.lockedSemantic);
          }
        });
      }

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (mode === 'ambient') {
          this.lockedSemantic = 'ambient';
        } else if (this.lockedSemantic === mode && !isDock) {
          this.lockedSemantic = 'ambient';
        } else {
          this.lockedSemantic = mode;
        }
        this.hoveredSemantic = null;
        this._applySemantic(this.lockedSemantic, el);
      });
    }
  }

  _bindImprints() {
    let lockedImprint = 'ridge';
    const activate = (id) => {
      this.imprints.setActive(id);
      for (let i = 0; i < this.imprintButtons.length; i++) {
        const b = this.imprintButtons[i];
        const active = b.dataset.imprint === id;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      if (this.imprintCaption) {
        const meta = id && IMPRINT_META[id];
        this.imprintCaption.textContent = meta ? `${meta.subtitle} · 拖灯照影 · 拂窗散雾` : '拖灯照影 · 拂窗散雾';
      }
    };

    activate(lockedImprint);

    for (let i = 0; i < this.imprintButtons.length; i++) {
      const btn = this.imprintButtons[i];
      const id = btn.dataset.imprint;

      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'touch') return;
        activate(id);
      });

      btn.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'touch') return;
        activate(lockedImprint);
      });

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        lockedImprint = id;
        activate(id);
        this.engine.spawnRipple(window.innerWidth * 0.62, window.innerHeight * 0.48, 280, 1.1, true);
      });
    }
  }

  _bindShojiLanternAndVerse() {
    if (this.shojiLantern && this.imprintStage) {
      const updateLanternFromPointer = (clientX, clientY) => {
        const rect = this.imprintStage.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) return;
        const u = clamp((clientX - rect.left) / rect.width, 0.08, 0.92);
        const v = clamp((clientY - rect.top) / rect.height, 0.1, 0.9);
        this.shojiLantern.style.setProperty('--lantern-u', `${(u * 100).toFixed(1)}%`);
        this.shojiLantern.style.setProperty('--lantern-v', `${(v * 100).toFixed(1)}%`);
        this.engine.setLanternPos(u, v);
      };

      this.shojiLantern.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.isDraggingLantern = true;
        this.shojiLantern.classList.add('is-dragging');
        try {
          this.shojiLantern.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        updateLanternFromPointer(e.clientX, e.clientY);
      });

      this.shojiLantern.addEventListener('pointermove', (e) => {
        if (!this.isDraggingLantern) return;
        e.stopPropagation();
        updateLanternFromPointer(e.clientX, e.clientY);
      });

      const endLantern = (e) => {
        if (!this.isDraggingLantern) return;
        this.isDraggingLantern = false;
        this.shojiLantern.classList.remove('is-dragging');
        try {
          this.shojiLantern.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      };

      this.shojiLantern.addEventListener('pointerup', endLantern);
      this.shojiLantern.addEventListener('pointercancel', endLantern);
    }

    if (this.btnNextVerse) {
      this.btnNextVerse.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.nextShadowVerse();
        if (this.audio) this.audio.triggerInkDrop(0.75);
      });
    }

    if (this.verseForm) {
      this.verseForm.addEventListener('submit', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const val = this.verseInput ? this.verseInput.value.trim() : '';
        if (val) {
          this.engine.setShadowVerse(val);
          if (this.verseInput) this.verseInput.value = '';
          if (this.audio) this.audio.triggerInkDrop(0.8);
        }
      });
    }
  }

  _setStampModeUI(active) {
    this.engine.setStampMode(active);
    this.html.classList.toggle('is-stamp-mode', Boolean(active));
    if (this.btnStampMode) {
      this.btnStampMode.classList.toggle('is-active', Boolean(active));
      this.btnStampMode.setAttribute('aria-pressed', active ? 'true' : 'false');
      this.btnStampMode.textContent = active ? '点纸落印中' : '落印卷上';
    }
  }

  _syncSealPreview() {
    const cfg = this.engine.sealConfig;
    const txt = cfg.text || '风墨';
    if (this.sealPreviewChop) {
      this.sealPreviewChop.textContent = txt;
      this.sealPreviewChop.classList.toggle('is-zhu', cfg.style === 'zhu');
      this.sealPreviewChop.classList.toggle('is-bai', cfg.style === 'bai');
      this.sealPreviewChop.classList.toggle('shape-square', cfg.shape === 'square');
      this.sealPreviewChop.classList.toggle('shape-oval', cfg.shape === 'oval');
      this.sealPreviewChop.classList.toggle('shape-gourd', cfg.shape === 'gourd');
    }
    if (this.captureSealChop) {
      const chars = Array.from(txt).slice(0, 2);
      this.captureSealChop.innerHTML = chars.length >= 2 ? `${chars[0]}<br />${chars[1]}` : chars[0] || '风';
    }
  }

  _bindSealAtelier() {
    this._syncSealPreview();

    if (this.sealTextInput) {
      this.sealTextInput.addEventListener('input', () => {
        this.engine.setSealConfig({ text: this.sealTextInput.value });
        this._syncSealPreview();
      });
    }

    for (let i = 0; i < this.sealStyleButtons.length; i++) {
      const btn = this.sealStyleButtons[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const style = btn.dataset.sealStyle;
        this.engine.setSealConfig({ style });
        for (let k = 0; k < this.sealStyleButtons.length; k++) {
          const active = this.sealStyleButtons[k].dataset.sealStyle === style;
          this.sealStyleButtons[k].classList.toggle('is-active', active);
          this.sealStyleButtons[k].setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        this._syncSealPreview();
      });
    }

    for (let i = 0; i < this.sealShapeButtons.length; i++) {
      const btn = this.sealShapeButtons[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const shape = btn.dataset.sealShape;
        this.engine.setSealConfig({ shape });
        for (let k = 0; k < this.sealShapeButtons.length; k++) {
          const active = this.sealShapeButtons[k].dataset.sealShape === shape;
          this.sealShapeButtons[k].classList.toggle('is-active', active);
          this.sealShapeButtons[k].setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        this._syncSealPreview();
      });
    }

    if (this.btnStampMode) {
      this.btnStampMode.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = !this.engine.stampMode;
        if (next && this.brushMode === 'prism') {
          this.togglePrismMode('ink');
        }
        this._setStampModeUI(next);
      });
    }

    if (this.btnUndoSeal) {
      this.btnUndoSeal.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.shiftKey) {
          this.engine.clearCustomSeals();
        } else {
          this.engine.undoCustomSeal();
        }
      });
    }
  }

  _isInteractiveTarget(target) {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(
      target.closest(
        'button, a, input, label, form, .hud-top, .scroll-dock, .capture-bar, .venturi-stele, .cast-bar, .weather-dock, .prism-dock, .tunnel-toolbar, .spectacle-dock, .glyph-size-control, .verse-strip, .shoji-lantern, .seal-atelier'
      )
    );
  }

  _bindPointerAndTouch() {
    // Allow right-click drag anywhere on open paper to smoothly orbit the 3D space!
    window.addEventListener('contextmenu', (e) => {
      if (!this._isInteractiveTarget(e.target)) {
        e.preventDefault();
      }
    });

    window.addEventListener(
      'pointermove',
      (e) => {
        if (this.isDraggingRuler || this.draggingStele || this.isDraggingLantern) return;

        const x = e.clientX;
        const y = e.clientY;
        const dx = x - this.lastPx;
        const dy = y - this.lastPy;
        const speedPx = Math.hypot(dx, dy);

        this.lastPx = x;
        this.lastPy = y;
        this.lightX = x;
        this.lightY = y;
        this.pointerVx = dx;
        this.pointerVy = dy;

        this.engine.setPointerPosition(x, y, true);

        // Free 3D Orbit Dragging (Right-click drag or Shift+drag)
        if (this.isOrbitDragging) {
          const odx = x - this.orbitLastX;
          const ody = y - this.orbitLastY;
          this.orbitLastX = x;
          this.orbitLastY = y;
          this.camera.addOrbitDelta(odx * 0.0052, ody * 0.0042);
          return;
        }

        // Update 3D Shoji Paper Window cursor tilt
        const nx = (x / Math.max(1, window.innerWidth) - 0.5) * 2;
        const ny = (y / Math.max(1, window.innerHeight) - 0.5) * 2;
        const rx = `${(-ny * 5.2).toFixed(2)}deg`;
        const ry = `${(nx * 6.4).toFixed(2)}deg`;
        if (rx !== this._lastShojiRx) {
          this._lastShojiRx = rx;
          this.html.style.setProperty('--shoji-rx', rx);
        }
        if (ry !== this._lastShojiRy) {
          this._lastShojiRy = ry;
          this.html.style.setProperty('--shoji-ry', ry);
        }

        if (speedPx > 0.6) {
          const strength = this.isPointerDown ? 0.32 : 0.17;
          this.engine.injectPointerImpulse(x, y, dx * strength, dy * strength, this.isPointerDown ? 180 : 152);
          // Sweep pointer across living 3D Chinese characters to blow them apart in 3D before they reform!
          this.engine.disturbMonumentsAtScreen(x, y, dx, dy, this.camera, this.isPointerDown ? 165 : 138);
          // Stir fluid iridescent ASCII ink-in-water whenever sweeping across paper!
          this.engine.stirPrismAt(x, y, dx, dy, 165);
          // Real-time ASCII Ink-Drop-in-Water blossom following mouse trajectory organically!
          if (!this._isInteractiveTarget(e.target) && speedPx > 3.2 && y > 68 && y < window.innerHeight - 82) {
            const intensity = this.brushMode === 'prism' ? 0.92 : Math.min(0.62, 0.24 + speedPx * 0.012);
            const rad = this.brushMode === 'prism' ? 54 : 34;
            this.engine.paintPrismStream(x, y, dx * 1.45, dy * 1.45, rad, intensity, true);
            const nowMs = performance.now();
            if (nowMs - this.warpSwirlThrottle > 45) {
              this.warpSwirlThrottle = nowMs;
              const swirlStr = this.isPointerDown ? 1.15 : 0.65;
              const spin = this.isPointerDown ? 0.55 * this.vortexSpinToggle : 0.16 * this.vortexSpinToggle;
              this.engine.injectWarpSwirl(x, y, dx, dy, swirlStr, spin);
            }
          }
        }

        // Left-drag action: Paint Rich ASCII Ink-in-Water Streams (in prism mode or Alt-drag) OR Living Wet Ink Brush!
        if (this.isPointerDown && speedPx > 1.2) {
          this.pointerMovedDist += speedPx;
          this.engine.setChargeRing(false, x, y, 0);
          if (this.brushMode === 'prism' || e.altKey) {
            this.engine.paintPrismStream(x, y, dx * 1.9, dy * 1.9, 64, 1.08, true);
          } else {
            this.engine.paintBrushStroke(x, y, x - dx, y - dy, speedPx);
            this.engine.dropInkAtPixel(x, y, 13, 0.34, false);
          }
        }
      },
      { passive: true }
    );

    window.addEventListener('pointerdown', (e) => {
      if (this._isInteractiveTarget(e.target)) return;

      // Right-click OR Shift+Left-click -> True 3D Free Orbit!
      if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
        this.isOrbitDragging = true;
        this.orbitLastX = e.clientX;
        this.orbitLastY = e.clientY;
        return;
      }

      if (e.button !== 0) return;

      // Custom Seal Stamping Mode: click anywhere on open paper along the 19m scroll to stamp carved vermilion seal!
      if (this.engine.stampMode) {
        this.engine.stampCustomSeal(e.clientX, e.clientY);
        if (this.audio) {
          this.audio.triggerInkDrop(1.15);
        }
        return;
      }

      this.isPointerDown = true;
      this.pointerDownTime = performance.now();
      this.pointerMovedDist = 0;
      this.lastPx = e.clientX;
      this.lastPy = e.clientY;
      this.lightX = e.clientX;
      this.lightY = e.clientY;

      this.engine.setPointerPosition(e.clientX, e.clientY, true);
      this.engine.spawnReliefRipple(e.clientX, e.clientY, 1.05);
      this.engine.injectWarpSwirl(e.clientX, e.clientY, 0, 0, 0.85, this.vortexSpinToggle * 0.7);

      if (this.brushMode === 'prism' || e.altKey) {
        this.engine.dropPrismInk(e.clientX, e.clientY, 1.18);
        this.engine.spawnRipple(e.clientX, e.clientY, 210, 0.95, false);
      } else {
        this.engine.dropInkAtPixel(e.clientX, e.clientY, 18, 0.85, true);
        this.engine.shedSparks(e.clientX, e.clientY, 0, -0.3, 5, 0.28);
        if (this.activeRealmIdx === 0 && Math.hypot(e.clientX - this.engine.prismCenterScreen.x, e.clientY - this.engine.prismCenterScreen.y) < 160) {
          this.engine.triggerPrismPulse(1.25);
        }
      }
      if (this.audio) {
        this.audio.triggerInkDrop(0.95);
      }
    });

    const releasePointer = (e) => {
      if (this.isOrbitDragging) {
        this.isOrbitDragging = false;
      }
      if (!this.isPointerDown) return;
      const heldSec = (performance.now() - this.pointerDownTime) / 1000;
      this.isPointerDown = false;
      this.engine.setChargeRing(false, this.lastPx, this.lastPy, 0);

      if (heldSec > 0.28 && this.pointerMovedDist < 18) {
        const power = clamp(heldSec / 1.1, 0.4, 1.5);
        const cx = e && typeof e.clientX === 'number' ? e.clientX : this.lastPx;
        const cy = e && typeof e.clientY === 'number' ? e.clientY : this.lastPy;
        if (this.brushMode === 'prism') {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            this.engine.paintPrismStream(cx, cy, Math.cos(a) * 65 * power, Math.sin(a) * 65 * power, 72, 1.2, true);
          }
        } else {
          this.engine.dropInkAtPixel(cx, cy, 20 + power * 10, 0.95 * power, true);
          this.engine.spawnRipple(cx, cy, 180 + power * 90, 1.25, true);
          this.engine.shedSparks(cx, cy, 0.5, -0.4, Math.round(10 + power * 12), 0.35);
        }
      }
    };

    window.addEventListener('pointerup', releasePointer, { passive: true });
    window.addEventListener('pointercancel', releasePointer, { passive: true });

    window.addEventListener('dblclick', (e) => {
      if (this._isInteractiveTarget(e.target)) return;
      this.vortexSpinToggle *= -1;
      this.engine.spawnVortex(e.clientX, e.clientY, this.vortexSpinToggle, 5.2);
      this.engine.spawnReliefRipple(e.clientX, e.clientY, 1.45);
      this.engine.injectWarpSwirl(e.clientX, e.clientY, 0, 0, 1.35, this.vortexSpinToggle * 1.4);
      this.engine.shedSparks(e.clientX, e.clientY, 0, 0, 12, 0.42);
      if (this.brushMode === 'prism') {
        this.engine.paintPrismStream(e.clientX, e.clientY, 0, 0, 96, 1.3, true);
      }
      if (this.audio) {
        this.audio.triggerInkDrop(1.1);
      }
    });

    window.addEventListener(
      'touchstart',
      (e) => {
        if (this._isInteractiveTarget(e.target)) return;
        const t = e.touches[0];
        if (!t) return;
        this.touchStartX = t.clientX;
        this.touchStartY = t.clientY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
      },
      { passive: true }
    );

    window.addEventListener(
      'touchmove',
      (e) => {
        if (this.isDraggingRuler || this.draggingStele) return;
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - this.lastTouchX;
        const dy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
        const dominantDelta = Math.abs(dx) > Math.abs(dy) ? -dx : -dy;
        this.targetJourneyT = clamp(this.targetJourneyT + dominantDelta / 920, 0, MAX_REALM_INDEX);
        this.engine.injectPointerImpulse(t.clientX, t.clientY, dx * 0.25, dy * 0.25, 130);
        this.engine.disturbMonumentsAtScreen(t.clientX, t.clientY, dx, dy, this.camera, 140);
      },
      { passive: true }
    );
  }

  _bindClearInk() {
    if (!this.btnClearInk) return;
    this.btnClearInk.addEventListener('click', (e) => {
      e.stopPropagation();
      this.engine.clearAllInk(window.innerWidth * 0.5, window.innerHeight * 0.5);
    });
  }

  _bindBacklight() {
    const syncButton = () => {
      const active = this.backlightHeldKey || this.backlightLocked;
      if (this.btnBacklight) {
        this.btnBacklight.setAttribute('aria-pressed', active ? 'true' : 'false');
        this.btnBacklight.textContent = active ? '透纸中' : '透纸';
      }
    };

    if (this.btnBacklight) {
      this.btnBacklight.addEventListener('click', (e) => {
        e.stopPropagation();
        this.backlightLocked = !this.backlightLocked;
        syncButton();
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if ((e.key === 'l' || e.key === 'L') && !e.repeat) {
        this.backlightHeldKey = true;
        syncButton();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'l' || e.key === 'L') {
        this.backlightHeldKey = false;
        syncButton();
      }
    });

    window.addEventListener('blur', () => {
      this.backlightHeldKey = false;
      this.isPointerDown = false;
      this.isOrbitDragging = false;
      this.engine.setChargeRing(false, this.lastPx, this.lastPy, 0);
      syncButton();
    });
  }

  _bindCircadianDial() {
    for (let i = 0; i < this.dialButtons.length; i++) {
      const btn = this.dialButtons[i];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setTheme(btn.dataset.timeStop, true);
      });
    }

    if (this.dialSlider) {
      this.dialSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        const idx = clamp(Math.round(val), 0, TIME_MODES.length - 1);
        this.setTheme(TIME_MODES[idx], false);
      });
    }
  }

  _bindAudioToggle() {
    if (!this.btnAudio || !this.audio) return;
    this.btnAudio.addEventListener('click', async (e) => {
      e.stopPropagation();
      const on = await this.audio.toggle();
      this.btnAudio.setAttribute('aria-pressed', on ? 'true' : 'false');
      this.btnAudio.textContent = on ? '听风·鸣' : '听风';
    });
  }

  _bindMarginRuler() {
    if (!this.rulerEl) return;

    const scrollFromClientX = (clientX) => {
      if (this.isAutoCruising) this.setAutoCruise(false);
      const rect = this.rulerEl.getBoundingClientRect();
      const pad = 16;
      const usable = Math.max(40, rect.width - pad * 2);
      const frac = clamp((clientX - rect.left - pad) / usable, 0, 1);
      this.targetJourneyT = frac * MAX_REALM_INDEX;
    };

    this.rulerEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.isDraggingRuler = true;
      this.rulerEl.setPointerCapture(e.pointerId);
      scrollFromClientX(e.clientX);
    });

    this.rulerEl.addEventListener('pointermove', (e) => {
      if (!this.isDraggingRuler) return;
      scrollFromClientX(e.clientX);
    });

    const endDrag = (e) => {
      if (!this.isDraggingRuler) return;
      this.isDraggingRuler = false;
      try {
        this.rulerEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    this.rulerEl.addEventListener('pointerup', endDrag);
    this.rulerEl.addEventListener('pointercancel', endDrag);
  }

  updateRuler() {
    const frac = clamp(this.journeyT / MAX_REALM_INDEX, 0, 1);
    if (this.rulerThumbEl) {
      this.rulerThumbEl.style.left = `${(frac * 100).toFixed(1)}%`;
    }
    if (this.rulerEl) {
      this.rulerEl.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    }

    const realmIdx = clamp(Math.round(this.journeyT), 0, MAX_REALM_INDEX);
    if (this.rulerActEl) {
      const meters = (frac * SCROLL_LENGTH_METERS).toFixed(1);
      this.rulerActEl.textContent = `${meters} / ${SCROLL_LENGTH_METERS.toFixed(1)}m`;
    }
    if (realmIdx !== this.activeRealmIdx) {
      this.activeRealmIdx = realmIdx;
      this.engine.setActiveRealm(realmIdx);
    }
    for (let i = 0; i < this.chapterButtons.length; i++) {
      this.chapterButtons[i].classList.toggle('is-active', i === realmIdx);
    }
  }

  _stepKineticChars(dt) {
    if (this.reducedMotion || this.kChars.length === 0) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const px = this.lastPx;
    const py = this.lastPy;
    const windOut = this._windScratch;
    const stiffness = 150;
    const damping = 12.2;
    const effDt = dt * Math.max(0.05, this.engine.timeScale);
    this.sparkThrottle += dt;

    for (let i = 0; i < this.kChars.length; i++) {
      const k = this.kChars[i];
      const vxScreen = k.docX - this.camX;
      const vyScreen = k.docY - this.camY;
      if (vxScreen < -260 || vxScreen > vw + 260 || vyScreen < -260 || vyScreen > vh + 260) continue;

      this.engine.getWindAtPixel(vxScreen, vyScreen, windOut);

      let targetX = windOut[0] * 3.0;
      let targetY = windOut[1] * 2.0;
      let targetRot = windOut[0] * 2.3;

      const dx = vxScreen - px;
      const dy = vyScreen - py;
      const dist = Math.hypot(dx, dy);
      if (dist < 155) {
        const w = Math.pow(1 - dist / 155, 1.75);
        const nx = dx / (dist + 1);
        const ny = dy / (dist + 1);
        targetX += nx * 12 * w + this.pointerVx * 0.22 * w;
        targetY += ny * 9 * w + this.pointerVy * 0.22 * w;
        targetRot += (nx * 5.5 + this.pointerVx * 0.16) * w;

        if (this.sparkThrottle > 0.08 && Math.hypot(this.pointerVx, this.pointerVy) > 7) {
          this.sparkThrottle = 0;
          this.engine.shedSparks(vxScreen, vyScreen, this.pointerVx * 0.08, this.pointerVy * 0.08, 2, 0.25);
        }
      }

      targetX = clamp(targetX, -12, 12);
      targetY = clamp(targetY, -10, 10);
      targetRot = clamp(targetRot, -9, 9);

      k.vx += ((targetX - k.x) * stiffness - k.vx * damping) * effDt;
      k.vy += ((targetY - k.y) * stiffness - k.vy * damping) * effDt;
      k.vrot += ((targetRot - k.rot) * stiffness - k.vrot * damping) * effDt;

      k.x = clamp(k.x + k.vx * effDt, -14, 14);
      k.y = clamp(k.y + k.vy * effDt, -12, 12);
      k.rot = clamp(k.rot + k.vrot * effDt, -11, 11);

      const tf =
        Math.abs(k.x) < 0.08 && Math.abs(k.y) < 0.08 && Math.abs(k.rot) < 0.08
          ? ''
          : `translate3d(${k.x.toFixed(1)}px,${k.y.toFixed(1)}px,0) rotate(${k.rot.toFixed(1)}deg)`;
      if (tf !== k.lastTransform) {
        k.lastTransform = tf;
        k.el.style.transform = tf;
      }
    }

    this.pointerVx *= 0.78;
    this.pointerVy *= 0.78;
  }

  step(dt) {
    // 0. Cinematic Continuous 19m Scroll Flow Cruise when user enables [ 漫游 ]
    if (this.isAutoCruising) {
      this.targetJourneyT += dt * 0.16 * this.cruiseDir;
      if (this.targetJourneyT >= MAX_REALM_INDEX) {
        this.targetJourneyT = MAX_REALM_INDEX;
        this.cruiseDir = -1;
      } else if (this.targetJourneyT <= 0) {
        this.targetJourneyT = 0;
        this.cruiseDir = 1;
      }
    }

    // 1. True-3D Spatial Camera Flight & Free Orbit Update
    const diffT = this.targetJourneyT - this.journeyT;
    if (Math.abs(diffT) > 0.004) {
      const scrollEase = 1 - Math.exp(-dt * 11.5);
      this.journeyT += diffT * scrollEase;
      this.updateRuler();
    } else if (diffT !== 0) {
      this.journeyT = this.targetJourneyT;
      this.updateRuler();
      if (this.obstacles && !this.is3DDiorama) {
        setTimeout(() => {
          if (this.obstacles && !this.is3DDiorama) {
            this.obstacles.measure(this.camX, this.camY);
          }
        }, 60);
      }
    }

    const nx = (this.lightX / Math.max(1, window.innerWidth) - 0.5) * 2;
    const ny = (this.lightY / Math.max(1, window.innerHeight) - 0.5) * 2;
    this.camera.update(dt, this.journeyT, nx, ny);
    this._syncCameraToDom(false);

    // 2. Smooth Backlight damping
    const targetBacklight = this.backlightHeldKey || this.backlightLocked ? 1 : 0;
    const damp = 1 - Math.pow(1 - CONFIG.BACKLIGHT_LERP, Math.max(0.5, dt * 60));
    this.backlightAlpha += (targetBacklight - this.backlightAlpha) * damp;
    if (Math.abs(this.backlightAlpha - targetBacklight) < 0.002) {
      this.backlightAlpha = targetBacklight;
    }

    const blStr = this.backlightAlpha.toFixed(3);
    if (blStr !== this._lastBlStr) {
      this._lastBlStr = blStr;
      this.html.style.setProperty('--backlight', blStr);
    }
    const lxStr = `${((this.lightX / Math.max(1, window.innerWidth)) * 100).toFixed(1)}%`;
    const lyStr = `${((this.lightY / Math.max(1, window.innerHeight)) * 100).toFixed(1)}%`;
    if (lxStr !== this._lastLxStr) {
      this._lastLxStr = lxStr;
      this.html.style.setProperty('--light-x', lxStr);
    }
    if (lyStr !== this._lastLyStr) {
      this._lastLyStr = lyStr;
      this.html.style.setProperty('--light-y', lyStr);
    }
    this.renderer.setBacklight(this.backlightAlpha, this.lightX, this.lightY);

    // 3. Hold-to-charge concentric ink ring or continuous prism bloom when pressing still
    if (this.isPointerDown) {
      const heldSec = (performance.now() - this.pointerDownTime) / 1000;
      if (this.pointerMovedDist < 18 && heldSec > 0.14) {
        this.engine.setChargeRing(true, this.lastPx, this.lastPy, clamp((heldSec - 0.14) / 0.95, 0, 1));
      }
      if (this.brushMode === 'prism') {
        this.engine.paintPrismStream(this.lastPx, this.lastPy, 10, -6, 62, 0.85, true);
      } else {
        this.engine.dropInkAtPixel(this.lastPx, this.lastPy, 15, dt * 0.95, false);
      }
      this.inkSoundThrottle += dt;
      if (this.inkSoundThrottle > 0.65 && this.audio) {
        this.inkSoundThrottle = 0;
        this.audio.triggerInkDrop(0.5);
      }
    }

    // 4. Spring-physics kinetic characters
    this._stepKineticChars(dt);
  }

  updateHudTelemetry() {
    if (this.hudWindReadout) {
      const spd = (this.engine.avgSpeed * this.engine.timeScale).toFixed(2);
      this.hudWindReadout.textContent = `${spd}m/s ${this.engine.compassArrow}`;
    }
    if (this.gorgeSpeedReadout) {
      this.gorgeSpeedReadout.textContent = `${(this.engine.gorgeSpeed * Math.max(0.15, this.engine.timeScale)).toFixed(2)} m/s`;
    }
    if (this.rulerArrowEl) {
      this.rulerArrowEl.textContent = this.engine.compassArrow;
    }
    if (this.rulerInkEl && this.engine.inkPhysics) {
      const act = this.engine.inkPhysics.getActivity();
      this.rulerInkEl.textContent = act > 0.35 ? '●' : act > 0.06 ? '◐' : '·';
    }
  }
}
