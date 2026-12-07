import test from 'node:test';
import assert from 'node:assert/strict';

import { SimplexNoise, createRng } from '../src/noise.js';
import { calibrateGlyphs, pickDirectionalGlyph } from '../src/glyphCalibrator.js';
import { ObstacleField } from '../src/obstacles.js';
import { InkPhysics } from '../src/inkPhysics.js';
import { createImprintLibrary } from '../src/imprints.js';
import { WindEngine } from '../src/windEngine.js';
import { generateTxtPoem, generateSvgPoster } from '../src/exporter.js';
import { rasterizeChineseAscii, getPrismaticBranchBirdAscii, buildCastAsciiCells } from '../src/asciiGlyphs.js';

test('noise: Mulberry32 is deterministic and Curl Noise is divergence-free', () => {
  const rngA = createRng(12345);
  const rngB = createRng(12345);
  for (let i = 0; i < 10; i++) {
    assert.equal(rngA(), rngB());
  }

  const noise = new SimplexNoise(2026);
  const eps = 1e-3;
  const vXPlus = new Float32Array(2);
  const vXMinus = new Float32Array(2);
  const vYPlus = new Float32Array(2);
  const vYMinus = new Float32Array(2);

  const x = 1.37;
  const y = -0.82;
  const t = 0.45;

  noise.sampleCurl(x + eps, y, t, vXPlus);
  noise.sampleCurl(x - eps, y, t, vXMinus);
  noise.sampleCurl(x, y + eps, t, vYPlus);
  noise.sampleCurl(x, y - eps, t, vYMinus);

  const duDx = (vXPlus[0] - vXMinus[0]) / (2 * eps);
  const dvDy = (vYPlus[1] - vYMinus[1]) / (2 * eps);
  const divergence = Math.abs(duDx + dvDy);

  assert.ok(divergence < 0.08, `Expected near-zero divergence, got ${divergence}`);
});

test('glyphCalibrator: hysteresis deadband prevents flicker and maps 5 directional columns', () => {
  const thresholds = new Float32Array([0.41, 0.56, 0.71, 0.86]);
  const out = { char: ' ', level: 0 };

  // Within hysteresis band (+0.02 < 0.03), level stays 0
  pickDirectionalGlyph(0.43, 1.0, 0.0, 0, thresholds, out);
  assert.equal(out.level, 0);
  assert.equal(out.char, ' ');

  // Crossing threshold + 0.03 steps up to level 1
  pickDirectionalGlyph(0.45, 1.0, 0.0, 0, thresholds, out);
  assert.equal(out.level, 1);

  // Staying slightly below threshold (0.40 > 0.41 - 0.03) holds level 1 (no jitter!)
  pickDirectionalGlyph(0.40, 1.0, 0.0, 1, thresholds, out);
  assert.equal(out.level, 1);

  // Directional columns at level 2
  pickDirectionalGlyph(0.62, 1.0, 0.0, 2, thresholds, out); // Horizontal -> '-'
  assert.equal(out.char, '-');

  pickDirectionalGlyph(0.62, 0.0, 1.0, 2, thresholds, out); // Vertical -> '|'
  assert.equal(out.char, '|');

  pickDirectionalGlyph(0.62, 1.0, -1.0, 2, thresholds, out); // Up-Right -> '/'
  assert.equal(out.char, '/');

  pickDirectionalGlyph(0.62, 1.0, 1.0, 2, thresholds, out); // Down-Right -> '\'
  assert.equal(out.char, '\\');

  pickDirectionalGlyph(0.62, 0.04, 0.04, 2, thresholds, out); // Stagnant/Vortex -> '~'
  assert.equal(out.char, '~');
});

test('obstacles: reef SDF masks typography interior and Venturi gutter boosts vertical flow', () => {
  const obs = new ObstacleField();
  obs.setManualGeometry({
    reefs: [
      { left: 100, top: 200, right: 400, bottom: 500, cx: 250, cy: 350, halfW: 150, halfH: 150 },
    ],
    gutters: [
      {
        left: 420,
        top: 200,
        right: 480,
        bottom: 560,
        cx: 450,
        cy: 380,
        halfW: 30,
        halfH: 180,
        width: 60,
        height: 360,
      },
    ],
    viewportH: 900,
  });

  const reefRes = { mask: 1, pushX: 0, pushY: 0, topEdgeHit: 0 };
  obs.evalReefField(250, 350, 0, reefRes);
  assert.equal(reefRes.mask, 0, 'Interior of reef must be masked for crisp typography');

  // Roof-edge splash detection
  obs.evalReefField(250, 196, 0, reefRes);
  assert.ok(reefRes.topEdgeHit > 0.4, `Expected topEdgeHit > 0.4, got ${reefRes.topEdgeHit}`);

  // Inside Venturi gutter: lateral damping + vertical acceleration + density lift
  const ventRes = { vxMult: 1, vyMult: 1, addVx: 0, addVy: 0, densityLift: 0, inChannel: 0 };
  obs.evalVenturiGutter(450, 380, 0, ventRes);
  assert.ok(ventRes.vxMult < 0.5, `Expected vxMult < 0.5, got ${ventRes.vxMult}`);
  assert.ok(ventRes.vyMult > 1.8, `Expected vyMult > 1.8, got ${ventRes.vyMult}`);
  assert.ok(ventRes.densityLift > 0.15);

  // Exit vortex below channel bottom produces rotational deflection
  obs.evalVenturiGutter(410, 588, 0, ventRes);
  assert.ok(Math.hypot(ventRes.addVx, ventRes.addVy) > 0.15, 'Expected exit vortex velocity');
});

test('inkPhysics: wet ink advects with wind, dries into coffee-ring dry ink, and locks against wind', () => {
  const cols = 40;
  const rows = 30;
  const ink = new InkPhysics(cols, rows);
  const vx = new Float32Array(cols * rows);
  const vy = new Float32Array(cols * rows);
  const uvx = new Float32Array(cols * rows);
  const uvy = new Float32Array(cols * rows);

  // Drop wet ink at center (20, 15)
  ink.dropInk(20, 15, 2.5, 1.1, 0.5);
  assert.ok(ink.wet[15 * cols + 20] > 0.8);

  // Blow hard to the right while wet
  vx.fill(1.2);
  uvx.fill(0.9);
  for (let i = 0; i < 12; i++) {
    ink.step(0.05, vx, vy, uvx, uvy, 0.5);
  }

  // Ink should have advected rightward to col > 22
  let rightWetSum = 0;
  for (let c = 23; c < cols; c++) {
    rightWetSum += ink.wet[15 * cols + c];
  }
  assert.ok(rightWetSum > 0.15, `Expected wet ink advection rightward, got ${rightWetSum}`);

  // Advance > 3.5s until fully dried into paper fiber
  vx.fill(0);
  uvx.fill(0);
  for (let i = 0; i < 90; i++) {
    ink.step(0.05, vx, vy, uvx, uvy, 0.5);
  }

  let totalDry = 0;
  let totalHalo = 0;
  let totalWet = 0;
  for (let i = 0; i < cols * rows; i++) {
    totalDry += ink.dry[i];
    totalHalo += ink.dryEdge[i];
    totalWet += ink.wet[i];
  }
  assert.ok(totalWet < 0.05, `Expected wet ink to finish drying, got ${totalWet}`);
  assert.ok(totalDry > 1.0, `Expected dried ink deposit, got ${totalDry}`);
  assert.ok(totalHalo > 0.15, `Expected coffee-ring halo deposit, got ${totalHalo}`);

  // Snapshot centroid of dry ink, then blast with strong wind: dry centroid must stay locked!
  const getDryCentroidX = () => {
    let sumW = 0;
    let sumX = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const d = ink.dry[r * cols + c];
        sumW += d;
        sumX += d * c;
      }
    }
    return sumX / Math.max(1e-6, sumW);
  };

  const beforeX = getDryCentroidX();
  vx.fill(3.5);
  uvx.fill(3.5);
  for (let i = 0; i < 20; i++) {
    ink.step(0.05, vx, vy, uvx, uvy, 0.5);
  }
  const afterX = getDryCentroidX();
  assert.ok(Math.abs(afterX - beforeX) < 0.001, `Dry ink must stay locked (delta=${Math.abs(afterX - beforeX)})`);
});

test('imprints: all four analytical silhouettes generate valid heightmaps and smooth transitions', () => {
  const lib = createImprintLibrary();
  for (const id of ['ridge', 'moon', 'wave', 'pine']) {
    let maxVal = 0;
    let activeSamples = 0;
    for (let v = 0.05; v <= 0.95; v += 0.05) {
      for (let u = 0.05; u <= 0.95; u += 0.05) {
        const s = lib.sampleById(id, u, v);
        assert.ok(s >= 0 && s <= 1, `Out-of-range imprint sample for ${id}: ${s}`);
        if (s > maxVal) maxVal = s;
        if (s > 0.25) activeSamples++;
      }
    }
    assert.ok(maxVal > 0.7, `Imprint ${id} peak too weak: ${maxVal}`);
    assert.ok(activeSamples > 15, `Imprint ${id} silhouette too sparse: ${activeSamples}`);
  }

  lib.setActive('moon');
  lib.step(0.6);
  assert.equal(lib.getWeight(), 1);
  lib.setActive(null);
  lib.step(0.5);
  assert.equal(lib.getWeight(), 0);
});

test('windEngine & exporter: ambient whitespace ratio stays balanced and exports valid TXT & SVG', () => {
  const engine = new WindEngine();
  engine.setCalibration(calibrateGlyphs());
  engine.setInkPhysics(new InkPhysics());
  engine.resize(960, 600);

  // Warm up beyond 1.8s opening reveal
  for (let i = 0; i < 80; i++) {
    engine.step(0.04, 0);
  }

  // Ambient blank space must remain airy (within 35%..65%, targeting 42%..58%)
  assert.ok(
    engine.blankRatio >= 0.36 && engine.blankRatio <= 0.64,
    `Expected balanced ambient blankRatio around 42%-58%, got ${(engine.blankRatio * 100).toFixed(1)}%`
  );

  const txt = generateTxtPoem(engine, 'afternoon', new Date('2026-04-18T14:30:00'));
  assert.ok(txt.includes('宣纸上的风场'));
  assert.ok(txt.includes('0.4MM XUAN'));

  const svg = generateSvgPoster(engine, 'moonlight', 0.8, new Date('2026-04-18T22:15:00'));
  assert.ok(svg.startsWith('<?xml version="1.0"'));
  assert.ok(svg.includes('<svg '));
  assert.ok(svg.includes('#242E3A')); // moonlight lit paper color under backlight
  assert.ok(svg.includes('id="laid-lines"'));
  assert.ok(svg.includes('0.4MM XUAN PAPER'));
});

test('windEngine: interactive ripples, whirlpools, wind sampling, and ink clear work cleanly', () => {
  const engine = new WindEngine();
  engine.setCalibration(calibrateGlyphs());
  const ink = new InkPhysics();
  engine.setInkPhysics(ink);
  engine.resize(960, 600);

  for (let i = 0; i < 60; i++) {
    engine.step(0.04, 0);
  }

  // Click ripple + ink drop
  engine.spawnRipple(480, 300, 1.0, false);
  engine.dropInkAtPixel(480, 300, 0, 1.0);
  assert.ok(engine.ripples.some((r) => r.active), 'Expected an active ripple after spawnRipple');

  // Double-click whirlpool
  engine.spawnVortex(480, 300, 1);
  assert.ok(engine.vortices.some((v) => v.active), 'Expected an active vortex after spawnVortex');

  // Step forward so ripple expands and vortex imparts velocity
  for (let i = 0; i < 8; i++) {
    engine.step(0.03, 0);
  }

  const out = new Float32Array(2);
  engine.getWindAtPixel(520, 300, out);
  assert.ok(Number.isFinite(out[0]) && Number.isFinite(out[1]));
  assert.ok(Math.hypot(out[0], out[1]) > 0.05, 'Expected non-zero wind speed near vortex');

  // Clear all ink wipes wet & dry layers and spawns clearing ripple
  engine.clearAllInk();
  let sumInk = 0;
  for (let i = 0; i < ink.wet.length; i++) {
    sumInk += ink.wet[i] + ink.dry[i];
  }
  assert.equal(sumInk, 0, 'clearAllInk must wipe wet and dry ink completely');
});

test('windEngine: castCharacterIntoWind and living brush strokes dissolve into wind shards', () => {
  const engine = new WindEngine();
  engine.setCalibration(calibrateGlyphs());
  engine.setInkPhysics(new InkPhysics());
  engine.resize(960, 600);

  engine.castCharacterIntoWind('风', 540, 300);
  assert.equal(engine.castGhost.active, true);
  assert.equal(engine.castGhost.char, '风');
  const activeShards = engine.shards.filter((s) => s.active).length;
  assert.ok(activeShards >= 32, `Expected >= 32 active shards after castCharacterIntoWind, got ${activeShards}`);

  engine.paintBrushStroke(420, 260, 400, 250, 12);
  assert.ok(engine.brushNodes.some((b) => b.active), 'Expected active brush segment');

  // Step forward > 0.8s with horizontal scrollX offset so brush melts into shards
  for (let i = 0; i < 25; i++) {
    engine.step(0.04, 0, 320);
  }
  assert.ok(engine.brushNodes.some((b) => b.dissolved), 'Expected wet brush segment to melt into shards');
});

test('asciiGlyphs: Chinese characters rasterize deterministically to multi-tone ASCII and prism stays localized', () => {
  const a1 = rasterizeChineseAscii('风', 28, 17);
  const a2 = rasterizeChineseAscii('风', 28, 17);
  assert.equal(a1.text, a2.text, 'rasterizeChineseAscii must be strictly deterministic');
  assert.equal(a1.lines.length, 17);
  assert.ok(a1.cells.length > 40, `Expected rich ASCII sculpture cells, got ${a1.cells.length}`);
  assert.ok(a1.cells.some((c) => c.ch === '@' || c.ch === '#'), 'Expected dense ink core glyphs');

  const branchBird = getPrismaticBranchBirdAscii();
  const birdCells = branchBird.cells.filter((c) => c.isBird).length;
  const prismCells = branchBird.cells.filter((c) => c.prismWeight > 0.08).length;
  assert.ok(birdCells >= 30, `Expected perched ASCII bird cells, got ${birdCells}`);
  assert.ok(prismCells >= 12, `Expected localized prism cells, got ${prismCells}`);
  const prismRatio = prismCells / Math.max(1, branchBird.cells.length);
  assert.ok(prismRatio < 0.35, `Expected strictly localized prism (<35%), got ${(prismRatio * 100).toFixed(1)}%`);

  const cast = buildCastAsciiCells('鹤', 600, 360, 240);
  assert.equal(cast.char, '鹤');
  assert.ok(cast.cells.length > 40, 'Expected buildCastAsciiCells to produce positioned ASCII glyphs');
});

import { Camera3D, REALM_3D_ANCHORS, MAX_REALM_INDEX } from '../src/camera3d.js';

test('camera3d, living monuments & prism streams: 3D projection, wind scattering, and controllable fluid prism work cleanly', () => {
  const camera = new Camera3D();
  camera.update(0.05, 0, 0, 0);

  const pNear = { sx: 0, sy: 0, scale: 0, depth: 0, fog: 0, visible: false };
  const pFar = { sx: 0, sy: 0, scale: 0, depth: 0, fog: 0, visible: false };
  camera.project(0, 0, 120, 1440, 900, pNear);
  camera.project(0, 0, -640, 1440, 900, pFar);
  assert.equal(pNear.visible, true);
  assert.equal(pFar.visible, true);
  assert.ok(pNear.scale > pFar.scale, `Near 3D point must project larger than far point (${pNear.scale} vs ${pFar.scale})`);

  // Orbit yaw + pitch shifts off-plane points while keeping focal point dead-center
  const sxBefore = pNear.sx;
  camera.setDiorama(true);
  camera.addOrbitDelta(0.45, -0.22);
  for (let i = 0; i < 30; i++) camera.update(0.05, 0, 0, 0);
  camera.project(0, 0, 120, 1440, 900, pNear);
  assert.ok(Math.abs(pNear.sx - sxBefore) > 20, '3D camera orbit must shift perspective projection');
  const pFocus = { sx: 0, sy: 0, scale: 0, depth: 0, fog: 0, visible: false };
  camera.project(camera.focusX, camera.focusY, camera.focusZ, 1440, 900, pFocus);
  assert.ok(
    Math.abs(pFocus.sx - 720) < 0.5 && Math.abs(pFocus.sy - 450) < 0.5,
    `Focal point must stay centered under yaw+pitch orbit, got (${pFocus.sx.toFixed(2)}, ${pFocus.sy.toFixed(2)})`
  );
  const unproj = { x: 0, y: 0, z: 0 };
  camera.screenToFocusPlane(720, 450, 1440, 900, unproj);
  assert.ok(
    Math.hypot(unproj.x - camera.focusX, unproj.y - camera.focusY, unproj.z - camera.focusZ) < 0.5,
    'screenToFocusPlane at viewport center must roundtrip to focus point'
  );
  camera.setDiorama(false);

  // Living 3D monuments exist (Ch I '风' & Ch IV '印'), flow naturally, and scatter when disturbed
  const engine = new WindEngine();
  engine.setCalibration(calibrateGlyphs());
  engine.resize(1440, 900);
  assert.equal(engine.monuments.length, 2, 'Expected 2 iconic living 3D Chinese calligraphy monuments (风 & 印)');

  const windMon = engine.monuments[0];
  camera.resetOrbit();
  for (let i = 0; i < 30; i++) camera.update(0.05, 0, 0, 0);
  const centerProj = { sx: 0, sy: 0, scale: 0, depth: 0, fog: 0, visible: false };
  camera.project(windMon.cx, windMon.cy, windMon.cz, 1440, 900, centerProj);

  engine.disturbMonumentsAtScreen(centerProj.sx, centerProj.sy, 24, -12, camera, 180);
  const maxVel = Math.max(...windMon.glyphs.map((g) => Math.hypot(g.vx, g.vy)));
  assert.ok(maxVel > 40, `Expected living monument glyphs to scatter on wind sweep, got maxVel=${maxVel}`);

  // Fluid user-controllable prism painting, wind advection & field sampling
  engine.setPrismPalette('jade');
  engine.paintPrismStream(500, 360, 28, -14, 72, 1.1, true);
  const paintedNode = engine.prismNodes.find((n) => n.active && n.isUser);
  const startX = paintedNode.x;
  for (let i = 0; i < 12; i++) engine.step(0.04, 0, 0);
  assert.ok(Math.abs(paintedNode.x - startX) > 4, 'Prism stream must genuinely flow/advect with the wind');
  const sample = { energy: 0, phase: 0 };
  engine.samplePrismAt(paintedNode.x, paintedNode.y, sample);
  assert.ok(sample.energy > 0.35, `Expected strong live prism energy along flowing stream, got ${sample.energy}`);
});

import { PrismFluidField } from '../src/prismFluid.js';
import { PRISM_PALETTES } from '../src/config.js';

test('prismFluid: ink-drop-in-water diffuses organically, swirls, and renders iridescent RGBA pixels', () => {
  const fluid = new PrismFluidField(96, 64);
  fluid.dropInk(0.5, 0.5, 0.055, 1.1, 0.8, 12, -6);

  const centerBefore = { energy: 0, phase: 0 };
  fluid.sample(0.5, 0.5, centerBefore);
  assert.ok(centerBefore.energy > 0.35, `Expected ink energy at drop center, got ${centerBefore.energy}`);

  // Step diffusion & curl-noise advection so ink blooms organically outward
  fluid.swirlAt(0.54, 0.5, 18, -14, 0.1);
  fluid.dragStroke(0.32, 0.52, 0.66, 0.44, 0.036, 0.85, 1.4);
  for (let i = 0; i < 18; i++) {
    fluid.step(0.04, 0.35, -0.1, 0.9);
  }

  // Verify ink has diffused beyond initial center radius and renders opaque mineral-iridescent pixels
  const ringSample = { energy: 0, phase: 0 };
  fluid.sample(0.6, 0.46, ringSample);
  assert.ok(ringSample.energy > 0.05, `Expected diffused ink filament energy along drag path, got ${ringSample.energy}`);

  const rgba = new Uint8ClampedArray(96 * 64 * 4);
  fluid.renderToRGBA(rgba, PRISM_PALETTES.opal.stops, false);
  let litPixels = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 12) litPixels++;
  }
  assert.ok(litPixels > 120, `Expected rich organic fluid RGBA footprint, got ${litPixels} lit pixels`);

  fluid.clear();
  fluid.sample(0.5, 0.5, centerBefore);
  assert.equal(centerBefore.energy, 0);
});

test('4-realm interactive studio: crane/bamboo imprints, phrase casting, stone tunnel, lantern poetry & custom seal stamping', () => {
  const lib = createImprintLibrary();
  for (const id of ['crane', 'bamboo']) {
    let maxVal = 0;
    for (let v = 0.05; v <= 0.95; v += 0.05) {
      for (let u = 0.05; u <= 0.95; u += 0.05) {
        const s = lib.sampleById(id, u, v);
        if (s > maxVal) maxVal = s;
      }
    }
    assert.ok(maxVal > 0.65, `New imprint ${id} peak too weak: ${maxVal}`);
  }

  const engine = new WindEngine();
  engine.setCalibration(calibrateGlyphs());
  engine.setInkPhysics(new InkPhysics());
  engine.resize(1280, 720);

  // Realm I: Multi-character phrase casting
  engine.castPhraseIntoWind('风起青萍', 640, 320);
  assert.equal(engine.castGhosts.length, 4, 'Expected 4 staggered cast ghosts for 4-char phrase');

  // Realm III (idx 2): Wind-tunnel custom stones + Venturi speed scaling
  engine.setActiveRealm(2);
  engine.setGorgeOffset(68, -32, 18);
  assert.ok(engine.gorgeSpeed > 1.8, `Expected narrow gorge to accelerate wind speed, got ${engine.gorgeSpeed}`);
  engine.addCustomStone(0.42, 0.44);
  engine.addCustomStone(0.58, 0.36);
  assert.equal(engine.customStones.length, 2);
  engine.clearCustomStones();
  assert.equal(engine.customStones.length, 0);

  // Realm V (idx 4): Draggable lantern + backlit verse
  engine.setActiveRealm(4);
  engine.setLanternPos(0.74, 0.28);
  assert.ok(Math.abs(engine.lanternPos.u - 0.74) < 0.001);
  const vNext = engine.nextShadowVerse();
  assert.ok(vNext.length > 0);
  engine.setShadowVerse('清风徐来');
  assert.equal(engine.activeVerse, '清风徐来');

  // Realm VII (idx 6): Custom carved seal stamping & undo
  engine.setActiveRealm(6);
  engine.setSealConfig({ text: '清风', style: 'bai', shape: 'oval' });
  assert.equal(engine.sealConfig.text, '清风');
  assert.equal(engine.sealConfig.style, 'bai');
  assert.equal(engine.sealConfig.shape, 'oval');
  engine.stampCustomSeal(820, 410);
  assert.equal(engine.userSeals.length, 1);
  engine.undoCustomSeal();
  assert.equal(engine.userSeals.length, 0);
});

test('6-chapter 19m Qianli Jiangshan Tu scroll: 1-30px font size, clarity-first rhythm, waterfall & camera flight', () => {
  assert.equal(REALM_3D_ANCHORS.length, 6, 'Expected 6 continuous 19m Qianli Jiangshan Tu chapters');
  assert.equal(MAX_REALM_INDEX, 5);

  const camera = new Camera3D();
  camera.update(1.0, MAX_REALM_INDEX, 0, 0);
  assert.ok(Math.abs(camera.focusZ - REALM_3D_ANCHORS[5].z) < 5, 'Camera should fly smoothly to Chapter VI');
  assert.ok(camera.getPanoramaU() > 5.0 && camera.getPanoramaU() <= 6.0, 'Panorama coordinate must advance across all 6 chapters');

  const engine = new WindEngine();
  engine.setCalibration(calibrateGlyphs());
  engine.setInkPhysics(new InkPhysics());
  engine.resize(1440, 900);

  // Clarity-first rhythm: crisp (1.0) during initial 3.5s arrival window, then gently eases to atmospheric flow
  assert.equal(engine.getClarityFactor(), 1, 'Initial clarity factor must be 1.0');
  for (let i = 0; i < 40; i++) engine.step(0.05, 0, 0); // 2.0s elapsed
  assert.equal(engine.getClarityFactor(), 1, 'Clarity must stay locked at 1.0 within first 3.5s');
  for (let i = 0; i < 120; i++) engine.step(0.05, 0, 0); // 8.0s total elapsed
  assert.ok(engine.getClarityFactor() < 0.5, `Expected clarity to ease softly after 6.8s, got ${engine.getClarityFactor()}`);
  engine.refreshClarity();
  assert.equal(engine.getClarityFactor(), 1, 'refreshClarity() must restore razor-sharp clarity immediately');

  // Exact 1px..30px font size range + bounded grid safety
  engine.setFontSizePx(1);
  assert.equal(engine.getMainFontSize(), 1, 'Font size must support down to 1px');
  assert.ok(engine.cols <= 210, `Expected bounded fine grid cols <= 210 at 1px, got ${engine.cols}`);
  engine.setFontSizePx(30);
  assert.equal(engine.getMainFontSize(), 30, 'Font size must support up to 30px');
  engine.setFontSizePx(45);
  assert.equal(engine.getMainFontSize(), 30, 'Font size must clamp at 30px');
  engine.setFontSizePx(0);
  assert.equal(engine.getMainFontSize(), 1, 'Font size must clamp at 1px');

  engine.setGlyphScale(1.0);
  const baseFont = engine.getMainFontSize();
  const baseCols = engine.cols;
  engine.setGlyphScale(1.45);
  assert.ok(engine.getMainFontSize() > baseFont * 1.35, 'Larger glyphScale must enlarge main font size');
  assert.ok(engine.cols < baseCols, 'Larger glyphScale must recompute coarser grid cleanly');
  engine.setGlyphScale(0.75);
  assert.ok(engine.cols > baseCols, 'Smaller glyphScale must recompute finer grid cleanly');
  engine.setFontSizePx(8);

  // Chapter II/III Waterfall particles
  engine.setActiveRealm(2);
  engine.setWaterfallMode('torrent');
  engine.triggerWaterfallSplash();
  for (let i = 0; i < 12; i++) engine.step(0.04, 0, 0);
  assert.equal(engine.waterfallParticles.length, 240);
  assert.ok(engine.waterfallParticles.every((p) => Number.isFinite(p.lx) && Number.isFinite(p.ly)));
});

import { ShanShuiPanoramaEngine, SHANSHUI_CHAPTERS } from '../src/shanshuiAscii.js';

test('shanshuiAscii: 4 famous paintings stitch continuously with airy negative space and gentle micro-flow', () => {
  assert.equal(SHANSHUI_CHAPTERS.length, 4);
  const ss = new ShanShuiPanoramaEngine();

  // Continuous skyline and waterline across all 3 cross-painting seam boundaries (u = 1.0, 2.0, 3.0)
  for (const seam of [1.0, 2.0, 3.0]) {
    const wL = ss.sampleWaterLine(seam - 0.005);
    const wR = ss.sampleWaterLine(seam + 0.005);
    assert.ok(Math.abs(wL - wR) < 0.015, `Waterline discontinuity at seam u=${seam}: ${wL} vs ${wR}`);
    const fL = ss.sampleFarSkyline(seam - 0.005);
    const fR = ss.sampleFarSkyline(seam + 0.005);
    assert.ok(Math.abs(fL - fR) < 0.03, `Far skyline discontinuity at seam u=${seam}: ${fL} vs ${fR}`);
  }

  // Every chapter must maintain airy Xuan-paper negative space (>= 45% open paper) so it never looks dirty/cluttered
  for (const ch of SHANSHUI_CHAPTERS) {
    const neg = ss.measureChapterNegativeSpace(ch.uCenter, 96, 40, 1.2);
    assert.ok(
      neg >= 0.45 && neg <= 0.90,
      `Chapter ${ch.name} negative space ratio out of airy range [0.45..0.90]: ${(neg * 100).toFixed(1)}%`
    );
  }

  // Verify micro-flow changes water reflection cells over time
  const cellA = { ch: ' ', alpha: 0, tint: 0 };
  const cellB = { ch: ' ', alpha: 0, tint: 0 };
  let diffs = 0;
  for (let i = 0; i < 30; i++) {
    const u = 2.15 + (i / 30) * 0.7;
    ss.sampleMidCell(u, 0.74, 0.0, 0.5, cellA);
    ss.sampleMidCell(u, 0.74, 3.5, 0.5, cellB);
    if (cellA.ch !== cellB.ch || Math.abs(cellA.alpha - cellB.alpha) > 0.02) diffs++;
  }
  assert.ok(diffs >= 3, `Expected gentle micro-flow in Fuchun river water over time, got ${diffs} changes`);
});

import { VolumetricAsciiSculpture, InkDragon3D, SCULPTURE_SHAPES } from '../src/sculpture3d.js';

test('sculpture3d: VolumetricAsciiSculpture normal lighting, 4-shape morphing, burst, and InkDragon3D IK spine', () => {
  const sc = new VolumetricAsciiSculpture(72, 18);
  assert.equal(sc.count, 72 * 18);

  const sample = { lx: 0, ly: 0, lz: 0, shade: 0, rim: 0, spec: 0, partId: 0, ch: ' ' };
  for (const shape of SCULPTURE_SHAPES) {
    assert.equal(sc.setShape(shape), shape);
    for (let i = 0; i < 10; i++) sc.step(0.04, 40, -20, true);
    sc.samplePoint(120, sample);
    assert.ok(Number.isFinite(sample.lx) && Number.isFinite(sample.lz));
    assert.ok(sample.shade >= 0 && sample.shade <= 1);
    assert.ok(sample.rim >= 0 && sample.rim <= 1);
    assert.ok(sample.ch.length === 1);
  }

  sc.triggerBurst(1.2);
  const maxVel = Math.max(...Array.from(sc.vx, (v) => Math.abs(v)));
  assert.ok(maxVel > 180, `Expected strong explosive 3D shatter velocity, got ${maxVel}`);

  const dragon = new InkDragon3D(36);
  assert.equal(dragon.segmentCount, 36);
  assert.equal(dragon.enabled, true);
  const headX0 = dragon.segX[0];
  dragon.triggerRoar();

  // Verify C2 curvature-limited silky flight arcs: steady cruise speed & zero abrupt heading snaps!
  let prevHeading = dragon.heading;
  let maxStepTurn = 0;
  let sawExpandedRoar = false;
  for (let i = 0; i < 45; i++) {
    dragon.step(0.04, -220, 45, true);
    if (dragon.roarWaves.some((w) => w.active && w.radius > 40)) {
      sawExpandedRoar = true;
    }
    let dh = dragon.heading - prevHeading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    maxStepTurn = Math.max(maxStepTurn, Math.abs(dh));
    prevHeading = dragon.heading;
    const spd = Math.hypot(dragon.headVx, dragon.headVy, dragon.headVz);
    assert.ok(spd >= 115 && spd <= 235, `Expected smooth soaring cruise speed, got ${spd}`);
  }
  assert.ok(maxStepTurn < 0.08, `Expected silky bounded curved turn (<0.08 rad/step), got ${maxStepTurn}`);
  assert.ok(Math.abs(dragon.segX[0] - headX0) > 10, '3D Ink Crane leader must glide smoothly along curved arc');
  assert.ok(sawExpandedRoar, 'Crane roar wave must expand');

  // Verify fixed ribbon spline spacing & 3 articulated flapping cranes
  const segDist = Math.hypot(
    dragon.segX[1] - dragon.segX[0],
    dragon.segY[1] - dragon.segY[0],
    dragon.segZ[1] - dragon.segZ[0]
  );
  assert.ok(Math.abs(segDist - 16.5) < 0.25, `Expected constant ribbon segment length ~16.5, got ${segDist}`);
  assert.equal(dragon.cranes.length, 3, 'Flock must contain 3 articulated 3D cranes');
  for (const cr of dragon.cranes) {
    assert.ok(Number.isFinite(cr.x) && Number.isFinite(cr.y) && Number.isFinite(cr.z));
    assert.ok(cr.wingPhase > 0.5, 'Crane wingbeat phase must advance smoothly');
  }
});

import {
  computeRequiredCoverage,
  solveExactGlyphColor,
  gradeCircadianColor,
  getQianliCameraWindow,
  selectRichAsciiChar,
  restoreMuseumSilkPixel,
  QIANLI_VISTAS,
} from '../src/qianliAscii.js';

test('qianliAscii: exact optical coverage inversion, rich ASCII character diversity & camera vistas', () => {
  const paper = [239, 230, 213];
  const out = [0, 0, 0];

  // 1. Pure antique silk sky requires near-zero coverage (spotless open sky)
  assert.ok(computeRequiredCoverage(239, 230, 213, paper[0], paper[1], paper[2]) < 0.01);

  // 2. Malachite green & golden ochre: exact optical blend cov * C_glyph + (1 - cov) * P === T!
  const testPigments = [
    { name: 'malachite', rgb: [76, 162, 110], cov: 0.78 },
    { name: 'ochre', rgb: [198, 152, 80], cov: 0.72 },
    { name: 'celadon', rgb: [204, 212, 194], cov: 0.34 },
  ];
  for (const p of testPigments) {
    const req = computeRequiredCoverage(p.rgb[0], p.rgb[1], p.rgb[2], paper[0], paper[1], paper[2]);
    assert.ok(req > 0.10, `Expected non-trivial coverage requirement for ${p.name}, got ${req}`);
    solveExactGlyphColor(p.rgb[0], p.rgb[1], p.rgb[2], paper[0], paper[1], paper[2], p.cov, out);
    for (let c = 0; c < 3; c++) {
      const perceived = p.cov * out[c] + (1 - p.cov) * paper[c];
      assert.ok(
        Math.abs(perceived - p.rgb[c]) <= 2.5,
        `Exact optical color mismatch for ${p.name} ch${c}: perceived=${perceived.toFixed(1)} vs target=${p.rgb[c]}`
      );
    }
  }

  // 3. Afternoon circadian grading is strict 1:1 identity (100% original color!)
  gradeCircadianColor(18, 92, 184, 'afternoon', out);
  assert.deepEqual(out, [18, 92, 184]);

  // 4. Multi-character semantic ASCII selector spans 35+ distinct standard ASCII characters (never just dots!)
  const seenChars = new Set();
  for (let hv = 0; hv < 16; hv++) {
    for (let hu = 0; hu < 28; hu++) {
      const tone = ((hu + hv * 3) % 28) / 27;
      const pick = selectRichAsciiChar(tone, 20, 0, false, 120, hu, hv);
      seenChars.add(pick.ch);
    }
  }
  assert.ok(seenChars.size >= 35, `Expected >= 35 diverse ASCII characters across tones, got ${seenChars.size}`);

  // Water uses horizontal ripple glyphs, sharp ridges use Sobel-aligned / \ | =
  const waterPick = selectRichAsciiChar(0.25, 10, 0, true, 40, 12, 8);
  assert.ok(['~', '-', '_', ':', '.', ','].includes(waterPick.ch), `Unexpected water glyph: ${waterPick.ch}`);
  assert.equal(selectRichAsciiChar(0.6, 150, 1, false, 140, 5, 5).ch, '/');
  assert.equal(selectRichAsciiChar(0.6, 150, 3, false, 140, 5, 5).ch, '\\');

  // 5. All 6 19-meter Qianli Jiangshan Tu chapters sweep monotonically left-to-right across [0..1]
  assert.equal(QIANLI_VISTAS.length, 6);
  const win = { uMin: 0, uMax: 1, vMin: 0, vMax: 1, centerU: 0.5, centerV: 0.5, spanU: 0.21, spanV: 1 };
  let prevCenterU = -1;
  for (let i = 0; i < 6; i++) {
    getQianliCameraWindow(i, 0, 0, 0, win);
    assert.ok(win.uMin >= 0 && win.uMax <= 1 && win.uMax > win.uMin);
    assert.ok(win.vMin >= 0 && win.vMax <= 1 && win.vMax > win.vMin);
    assert.ok(win.centerU > prevCenterU, `Expected monotonic left-to-right 19m scroll at chapter ${i}`);
    prevCenterU = win.centerU;
  }
  assert.ok(win.uMax >= 0.99, `Chapter VI must reach the end of the 19m scroll, got uMax=${win.uMax}`);

  // 6. Optical museum silk restoration turns 913-year-old amber silk into clean #EFE6D5 while keeping azurite authentic (no neon cyan!)
  const silkRestored = [0, 0, 0];
  restoreMuseumSilkPixel(136, 115, 65, 136, 115, 65, silkRestored);
  assert.deepEqual(silkRestored, [239, 230, 213], 'Unpainted aged silk must restore cleanly to #EFE6D5');
  const azuriteRestored = [0, 0, 0];
  restoreMuseumSilkPixel(49, 120, 166, 136, 115, 65, azuriteRestored);
  assert.ok(
    azuriteRestored[2] > azuriteRestored[0] + 100 &&
      azuriteRestored[2] >= 160 &&
      azuriteRestored[2] <= 235 &&
      azuriteRestored[1] <= 190,
    `Expected dignified Song azurite blue without neon cyan blowout, got RGB(${azuriteRestored.join(',')})`
  );
});

import { cleanUpperSkyBuffer } from '../src/qianliAscii.js';

test('paintingAtlas: top-down connected-sky flood-clean removes all dirty upper-sky speckles while preserving mineral peaks', () => {
  const w = 16;
  const h = 40;
  const n = w * h;
  const r = new Uint8Array(n);
  const g = new Uint8Array(n);
  const b = new Uint8Array(n);
  const ink = new Uint8Array(n);
  const edge = new Uint8Array(n);
  const skylineV = new Float32Array(w);

  // Upper half (y < 20): dirty warm tan antique-paper sky speckles (luma ~202, ink ~36)
  // Lower half (y >= 20): vivid sapphire azurite mountain peak (RGB 42, 108, 178, ink 185)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (y < 20) {
        r[i] = 220;
        g[i] = 198;
        b[i] = 174;
        ink[i] = 36;
        edge[i] = 8;
      } else {
        r[i] = 42;
        g[i] = 108;
        b[i] = 178;
        ink[i] = 185;
        edge[i] = y === 20 ? 95 : 22;
      }
    }
  }
  // Inject an isolated 1px vertical dark speck column in upper sky (y=0..6 at x=5)
  for (let y = 0; y <= 6; y++) {
    const i = y * w + 5;
    r[i] = 110;
    g[i] = 96;
    b[i] = 84;
    ink[i] = 120;
    edge[i] = 48;
  }

  cleanUpperSkyBuffer(w, h, r, g, b, ink, edge, skylineV, 239, 230, 213);

  // Every upper-sky pixel must be 100% spotless (ink === 0, exact silk ground RGB)
  for (let y = 0; y < 19; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      assert.equal(ink[i], 0, `Expected spotless upper sky at (${x},${y}), got ink=${ink[i]}`);
      assert.equal(r[i], 239);
      assert.equal(g[i], 230);
      assert.equal(b[i], 213);
    }
  }
  // Mineral azurite mountain body below crest must remain 100% intact
  assert.equal(ink[25 * w + 8], 185);
  assert.equal(b[25 * w + 8], 178);
  assert.ok(skylineV[8] >= 0.45 && skylineV[8] <= 0.55, `Expected detected skyline ~0.50, got ${skylineV[8]}`);

  // Also verify pale distant blue-gray misty peaks are NEVER sliced/erased by cleanUpperSkyBuffer
  const r2 = new Uint8Array(n);
  const g2 = new Uint8Array(n);
  const b2 = new Uint8Array(n);
  const ink2 = new Uint8Array(n);
  const edge2 = new Uint8Array(n);
  const sky2 = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (y < 14) {
        r2[i] = 222; g2[i] = 200; b2[i] = 176; ink2[i] = 32; edge2[i] = 6;
      } else {
        // Pale misty distant peak (RGB 192, 198, 196)
        r2[i] = 192; g2[i] = 198; b2[i] = 196; ink2[i] = 65; edge2[i] = 14;
      }
    }
  }
  cleanUpperSkyBuffer(w, h, r2, g2, b2, ink2, edge2, sky2, 239, 230, 213);
  assert.equal(ink2[6 * w + 8], 0, 'Upper warm sky above distant misty peak must still be spotless');
  assert.equal(ink2[16 * w + 8], 65, 'Pale distant misty mountain peak must be preserved intact (never sliced!)');
});

import {
  quintic,
  qNoise2D,
  rotatedFbm2D,
  sampleNestedDomainWarp,
  computeReliefLighting,
  InteractiveWarpField,
} from '../src/domainWarpField.js';

test('domainWarpField: Q-Noise, 3-4-5 rotated FBM, nested domain-warp contours, relief normals & interactive swirls/ripples', () => {
  // 1. Quintic endpoints and near-zero 1st/2nd derivatives at t=0 and t=1
  assert.equal(quintic(0), 0);
  assert.equal(quintic(1), 1);
  assert.equal(quintic(0.5), 0.5);
  const eps = 1e-3;
  const d1At0 = (quintic(eps) - quintic(0)) / eps;
  const d1At1 = (quintic(1) - quintic(1 - eps)) / eps;
  assert.ok(Math.abs(d1At0) < 1e-4, `Expected near-zero 1st derivative at 0, got ${d1At0}`);
  assert.ok(Math.abs(d1At1) < 1e-4, `Expected near-zero 1st derivative at 1, got ${d1At1}`);

  // 2. Q-Noise & 3-4-5 Rotated FBM determinism and [0, 1] bounds
  assert.equal(qNoise2D(3.14, 2.71), qNoise2D(3.14, 2.71));
  assert.equal(rotatedFbm2D(1.23, -4.56, 3), rotatedFbm2D(1.23, -4.56, 3));
  for (let i = 0; i < 20; i++) {
    const q = qNoise2D(i * 0.73, i * 1.19);
    const f = rotatedFbm2D(i * 0.61, -i * 0.47, 4);
    assert.ok(q >= 0 && q <= 1, `qNoise2D out of [0,1]: ${q}`);
    assert.ok(f >= 0 && f <= 1, `rotatedFbm2D out of [0,1]: ${f}`);
  }

  // 3. Two-level nested domain warping (Wp -> Wp2 -> density) + fract iso-contour vein
  const wA = {};
  const wB = {};
  sampleNestedDomainWarp(1.4, 2.1, 0.5, 1.0, 3, wA);
  sampleNestedDomainWarp(1.4, 2.1, 4.5, 1.0, 3, wB);
  assert.ok(Number.isFinite(wA.density) && wA.density >= 0 && wA.density <= 1);
  assert.notEqual(wA.wpX, wA.wpY, 'Decoupled Wp coordinates must not collapse to diagonal lock');
  assert.notEqual(wA.wp2X, wA.wp2Y, 'Decoupled Wp2 coordinates must not collapse to diagonal lock');
  assert.ok(wA.veinWidth >= 0.035 && wA.veinWidth <= 0.185);
  assert.ok(wA.contourVein >= 0 && wA.contourVein <= 1);
  assert.ok(Math.abs(wA.density - wB.density) > 1e-3, 'Time drift must evolve domain-warped density');

  // 4. Finite-difference relief normal, raking specular & concave ambient occlusion
  const litFacing = {};
  const litAway = {};
  // Slope facing +X: hL > hR => nx > 0
  computeReliefLighting(0.85, 0.25, 0.5, 0.5, 0.85, 0.0, 0.45, 14, 0.7, litFacing);
  computeReliefLighting(0.85, 0.25, 0.5, 0.5, -0.85, 0.0, 0.45, 14, 0.7, litAway);
  const nLen = Math.hypot(litFacing.nx, litFacing.ny, litFacing.nz);
  assert.ok(Math.abs(nLen - 1.0) < 1e-5, `Expected unit normal, got len=${nLen}`);
  assert.ok(litFacing.nx > 0.5, `Expected +X normal on hL > hR slope, got nx=${litFacing.nx}`);
  assert.ok(litFacing.specular > litAway.specular * 3, 'Slope facing raking light must specularly glint much brighter');
  assert.ok(litFacing.ao >= 0 && litFacing.ao <= 1);

  // 5. InteractiveWarpField toggles, swirl injection, radial relief ripple propagation & decay
  const wf = new InteractiveWarpField();
  assert.equal(wf.goldVeinEnabled, false);
  assert.equal(wf.reliefLightEnabled, true);
  assert.equal(wf.toggleGoldVein(), true);
  assert.equal(wf.toggleReliefLight(), false);
  assert.equal(wf.toggleReliefLight(true), true);

  wf.injectWarpSwirl(0.5, 0.65, 0.8, -0.2, 1.1, 0.7);
  wf.spawnReliefRipple(0.5, 0.65, 1.2);
  wf.step(0.05);
  wf.step(0.05);
  const sample = { dx: 0, dy: 0, dh: 0, energy: 0 };
  wf.sampleInteractiveAt(0.53, 0.65, sample);
  assert.ok(sample.energy > 0.1, `Expected active swirl+ripple energy near injection point, got ${sample.energy}`);
  assert.ok(Math.hypot(sample.dx, sample.dy) > 0.01, 'Expected non-zero coordinate warp displacement');

  // Decay completely over time
  for (let i = 0; i < 160; i++) wf.step(0.04);
  assert.equal(wf.swirls.length, 0, 'Swirls must cleanly expire');
  assert.equal(wf.reliefRipples.length, 0, 'Relief ripples must cleanly expire');
});
