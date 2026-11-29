import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTHENTIC_MICRO_LANDMARKS,
  HISTORICAL_COLOPHONS,
  SCROLL_REALMS,
  SCROLL_SECTIONS,
  SONG_SEALS_CATALOG,
  findNearestLandmark,
  getRealmForProgress,
  progressToScrollU,
  scrollUToProgress,
} from '../config/curatorData';
import {
  CIRCADIAN_OKLAB_STOPS,
  computeLocalTimeOfDay,
  evaluateCircadianState,
} from '../config/oklabPalette';
import { KinematicsEngine, stepRK4 } from './KinematicsEngine';
import { evaluateGuoXiSpline } from './CameraRig6DOF';
import { KineticEntropyTracker } from './KineticEntropyTracker';
import { SemanticTouchRouter } from './SemanticTouchRouter';
import { formatSexagenaryDate } from './KeepsakeExporter';
import { selectPersonalSongSeal } from '../scene/ColophonSealSystem';
import {
  bakeRiverDepthTextureData,
  computeFull3DRidgeProfile,
  computeOpening3DRidgePoints,
  groundHeightAt,
  progressToWorldX,
  RIVER_DEPTH_BOUNDS,
  sampleCreekChannelCarve,
  sampleMainTerrainHeight,
} from '../scene/songTerrainMath';
import {
  VoxelGrid,
  buildCulledVoxelGeometry,
  buildHeightfieldVoxelChunks,
  computeVoxelCornerAo,
  mergePlacedVoxelGeometries,
} from '../scene/voxelEngine';
import {
  buildCliffOverhangSculptures,
  buildFractalSongForestArchetypes,
  SONG_TREE_SPECIES,
} from '../scene/voxelBotanicalBuilder';
import {
  buildAdaptiveSongCompound,
  buildBridgeTravelersGeometry,
} from '../scene/voxelSongSettlements';

test('Handscroll right-to-left coordinate mapping is exact (0=Start right -> 1=End left)', () => {
  assert.equal(progressToScrollU(0), 1);
  assert.equal(progressToScrollU(1), 0);
  assert.equal(scrollUToProgress(1), 0);
  assert.equal(scrollUToProgress(0), 1);
  assert.equal(SCROLL_SECTIONS.length, 6);
  assert.equal(SCROLL_SECTIONS[0].id, 'Start');
  assert.equal(SCROLL_SECTIONS[5].id, 'End');
  assert.equal(AUTHENTIC_MICRO_LANDMARKS.length, 16);
  assert.equal(SONG_SEALS_CATALOG.length, 12);
});

test('All curatorial display strings obey 0 ASCII/digit classical calligraphy purity', () => {
  const forbidden = /[0-9A-Za-z]/;
  for (const realm of SCROLL_REALMS) {
    assert.equal(forbidden.test(realm.name), false);
    assert.equal(forbidden.test(realm.poemLines[0]), false);
    assert.equal(forbidden.test(realm.poemLines[1]), false);
  }
  for (const lm of AUTHENTIC_MICRO_LANDMARKS) {
    assert.equal(forbidden.test(lm.title), false);
    assert.equal(forbidden.test(lm.poem), false);
  }
  for (const seal of SONG_SEALS_CATALOG) {
    assert.equal(seal.chars.length, 4);
    assert.equal(forbidden.test(seal.chars.join('')), false);
    assert.equal(forbidden.test(seal.inscription), false);
  }
  for (const line of HISTORICAL_COLOPHONS.caiJing.lines) {
    assert.equal(forbidden.test(line), false);
  }
  for (const line of HISTORICAL_COLOPHONS.puGuang.lines) {
    assert.equal(forbidden.test(line), false);
  }
  const gz = formatSexagenaryDate(new Date(2026, 10, 28));
  assert.equal(forbidden.test(gz), false);
});

test('RK4 spring-damper converges stably and frame-rate independently', () => {
  const out = new Float32Array(2);
  let x = 0;
  let v = 0;
  for (let i = 0; i < 600; i++) {
    stepRK4(x, v, 0.5, 24.0, 10.6, 1 / 120, out);
    x = out[0];
    v = out[1];
  }
  assert.ok(Math.abs(x - 0.5) < 0.001, `Expected convergence near 0.5, got ${x}`);
  assert.ok(Math.abs(v) < 0.001);

  // Compare 60Hz vs 120Hz stepping over 1.0s
  const k60 = new KinematicsEngine();
  const k120 = new KinematicsEngine();
  k60.jumpToProgress(0.6);
  k120.jumpToProgress(0.6);
  for (let i = 0; i < 60; i++) k60.update(1 / 60, true, false);
  for (let i = 0; i < 120; i++) k120.update(1 / 120, true, false);
  assert.ok(Math.abs(k60.progress - k120.progress) < 0.002);
});

test('Wuwei 4-second stillness activates smoothly only after 4s idle', () => {
  const kin = new KinematicsEngine();
  kin.setAutoCruise(false);
  for (let i = 0; i < 180; i++) kin.update(1 / 60, true, false); // 3s
  assert.ok(kin.stillnessFactor < 0.05);
  for (let i = 0; i < 360; i++) kin.update(1 / 60, true, false); // +6s -> 9s
  assert.ok(kin.stillnessFactor > 0.85);
  kin.markUserActivity();
  for (let i = 0; i < 90; i++) kin.update(1 / 60, true, false);
  assert.ok(kin.stillnessFactor < 0.15);
});

test('OKLab circadian interpolation produces unit sun vector and valid night lamp', () => {
  assert.equal(CIRCADIAN_OKLAB_STOPS.length, 4);
  const noon = evaluateCircadianState(0.5);
  assert.equal(noon.nightLampIntensity, 0);
  const sunLen = Math.hypot(noon.sunDir[0], noon.sunDir[1], noon.sunDir[2]);
  assert.ok(Math.abs(sunLen - 1.0) < 1e-5);

  const night = evaluateCircadianState(0.98);
  assert.ok(night.nightLampIntensity > 0.9);
  assert.ok(night.deltaL < -0.2);

  const localPhase = computeLocalTimeOfDay(new Date(2026, 5, 1, 12, 0, 0));
  assert.ok(Math.abs(localPhase - 0.5) < 0.01);
});

test('Guo Xi Four-Realm spline stays strictly within scatter-perspective FOV safety bounds', () => {
  for (let i = 0; i <= 20; i++) {
    const sp = evaluateGuoXiSpline(i / 20);
    assert.ok(sp.fovDeg >= 28 && sp.fovDeg <= 36);
    assert.ok(sp.zDepth >= 2.5 && sp.zDepth <= 3.6);
  }
  assert.equal(getRealmForProgress(0.42).name, '长虹卧波');
  assert.equal(findNearestLandmark(0.628, 0.33)?.title, '十字亭桥');
});

test('SemanticTouchRouter differentiates all five authentic original-painting zones', () => {
  const router = new SemanticTouchRouter();
  assert.equal(router.routeClick(0.5, 0.2, 0.55, 0.2, 0.45, 100).surface, 'water');
  assert.equal(router.routeClick(0.5, 0.55, 0.44, 0.58, 0.56, 600).surface, 'mountain');
  assert.equal(router.routeClick(0.5, 0.33, 0.628, 0.33, 0.37, 1200).surface, 'village');
  assert.equal(router.routeClick(0.5, 0.85, 0.5, 0.85, 0.5, 1800).surface, 'sky');
  assert.equal(router.routeClick(0.2, 0.4, 0.04, 0.4, 0.96, 2400).isColophonTail, true);
});

test('KineticEntropyTracker and Colophon 12-seal profiler respond accurately to viewer behavior', () => {
  const tracker = new KineticEntropyTracker();
  tracker.recordImpulse(3.0, 1.0);
  const e1 = tracker.update(0.5, 1.5, 0.15);
  assert.ok(e1 > 0.1 && e1 <= 1.0);

  const moonSeal = selectPersonalSongSeal({
    avgEntropy: 0.1,
    waterClicks: 0,
    mountainClicks: 0,
    diveSeconds: 0,
    stillnessSeconds: 2,
    nightSeconds: 30,
    rainSeconds: 0,
    mistSeconds: 0,
    bonePeelSeconds: 0,
    totalScrollTravel: 0.5,
  });
  assert.equal(moonSeal.chars.join(''), '孤月独明');

  const waterSeal = selectPersonalSongSeal({
    avgEntropy: 0.2,
    waterClicks: 10,
    mountainClicks: 0,
    diveSeconds: 0,
    stillnessSeconds: 0,
    nightSeconds: 0,
    rainSeconds: 0,
    mistSeconds: 0,
    bonePeelSeconds: 0,
    totalScrollTravel: 0.5,
  });
  assert.equal(waterSeal.chars.join(''), '听泉忘机');
});

test('Procedural 3D Song terrain math maps full 23:1 six-massif handscroll accurately', () => {
  assert.equal(progressToWorldX(0), 250);
  assert.equal(progressToWorldX(1), -250);

  const emperorPeakH = sampleMainTerrainHeight(-52.0, -21.4);
  assert.ok(emperorPeakH > 15, `Expected monumental Central Peak > 15, got ${emperorPeakH}`);

  const bridgeBasinH = groundHeightAt(84.0, -2.2);
  assert.ok(bridgeBasinH <= 0.1, `Expected open water channel beneath Cross-Pavilion Bridge, got ${bridgeBasinH}`);

  // Verify authentic Pingyuan open-water bays (East Bay 1 & West Bay 3) stay open water
  assert.ok(groundHeightAt(176.0, -4.0) <= 0.1, 'Expected Open Bay 1 to remain calm river water');
  assert.ok(groundHeightAt(-196.0, -4.0) <= 0.1, 'Expected Open Bay 3 to remain calm river water');

  const fullProfile = computeFull3DRidgeProfile(128);
  assert.equal(fullProfile.length, 128);
  for (let i = 0; i < fullProfile.length; i++) {
    assert.ok(fullProfile[i] >= 0 && fullProfile[i] <= 1);
  }

  const openingPts = computeOpening3DRidgePoints(24);
  assert.equal(openingPts.length, 48);
  for (let i = 0; i < 24; i++) {
    const x = openingPts[i * 2];
    const y = openingPts[i * 2 + 1];
    assert.ok(x >= 0 && x <= 1 && y >= 0.1 && y <= 0.9);
  }
});

test('VoxelGrid exposed-face culling, 3-neighbor AO, and halo-padded tile streaming are exact', () => {
  // Single voxel emits exactly 6 faces = 24 vertices, 36 indices
  const g1 = new VoxelGrid(3, 3, 3);
  g1.set(1, 1, 1, 0.2, 0.5, 0.4);
  const geo1 = buildCulledVoxelGeometry(g1, { voxelSize: 0.5, originX: 0, originY: 0, originZ: 0 });
  assert.equal(geo1.attributes.position.count, 24);
  assert.equal(geo1.index?.count, 36);

  // Two adjacent voxels cull their 2 shared internal faces -> 10 exposed faces = 40 vertices
  g1.set(2, 1, 1, 0.2, 0.5, 0.4);
  const geo2 = buildCulledVoxelGeometry(g1, { voxelSize: 0.5, originX: 0, originY: 0, originZ: 0 });
  assert.equal(geo2.attributes.position.count, 40);
  assert.equal(geo2.index?.count, 60);

  // Corner AO values match MagicaVoxel occlusion ordering
  assert.equal(computeVoxelCornerAo(false, false, false), 1.0);
  assert.ok(computeVoxelCornerAo(true, false, false) < 1.0);
  assert.ok(computeVoxelCornerAo(true, true, false) < computeVoxelCornerAo(true, false, false));

  // Heightfield micro-voxel mesher splits cleanly across X-chunks without emitting internal chunk seams
  const heights = new Int16Array([0, 0]); // 2x1 flat slab of 2 adjacent single-height columns
  const chunks = buildHeightfieldVoxelChunks({
    sx: 2,
    sz: 1,
    heights,
    voxelSize: 0.15,
    originX: 0,
    originY: 0,
    originZ: 0,
    chunkCountX: 2,
    sampleColor: (_wx, _wy, _wz, _h, out) => {
      out[0] = 0.2;
      out[1] = 0.5;
      out[2] = 0.4;
    },
  });
  assert.equal(chunks.length, 2);
  // Each half has 1 top + 3 exposed sides (shared seam face between x=0 and x=1 is culled!) = 4 faces = 16 verts
  assert.equal(chunks[0].attributes.position.count, 16);
  assert.equal(chunks[1].attributes.position.count, 16);

  // Halo-padded tile [1..2] inside a 4x1 uniform slab culls BOTH left & right outer tile seam faces (1 top + 2 Z-sides = 3 faces per col = 24 verts)
  const haloHeights = new Int16Array([0, 0, 0, 0]);
  const haloChunks = buildHeightfieldVoxelChunks({
    sx: 4,
    sz: 1,
    heights: haloHeights,
    voxelSize: 0.15,
    originX: 0,
    originY: 0,
    originZ: 0,
    chunkCountX: 1,
    xStartIdx: 1,
    xEndIdx: 3,
    sampleColor: (_wx, _wy, _wz, _h, out) => {
      out[0] = 0.2;
      out[1] = 0.5;
      out[2] = 0.4;
    },
  });
  assert.equal(haloChunks.length, 1);
  assert.equal(haloChunks[0].attributes.position.count, 24);

  const merged = mergePlacedVoxelGeometries([
    { geo: chunks[0], x: 0, y: 0, z: 0, quarterTurn: 0, scale: 1 },
    { geo: chunks[1], x: 1, y: 0, z: 0, quarterTurn: 1, scale: 1 },
  ]);
  assert.ok(merged !== null);
  assert.equal(merged.attributes.position.count, 32);
});

test('Millimeter-grade 4 pillars: creeks, optical river depth map, 24 fractal trees, overhanging cliffs & adaptive settlements', () => {
  // Pillar 1: Winding creek channels carve valley floors cleanly & stay 0 out on open water
  assert.ok(sampleCreekChannelCarve(227.0, -4.5) > 0.25, 'Expected Opening Village creek channel carving');
  assert.equal(sampleCreekChannelCarve(176.0, 5.0), 0);

  // Pillar 2: 1024x128 RGBA8 river depth texture encodes deep water > shallow shoreline
  const depthBytes = bakeRiverDepthTextureData();
  assert.equal(depthBytes.length, RIVER_DEPTH_BOUNDS.width * RIVER_DEPTH_BOUNDS.height * 4);
  // Sample Open Bay 1 (x=176, z=0) -> deep water (R > 120)
  const ixOpen = Math.floor(((176 - RIVER_DEPTH_BOUNDS.xMin) / (RIVER_DEPTH_BOUNDS.xMax - RIVER_DEPTH_BOUNDS.xMin)) * RIVER_DEPTH_BOUNDS.width);
  const iyOpen = Math.floor(((0 - RIVER_DEPTH_BOUNDS.zMin) / (RIVER_DEPTH_BOUNDS.zMax - RIVER_DEPTH_BOUNDS.zMin)) * RIVER_DEPTH_BOUNDS.height);
  const openR = depthBytes[(iyOpen * RIVER_DEPTH_BOUNDS.width + ixOpen) * 4];
  assert.ok(openR > 120, `Expected deep open bay water R > 120, got ${openR}`);

  // Pillar 3: 24 non-repeating millimeter-fine fractal Song trees + 3 overhanging 3D cliff sculptures
  const trees = buildFractalSongForestArchetypes();
  assert.equal(trees.length, SONG_TREE_SPECIES.TOTAL);
  for (let i = 0; i < trees.length; i++) {
    assert.ok(trees[i].attributes.position.count > 100, `Tree archetype ${i} has too few vertices`);
    trees[i].dispose();
  }
  const overhangs = buildCliffOverhangSculptures();
  assert.equal(overhangs.length, 3);
  for (let i = 0; i < overhangs.length; i++) {
    assert.ok(overhangs[i].attributes.position.count > 1000, `Cliff overhang ${i} has too few vertices`);
    overhangs[i].dispose();
  }

  // Pillar 4: Terrain-conforming adaptive Song compound & bridge travelers
  const village = buildAdaptiveSongCompound({
    centerX: 232.0,
    centerZ: -6.2,
    seed: 101,
    style: 'opening',
    groundHeightAt,
  });
  assert.ok(village.geometry.attributes.position.count > 4000);
  assert.ok(village.chimneyWorldPositions.length >= 2);
  village.geometry.dispose();

  const travelers = buildBridgeTravelersGeometry();
  assert.ok(travelers.attributes.position.count > 200);
  travelers.dispose();
});
