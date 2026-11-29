import * as THREE from 'three';
import {
  bakeRiverDepthTextureData,
  FAR_HORIZON_PEAKS,
  filterPeaksForXRange,
  groundHeightAt,
  MAIN_RANGE_PEAKS,
  NEAR_ISLET_PEAKS,
  noise2D,
  progressToWorldX,
  RIVER_DEPTH_BOUNDS,
  sampleFarRangeHeight,
  sampleMainTerrainHeight,
  sampleNearBankHeight,
  samplePeakLobeContext,
  WATERFALL_SITES,
  WORLD_3D,
  type PeakSpec,
} from './songTerrainMath';
import {
  buildHeightfieldVoxelChunks,
  mergePlacedVoxelGeometries,
  VOXEL_MAT,
  type VoxelGeometryPlacement,
} from './voxelEngine';
import {
  buildVoxelCrane,
  buildVoxelCreekFootbridge,
  buildVoxelCrossPavilionBridge,
  buildVoxelFishingSkiff,
  buildVoxelMountainMonastery,
  buildVoxelOctagonalPavilion,
  buildVoxelRiversideJetty,
  buildVoxelSailFerry,
  buildVoxelShorelineProps,
  buildVoxelWatersideCorridor,
  buildVoxelWaterwheelMill,
} from './voxelArchitectureBuilders';
import {
  buildFractalSongForestArchetypes,
  buildSeamlessCliffOverhang,
  SONG_TREE_SPECIES,
} from './voxelBotanicalBuilder';
import {
  buildAdaptiveSongCompound,
  buildBridgeTravelersGeometry,
  type SongSettlementStyle,
} from './voxelSongSettlements';
import {
  buildSongWaterfallRibbonsGeometry,
  buildWaterfallCascadeRocksGeometry,
} from './voxelWaterfallBuilder';
import { evaluateGuoXiSpline } from '../core/CameraRig6DOF';

import voxelVert from '../shaders/world3d/songVoxel3D.vert.glsl';
import voxelFrag from '../shaders/world3d/songVoxel3D.frag.glsl';
import voxelInstVert from '../shaders/world3d/songVoxelInstanced3D.vert.glsl';
import voxelInstFrag from '../shaders/world3d/songVoxelInstanced3D.frag.glsl';
import waterVert from '../shaders/world3d/songWater3D.vert.glsl';
import waterFrag from '../shaders/world3d/songWater3D.frag.glsl';
import waterfallVert from '../shaders/world3d/songWaterfall3D.vert.glsl';
import waterfallFrag from '../shaders/world3d/songWaterfall3D.frag.glsl';
import skyVert from '../shaders/world3d/songSkyDome3D.vert.glsl';
import skyFrag from '../shaders/world3d/songSkyDome3D.frag.glsl';

interface BoatActor {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  driftAmp: number;
  speed: number;
  phase: number;
  dir: number;
}

interface CraneActor {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  speed: number;
  phase: number;
  scale: number;
}

interface WaterfallMistPuff {
  siteIdx: number;
  tier: number;
  xOff: number;
  phase: number;
  speed: number;
  size: number;
}

interface CloudVoxel {
  baseX: number;
  baseY: number;
  baseZ: number;
  sx: number;
  sy: number;
  sz: number;
  driftSpeed: number;
  phase: number;
}

interface HearthSmokeVoxel {
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
  size: number;
  driftDir: number;
}

interface StreamedVoxelTile {
  readonly tileIdx: number;
  readonly group: THREE.Group;
  readonly geometries: THREE.BufferGeometry[];
  lastUsedFrame: number;
}

interface ExclusionZone {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
}

export interface World3DUpdateParams {
  dtSec: number;
  elapsedTime: number;
  scrollProgress: number;
  gazeX: number;
  gazeY: number;
  diveFactor: number;
  diveNdcX: number;
  diveNdcY: number;
  zoomOffset: number;
  timeOfDay: number;
  sunDir: readonly [number, number, number];
  nightLamp: number;
  weatherMoisture: number;
  pigmentState: number;
  reducedMotion: boolean;
}

// Spatial streaming constants covering the full 23.2:1 (576-unit) Palace Museum handscroll
const TILE_WIDTH = 16;
const TILE_MIN_X = WORLD_3D.xMin; // -288
const TILE_COUNT = Math.round((WORLD_3D.xMax - WORLD_3D.xMin) / TILE_WIDTH); // 36 tiles (-288..+288)
const IMMEDIATE_TILE_RADIUS = 2; // 5 tiles = 80 units always present synchronously
const PREFETCH_TILE_RADIUS = 3;  // 7 tiles = 112 units (~2.8 screens) prefetched smoothly
const MAX_CACHED_TILES = 16;     // 256 units cached in GPU VRAM with automatic LRU disposal

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const _lobeCtx = new Float32Array(4);

/**
 * Computes 1:1 Palace Museum 故宫博物院《千里江山图》 authentic Wang Ximeng per-peak mineral pigment (linear RGB, zero-GC):
 * Uses smoothly blended owning peak summit height `owningPeakH` + `signedFlank` from samplePeakLobeContext()
 * so EVERY peak across all 11.9 meters organically flows:
 *   Warm Golden-Ochre Foot (赭石打底) -> Aged Malachite-Celadon Sunlit Flank (古绢石绿) -> Vivid Mineral Cobalt Crest (头青/二青)
 * ZERO horizontal layer-cake banding and ZERO Voronoi vertical seams!
 */
function sampleSongMineralVoxelColor(
  wx: number,
  wy: number,
  wz: number,
  topH: number,
  isFarRange: boolean,
  outRgb: Float32Array,
  isNearIslet = false,
  localPeaks?: readonly PeakSpec[]
): void {
  const n1 = noise2D(wx * 0.22 + 4.1, wz * 0.22 - 2.3);
  const n2 = noise2D(wx * 0.65 + wy * 0.48, wz * 0.65);
  const nMicro = noise2D(wx * 3.0 + wy * 2.5, wz * 3.0 - wy * 1.3);
  const jitter = (n2 - 0.5) * 0.026 + (nMicro - 0.5) * 0.022;
  const depthFromSurface = Math.max(0, topH - wy);

  // Far misty antique-gold feet rising into luminous pale-azurite & celadon horizon crests (远山淡青 — 1:1 with orig-1/2/5/6)
  if (isFarRange) {
    const t = Math.max(0, Math.min(1, (wy - 1.2) / 9.2 + (n1 - 0.5) * 0.24));
    const ts = t * t * (3 - 2 * t);
    outRgb[0] = 0.375 * (1 - ts) + 0.102 * ts + jitter * 0.22;
    outRgb[1] = 0.285 * (1 - ts) + 0.228 * ts + jitter * 0.22;
    outRgb[2] = 0.130 * (1 - ts) + 0.305 * ts + jitter * 0.25;
    return;
  }

  samplePeakLobeContext(wx, wz, isNearIslet, _lobeCtx, localPeaks);
  const owningPeakH = Math.max(1.4, _lobeCtx[0]);
  const signedFlank = _lobeCtx[1];
  const flatWeight = _lobeCtx[2];
  const peakHash = _lobeCtx[3];

  // TRUE peak-relative elevation [0..1]: 0 at mountain foot, 1 at THAT peak's true summit!
  const peakRelY = Math.max(0, Math.min(1.15, wy / owningPeakH));

  // 1) Flat lakeside village coves & green peninsulas (绿茵坪岸):
  if (flatWeight > 0.55 && wy < 1.65) {
    if (wy < 0.34) {
      outRgb[0] = 0.388 + jitter;
      outRgb[1] = 0.250 + jitter * 0.70;
      outRgb[2] = 0.080 + jitter * 0.32;
      return;
    }
    const grassMix = Math.max(0, Math.min(1, (wy - 0.28) / 0.52 + (n1 - 0.5) * 0.34));
    outRgb[0] = 0.365 * (1 - grassMix) + 0.188 * grassMix + jitter * 0.52;
    outRgb[1] = 0.255 * (1 - grassMix) + 0.268 * grassMix + jitter * 0.60;
    outRgb[2] = 0.088 * (1 - grassMix) + 0.094 * grassMix + jitter * 0.34;
    return;
  }

  // 2) Subtle pale-ochre foothill footpath (山径) strictly along gentle lower valley floors (never slashing blue hills!)
  if (depthFromSurface < 0.16 && wy > 1.05 && wy < 2.25 && peakRelY < 0.44 && wz > -12.0 && wz < -5.8 && owningPeakH < 5.5) {
    const pathWave = Math.sin(wx * 0.17 + 1.1) * 1.4 + Math.cos(wx * 0.085) * 1.0;
    const pathDist = Math.abs(wz + 8.6 + pathWave);
    if (pathDist < 0.13 && (
      (wx > 215 && wx < 245) ||
      (wx > 112 && wx < 146) ||
      (wx > 28 && wx < 64) ||
      (wx > -84 && wx < -34)
    )) {
      outRgb[0] = 0.425 + jitter * 0.42;
      outRgb[1] = 0.295 + jitter * 0.36;
      outRgb[2] = 0.115 + jitter * 0.22;
      return;
    }
  }

  // 3) Authentic Palace Museum Wang Ximeng Crushed-Mineral Pigment Triad:
  // A. Warm luminous antique golden-ochre (赭石打底)
  const ochreShade = Math.max(0, Math.min(1, (1.0 - peakRelY) * 0.62 + (n2 - 0.5) * 0.38));
  const ochreR = 0.422 * (1 - ochreShade * 0.20) + jitter;
  const ochreG = 0.264 * (1 - ochreShade * 0.22) + jitter * 0.68;
  const ochreB = 0.082 * (1 - ochreShade * 0.20) + jitter * 0.32;

  // B. Aged Palace Museum mineral malachite-emerald (二绿/三绿泛古绢赭)
  const mintWarm = Math.max(0, Math.min(1, n2 * 0.62 + (1.0 - peakRelY) * 0.34));
  const mintR = 0.118 * (1 - mintWarm) + 0.248 * mintWarm + jitter * 0.44;
  const mintG = 0.285 * (1 - mintWarm) + 0.368 * mintWarm + jitter * 0.52;
  const mintB = 0.138 * (1 - mintWarm) + 0.155 * mintWarm + jitter * 0.36;

  // C. Authentic Palace Museum mineral cerulean-cobalt azurite (头青/二青石青 — richer jewel-like blue on crests!)
  const deepAzu = Math.max(0, Math.min(1, (peakRelY - 0.54) * 2.2 + (n2 - 0.42) * 0.52));
  const cobR = 0.056 * (1 - deepAzu) + 0.020 * deepAzu + jitter * 0.26;
  const cobG = 0.205 * (1 - deepAzu) + 0.118 * deepAzu + jitter * 0.36;
  const cobB = 0.495 * (1 - deepAzu) + 0.435 * deepAzu + jitter * 0.48;

  // Smooth continuous weight for Supreme Central Emperor Peak (zero Voronoi step!)
  const supremeW = Math.max(0, Math.min(1, (owningPeakH - 12.2) / 3.4));
  const smallRockW = Math.max(0, Math.min(1, (3.8 - owningPeakH) / 1.4));

  // Diagonal brushstroke flow: golden-ochre climbs higher up sunlit gullies while malachite/cobalt sweeps down dragon-spines!
  const diagBrush = (noise2D(wx * 0.26 + wy * 0.16, wz * 0.24 - wy * 0.10) - 0.5) * 0.30;
  const ochreCeiling =
    (0.39 + supremeW * 0.07 - smallRockW * 0.08) + signedFlank * 0.12 + diagBrush;

  // Crisp painterly wash boundary (less airbrushed horizontal layer-cake!)
  const pigT = Math.max(0, Math.min(1, (peakRelY - (ochreCeiling - 0.12)) / 0.24));
  const pigS = pigT * pigT * (3 - 2 * pigT);

  // Per-peak diagonal cobalt vs malachite-celadon brushwork choreography
  const cleftNoise = noise2D(wx * 0.36 - wy * 0.14 + 1.7, wz * 0.30 + 3.4);
  const cleftRib = noise2D(wx * 0.78 + wy * 0.20, wz * 0.56 - 2.1);

  const stdThreshold = 0.58 + signedFlank * 0.24 + (n1 - 0.5) * 0.16 - diagBrush * 0.45;
  const stdCobalt = Math.max(0, Math.min(1, (peakRelY - stdThreshold) / 0.20));

  const supCleft = Math.max(0, (cleftNoise * 0.68 + cleftRib * 0.32 - 0.40) * 3.1) * Math.max(0, (peakRelY - 0.38) / 0.28);
  const supCrown = Math.max(0, (peakRelY - 0.58) / 0.22);
  const supCobalt = Math.max(0, Math.min(1, Math.max(supCleft, supCrown)));

  const rockBias = 0.28 + 0.72 * Math.max(0, Math.min(1, (peakHash - 0.22) / 0.45));
  const rockCobalt = Math.max(0, Math.min(1, rockBias * ((peakRelY - 0.36 - signedFlank * 0.16) / 0.26)));

  const midCobalt = stdCobalt * (1 - supremeW) + supCobalt * supremeW;
  const cobaltT = midCobalt * (1 - smallRockW) + rockCobalt * smallRockW;
  const cobS = cobaltT * cobaltT * (3 - 2 * cobaltT);

  let pigR = mintR * (1 - cobS) + cobR * cobS;
  let pigG = mintG * (1 - cobS) + cobG * cobS;
  let pigB = mintB * (1 - cobS) + cobB * cobS;

  // Expose bold diagonal warm golden-ochre strata veins & cliff-belly slices (青绿点赭 — signature Palace Museum contrast!)
  const ochreVein = noise2D(wx * 0.52 - wy * 0.26 + 2.3, wz * 0.46 + 1.1);
  if ((depthFromSurface > 0.55 && n2 > 0.56 && owningPeakH > 4.2) || (ochreVein > 0.72 && peakRelY < 0.76 && owningPeakH > 5.0)) {
    const vMix = Math.min(0.62, Math.max(0.32, (ochreVein - 0.54) * 1.8));
    pigR = pigR * (1 - vMix) + ochreR * vMix;
    pigG = pigG * (1 - vMix) + ochreG * vMix;
    pigB = pigB * (1 - vMix) + ochreB * vMix;
  }

  outRgb[0] = ochreR * (1 - pigS) + pigR * pigS;
  outRgb[1] = ochreG * (1 - pigS) + pigG * pigS;
  outRgb[2] = ochreB * (1 - pigS) + pigB * pigS;
}

/** Curated architectural exclusion zones preventing trees/rocks from clipping into Song buildings or waterfall chasms */
const ARCHITECTURE_EXCLUSION_ZONES: readonly ExclusionZone[] = [
  // Massif 1: Opening Bay
  { x: 232.0, z: -6.2,  rx: 5.2, rz: 3.6 },  // Opening Creek Village (初入茅茨)
  { x: 238.2, z: -10.4, rx: 2.6, rz: 2.4 },  // Opening Hillside Tea Pavilion
  { x: 221.0, z: -2.2,  rx: 4.4, rz: 3.0 },  // Opening Waterside Corridor
  { x: 227.0, z: -4.6,  rx: 3.4, rz: 2.4 },  // Opening Creek Footbridge
  // Massif 2: East Waterfall Range
  { x: 141.5, z: -6.4,  rx: 5.2, rz: 3.4 },  // Eastern Mountain Village
  { x: 134.0, z: -4.4,  rx: 3.4, rz: 2.4 },  // Eastern Creek Footbridge
  { x: 125.5, z: -8.2,  rx: 3.2, rz: 3.0 },  // Cliffside Waterfall Pavilion (观瀑亭)
  { x: 122.0, z: -15.2, rx: 3.0, rz: 4.2 },  // Twin Waterfall Gorge
  { x: 116.5, z: -6.8,  rx: 3.4, rz: 2.8 },  // Mountain Stream Waterwheel Millhouse (水碓舂米)
  // Chapter 3A: Cross-Pavilion Bridge
  { x: 84.0,  z: -2.2,  rx: 9.6, rz: 3.4 },  // Cross-Pavilion Long Wooden Trestle Bridge (十字亭桥)
  // Massif 3: Mid-East Dragon Range
  { x: 58.2,  z: -6.4,  rx: 5.0, rz: 3.4 },  // Valley Bridge Village (负薪过桥)
  { x: 52.5,  z: -4.6,  rx: 3.4, rz: 2.4 },  // Mid-East Creek Footbridge
  { x: 45.5,  z: -15.4, rx: 3.0, rz: 4.2 },  // Second Mountain Cascade Gorge
  { x: 41.0,  z: -9.6,  rx: 2.8, rz: 2.6 },  // Mid-East Cliff Pavilion
  { x: 33.4,  z: -6.6,  rx: 5.0, rz: 3.4 },  // Scholars' Pine Courtyard (松下清谈)
  { x: 21.5,  z: -2.2,  rx: 4.4, rz: 3.0 },  // Mid-East Waterside Corridor
  // Massif 4: Supreme Central Emperor Peak
  { x: -24.5, z: -2.2,  rx: 4.4, rz: 3.0 },  // Emperor East Waterside Corridor
  { x: -35.5, z: -9.6,  rx: 2.8, rz: 2.6 },  // Emperor Approach Pavilion
  { x: -47.5, z: -10.0, rx: 4.4, rz: 3.6 },  // Multi-Tiered Cloud Monastery & 5-Story Pagoda (山阿古寺)
  { x: -63.0, z: -15.6, rx: 3.0, rz: 4.2 },  // Emperor Western Gorge Waterfall
  { x: -70.5, z: -4.5,  rx: 3.4, rz: 2.4 },  // Mountain Valley Footbridge
  { x: -76.5, z: -6.4,  rx: 5.2, rz: 3.4 },  // Mountain Valley Village (溪山行旅)
  // Massif 5: Estuary & Fishing Village
  { x: -117.5, z: -9.0, rx: 2.8, rz: 2.6 },  // River-Bend Pavilion
  { x: -131.5, z: -2.2, rx: 4.4, rz: 3.0 },  // Estuary Waterside Corridor
  { x: -144.0, z: -6.8, rx: 5.2, rz: 3.4 },  // Estuary Fishing Village (临水竹篱)
  { x: -149.2, z: -5.8, rx: 2.8, rz: 2.6 },  // Estuary Waterside Pavilion
  { x: -157.5, z: -4.4, rx: 3.4, rz: 2.4 },  // Estuary Creek Footbridge
  // Massif 6: Finale & Colophons
  { x: -220.0, z: -4.5, rx: 3.4, rz: 2.4 },  // Finale Creek Footbridge
  { x: -228.0, z: -7.5, rx: 3.0, rz: 2.8 },  // Quiet Coda Pavilion
];

/** Curated framing copses hugging villages, bridge abutments, Monastery flanks & waterfall valleys (24-species Palace Museum indices) */
const CURATED_COPSES: ReadonlyArray<readonly [number, number, number]> = [
  // Opening Village framing tall slender scholar pines, luminous pale-celadon spring trees (6, 9), bamboo, maple & willows
  [237.4, -6.4, 0], [236.2, -7.8, 15], [226.4, -7.4, 6], [228.8, -8.8, 1], [235.0, -3.6, 11],
  [239.2, -5.2, 18], [225.2, -4.8, 12], [231.5, -10.2, 2], [240.6, -7.6, 9], [224.0, -6.8, 16],
  // Eastern Valley Village & Waterfall groves (bamboo thickets + tall pines + pale spring accents)
  [146.8, -6.8, 1], [146.0, -8.2, 16], [136.2, -7.4, 6], [112.0, -7.8, 2], [140.2, -3.4, 12],
  [129.0, -8.8, 19], [119.5, -9.2, 0], [114.2, -5.2, 11], [126.4, -10.4, 15], [118.2, -10.8, 9],
  // Cross-Pavilion Bridge east & west abutment groves (1:1 macro_bridge.jpg: tender weeping willows + luminous pale-celadon trees + tall pines!)
  [93.2, -3.6, 11], [94.4, -4.8, 13], [95.0, -6.2, 0], [92.4, -6.4, 6], [96.2, -5.4, 9],
  [74.6, -3.6, 12], [73.6, -4.8, 14], [73.0, -6.4, 1], [75.6, -6.4, 6], [72.0, -5.2, 9], [76.2, -7.2, 18],
  // Mid-East Village, Second Waterfall & Scholars' Terrace groves
  [63.2, -6.8, 0], [53.0, -7.8, 15], [38.6, -7.2, 2], [28.2, -7.4, 9], [32.0, -3.8, 13],
  [61.5, -4.2, 12], [37.4, -9.8, 19], [27.0, -4.8, 16], [49.4, -10.6, 17], [42.0, -11.4, 6],
  // Dense embracing tall pines, bamboo & luminous pale-celadon trees nestling Cloud Monastery (深山藏古寺)
  [-52.2, -9.2, 1], [-52.8, -10.8, 9], [-51.8, -7.4, 0], [-50.6, -6.8, 15], [-53.6, -8.2, 2],
  [-42.8, -9.4, 2], [-42.4, -11.0, 18], [-43.0, -7.6, 16], [-44.2, -6.8, 0], [-41.4, -8.4, 6],
  [-58.6, -10.2, 15], [-66.8, -10.6, 17], [-60.2, -7.4, 9],
  // Mountain Valley Village groves
  [-81.8, -6.8, 3], [-71.2, -7.4, 17], [-76.0, -3.5, 11], [-80.2, -9.0, 19], [-72.5, -5.2, 6],
  // Estuary Fishing Village groves & waterside weeping willows (临水竹篱密林)
  [-149.2, -7.8, 15], [-148.0, -9.2, 9], [-138.8, -7.4, 19], [-139.5, -4.4, 12], [-147.0, -3.8, 14],
  [-150.5, -5.6, 0], [-137.4, -6.0, 1], [-142.8, -10.4, 18], [-145.6, -10.6, 6], [-136.2, -3.8, 11],
  // Finale Coda Pavilion framing pines
  [-232.0, -8.0, 0], [-223.8, -8.2, 3], [-230.2, -5.4, 12], [-225.4, -10.0, 6],
];

/**
 * 100% Procedural Three.js 3D VOXEL ART Full 23.2 : 1 (11.9-Meter) 《千里江山图》 World
 * Uses seamless halo-padded spatial tile streaming (36 tiles across 576 world units) with LRU VRAM management
 * so the entire 14-screen-wide Palace Museum scroll renders at maximum ultra-fine micro-voxel precision!
 */
export class SongLandscape3DWorld {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;

  private readonly isSoftwareGl: boolean;
  private readonly skyDome: THREE.Mesh;
  private readonly skyMat: THREE.RawShaderMaterial;
  private readonly mainVoxelMat: THREE.RawShaderMaterial;
  private readonly farVoxelMat: THREE.RawShaderMaterial;
  private readonly waterMesh: THREE.Mesh;
  private readonly waterMat: THREE.RawShaderMaterial;
  private readonly waterfallRibbonMat: THREE.RawShaderMaterial;
  private readonly waterfallMistMat: THREE.RawShaderMaterial;
  private readonly cloudMat: THREE.RawShaderMaterial;
  private readonly smokeMat: THREE.RawShaderMaterial;

  // Real-time planar river reflection MRT (2 attachments matching WebGL2 shader layout) + 1024x128 optical depth map
  private readonly reflectionMrt: THREE.WebGLRenderTarget;
  private readonly reflCamera: THREE.PerspectiveCamera;
  private readonly reflMatrix = new THREE.Matrix4();
  private readonly riverDepthTex: THREE.DataTexture;

  // Cached reusable 24-species fractal botanical & shoreline rock geometries for instant per-tile streaming
  private readonly treeArchetypes: THREE.BufferGeometry[];
  private readonly shoreProps: THREE.BufferGeometry[];
  private readonly streamedTiles = new Map<number, StreamedVoxelTile>();
  private frameCounter = 0;

  private readonly boats: BoatActor[] = [];
  private readonly cranes: CraneActor[] = [];
  private readonly waterfallMistPuffs: WaterfallMistPuff[] = [];
  private readonly waterfallMistMesh: THREE.InstancedMesh;
  private readonly cloudVoxels: CloudVoxel[] = [];
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly smokeVoxels: HearthSmokeVoxel[] = [];
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly chimneySites: Array<readonly [number, number, number]> = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];

  // Smooth camera state & zero-GC scratch objects
  private smoothCamX: number = WORLD_3D.xStart;
  private smoothCamY = 9.0;
  private smoothCamZ = 25.2;
  private smoothLookX: number = WORLD_3D.xStart;
  private smoothLookY = 5.0;
  private smoothLookZ = -10.5;
  private smoothFov = 39.0;

  private readonly _sunDir = new THREE.Vector3(0.35, 0.72, 0.52);
  private readonly _fogColor = new THREE.Color(0.395, 0.305, 0.126);
  private readonly _skyTopColor = new THREE.Color(0.255, 0.212, 0.092);
  private readonly _waterBaseColor = new THREE.Color(0.145, 0.195, 0.088);
  private readonly _rippleOrigin = new THREE.Vector3(0, 0, 10);
  private readonly _depthBoundsVec = new THREE.Vector4(
    RIVER_DEPTH_BOUNDS.xMin,
    RIVER_DEPTH_BOUNDS.xMax - RIVER_DEPTH_BOUNDS.xMin,
    RIVER_DEPTH_BOUNDS.zMin,
    RIVER_DEPTH_BOUNDS.zMax - RIVER_DEPTH_BOUNDS.zMin
  );
  private readonly _raycaster = new THREE.Raycaster();
  private readonly _ndcVec = new THREE.Vector2();
  private readonly _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly _hitPoint = new THREE.Vector3();
  private readonly _dummy = new THREE.Object3D();
  private rippleActive = 0;

  constructor(
    aspect: number,
    isSoftwareGl: boolean,
    initialProgress = 0.04,
    floatType: THREE.TextureDataType = THREE.HalfFloatType
  ) {
    this.isSoftwareGl = isSoftwareGl;
    const startX = progressToWorldX(initialProgress);
    this.smoothCamX = startX;
    this.smoothLookX = startX;
    this.camera = new THREE.PerspectiveCamera(39, Math.max(0.4, aspect), 0.4, 240);
    this.camera.position.set(startX, 9.0, 25.2);
    this.camera.lookAt(startX, 5.0, -10.5);

    this.reflCamera = new THREE.PerspectiveCamera(54, Math.max(0.4, aspect), 0.4, 240);
    const reflW = isSoftwareGl ? 448 : 640;
    const reflH = isSoftwareGl ? 280 : 400;
    this.reflectionMrt = new THREE.WebGLRenderTarget(reflW, reflH, {
      count: 2,
      type: floatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.disposables.push(this.reflectionMrt);

    // Bake 1024x128 exact shoreline water-depth & submerged sandbar lookup texture once (~15ms)
    const depthData = bakeRiverDepthTextureData();
    this.riverDepthTex = new THREE.DataTexture(
      depthData,
      RIVER_DEPTH_BOUNDS.width,
      RIVER_DEPTH_BOUNDS.height,
      THREE.RGBAFormat
    );
    this.riverDepthTex.minFilter = THREE.LinearFilter;
    this.riverDepthTex.magFilter = THREE.LinearFilter;
    this.riverDepthTex.wrapS = THREE.ClampToEdgeWrapping;
    this.riverDepthTex.wrapT = THREE.ClampToEdgeWrapping;
    this.riverDepthTex.flipY = false;
    this.riverDepthTex.needsUpdate = true;
    this.disposables.push(this.riverDepthTex);

    // 1) Enveloping Antique Song Silk Sky Dome
    this.skyMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSkyTopColor: { value: this._skyTopColor },
        uFogColor: { value: this._fogColor },
        uSunDir: { value: this._sunDir },
        uTime: { value: 0 },
        uNightLamp: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
      },
    });
    const skyGeo = new THREE.SphereGeometry(165, 32, 20);
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);
    this.disposables.push(skyGeo, this.skyMat);

    // 2) Core Northern Song Voxel Materials (Main Crisp Voxels + Far Misty Horizon Voxels)
    const createVoxelMat = (layerDepthFade: number) =>
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: voxelVert,
        fragmentShader: voxelFrag,
        uniforms: {
          uCameraPos: { value: this.camera.position },
          uSunDir: { value: this._sunDir },
          uFogColor: { value: this._fogColor },
          uSkyTint: { value: this._skyTopColor },
          uTime: { value: 0 },
          uNightLamp: { value: 0 },
          uWeatherMoisture: { value: 0.14 },
          uPigmentState: { value: 1.0 },
          uLayerDepthFade: { value: layerDepthFade },
          uReflectionPass: { value: 0.0 },
        },
      });

    this.mainVoxelMat = createVoxelMat(0.0);
    this.farVoxelMat = createVoxelMat(1.0);
    this.disposables.push(this.mainVoxelMat, this.farVoxelMat);

    // 3) Pre-build 24 non-repeating millimeter-fine fractal Song trees & shoreline rocks ONCE for instant streaming
    this.treeArchetypes = buildFractalSongForestArchetypes();
    this.shoreProps = buildVoxelShorelineProps();

    // Stream the immediate visible 5-tile window around initialProgress synchronously (~0.25s startup!)
    this.ensureStreamedTilesAround(startX, true);

    // 4) Camera-Tracking Living 3D Song Silk River Plane with Real-Time Planar Reflection & Optical Depth Absorption
    this.waterMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: waterVert,
      fragmentShader: waterFrag,
      uniforms: {
        uCameraPos: { value: this.camera.position },
        uSunDir: { value: this._sunDir },
        uFogColor: { value: this._fogColor },
        uWaterBaseColor: { value: this._waterBaseColor },
        uSkyTint: { value: this._skyTopColor },
        uTime: { value: 0 },
        uNightLamp: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uRippleOrigin: { value: this._rippleOrigin },
        uRippleActive: { value: 0 },
        uReflMatrix: { value: this.reflMatrix },
        uReflectionTex: { value: this.reflectionMrt.textures[0] },
        uRiverDepthTex: { value: this.riverDepthTex },
        uDepthBounds: { value: this._depthBoundsVec },
        uHasReflection: { value: 0.0 },
      },
    });
    const waterGeo = new THREE.PlaneGeometry(196, 118, 72, 36);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.set(startX, WORLD_3D.waterY, -18);
    this.scene.add(this.waterMesh);
    this.disposables.push(waterGeo, this.waterMat);

    // 5) 3D Volumetric Overhanging Cliffs, Adaptive Terrain-Conforming Song Settlements, Hero Landmarks, Boats & Cranes
    this.populateCliffOverhangs();
    this.populateVoxelArchitecture();
    this.populateVoxelBoats();
    this.populateVoxelCranes();

    // 6) Palace Museum 3-Tier Silk-and-Ink Waterfall Ribbons + Sculpted Mossy Cascade Boulders + Soft Vapor Mist
    this.waterfallRibbonMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: waterfallVert,
      fragmentShader: waterfallFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uSunDir: { value: this._sunDir },
        uFogColor: { value: this._fogColor },
        uTime: { value: 0 },
        uNightLamp: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uReflectionPass: { value: 0.0 },
      },
    });
    this.waterfallMistMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: voxelInstVert,
      fragmentShader: voxelInstFrag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: this._sunDir },
        uFogColor: { value: this._fogColor },
        uNightLamp: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uOpacity: { value: 0.24 },
        uReflectionPass: { value: 0.0 },
        uSoftMist: { value: 1.0 },
      },
    });
    this.cloudMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: voxelInstVert,
      fragmentShader: voxelInstFrag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: this._sunDir },
        uFogColor: { value: this._fogColor },
        uNightLamp: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uOpacity: { value: 0.34 },
        uReflectionPass: { value: 0.0 },
        uSoftMist: { value: 1.0 },
      },
    });
    this.smokeMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: voxelInstVert,
      fragmentShader: voxelInstFrag,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: this._sunDir },
        uFogColor: { value: this._fogColor },
        uNightLamp: { value: 0 },
        uWeatherMoisture: { value: 0.14 },
        uOpacity: { value: 0.42 },
        uReflectionPass: { value: 0.0 },
        uSoftMist: { value: 1.0 },
      },
    });
    this.disposables.push(this.waterfallRibbonMat, this.waterfallMistMat, this.cloudMat, this.smokeMat);

    // Sculpted micro-voxel mossy cobalt-ochre cascade boulders splitting all 3 waterfall mouths
    const waterfallRocksGeo = buildWaterfallCascadeRocksGeometry(WATERFALL_SITES);
    if (waterfallRocksGeo) {
      const waterfallRocksMesh = new THREE.Mesh(waterfallRocksGeo, this.mainVoxelMat);
      this.scene.add(waterfallRocksMesh);
      this.disposables.push(waterfallRocksGeo);
    }

    // 3-tier curved silk-and-ink waterfall curtains & concentric plunge-pool ripple discs
    const waterfallRibbonsGeo = buildSongWaterfallRibbonsGeometry(WATERFALL_SITES);
    const waterfallRibbonMesh = new THREE.Mesh(waterfallRibbonsGeo, this.waterfallRibbonMat);
    waterfallRibbonMesh.renderOrder = 4;
    this.scene.add(waterfallRibbonMesh);
    this.disposables.push(waterfallRibbonsGeo);

    // Feather-soft vapor wisps hovering gently at the cascade impact ledges (ZERO blocky white cubes!)
    this.waterfallMistMesh = this.buildWaterfallMistSystem();
    this.scene.add(this.waterfallMistMesh);

    this.cloudMesh = this.buildVoxelCloudSystem(isSoftwareGl);
    this.scene.add(this.cloudMesh);

    this.smokeMesh = this.buildHearthSmokeSystem();
    this.scene.add(this.smokeMesh);
  }

  /** Converts a world X coordinate into its spatial tile index [0 .. TILE_COUNT - 1] */
  private worldXToTileIdx(wx: number): number {
    return Math.max(0, Math.min(TILE_COUNT - 1, Math.floor((wx - TILE_MIN_X) / TILE_WIDTH)));
  }

  /**
   * Streams ultra-high-precision voxel tiles around cameraX:
   * - Immediate visible window [camTile - 2 .. camTile + 2] (80 units) is ALWAYS populated immediately (handles minimap jumps!)
   * - Outer prefetch ring ±3 builds at most 1 tile per frame during smooth scrolling for butter-smooth frame pacing
   * - Evicts least-recently-used tiles beyond MAX_CACHED_TILES (16 tiles = 256 units) with full GPU disposal
   */
  private ensureStreamedTilesAround(cameraX: number, syncPrefetch = false): void {
    this.frameCounter++;
    const centerTile = this.worldXToTileIdx(cameraX);

    // 1) Mark active window tiles as recently used & guarantee immediate visible window is ready now
    for (let d = -IMMEDIATE_TILE_RADIUS; d <= IMMEDIATE_TILE_RADIUS; d++) {
      const idx = centerTile + d;
      if (idx < 0 || idx >= TILE_COUNT) continue;
      const existing = this.streamedTiles.get(idx);
      if (existing) {
        existing.lastUsedFrame = this.frameCounter;
      } else {
        const built = this.buildSpatialTile(idx);
        built.lastUsedFrame = this.frameCounter;
        this.streamedTiles.set(idx, built);
        this.scene.add(built.group);
      }
    }

    // 2) Prefetch outer ring ±3 smoothly (1 tile per frame unless syncPrefetch requested)
    let prefetchedThisFrame = 0;
    for (let d = -PREFETCH_TILE_RADIUS; d <= PREFETCH_TILE_RADIUS; d++) {
      if (Math.abs(d) <= IMMEDIATE_TILE_RADIUS) continue;
      const idx = centerTile + d;
      if (idx < 0 || idx >= TILE_COUNT) continue;
      const existing = this.streamedTiles.get(idx);
      if (existing) {
        existing.lastUsedFrame = this.frameCounter;
      } else if (syncPrefetch || prefetchedThisFrame < 1) {
        const built = this.buildSpatialTile(idx);
        built.lastUsedFrame = this.frameCounter;
        this.streamedTiles.set(idx, built);
        this.scene.add(built.group);
        prefetchedThisFrame++;
      }
    }

    // 3) LRU GPU memory eviction when cache exceeds MAX_CACHED_TILES
    while (this.streamedTiles.size > MAX_CACHED_TILES) {
      let oldestIdx = -1;
      let oldestFrame = Infinity;
      for (const [idx, tile] of this.streamedTiles) {
        if (Math.abs(idx - centerTile) <= PREFETCH_TILE_RADIUS) continue;
        if (tile.lastUsedFrame < oldestFrame) {
          oldestFrame = tile.lastUsedFrame;
          oldestIdx = idx;
        }
      }
      if (oldestIdx < 0) break;
      const victim = this.streamedTiles.get(oldestIdx);
      if (victim) {
        this.scene.remove(victim.group);
        for (let i = 0; i < victim.geometries.length; i++) {
          victim.geometries[i].dispose();
        }
        this.streamedTiles.delete(oldestIdx);
      }
    }
  }

  /**
   * Builds ONE halo-padded heightfield voxel band snapped to the global integer lattice so adjacent tiles
   * interlock with ZERO cracks, ZERO z-fighting, and 100% exact cross-tile 3-neighbor corner AO!
   */
  private buildTileHeightfieldBand(
    txMin: number,
    txMax: number,
    zMin: number,
    zMax: number,
    vSize: number,
    vSizeY: number,
    skipBackFaceZ: boolean,
    isFarRange: boolean,
    isNearIslet: boolean,
    localPeaks: readonly PeakSpec[],
    group: THREE.Group,
    geometries: THREE.BufferGeometry[],
    mat: THREE.RawShaderMaterial
  ): void {
    const colStart = Math.round(txMin / vSize);
    const colEnd = Math.round(txMax / vSize);
    const coreCols = colEnd - colStart;
    if (coreCols <= 0) return;

    // 1-column halo on left (-1) and right (+1) for exact cross-tile face culling & MagicaVoxel corner AO
    const sx = coreCols + 2;
    const sz = Math.ceil((zMax - zMin) / vSize);
    const originX = (colStart - 1) * vSize;
    const heights = new Int16Array(sx * sz);
    heights.fill(-1);

    let hasAnyLand = false;
    for (let iz = 0; iz < sz; iz++) {
      const wz = zMin + (iz + 0.5) * vSize;
      const row = iz * sx;
      for (let ix = 0; ix < sx; ix++) {
        const wx = originX + (ix + 0.5) * vSize;
        if (isFarRange) {
          const h = sampleFarRangeHeight(wx, wz, localPeaks);
          if (h > 0.1) {
            heights[row + ix] = Math.floor(h / vSizeY);
            hasAnyLand = true;
          }
        } else if (isNearIslet) {
          let h = sampleNearBankHeight(wx, wz, localPeaks);
          if (h > 0.06) {
            const dither = (noise2D(wx * 11.7 + 0.5, wz * 11.7 - 0.5) - 0.5) * vSizeY * 0.85;
            h = Math.max(0.02, h + dither);
            heights[row + ix] = Math.floor(h / vSizeY);
            hasAnyLand = true;
          }
        } else {
          let h = sampleMainTerrainHeight(wx, wz, localPeaks);
          if (h > 0.04) {
            if (h > 0.95) {
              const cragMask = Math.min(1, (h - 0.95) / 3.2);
              const r1 = 1.0 - Math.abs(noise2D(wx * 1.24 + 3.7, wz * 1.24 - 1.9) * 2.0 - 1.0);
              const r2 = noise2D(wx * 3.2 - 5.1, wz * 3.2 + 2.4) - 0.5;
              const r3 = noise2D(wx * 7.8 + 1.3, wz * 7.8 - 4.2) - 0.5;
              h += ((r1 - 0.5) * 0.36 + r2 * 0.16 + r3 * 0.065) * cragMask;
            }
            if (h < 4.8) {
              const gentleMask = Math.max(0, Math.min(1, (4.8 - h) / 2.2)) * Math.min(1, h / 0.22);
              const dAmp = h < 1.8 ? vSizeY * 1.15 : vSizeY * 0.85;
              const dither = ((noise2D(wx * 11.7 + 0.3, wz * 11.7 - 0.7) - 0.5) * 0.72 + (noise2D(wx * 5.3 - 1.2, wz * 5.3 + 0.9) - 0.5) * 0.28) * dAmp;
              h += dither * gentleMask;
            }
            heights[row + ix] = Math.max(0, Math.floor(h / vSizeY));
            hasAnyLand = true;
          }
        }
      }
    }

    if (!hasAnyLand) return;

    const chunks = buildHeightfieldVoxelChunks({
      sx,
      sz,
      heights,
      voxelSize: vSize,
      voxelSizeY: vSizeY,
      skipBackFaceZ,
      originX,
      originY: 0,
      originZ: zMin,
      chunkCountX: isFarRange ? 1 : 2,
      xStartIdx: 1,
      xEndIdx: sx - 1,
      matType: VOXEL_MAT.TERRAIN,
      sampleColor: (wx, wy, wz, topH, outRgb) =>
        sampleSongMineralVoxelColor(wx, wy, wz, topH, isFarRange, outRgb, isNearIslet, localPeaks),
    });

    for (let i = 0; i < chunks.length; i++) {
      const mesh = new THREE.Mesh(chunks[i], mat);
      group.add(mesh);
      geometries.push(chunks[i]);
    }
  }

  /**
   * Builds a complete 16-unit spatial tile containing all 4 ultra-fine voxel terrain bands + deterministic Song forest
   * & shoreline rocks + foreground islet trees, using fast tile-filtered peak lists (~30ms per tile!).
   */
  private buildSpatialTile(tileIdx: number): StreamedVoxelTile {
    const txMin = TILE_MIN_X + tileIdx * TILE_WIDTH;
    const txMax = txMin + TILE_WIDTH;
    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];

    const frontVSize = this.isSoftwareGl ? 0.052 : 0.044;
    const frontVSizeY = this.isSoftwareGl ? 0.030 : 0.025;
    const rearVSize = this.isSoftwareGl ? 0.078 : 0.068;
    const rearVSizeY = this.isSoftwareGl ? 0.046 : 0.040;
    const farVSize = this.isSoftwareGl ? 0.136 : 0.115;
    const farVSizeY = this.isSoftwareGl ? 0.088 : 0.076;
    const nearVSize = 0.038;
    const nearVSizeY = 0.022;

    // Pre-filter peaks overlapping this 16-unit tile (+ halo) for 10x faster terrain evaluation
    const localMainPeaks = filterPeaksForXRange(MAIN_RANGE_PEAKS, txMin - 4, txMax + 4);
    const localFarPeaks = filterPeaksForXRange(FAR_HORIZON_PEAKS, txMin - 6, txMax + 6);
    const localNearPeaks = filterPeaksForXRange(NEAR_ISLET_PEAKS, txMin - 3, txMax + 3);

    // 1) Far Misty Horizon Voxel Band (z ∈ [-55, -30])
    if (localFarPeaks.length > 0) {
      this.buildTileHeightfieldBand(
        txMin, txMax, -55.0, -30.0, farVSize, farVSizeY,
        true, true, false, localFarPeaks, group, geometries, this.farVoxelMat
      );
    }

    // 2) Main Hero Terrain Bands (Front z ∈ [-16.0, 3.0] + Rear z ∈ [-30.0, -15.85])
    if (localMainPeaks.length > 0) {
      this.buildTileHeightfieldBand(
        txMin, txMax, -16.0, 3.0, frontVSize, frontVSizeY,
        true, false, false, localMainPeaks, group, geometries, this.mainVoxelMat
      );
      this.buildTileHeightfieldBand(
        txMin, txMax, -30.0, -15.85, rearVSize, rearVSizeY,
        true, false, false, localMainPeaks, group, geometries, this.mainVoxelMat
      );
    }

    // 3) Foreground Framing Rocky Islets (z ∈ [4.2, 11.2])
    if (localNearPeaks.length > 0) {
      this.buildTileHeightfieldBand(
        txMin, txMax, 4.2, 11.2, nearVSize, nearVSizeY,
        false, false, true, localNearPeaks, group, geometries, this.mainVoxelMat
      );
    }

    // 4) Deterministic per-tile hyper-dense Northern Song Trees (攒三聚五), Summit Moss-Trees & Waterline Shrubs/Rocks
    const rand = seededRand(1113 + tileIdx * 7919);
    const placements: VoxelGeometryPlacement[] = [];
    const placedPos: Array<[number, number]> = [];
    const targetTrees = this.isSoftwareGl ? 96 : 138;

    if (localMainPeaks.length > 0) {
      const tryPlantTree = (wx: number, wz: number, forcedArch?: number, scaleScale = 1.0): boolean => {
        if (wx < txMin + 0.35 || wx > txMax - 0.35 || wz < -28.0 || wz > 1.6) return false;
        const h = sampleMainTerrainHeight(wx, wz, localMainPeaks);
        if (h < 0.42 || h > 16.8) return false;

        for (let e = 0; e < ARCHITECTURE_EXCLUSION_ZONES.length; e++) {
          const ez = ARCHITECTURE_EXCLUSION_ZONES[e];
          if (Math.abs(wx - ez.x) < ez.rx * 0.90 && Math.abs(wz - ez.z) < ez.rz * 0.90) return false;
        }

        const slopeX = Math.abs(sampleMainTerrainHeight(wx + 0.6, wz, localMainPeaks) - sampleMainTerrainHeight(wx - 0.6, wz, localMainPeaks));
        const slopeZ = Math.abs(sampleMainTerrainHeight(wx, wz + 0.6, localMainPeaks) - sampleMainTerrainHeight(wx, wz - 0.6, localMainPeaks));
        const maxSlope = Math.max(slopeX, slopeZ);
        const isSteepCliffWall = maxSlope > 0.88 && maxSlope < 2.15 && h > 2.6 && h < 13.0;
        if (maxSlope > 1.52 && !isSteepCliffWall) return false;

        const minSq = forcedArch !== undefined ? 0.46 : 0.56;
        for (let k = 0; k < placedPos.length; k++) {
          const dx = wx - placedPos[k][0];
          const dz = wz - placedPos[k][1];
          if (dx * dx + dz * dz < minSq) return false;
        }

        placedPos.push([wx, wz]);

        let archIdx: number;
        if (forcedArch !== undefined) {
          archIdx = forcedArch % this.treeArchetypes.length;
        } else if (isSteepCliffWall) {
          // Dramatic cantilevered cliff-clinging Song pines gripping steep rock walls (悬崖斜松)!
          archIdx = SONG_TREE_SPECIES.CLIFF_PINE_START + Math.floor(rand() * SONG_TREE_SPECIES.CLIFF_PINE_COUNT);
        } else {
          const roll = rand();
          if (h > 6.6) {
            // Iconic Wang Ximeng miniature 5–7 trunk dark-ink ridge-crest groves & 苔点 clusters (start.jpg / macro_emperor_fall.jpg)
            archIdx = SONG_TREE_SPECIES.MOSS_START + Math.floor(rand() * SONG_TREE_SPECIES.MOSS_COUNT);
          } else if (h < 2.3 && wz > -9.5 && roll < 0.48) {
            // Lakeside weeping willows with hanging fronds & airy pale-celadon spring deciduous trees
            archIdx =
              roll < 0.28
                ? SONG_TREE_SPECIES.WILLOW_START + Math.floor(rand() * SONG_TREE_SPECIES.WILLOW_COUNT)
                : SONG_TREE_SPECIES.DECIDUOUS_START + Math.floor(rand() * SONG_TREE_SPECIES.DECIDUOUS_COUNT);
          } else if (h > 0.85 && h < 4.8 && roll < 0.19) {
            // Feathery multi-culm ink-jade bamboo thickets
            archIdx = SONG_TREE_SPECIES.BAMBOO_START + Math.floor(rand() * SONG_TREE_SPECIES.BAMBOO_COUNT);
          } else if (roll < 0.40) {
            // Double-outline Song deciduous & luminous pale celadon-white spring grove trees (白粉淡石绿夹叶)
            archIdx = SONG_TREE_SPECIES.DECIDUOUS_START + Math.floor(rand() * SONG_TREE_SPECIES.DECIDUOUS_COUNT);
          } else if (roll < 0.50) {
            // Subdued Palace Museum antique cinnabar-ochre & ginkgo accent trees (点赭丹枫)
            archIdx = SONG_TREE_SPECIES.OCHRE_START + Math.floor(rand() * SONG_TREE_SPECIES.OCHRE_COUNT);
          } else if (roll < 0.60) {
            // Ridge-shoulder dark ink-dot tree clusters
            archIdx = SONG_TREE_SPECIES.MOSS_START + Math.floor(rand() * SONG_TREE_SPECIES.MOSS_COUNT);
          } else {
            // Tall slender curved Northern Song scholar pine groves
            archIdx = SONG_TREE_SPECIES.PINE_START + Math.floor(rand() * SONG_TREE_SPECIES.PINE_COUNT);
          }
        }

        const localVSizeY = wz > -16.0 ? frontVSizeY : rearVSizeY;
        const snappedY = Math.floor(h / localVSizeY) * localVSizeY;
        const ridgeMiniScale = h > 6.6 ? 0.78 : isSteepCliffWall ? 0.94 : 1.08;
        placements.push({
          geo: this.treeArchetypes[archIdx],
          x: wx,
          y: snappedY,
          z: wz,
          quarterTurn: Math.floor(rand() * 4),
          scale: (0.86 + rand() * 0.42) * scaleScale * ridgeMiniScale,
        });
        return true;
      };

      // Curated copses belonging to this tile
      for (let i = 0; i < CURATED_COPSES.length; i++) {
        const [cx0, cz0, arch0] = CURATED_COPSES[i];
        if (cx0 >= txMin && cx0 < txMax) {
          tryPlantTree(cx0, cz0, arch0, 1.06);
        }
      }

      // Organic Song "攒三聚五" dense interlocking copse scattering inside this tile
      for (let attempt = 0; attempt < 960 && placedPos.length < targetTrees; attempt++) {
        const wx = txMin + 0.4 + rand() * (TILE_WIDTH - 0.8);
        const wz = -28.0 + rand() * 29.4;
        const h = sampleMainTerrainHeight(wx, wz, localMainPeaks);
        if (h < 0.42 || h > 16.8) continue;

        const groveAffinity = noise2D(wx * 0.21 + 1.4, wz * 0.21 - 0.8);
        if (groveAffinity < 0.24 && rand() < 0.65) continue;

        if (tryPlantTree(wx, wz)) {
          if (groveAffinity > 0.46 && h < 7.8 && placedPos.length < targetTrees) {
            const companions = groveAffinity > 0.66 ? 4 : groveAffinity > 0.56 ? 3 : 2;
            for (let c = 0; c < companions && placedPos.length < targetTrees; c++) {
              const ang = rand() * Math.PI * 2;
              const dist = 0.82 + rand() * 0.72;
              tryPlantTree(wx + Math.cos(ang) * dist, wz + Math.sin(ang) * dist, undefined, 0.88);
            }
          }
        }
      }

      // Organic shoreline river rock ledges, lush waterside shrubs & reeds strictly hugging the true water's edge
      const propPlaced: Array<[number, number]> = [];
      const targetProps = this.isSoftwareGl ? 15 : 21;
      for (let attempt = 0; attempt < 380 && propPlaced.length < targetProps; attempt++) {
        const wx = txMin + 0.5 + rand() * (TILE_WIDTH - 1.0);
        const wz = -8.5 + rand() * 11.2;
        const h = sampleMainTerrainHeight(wx, wz, localMainPeaks);
        if (h < 0.05 || h > 0.46) continue;

        let excluded = false;
        for (let e = 0; e < ARCHITECTURE_EXCLUSION_ZONES.length; e++) {
          const ez = ARCHITECTURE_EXCLUSION_ZONES[e];
          if (Math.abs(wx - ez.x) < ez.rx * 0.82 && Math.abs(wz - ez.z) < ez.rz * 0.82) {
            excluded = true;
            break;
          }
        }
        if (excluded) continue;

        let tooClose = false;
        for (let k = 0; k < propPlaced.length; k++) {
          const dx = wx - propPlaced[k][0];
          const dz = wz - propPlaced[k][1];
          if (dx * dx + dz * dz < 1.55) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        propPlaced.push([wx, wz]);

        const propRoll = rand();
        const propIdx = propRoll < 0.30 ? 3 : propRoll < 0.60 ? 1 : propRoll < 0.82 ? 2 : 0;
        const snappedY = Math.floor(h / frontVSizeY) * frontVSizeY;
        placements.push({
          geo: this.shoreProps[propIdx],
          x: wx,
          y: snappedY,
          z: wz,
          quarterTurn: Math.floor(rand() * 4),
          scale: propIdx === 1 ? 0.72 + rand() * 0.34 : 0.88 + rand() * 0.46,
        });
      }
    }

    // 5) Foreground framing islet bonsai pines, willows & shoreline reeds
    if (localNearPeaks.length > 0) {
      const nearPlaced: Array<[number, number]> = [];
      for (let attempt = 0; attempt < 90 && nearPlaced.length < 5; attempt++) {
        const wx = txMin + 0.6 + rand() * (TILE_WIDTH - 1.2);
        const wz = 5.0 + rand() * 5.2;
        const h = sampleNearBankHeight(wx, wz, localNearPeaks);
        if (h < 0.42) continue;

        let tooClose = false;
        for (let k = 0; k < nearPlaced.length; k++) {
          const dx = wx - nearPlaced[k][0];
          const dz = wz - nearPlaced[k][1];
          if (dx * dx + dz * dz < 3.4) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        nearPlaced.push([wx, wz]);

        const roll = rand();
        const archIdx =
          roll < 0.34
            ? SONG_TREE_SPECIES.WILLOW_START + Math.floor(rand() * SONG_TREE_SPECIES.WILLOW_COUNT)
            : roll < 0.54
              ? SONG_TREE_SPECIES.DECIDUOUS_START + Math.floor(rand() * SONG_TREE_SPECIES.DECIDUOUS_COUNT)
              : roll < 0.66
                ? SONG_TREE_SPECIES.MOSS_START + Math.floor(rand() * SONG_TREE_SPECIES.MOSS_COUNT)
                : SONG_TREE_SPECIES.PINE_START + Math.floor(rand() * SONG_TREE_SPECIES.PINE_COUNT);
        placements.push({
          geo: this.treeArchetypes[archIdx],
          x: wx,
          y: Math.floor(h / nearVSizeY) * nearVSizeY,
          z: wz,
          quarterTurn: Math.floor(rand() * 4),
          scale: 0.78 + rand() * 0.30,
        });
      }

      for (let attempt = 0; attempt < 70 && placements.length < targetTrees + 24; attempt++) {
        const wx = txMin + 0.5 + rand() * (TILE_WIDTH - 1.0);
        const wz = 4.6 + rand() * 6.0;
        const h = sampleNearBankHeight(wx, wz, localNearPeaks);
        if (h < 0.08 || h > 0.36) continue;
        const propIdx = h < 0.24 ? 1 : rand() < 0.55 ? 0 : 2;
        placements.push({
          geo: this.shoreProps[propIdx],
          x: wx,
          y: Math.floor(h / nearVSizeY) * nearVSizeY,
          z: wz,
          quarterTurn: Math.floor(rand() * 4),
          scale: 0.76 + rand() * 0.34,
        });
      }
    }

    const mergedProps = mergePlacedVoxelGeometries(placements);
    if (mergedProps) {
      const propMesh = new THREE.Mesh(mergedProps, this.mainVoxelMat);
      group.add(propMesh);
      geometries.push(mergedProps);
    }

    return {
      tileIdx,
      group,
      geometries,
      lastUsedFrame: this.frameCounter,
    };
  }

  /** Places seamless organic 3D overhanging Northern Song rock crags (悬崖挑岩) matching parent mountain mineral pigment */
  private populateCliffOverhangs(): void {
    const sites: ReadonlyArray<{ x: number; z: number; yOff: number; vIdx: number; scale: number; rotY: number }> = [
      { x: 245.5,  z: -13.6, yOff: 0.3, vIdx: 0, scale: 1.05, rotY: 0.14 },  // Massif 1: Opening cliff escarpment
      { x: 221.0,  z: -14.8, yOff: 0.5, vIdx: 1, scale: 1.02, rotY: -0.18 }, // Massif 1: West cove overhang
      { x: 133.5,  z: -15.8, yOff: 0.6, vIdx: 2, scale: 1.22, rotY: 0.12 },  // Massif 2: Twin Waterfall East wall
      { x: 115.6,  z: -14.2, yOff: 0.5, vIdx: 1, scale: 1.20, rotY: -0.16 }, // Massif 2: Twin Waterfall West wall
      { x: 52.0,   z: -15.6, yOff: 0.6, vIdx: 0, scale: 1.22, rotY: 0.10 },  // Massif 3: Mid-East Spire overhang
      { x: 39.8,   z: -13.6, yOff: 0.4, vIdx: 2, scale: 1.12, rotY: -0.20 }, // Massif 3: Second Waterfall wall
      { x: -42.2,  z: -13.8, yOff: 0.5, vIdx: 0, scale: 1.16, rotY: 0.15 },  // Massif 4: Emperor East approach cliff
      { x: -50.8,  z: -17.4, yOff: 0.9, vIdx: 2, scale: 1.34, rotY: -0.06 }, // Massif 4: Supreme Emperor Peak overhang!
      { x: -57.2,  z: -10.8, yOff: 0.3, vIdx: 1, scale: 1.12, rotY: 0.22 },  // Massif 4: Foreground framing crag
      { x: -68.0,  z: -14.8, yOff: 0.5, vIdx: 0, scale: 1.14, rotY: -0.15 }, // Massif 4: Western Cascade wall
      { x: -147.2, z: -12.6, yOff: 0.4, vIdx: 1, scale: 1.10, rotY: 0.18 },  // Massif 5: Iconic Estuary Island crag
      { x: -238.5, z: -14.2, yOff: 0.6, vIdx: 2, scale: 1.18, rotY: -0.14 }, // Massif 6: Finale Peak precipice
    ];

    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      const localPeaks = filterPeaksForXRange(MAIN_RANGE_PEAKS, s.x - 6, s.x + 6);
      const baseH = sampleMainTerrainHeight(s.x, s.z, localPeaks);
      if (baseH < 2.2) continue;
      const worldY = Math.max(2.6, baseH * 0.72 + s.yOff);
      const geo = buildSeamlessCliffOverhang({
        worldX: s.x,
        worldY,
        worldZ: s.z,
        variant: s.vIdx,
        scale: s.scale,
        sampleWorldColor: (wx, wy, wz, topH, outRgb) =>
          sampleSongMineralVoxelColor(wx, wy, wz, topH, false, outRgb, false, localPeaks),
      });
      this.disposables.push(geo);
      const m = new THREE.Mesh(geo, this.mainVoxelMat);
      m.position.set(s.x, worldY, s.z);
      m.rotation.y = s.rotY;
      this.scene.add(m);
    }
  }

  /** Places all curated Song dynasty architectural landmarks & 6 unique terrain-conforming adaptive settlements */
  private populateVoxelArchitecture(): void {
    const bridgeGeo = buildVoxelCrossPavilionBridge();
    const bridgeTravelersGeo = buildBridgeTravelersGeometry();
    const pavGeo = buildVoxelOctagonalPavilion();
    const millGeo = buildVoxelWaterwheelMill();
    const monGeo = buildVoxelMountainMonastery();
    const corridorGeo = buildVoxelWatersideCorridor();
    const footbridgeGeo = buildVoxelCreekFootbridge();
    const jettyGeo = buildVoxelRiversideJetty();
    this.disposables.push(
      bridgeGeo,
      bridgeTravelersGeo,
      pavGeo,
      millGeo,
      monGeo,
      corridorGeo,
      footbridgeGeo,
      jettyGeo
    );

    const placeMesh = (
      geo: THREE.BufferGeometry,
      x: number,
      y: number,
      z: number,
      scale: number | readonly [number, number, number],
      rotY = 0
    ) => {
      const m = new THREE.Mesh(geo, this.mainVoxelMat);
      if (typeof scale === 'number') {
        m.scale.setScalar(scale);
      } else {
        m.scale.set(scale[0], scale[1], scale[2]);
      }
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      this.scene.add(m);
    };

    // Build 6 UNIQUE terrain-conforming millimeter-grade Song village compounds (ZERO repeated village boxes!)
    const adaptiveVillages: ReadonlyArray<{ x: number; z: number; seed: number; style: SongSettlementStyle }> = [
      { x: 232.0,  z: -6.2, seed: 101, style: 'opening' },      // Massif 1: 卷首初入茅茨
      { x: 141.5,  z: -6.4, seed: 202, style: 'eastValley' },   // Massif 2: 东段溪谷村落
      { x: 58.2,   z: -6.4, seed: 303, style: 'valleyBridge' }, // Massif 3: 负薪过桥溪村
      { x: 33.4,   z: -6.6, seed: 404, style: 'scholars' },     // Massif 3: 松下清谈雅筑
      { x: -76.5,  z: -6.4, seed: 505, style: 'mountain' },     // Massif 4: 溪山行旅山坳村舍
      { x: -144.0, z: -6.8, seed: 606, style: 'estuary' },      // Massif 5: 临水竹篱渔村
    ];

    for (let i = 0; i < adaptiveVillages.length; i++) {
      const v = adaptiveVillages[i];
      const built = buildAdaptiveSongCompound({
        centerX: v.x,
        centerZ: v.z,
        seed: v.seed,
        style: v.style,
        groundHeightAt,
      });
      this.disposables.push(built.geometry);
      const vm = new THREE.Mesh(built.geometry, this.mainVoxelMat);
      vm.position.set(built.originX, built.originY, built.originZ);
      this.scene.add(vm);
      for (let c = 0; c < built.chimneyWorldPositions.length; c++) {
        this.chimneySites.push(built.chimneyWorldPositions[c]);
      }
    }

    // --- MASSIF 1: 卷首起势与溪村港湾 (x = +255..+200) ---
    placeMesh(pavGeo, 238.6, Math.max(1.1, groundHeightAt(238.6, -8.2) - 0.14), -8.2, 0.80, -0.22);
    placeMesh(corridorGeo, 221.0, Math.max(WORLD_3D.waterY, groundHeightAt(221.0, -2.2) - 0.20), -2.2, 0.82, 0.12);
    placeMesh(footbridgeGeo, 227.0, Math.max(WORLD_3D.waterY, groundHeightAt(227.0, -4.6) - 0.06), -4.6, 0.88, 0.20);
    placeMesh(jettyGeo, 235.5, WORLD_3D.waterY + 0.05, -0.35, 0.88, -Math.PI * 0.5 + 0.16);

    // --- MASSIF 2: 东段层峦 · 飞瀑与水碓磨坊 (x = +154..+98) ---
    placeMesh(footbridgeGeo, 134.0, Math.max(WORLD_3D.waterY, groundHeightAt(134.0, -4.4) - 0.06), -4.4, 0.88, -0.14);
    placeMesh(pavGeo, 125.5, Math.max(0.7, groundHeightAt(125.5, -8.2) - 0.06), -8.2, 0.90, 0.35);
    placeMesh(millGeo, 116.5, Math.max(0.55, groundHeightAt(116.5, -6.8) + 0.08), -6.8, 0.94, -0.52);
    placeMesh(jettyGeo, 143.0, WORLD_3D.waterY + 0.05, -0.35, 0.88, -Math.PI * 0.5 - 0.12);

    // --- CHAPTER 3A: 长虹卧波 · 1:1故宫真十字抱厦亭桥与桥上行旅 (x = +84.0) ---
    placeMesh(bridgeGeo, 84.0, WORLD_3D.waterY, -2.2, [1.0, 0.90, 0.88], 0.0);
    placeMesh(bridgeTravelersGeo, 84.0, WORLD_3D.waterY, -2.2, 1.0, 0.0);

    // --- MASSIF 3: 中东连绵奇峰 · 负薪过桥与松下清谈 (x = +70..+15) ---
    placeMesh(footbridgeGeo, 52.5, Math.max(WORLD_3D.waterY, groundHeightAt(52.5, -4.6) - 0.06), -4.6, 0.88, 0.18);
    placeMesh(pavGeo, 41.0, Math.max(1.1, groundHeightAt(41.0, -9.6) - 0.05), -9.6, 0.84, 0.28);
    placeMesh(corridorGeo, 21.5, Math.max(WORLD_3D.waterY, groundHeightAt(21.5, -2.2) - 0.20), -2.2, 0.82, -0.10);
    placeMesh(jettyGeo, 34.5, WORLD_3D.waterY + 0.05, -0.40, 0.88, -Math.PI * 0.5 + 0.12);

    // --- MASSIF 4: 千仞主峰与吊脚山阿禅寺 (x = -18..-92) ---
    placeMesh(corridorGeo, -24.5, Math.max(WORLD_3D.waterY, groundHeightAt(-24.5, -2.2) - 0.20), -2.2, 0.82, 0.12);
    placeMesh(pavGeo, -35.5, Math.max(0.85, groundHeightAt(-35.5, -9.2) - 0.28), -9.2, 0.80, -0.24);
    placeMesh(monGeo, -47.5, Math.max(1.85, groundHeightAt(-47.5, -9.4) - 0.22), -9.4, 0.78, -0.14);
    placeMesh(footbridgeGeo, -70.5, Math.max(WORLD_3D.waterY, groundHeightAt(-70.5, -4.5) - 0.06), -4.5, 0.88, -0.16);

    // --- MASSIF 5: 烟波阔水 · 孤屿奇峰与临水渔村 (x = -100..-170) ---
    placeMesh(pavGeo, -117.5, Math.max(0.9, groundHeightAt(-117.5, -9.0) - 0.05), -9.0, 0.84, 0.22);
    placeMesh(corridorGeo, -131.5, Math.max(WORLD_3D.waterY, groundHeightAt(-131.5, -2.2) - 0.20), -2.2, 0.82, -0.14);
    placeMesh(pavGeo, -149.2, Math.max(0.35, groundHeightAt(-149.2, -5.8) - 0.06), -5.8, 0.86, 0.14);
    placeMesh(footbridgeGeo, -157.5, Math.max(WORLD_3D.waterY, groundHeightAt(-157.5, -4.4) - 0.06), -4.4, 0.88, -0.16);
    placeMesh(jettyGeo, -145.5, WORLD_3D.waterY + 0.05, -0.45, 0.88, -Math.PI * 0.5 - 0.15);

    // --- MASSIF 6: 沧溟收卷 · 孤峰与曲桥小亭 (x = -216..-252) ---
    placeMesh(footbridgeGeo, -220.0, Math.max(WORLD_3D.waterY, groundHeightAt(-220.0, -4.5) - 0.06), -4.5, 0.86, 0.14);
    placeMesh(pavGeo, -228.0, Math.max(0.45, groundHeightAt(-228.0, -7.5) - 0.06), -7.5, 0.88, -0.12);
  }

  private populateVoxelBoats(): void {
    const skiffGeo = buildVoxelFishingSkiff();
    const sailGeo = buildVoxelSailFerry();
    this.disposables.push(skiffGeo, sailGeo);

    const placements: ReadonlyArray<{ x: number; z: number; amp: number; speed: number; dir: number; isSail?: boolean }> = [
      { x: 242.0, z: 1.4,  amp: 2.4, speed: 0.13, dir: -1 },
      { x: 224.0, z: 1.8,  amp: 2.6, speed: 0.11, dir: 1 },
      { x: 195.0, z: -4.2, amp: 4.2, speed: 0.08, dir: -1, isSail: true }, // Open Bay 1 Song Sail Ferry (远浦归帆)
      { x: 189.0, z: -1.6, amp: 3.6, speed: 0.09, dir: -1 },
      { x: 174.0, z: -3.2, amp: 3.8, speed: 0.08, dir: 1,  isSail: true }, // Open Bay 1 Sail Ferry
      { x: 171.0, z: 0.8,  amp: 3.4, speed: 0.10, dir: 1 },
      { x: 136.0, z: 1.2,  amp: 2.4, speed: 0.12, dir: -1 },
      { x: 106.0, z: 1.6,  amp: 2.5, speed: 0.11, dir: 1 },
      { x: 90.4,  z: 2.8,  amp: 0.5, speed: 0.06, dir: -1, isSail: true }, // Moored Song cargo boat in water east of bridge (macro_bridge.jpg)
      { x: 87.2,  z: 3.4,  amp: 1.8, speed: 0.12, dir: -1 },               // Skiff east of Cross-Pavilion Bridge
      { x: 80.2,  z: 3.5,  amp: 1.8, speed: 0.10, dir: 1 },                // Skiff west of Cross-Pavilion Bridge
      { x: 77.6,  z: 2.9,  amp: 0.5, speed: 0.06, dir: 1,  isSail: true }, // Moored Song cargo boat in water west of bridge (macro_bridge.jpg)
      { x: 52.0,  z: 1.4,  amp: 2.6, speed: 0.12, dir: -1 },
      { x: 26.0,  z: 1.0,  amp: 2.8, speed: 0.11, dir: 1 },
      { x: 4.0,   z: -0.6, amp: 3.5, speed: 0.09, dir: -1 }, // Open Bay 2
      { x: -2.0,  z: -4.5, amp: 4.0, speed: 0.08, dir: 1,  isSail: true }, // Open Bay 2 Song Sail Ferry
      { x: -12.0, z: 1.5,  amp: 3.0, speed: 0.10, dir: 1 },
      { x: -49.0, z: 1.4,  amp: 2.8, speed: 0.12, dir: -1 }, // Beneath Supreme Emperor Peak
      { x: -84.0, z: 1.2,  amp: 2.6, speed: 0.11, dir: 1 },
      { x: -128.0, z: 1.0, amp: 3.0, speed: 0.10, dir: -1 }, // Estuary entrance (独钓寒江)
      { x: -148.5, z: 0.7, amp: 2.8, speed: 0.11, dir: 1 },  // Estuary village (江天渔唱)
      { x: -182.0, z: -4.4, amp: 4.2, speed: 0.08, dir: -1, isSail: true }, // Open Bay 3 Sail Ferry (远浦归帆)
      { x: -188.0, z: -1.4, amp: 3.8, speed: 0.09, dir: -1 },
      { x: -200.0, z: -3.2, amp: 3.8, speed: 0.08, dir: 1,  isSail: true }, // Open Bay 3 Sail Ferry
      { x: -206.0, z: 1.2, amp: 3.4, speed: 0.10, dir: 1 },
      { x: -234.0, z: 1.4, amp: 2.4, speed: 0.09, dir: 1 },  // Finale Coda skiff
    ];

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      const mesh = new THREE.Mesh(p.isSail ? sailGeo : skiffGeo, this.mainVoxelMat);
      mesh.scale.setScalar(p.isSail ? 0.86 : 0.82);
      mesh.position.set(p.x, WORLD_3D.waterY + 0.04, p.z);
      mesh.rotation.y = p.dir < 0 ? 0 : Math.PI;
      this.scene.add(mesh);
      this.boats.push({
        mesh,
        baseX: p.x,
        baseZ: p.z,
        driftAmp: p.amp,
        speed: p.speed,
        phase: i * 1.7,
        dir: p.dir,
      });
    }
  }

  private populateVoxelCranes(): void {
    const craneGeo = buildVoxelCrane();
    this.disposables.push(craneGeo);

    const flockCenters = [235, 178, 126, 68, 22, -46, -124, -188, -234];
    for (let i = 0; i < 18; i++) {
      const cx = flockCenters[Math.floor(i / 2) % flockCenters.length];
      const baseX = cx - (i % 2) * 2.4;
      const mesh = new THREE.Mesh(craneGeo, this.mainVoxelMat);
      const scale = 0.72 + (i % 2) * 0.18;
      mesh.scale.setScalar(scale);
      const baseY = 11.0 + (i % 3) * 1.2;
      const baseZ = -12.0 - (i % 2) * 3.2;
      mesh.position.set(baseX, baseY, baseZ);
      this.scene.add(mesh);
      this.cranes.push({
        mesh,
        baseX,
        baseY,
        baseZ,
        speed: 0.42 + (i % 3) * 0.07,
        phase: i * 1.3,
        scale,
      });
    }
  }

  /** Delicate feather-soft antique-silk vapor wisps hovering at the 3 cascade impact ledges (ZERO blocky white cubes!) */
  private buildWaterfallMistSystem(): THREE.InstancedMesh {
    const rand = seededRand(8801);
    const perSite = 14;
    const totalCount = perSite * WATERFALL_SITES.length;
    const cubeGeo = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(cubeGeo);

    const mesh = new THREE.InstancedMesh(cubeGeo, this.waterfallMistMat, totalCount);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;

    const col = new THREE.Color();
    let idx = 0;
    for (let s = 0; s < WATERFALL_SITES.length; s++) {
      for (let i = 0; i < perSite; i++) {
        const tier = i < 4 ? 0 : i < 9 ? 1 : 2;
        this.waterfallMistPuffs.push({
          siteIdx: s,
          tier,
          xOff: (rand() - 0.5) * (tier === 0 ? 1.8 : tier === 1 ? 2.4 : 2.9),
          phase: rand(),
          speed: 0.16 + rand() * 0.10,
          size: 0.34 + rand() * 0.24,
        });
        col.setRGB(0.68, 0.58, 0.38);
        mesh.setColorAt(idx++, col);
      }
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  /** Ethereal feather-soft golden-silk valley mist puffs (山腰轻岚 — uSoftMist=1.0, zero flat bricks!) */
  private buildVoxelCloudSystem(isSoftwareGl: boolean): THREE.InstancedMesh {
    const rand = seededRand(9902);
    const cubeGeo = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(cubeGeo);

    const clusters = [
      { x: 244, y: 5.6, z: -15.5, count: 22, spanX: 12 },
      { x: 214, y: 6.8, z: -22.5, count: 20, spanX: 14 },
      { x: 178, y: 4.6, z: -20.0, count: 24, spanX: 16 },
      { x: 138, y: 7.6, z: -21.5, count: 24, spanX: 14 },
      { x: 114, y: 8.4, z: -23.0, count: 24, spanX: 13 },
      { x: 84,  y: 5.6, z: -22.0, count: 26, spanX: 16 },
      { x: 54,  y: 8.0, z: -21.0, count: 24, spanX: 14 },
      { x: 24,  y: 6.2, z: -18.5, count: 22, spanX: 13 },
      { x: -2,  y: 4.8, z: -20.5, count: 24, spanX: 16 },
      { x: -46, y: 6.4, z: -15.4, count: 28, spanX: 15 },
      { x: -56, y: 10.2, z: -25.0, count: 28, spanX: 16 },
      { x: -82, y: 7.4, z: -21.5, count: 24, spanX: 14 },
      { x: -116, y: 6.2, z: -20.0, count: 24, spanX: 14 },
      { x: -148, y: 5.2, z: -18.0, count: 24, spanX: 14 },
      { x: -192, y: 4.8, z: -22.0, count: 24, spanX: 16 },
      { x: -238, y: 6.4, z: -20.0, count: 24, spanX: 13 },
    ];

    const scaleCount = isSoftwareGl ? 0.72 : 1.0;
    for (let c = 0; c < clusters.length; c++) {
      const cl = clusters[c];
      const n = Math.max(10, Math.round(cl.count * scaleCount));
      for (let i = 0; i < n; i++) {
        const frac = (i / Math.max(1, n - 1)) * 2 - 1;
        this.cloudVoxels.push({
          baseX: cl.x + frac * cl.spanX * 0.5 + (rand() - 0.5) * 1.2,
          baseY: cl.y + (1 - frac * frac) * 0.65 + (rand() - 0.5) * 0.45,
          baseZ: cl.z + (rand() - 0.5) * 2.2,
          sx: 1.55 + (1 - Math.abs(frac)) * 1.45 + rand() * 0.55,
          sy: 0.24 + (1 - Math.abs(frac)) * 0.22 + rand() * 0.08,
          sz: 0.85 + rand() * 0.55,
          driftSpeed: 0.14 + rand() * 0.10,
          phase: rand() * Math.PI * 2,
        });
      }
    }

    const mesh = new THREE.InstancedMesh(cubeGeo, this.cloudMat, this.cloudVoxels.length);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;

    const col = new THREE.Color();
    for (let i = 0; i < this.cloudVoxels.length; i++) {
      const shade = 0.94 + rand() * 0.10;
      col.setRGB(0.70 * shade, 0.56 * shade, 0.30 * shade);
      mesh.setColorAt(i, col);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  /** Delicate rising pale-ivory voxel hearth smoke wisps (屋舍炊烟) curling gently above Song village chimneys */
  private buildHearthSmokeSystem(): THREE.InstancedMesh {
    const rand = seededRand(7741);
    const perChimney = 10;
    for (let s = 0; s < this.chimneySites.length; s++) {
      const [cx, cy, cz] = this.chimneySites[s];
      for (let i = 0; i < perChimney; i++) {
        this.smokeVoxels.push({
          baseX: cx,
          baseY: cy,
          baseZ: cz,
          phase: i / perChimney + rand() * 0.1,
          speed: 0.14 + rand() * 0.05,
          size: 0.055 + rand() * 0.032,
          driftDir: rand() < 0.5 ? -1 : 1,
        });
      }
    }

    const cubeGeo = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(cubeGeo);
    const count = Math.max(1, this.smokeVoxels.length);
    const mesh = new THREE.InstancedMesh(cubeGeo, this.smokeMat, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;

    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const shade = 0.88 + (i % 4) * 0.04;
      col.setRGB(0.68 * shade, 0.62 * shade, 0.48 * shade);
      mesh.setColorAt(i, col);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  public setViewportAspect(aspect: number): void {
    const safeAspect = Math.max(0.4, aspect);
    this.camera.aspect = safeAspect;
    this.camera.updateProjectionMatrix();
    this.reflCamera.aspect = safeAspect;
    this.reflCamera.updateProjectionMatrix();
  }

  /**
   * Renders the real-time mirrored planar river reflection into a half-resolution 2-attachment MRT
   * (`reflectionMrt`) matching all WebGL2 shaders with zero framebuffer attachment mismatch warnings.
   */
  public renderReflection(renderer: THREE.WebGLRenderer): void {
    const camPos = this.camera.position;
    this.reflCamera.position.set(camPos.x, -camPos.y, camPos.z);
    this.reflCamera.up.set(0, 1, 0);
    this.reflCamera.lookAt(this.smoothLookX, -this.smoothLookY, this.smoothLookZ);
    this.reflCamera.fov = Math.min(70, this.camera.fov + 15.0);
    this.reflCamera.aspect = this.camera.aspect;
    this.reflCamera.updateProjectionMatrix();
    this.reflCamera.updateMatrixWorld();

    this.reflMatrix.multiplyMatrices(this.reflCamera.projectionMatrix, this.reflCamera.matrixWorldInverse);
    this.waterMat.uniforms.uHasReflection.value = 1.0;

    // Temporarily hide water plane, activate y < 0 clip discard, and point camera uniforms to mirrored virtual eye
    this.waterMesh.visible = false;
    this.skyDome.position.copy(this.reflCamera.position);
    this.mainVoxelMat.uniforms.uReflectionPass.value = 1.0;
    this.farVoxelMat.uniforms.uReflectionPass.value = 1.0;
    this.waterfallRibbonMat.uniforms.uReflectionPass.value = 1.0;
    this.waterfallMistMat.uniforms.uReflectionPass.value = 1.0;
    this.cloudMat.uniforms.uReflectionPass.value = 1.0;
    this.smokeMat.uniforms.uReflectionPass.value = 1.0;
    this.mainVoxelMat.uniforms.uCameraPos.value = this.reflCamera.position;
    this.farVoxelMat.uniforms.uCameraPos.value = this.reflCamera.position;

    renderer.setRenderTarget(this.reflectionMrt);
    renderer.autoClear = true;
    renderer.clear(true, true, false);
    renderer.render(this.scene, this.reflCamera);

    // Restore main eye uniforms & water visibility cleanly
    this.waterMesh.visible = true;
    this.skyDome.position.copy(this.camera.position);
    this.mainVoxelMat.uniforms.uReflectionPass.value = 0.0;
    this.farVoxelMat.uniforms.uReflectionPass.value = 0.0;
    this.waterfallRibbonMat.uniforms.uReflectionPass.value = 0.0;
    this.waterfallMistMat.uniforms.uReflectionPass.value = 0.0;
    this.cloudMat.uniforms.uReflectionPass.value = 0.0;
    this.smokeMat.uniforms.uReflectionPass.value = 0.0;
    this.mainVoxelMat.uniforms.uCameraPos.value = this.camera.position;
    this.farVoxelMat.uniforms.uCameraPos.value = this.camera.position;
  }

  /** Raycasts screen NDC directly onto the 3D river surface to spawn physical 3D circular wave ripples */
  public triggerWaterRippleAtNdc(ndcX: number, ndcY: number): boolean {
    this._ndcVec.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._ndcVec, this.camera);
    if (this._raycaster.ray.intersectPlane(this._waterPlane, this._hitPoint)) {
      this._rippleOrigin.set(this._hitPoint.x, this._hitPoint.z, 0.0);
      this.rippleActive = 1.0;
      return true;
    }
    return false;
  }

  public update(params: World3DUpdateParams): void {
    const dt = Math.max(0.001, Math.min(0.16, params.dtSec));
    const dampAlpha = 1 - Math.exp(-dt * 5.2);

    // 1) Genuine 3D Perspective Camera choreographed by Guo Xi Four Realms + gaze 3D parallax + Mustard-Seed dive
    const targetX = progressToWorldX(params.scrollProgress);
    const gx = evaluateGuoXiSpline(params.scrollProgress);

    const emperorHeadroom = Math.exp(-Math.pow((params.scrollProgress - 0.604) / 0.085, 2.0));
    const baseCamY = 8.6 + gx.yOffset * 6.5 + emperorHeadroom * 0.7;
    const baseCamZ = 25.2 + (gx.zDepth - 3.2) * 3.8 + emperorHeadroom * 2.4 + params.zoomOffset * 5.0;
    const clampedZ = Math.max(12.0, Math.min(34.0, baseCamZ));

    const breathAmp = params.reducedMotion ? 0 : 0.16;
    const breathY = Math.sin(params.elapsedTime * ((Math.PI * 2) / 7.0)) * breathAmp;

    const parallaxX = params.reducedMotion ? 0 : params.gazeX * 3.4 * (1 - params.diveFactor * 0.55);
    const parallaxY = params.reducedMotion ? 0 : params.gazeY * 1.45 * (1 - params.diveFactor * 0.55);

    const diveShiftX = params.diveNdcX * 9.5 * params.diveFactor;
    const diveShiftY = params.diveNdcY * 3.6 * params.diveFactor;

    const desiredCamX = targetX + parallaxX + diveShiftX;
    const desiredCamY = Math.max(2.6, baseCamY + parallaxY - params.diveFactor * 3.4 + diveShiftY + breathY);
    const desiredCamZ = Math.max(7.5, clampedZ - params.diveFactor * 11.8);

    const desiredLookX = targetX + diveShiftX * 1.05 - parallaxX * 0.25;
    const desiredLookY = Math.max(1.6, 5.2 + gx.pitchRad * 14.0 + emperorHeadroom * 1.15 + diveShiftY * 0.9 - params.diveFactor * 1.5);
    const desiredLookZ = -10.5 - params.diveFactor * 2.0;
    const desiredFov = Math.max(29, Math.min(44, 39.0 - params.diveFactor * 6.5));

    this.smoothCamX += (desiredCamX - this.smoothCamX) * dampAlpha;
    this.smoothCamY += (desiredCamY - this.smoothCamY) * dampAlpha;
    this.smoothCamZ += (desiredCamZ - this.smoothCamZ) * dampAlpha;
    this.smoothLookX += (desiredLookX - this.smoothLookX) * dampAlpha;
    this.smoothLookY += (desiredLookY - this.smoothLookY) * dampAlpha;
    this.smoothLookZ += (desiredLookZ - this.smoothLookZ) * dampAlpha;
    this.smoothFov += (desiredFov - this.smoothFov) * dampAlpha;

    if (Math.abs(this.camera.fov - this.smoothFov) > 0.02) {
      this.camera.fov = this.smoothFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(this.smoothCamX, this.smoothCamY, this.smoothCamZ);
    this.camera.lookAt(this.smoothLookX, this.smoothLookY, this.smoothLookZ);
    this.skyDome.position.copy(this.camera.position);
    // Track camera X seamlessly on the world-space silk river mesh across the full 11.9-meter scroll
    this.waterMesh.position.x = this.smoothCamX;

    // 1b) Stream spatial voxel tiles seamlessly around the camera window
    this.ensureStreamedTilesAround(this.smoothCamX, false);

    // 2) Circadian Northern Song Silk Atmosphere Palette (晓 / 午 / 暮 / 夜)
    this.updateCircadianPalette(params.timeOfDay, params.nightLamp, params.weatherMoisture);
    this._sunDir.set(params.sunDir[0], Math.max(0.22, params.sunDir[1]), params.sunDir[2]).normalize();

    if (this.rippleActive > 0.005) {
      this._rippleOrigin.z += dt;
      if (this._rippleOrigin.z > 5.0) {
        this.rippleActive = 0;
      }
    }

    // 3) Sync Shader Uniforms (Zero-GC)
    this.skyMat.uniforms.uTime.value = params.elapsedTime;
    this.skyMat.uniforms.uNightLamp.value = params.nightLamp;
    this.skyMat.uniforms.uWeatherMoisture.value = params.weatherMoisture;

    for (const vm of [this.mainVoxelMat, this.farVoxelMat]) {
      vm.uniforms.uTime.value = params.elapsedTime;
      vm.uniforms.uNightLamp.value = params.nightLamp;
      vm.uniforms.uWeatherMoisture.value = params.weatherMoisture;
      vm.uniforms.uPigmentState.value = params.pigmentState;
    }

    this.waterMat.uniforms.uTime.value = params.elapsedTime;
    this.waterMat.uniforms.uNightLamp.value = params.nightLamp;
    this.waterMat.uniforms.uWeatherMoisture.value = params.weatherMoisture;
    this.waterMat.uniforms.uRippleActive.value = this.rippleActive;

    this.waterfallRibbonMat.uniforms.uTime.value = params.elapsedTime;
    this.waterfallRibbonMat.uniforms.uNightLamp.value = params.nightLamp;
    this.waterfallRibbonMat.uniforms.uWeatherMoisture.value = params.weatherMoisture;

    this.waterfallMistMat.uniforms.uNightLamp.value = params.nightLamp;
    this.waterfallMistMat.uniforms.uWeatherMoisture.value = params.weatherMoisture;

    this.cloudMat.uniforms.uNightLamp.value = params.nightLamp;
    this.cloudMat.uniforms.uWeatherMoisture.value = params.weatherMoisture;
    this.cloudMat.uniforms.uOpacity.value = Math.min(0.46, 0.24 + params.weatherMoisture * 0.24);

    this.smokeMat.uniforms.uNightLamp.value = params.nightLamp;
    this.smokeMat.uniforms.uWeatherMoisture.value = params.weatherMoisture;

    // 4) Animate Voxel Fishing Skiffs, Soaring Voxel Cranes, Soft Cascade Mist, Drifting Clouds & Hearth Smoke
    const animT = params.reducedMotion ? 0.5 : params.elapsedTime;

    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      const t = animT * b.speed + b.phase;
      b.mesh.position.x = b.baseX + Math.sin(t) * b.driftAmp;
      b.mesh.position.y = WORLD_3D.waterY + 0.04 + Math.sin(animT * 1.4 + b.phase) * 0.032;
      b.mesh.rotation.z = Math.sin(animT * 1.1 + b.phase) * 0.028;
      b.mesh.rotation.y = Math.cos(t) * b.dir >= 0 ? Math.PI : 0;
    }

    for (let i = 0; i < this.cranes.length; i++) {
      const c = this.cranes[i];
      const t = animT * c.speed + c.phase;
      c.mesh.position.set(
        c.baseX + Math.sin(t * 0.35) * 6.2,
        c.baseY + Math.sin(t * 1.2) * 0.45,
        c.baseZ + Math.cos(t * 0.35) * 2.2
      );
      c.mesh.rotation.set(0, Math.cos(t * 0.35) > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, Math.sin(t * 3.6) * 0.18);
    }

    // Animate delicate silk mist wisps hovering gently over the 3 stepped waterfall plunge pools
    for (let i = 0; i < this.waterfallMistPuffs.length; i++) {
      const mp = this.waterfallMistPuffs[i];
      const site = WATERFALL_SITES[mp.siteIdx];
      const spanY = site.yTop - site.yBot;
      const frac = (mp.phase + animT * mp.speed) % 1.0;
      const tierY = mp.tier === 0 ? site.yBot + spanY * 0.46 : mp.tier === 1 ? site.yBot + spanY * 0.15 : Math.max(0.18, site.yBot - 0.1);
      const tierZ = mp.tier === 0 ? site.zTop + (site.zBot - site.zTop) * 0.45 : mp.tier === 1 ? site.zBot : site.zBot + 2.2;
      const env = Math.sin(frac * Math.PI);
      const s = mp.size * (0.75 + env * 1.1);
      this._dummy.position.set(
        site.x + mp.xOff + Math.sin(animT * 0.8 + i) * 0.25,
        tierY + frac * 0.85,
        tierZ + Math.cos(animT * 0.7 + i) * 0.35
      );
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(s * 2.2, s * 0.55, s * 1.4);
      this._dummy.updateMatrix();
      this.waterfallMistMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.waterfallMistMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.cloudVoxels.length; i++) {
      const cv = this.cloudVoxels[i];
      const driftX = Math.sin(animT * 0.14 * cv.driftSpeed + cv.phase) * 1.8;
      const bobY = Math.cos(animT * 0.25 + cv.phase) * 0.12;
      this._dummy.position.set(cv.baseX + driftX, cv.baseY + bobY, cv.baseZ);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(cv.sx, cv.sy, cv.sz);
      this._dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.smokeVoxels.length; i++) {
      const sv = this.smokeVoxels[i];
      const frac = (sv.phase + animT * sv.speed) % 1.0;
      const sway = Math.sin(frac * 5.2 + i) * 0.14 * frac - frac * 0.42;
      const py = sv.baseY + frac * 2.1;
      const env = Math.sin(frac * Math.PI);
      const s = sv.size * (0.7 + frac * 1.45) * env;
      this._dummy.position.set(sv.baseX + sway, py, sv.baseZ + Math.cos(frac * 4.0 + i) * 0.08 * sv.driftDir);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(s * 1.25, s * 0.9, s);
      this._dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  private updateCircadianPalette(timeOfDay: number, nightLamp: number, moisture: number): void {
    // 1:1 Palace Museum 《千里江山图》 exact measured warm antique golden-silk & tranquil olive-celadon river
    let fogR = 0.415, fogG = 0.308, fogB = 0.122;
    let topR = 0.245, topG = 0.205, topB = 0.088;
    let watR = 0.155, watG = 0.198, watB = 0.092;

    if (timeOfDay > 0.38 && timeOfDay < 0.66) {
      const k = 1 - Math.abs(timeOfDay - 0.50) / 0.16;
      fogR += 0.035 * k; fogG += 0.035 * k; fogB += 0.025 * k;
      topR += 0.030 * k; topG += 0.030 * k; topB += 0.020 * k;
    } else if (timeOfDay >= 0.62 && timeOfDay < 0.88) {
      const k = Math.sin(((timeOfDay - 0.62) / 0.26) * Math.PI);
      fogR = fogR * (1 - k) + 0.58 * k;
      fogG = fogG * (1 - k) + 0.35 * k;
      fogB = fogB * (1 - k) + 0.155 * k;
      topR = topR * (1 - k) + 0.38 * k;
      topG = topG * (1 - k) + 0.24 * k;
      topB = topB * (1 - k) + 0.125 * k;
      watR = watR * (1 - k) + 0.26 * k;
      watG = watG * (1 - k) + 0.22 * k;
      watB = watB * (1 - k) + 0.12 * k;
    }

    if (nightLamp > 0.001) {
      fogR = fogR * (1 - nightLamp) + 0.11 * nightLamp;
      fogG = fogG * (1 - nightLamp) + 0.17 * nightLamp;
      fogB = fogB * (1 - nightLamp) + 0.25 * nightLamp;
      topR = topR * (1 - nightLamp) + 0.048 * nightLamp;
      topG = topG * (1 - nightLamp) + 0.082 * nightLamp;
      topB = topB * (1 - nightLamp) + 0.145 * nightLamp;
      watR = watR * (1 - nightLamp) + 0.068 * nightLamp;
      watG = watG * (1 - nightLamp) + 0.115 * nightLamp;
      watB = watB * (1 - nightLamp) + 0.185 * nightLamp;
    }

    const mistDesat = Math.max(0, Math.min(1, (moisture - 0.2) * 0.7)) * 0.22;
    const avgFog = (fogR + fogG + fogB) / 3;
    fogR = fogR * (1 - mistDesat) + avgFog * mistDesat;
    fogG = fogG * (1 - mistDesat) + (avgFog * 1.02) * mistDesat;
    fogB = fogB * (1 - mistDesat) + (avgFog * 1.04) * mistDesat;

    this._fogColor.setRGB(fogR, fogG, fogB);
    this._skyTopColor.setRGB(topR, topG, topB);
    this._waterBaseColor.setRGB(watR, watG, watB);
  }

  public dispose(): void {
    for (const tile of this.streamedTiles.values()) {
      this.scene.remove(tile.group);
      for (let i = 0; i < tile.geometries.length; i++) {
        tile.geometries[i].dispose();
      }
    }
    this.streamedTiles.clear();
    for (let i = 0; i < this.treeArchetypes.length; i++) {
      this.treeArchetypes[i].dispose();
    }
    for (let i = 0; i < this.shoreProps.length; i++) {
      this.shoreProps[i].dispose();
    }
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables.length = 0;
  }
}
