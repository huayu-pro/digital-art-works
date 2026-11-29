import * as THREE from 'three';
import { buildCulledVoxelGeometry, VOXEL_MAT, VoxelGrid } from './voxelEngine';
import { noise2D } from './songTerrainMath';

/**
 * Species index buckets for ecological slope & altitude placement across all 36 spatial tiles:
 * - 0..3:   Tall slender dark-ink Northern Song scholar pines (高干焦墨苍松)
 * - 4..5:   Dramatic asymmetric cliff-clinging gnarled pines (悬崖虬松)
 * - 6..10:  Tall grove deciduous & luminous pale-celadon/white-blossom double-outline trees (高干疏林/白粉夹叶)
 * - 11..14: Graceful bridge-bank weeping willows with hair-thin drooping tendrils (桥畔嫩绿垂柳)
 * - 15..17: Feathery segmented ink-jade bamboo thickets (山谷修竹丛)
 * - 18..20: Antique cinnabar-ochre & ginkgo accent trees (微赭丹枫)
 * - 21..23: Iconic Wang Ximeng multi-trunk hilltop dark-ink moss-tree clusters (山巅密簇焦墨远树)
 */
export const SONG_TREE_SPECIES = {
  PINE_START: 0,
  PINE_COUNT: 4,
  CLIFF_PINE_START: 4,
  CLIFF_PINE_COUNT: 2,
  DECIDUOUS_START: 6,
  DECIDUOUS_COUNT: 5,
  WILLOW_START: 11,
  WILLOW_COUNT: 4,
  BAMBOO_START: 15,
  BAMBOO_COUNT: 3,
  OCHRE_START: 18,
  OCHRE_COUNT: 3,
  MOSS_START: 21,
  MOSS_COUNT: 3,
  TOTAL: 24,
} as const;

// Authentic 故宫博物院《千里江山图》 razor-crisp pine-soot ink trunks & boughs (焦墨挺拔细干)
const BARK_INK: readonly [number, number, number] = [0.022, 0.018, 0.012];
const BARK_MID: readonly [number, number, number] = [0.048, 0.036, 0.022];
const BARK_WARM: readonly [number, number, number] = [0.082, 0.056, 0.032];

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Stamps a razor-slender 3D curved dark-ink branch segment (1-voxel hairline twigs to slender tapered trunks) */
function stampSlenderBranch(
  grid: VoxelGrid,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  archY: number,
  rStart: number,
  rEnd: number,
  barkCol: readonly [number, number, number]
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const steps = Math.max(8, Math.ceil(dist * 2.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bx = x0 + (x1 - x0) * t;
    const by = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * archY;
    const bz = z0 + (z1 - z0) * t;
    const rad = rStart * (1 - t) + rEnd * t;
    const shade = 0.85 + t * 0.25;
    if (rad <= 0.62) {
      // Pure 1-voxel hairline Song brush-stroke twig/trunk
      grid.set(
        Math.round(bx),
        Math.round(by),
        Math.round(bz),
        barkCol[0] * shade,
        barkCol[1] * shade,
        barkCol[2] * shade,
        VOXEL_MAT.TERRAIN,
        0
      );
    } else {
      const ir = Math.ceil(rad);
      for (let dx = -ir; dx <= ir; dx++) {
        for (let dz = -ir; dz <= ir; dz++) {
          if (dx * dx + dz * dz > rad * rad + 0.15) continue;
          grid.set(
            Math.round(bx) + dx,
            Math.round(by),
            Math.round(bz) + dz,
            barkCol[0] * shade,
            barkCol[1] * shade,
            barkCol[2] * shade,
            VOXEL_MAT.TERRAIN,
            0
          );
        }
      }
    }
  }
}

/**
 * Stamps a thin, lacy, horizontally layered Northern Song pine needle fan (松针平盘/羽扇):
 * Solid 1-2 voxel interior core (zero hidden Swiss-cheese faces!) with scalloped 7-lobe needle fringes!
 */
function stampFeatheryPineTier(
  grid: VoxelGrid,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  deepCol: readonly [number, number, number],
  hiCol: readonly [number, number, number],
  rand: () => number
): void {
  const irx = Math.ceil(rx + 1);
  const irz = Math.ceil(rz + 1);
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const icz = Math.round(cz);
  const phase = cx * 0.37 + cz * 0.51;

  for (let dx = -irx; dx <= irx; dx++) {
    for (let dz = -irz; dz <= irz; dz++) {
      const nx = dx / Math.max(1, rx);
      const nz = dz / Math.max(1, rz);
      const r2 = nx * nx + nz * nz;
      const ang = Math.atan2(dz, dx);
      // Scalloped 7-lobe radiating pine-needle fan silhouette (zero noisy Swiss-cheese interior!)
      const needleFan = 0.78 + Math.sin(ang * 7.0 + phase) * 0.16 + Math.cos(ang * 3.0 - phase) * 0.08;
      if (r2 > needleFan) continue;
      // Only break up the outermost feathery needle tips
      if (r2 > needleFan - 0.14 && rand() < 0.36) continue;

      const domeH = r2 < 0.36 ? 2 : r2 < 0.70 ? 1 : 0;
      for (let dy = 0; dy <= domeH; dy++) {
        const topBias = Math.max(0, Math.min(1, (dy / Math.max(1, domeH + 0.4)) * 0.78 + rand() * 0.24));
        const underShade = dy === 0 ? 0.74 : 1.0;
        const r = (deepCol[0] * (1 - topBias) + hiCol[0] * topBias) * underShade;
        const g = (deepCol[1] * (1 - topBias) + hiCol[1] * topBias) * underShade;
        const b = (deepCol[2] * (1 - topBias) + hiCol[2] * topBias) * underShade;
        grid.set(icx + dx, icy + dy, icz + dz, r, g, b, VOXEL_MAT.FOLIAGE, 0);
      }
    }
  }
}

/**
 * Stamps an airy, scalloped Wang Ximeng double-outline / pepper-dot leaf spray (夹叶点染 / 疏密空灵):
 * Keeps interior voxels solid so neighbor culling eliminates hidden internal faces (~10x fewer vertices!)
 * while carving organic scalloped foliage tufts around the outer silhouette!
 */
function stampLacySongFoliage(
  grid: VoxelGrid,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  deepCol: readonly [number, number, number],
  lightCol: readonly [number, number, number],
  rand: () => number,
  density = 0.56
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const icz = Math.round(cz);
  const irx = Math.ceil(rx);
  const iry = Math.ceil(ry);
  const irz = Math.ceil(rz);
  const phase = cx * 0.41 + cy * 0.29 + cz * 0.33;
  const edgeThreshold = 0.78 + (density - 0.55) * 0.32;

  for (let dy = -iry; dy <= iry; dy++) {
    for (let dz = -irz; dz <= irz; dz++) {
      for (let dx = -irx; dx <= irx; dx++) {
        const d = (dx * dx) / (rx * rx + 0.15) + (dy * dy) / (ry * ry + 0.15) + (dz * dz) / (rz * rz + 0.15);
        if (d > 1.0) continue;
        // Solid inner core for 100% neighbor face culling; organic scalloped cluster tufts on the outer shell!
        if (d > 0.62) {
          const ang = Math.atan2(dz, dx);
          const tuft = edgeThreshold + Math.sin(ang * 5.0 + phase) * 0.16 + Math.cos(dy * 1.4 - phase) * 0.08;
          if (d > tuft) continue;
          if (d > tuft - 0.10 && rand() < 0.32) continue;
        }
        const lit = Math.max(0, Math.min(1, 0.36 + (dy / Math.max(1, ry)) * 0.46 + (rand() - 0.5) * 0.30));
        const r = deepCol[0] * (1 - lit) + lightCol[0] * lit;
        const g = deepCol[1] * (1 - lit) + lightCol[1] * lit;
        const b = deepCol[2] * (1 - lit) + lightCol[2] * lit;
        grid.set(icx + dx, icy + dy, icz + dz, r, g, b, VOXEL_MAT.FOLIAGE, 0);
      }
    }
  }
}

/**
 * Builds one tall, razor-slender Northern Song scholar pine or gnarled cliff pine (vSize = 0.025):
 * Exact match to 故宫《千里江山图》 `start.jpg`: tall exposed dark-ink slender trunk + tiered feathery horizontal needle pads!
 */
function buildScholarOrCliffPine(variant: number, isCliffLeaning: boolean): THREE.BufferGeometry {
  const vSize = 0.025;
  const sx = isCliffLeaning ? 56 : 48;
  const sy = isCliffLeaning ? 56 : 80;
  const sz = 48;
  const cx = isCliffLeaning ? 14 : Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(2100 + variant * 977 + (isCliffLeaning ? 500 : 0));

  const pineDeep: readonly [number, number, number] =
    variant % 2 === 0 ? [0.012, 0.042, 0.026] : [0.016, 0.052, 0.024];
  const pineHi: readonly [number, number, number] =
    variant % 2 === 0 ? [0.054, 0.142, 0.074] : [0.078, 0.165, 0.072];

  // Tall graceful exposed lower trunk (55% clear 1-voxel dark-ink stem!)
  const trunkH = isCliffLeaning ? 32 + (variant % 2) * 5 : 50 + (variant % 3) * 6;
  const leanX = isCliffLeaning ? 18 + (variant % 2) * 5 : (rand() - 0.5) * 7;
  const leanZ = isCliffLeaning ? 6 + (variant % 2) * 3 : (rand() - 0.5) * 6;

  // Fine clasping ink roots
  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + rand() * 0.5;
    stampSlenderBranch(grid, cx, 3, cz, cx + Math.cos(ang) * 3.0, 0, cz + Math.sin(ang) * 2.6, 0.5, 0.52, 0.25, BARK_INK);
  }

  let prevX = cx;
  let prevY = 0;
  let prevZ = cz;
  const segs = 5;
  for (let s = 1; s <= segs; s++) {
    const t = s / segs;
    const sBend = Math.sin(t * Math.PI * 1.45 + variant) * (isCliffLeaning ? 2.0 : 2.4);
    const nx = cx + leanX * Math.pow(t, isCliffLeaning ? 1.25 : 0.92) + sBend;
    const ny = Math.round(trunkH * t);
    const nz = cz + leanZ * t + Math.cos(t * Math.PI * 1.25 + variant) * 1.6;
    const r0 = Math.max(0.35, 0.60 * (1 - ((s - 1) / segs) * 0.45));
    const r1 = Math.max(0.30, 0.60 * (1 - t * 0.45));
    stampSlenderBranch(grid, prevX, prevY, prevZ, nx, ny, nz, 0.5, r0, r1, BARK_INK);

    // Fine cantilevered upper limbs starting above 55% height -> airy layered Song pine fans
    if (s >= 3) {
      const boughCount = s === segs ? 4 : 3;
      for (let b = 0; b < boughCount; b++) {
        const bAng = b * 2.18 + s * 1.65 + variant * 1.1 + (isCliffLeaning ? -0.4 : 0);
        const reach = (isCliffLeaning ? 9.6 : 8.0) + rand() * 4.8 - (s === segs ? 2.0 : 0);
        const bx = nx + Math.cos(bAng) * reach + (isCliffLeaning ? 3.5 : 0);
        const by = ny + (s === segs ? 3.2 : 1.4 + rand() * 2.2);
        const bz = nz + Math.sin(bAng) * reach * 0.82;
        stampSlenderBranch(grid, nx, ny, nz, bx, by, bz, -1.0, 0.35, 0.20, BARK_INK);
        stampFeatheryPineTier(grid, bx, by + 0.8, bz, 5.4 + rand() * 2.1, 4.4 + rand() * 1.8, pineDeep, pineHi, rand);
        if (reach > 8.2) {
          stampFeatheryPineTier(
            grid,
            (nx + bx) * 0.58,
            (ny + by) * 0.58 + 0.8,
            (nz + bz) * 0.58,
            3.6 + rand() * 1.3,
            3.0 + rand() * 1.1,
            pineDeep,
            pineHi,
            rand
          );
        }
      }
    }
    prevX = nx;
    prevY = ny;
    prevZ = nz;
  }

  // Twin graceful crowning umbrella fans
  stampFeatheryPineTier(grid, prevX + (isCliffLeaning ? 2.2 : 0), prevY + 2.0, prevZ, 6.8 + rand() * 1.8, 5.6 + rand() * 1.4, pineDeep, pineHi, rand);
  stampFeatheryPineTier(grid, prevX + (isCliffLeaning ? 3.2 : (rand() - 0.5) * 2.0), prevY + 4.2, prevZ, 4.4 + rand() * 1.3, 3.8 + rand() * 1.0, pineDeep, pineHi, rand);

  // Twin companion slender pine on variant 0 for authentic Song "双松并立" (`start.jpg` center!)
  if (!isCliffLeaning && variant === 0) {
    const ox = cx - 8;
    const oz = cz + 3;
    const h2 = Math.round(trunkH * 0.80);
    stampSlenderBranch(grid, ox, 0, oz, ox - 2, h2, oz + 1, 0.8, 0.50, 0.25, BARK_INK);
    stampSlenderBranch(grid, ox - 1, Math.round(h2 * 0.72), oz + 1, ox - 7, Math.round(h2 * 0.78), oz + 2, -0.7, 0.30, 0.20, BARK_INK);
    stampFeatheryPineTier(grid, ox - 7, Math.round(h2 * 0.78) + 1, oz + 2, 4.6, 3.8, pineDeep, pineHi, rand);
    stampFeatheryPineTier(grid, ox - 2, h2 + 1, oz + 1, 5.6, 4.6, pineDeep, pineHi, rand);
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -vSize * 2.0,
    originZ: -cz * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Builds one tall slender Northern Song grove tree (高干疏林 & 白粉淡绿夹叶树, vSize = 0.025):
 * Variants 0 & 3 feature Wang Ximeng's iconic LUMINOUS PALE CELADON-WHITE spring foliage (`macro_bridge.jpg` & `macro_trees_creek.jpg`)!
 * Variants 1, 2 & 4 feature crisp dark-ink & olive-jade lacy tall-trunk broadleaf groves!
 */
function buildSongDeciduousTree(variant: number): THREE.BufferGeometry {
  const vSize = 0.025;
  const sx = 46;
  const sy = 78;
  const sz = 46;
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(3200 + variant * 613);

  const palettes: ReadonlyArray<readonly [readonly [number, number, number], readonly [number, number, number], number]> = [
    // 0: Iconic Palace Museum luminous pale-celadon & white-blossom spring tree (白粉淡绿夹叶 — `macro_bridge.jpg`!)
    [[0.205, 0.305, 0.185], [0.565, 0.615, 0.435], 0.52],
    // 1: Crisp Wang Ximeng dark-ink & antique jade tall grove broadleaf (`start.jpg`!)
    [[0.018, 0.056, 0.028], [0.095, 0.175, 0.082], 0.56],
    // 2: Olive-malachite airy Song broadleaf
    [[0.032, 0.088, 0.040], [0.145, 0.238, 0.102], 0.54],
    // 3: Mist-lit pale jade-cream spring tree (淡石绿白粉夹叶 — `macro_trees_creek.jpg`!)
    [[0.165, 0.275, 0.152], [0.465, 0.535, 0.355], 0.52],
    // 4: Deep charcoal-ink slender scholar grove tree
    [[0.015, 0.044, 0.022], [0.068, 0.138, 0.064], 0.58],
  ];
  const [deepCol, lightCol, leafDensity] = palettes[variant % palettes.length];

  // Tall clean exposed lower 1-voxel ink trunk (52% open stem!)
  const forkY = 28 + (variant % 3) * 5;
  const swayX = (rand() - 0.5) * 4.2;
  const swayZ = (rand() - 0.5) * 4.2;
  stampSlenderBranch(grid, cx, 0, cz, cx + swayX, forkY, cz + swayZ, 0.6, 0.55, 0.32, BARK_INK);

  // 5–6 fine ascending deer-antler limbs (`鹿角枝`) with sub-twigs & scalloped foliage clusters
  const limbCount = 5 + (variant % 2);
  for (let l = 0; l < limbCount; l++) {
    const ang = (l / limbCount) * Math.PI * 2 + variant * 0.72;
    const reach = 7.4 + rand() * 5.0;
    const topY = forkY + 17 + rand() * 12;
    const tx = cx + swayX + Math.cos(ang) * reach;
    const tz = cz + swayZ + Math.sin(ang) * reach;
    stampSlenderBranch(grid, cx + swayX, forkY, cz + swayZ, tx, topY, tz, 1.8, 0.32, 0.20, BARK_INK);

    const subAng = ang + (l % 2 === 0 ? 0.65 : -0.65);
    const sx1 = (cx + swayX + tx) * 0.52;
    const sy1 = (forkY + topY) * 0.52;
    const sz1 = (cz + swayZ + tz) * 0.52;
    const sx2 = sx1 + Math.cos(subAng) * 4.8;
    const sy2 = sy1 + 5.5 + rand() * 3.2;
    const sz2 = sz1 + Math.sin(subAng) * 4.8;
    stampSlenderBranch(grid, sx1, sy1, sz1, sx2, sy2, sz2, 0.9, 0.25, 0.20, BARK_INK);

    stampLacySongFoliage(grid, tx, topY + 1.6, tz, 4.9 + rand() * 1.8, 3.1 + rand() * 1.1, 4.4 + rand() * 1.5, deepCol, lightCol, rand, leafDensity);
    stampLacySongFoliage(grid, sx2, sy2 + 1.0, sz2, 3.8 + rand() * 1.3, 2.5 + rand() * 0.9, 3.5 + rand() * 1.2, deepCol, lightCol, rand, leafDensity * 0.94);
  }

  stampLacySongFoliage(grid, cx + swayX, forkY + 27, cz + swayZ, 5.6, 3.5, 5.1, deepCol, lightCol, rand, leafDensity);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -vSize * 2.0,
    originZ: -cz * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Builds one graceful lakeside Song weeping willow (桥畔嫩绿垂柳, vSize = 0.025):
 * Direct 1:1 match to `macro_bridge.jpg` flanking BOTH Cross-Pavilion Bridge abutments!
 * Slender leaning dark-ink trunk + 18–22 hair-thin cascading pale lime-celadon silk curtains!
 */
function buildSongWeepingWillow(variant: number): THREE.BufferGeometry {
  const vSize = 0.025;
  const sx = 54;
  const sy = 70;
  const sz = 50;
  const cx = Math.floor(sx / 2) - 4;
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(4300 + variant * 733);

  const willowDark: readonly [number, number, number] = [0.095, 0.188, 0.068];
  const willowBright: readonly [number, number, number] = [0.295, 0.398, 0.148];

  const crownX = cx + 8 + (variant % 2) * 3;
  const crownY = 36 + (variant % 2) * 5;
  const crownZ = cz + (rand() - 0.5) * 4;
  stampSlenderBranch(grid, cx, 0, cz, crownX, crownY, crownZ, 3.0, 0.62, 0.32, BARK_INK);

  stampLacySongFoliage(grid, crownX, crownY + 6, crownZ, 5.9, 3.3, 5.3, willowDark, willowBright, rand, 0.52);

  const limbs = 6;
  for (let l = 0; l < limbs; l++) {
    const ang = (l / limbs) * Math.PI * 2 + variant * 0.5;
    const reach = 8.6 + rand() * 4.6;
    const lx = crownX + Math.cos(ang) * reach;
    const ly = crownY + 8 + rand() * 5;
    const lz = crownZ + Math.sin(ang) * reach * 0.85;
    stampSlenderBranch(grid, crownX, crownY, crownZ, lx, ly, lz, 3.6, 0.30, 0.20, BARK_MID);
    stampLacySongFoliage(grid, lx, ly + 1.0, lz, 4.0, 2.4, 3.6, willowDark, willowBright, rand, 0.50);

    const strands = 3 + (l % 2);
    for (let st = 0; st < strands; st++) {
      const sa = rand() * Math.PI * 2;
      const sr = 1.0 + rand() * 4.0;
      const fx = Math.round(lx + Math.cos(sa) * sr);
      const fz = Math.round(lz + Math.sin(sa) * sr);
      const dropLen = 18 + Math.floor(rand() * 17);
      const driftX = (rand() - 0.18) * 2.4;
      for (let d = 0; d < dropLen; d++) {
        const t = d / dropLen;
        const wy = Math.round(ly + 1 - d);
        if (wy < 4) break;
        if (t > 0.78 && rand() < (t - 0.72) * 1.4) continue;
        const wx = Math.round(fx + driftX * t * t);
        const colT = 0.28 + (1 - t) * 0.52 + rand() * 0.22;
        grid.set(
          wx,
          wy,
          fz,
          willowDark[0] * (1 - colT) + willowBright[0] * colT,
          willowDark[1] * (1 - colT) + willowBright[1] * colT,
          willowDark[2] * (1 - colT) + willowBright[2] * colT,
          VOXEL_MAT.FOLIAGE,
          0
        );
      }
    }
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -vSize * 2.0,
    originZ: -cz * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Builds one feathery segmented ink-jade Song bamboo thicket (山谷修竹丛, vSize = 0.025):
 * Direct match to `macro_waterfall_village.jpg` valley bamboo grove — 9–11 swaying culms & crisp `个字点` sprays!
 */
function buildSongBambooThicket(variant: number): THREE.BufferGeometry {
  const vSize = 0.025;
  const sx = 38;
  const sy = 76;
  const sz = 38;
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(5400 + variant * 521);

  const culmCol: readonly [number, number, number] = [0.052, 0.132, 0.054];
  const nodeCol: readonly [number, number, number] = [0.132, 0.228, 0.095];
  const leafDark: readonly [number, number, number] = [0.022, 0.088, 0.042];
  const leafHi: readonly [number, number, number] = [0.118, 0.242, 0.105];

  const culmCount = 9 + (variant % 3);
  for (let c = 0; c < culmCount; c++) {
    const ang = (c / culmCount) * Math.PI * 2 + rand() * 0.45;
    const rad = c === 0 ? 0.5 : 2.2 + rand() * 5.5;
    const bx = cx + Math.cos(ang) * rad;
    const bz = cz + Math.sin(ang) * rad;
    const h = 44 + Math.floor(rand() * 24);
    const leanX = Math.cos(ang) * (4.2 + rand() * 4.5);
    const leanZ = Math.sin(ang) * (4.2 + rand() * 4.5);

    for (let y = 0; y <= h; y++) {
      const t = y / h;
      const curve = t * t;
      const x = Math.round(bx + leanX * curve);
      const z = Math.round(bz + leanZ * curve);
      const isNode = y > 0 && y % 6 === 0;
      const col = isNode ? nodeCol : culmCol;
      grid.set(x, y, z, col[0], col[1], col[2], VOXEL_MAT.FOLIAGE, 0);

      if (t > 0.44 && (y % 5 === 0 || y === h)) {
        const sprays = y === h ? 4 : 2;
        for (let sp = 0; sp < sprays; sp++) {
          const sa = ang + (sp - 0.8) * 1.55 + rand() * 0.6;
          const len = 3 + Math.floor(rand() * 3);
          for (let k = 1; k <= len; k++) {
            const lx = Math.round(x + Math.cos(sa) * k);
            const ly = Math.round(y + (k <= 1 ? 1 : 0) - (k > 3 ? 1 : 0));
            const lz = Math.round(z + Math.sin(sa) * k);
            const hi = k / len;
            grid.set(
              lx,
              ly,
              lz,
              leafDark[0] * (1 - hi) + leafHi[0] * hi,
              leafDark[1] * (1 - hi) + leafHi[1] * hi,
              leafDark[2] * (1 - hi) + leafHi[2] * hi,
              VOXEL_MAT.FOLIAGE,
              0
            );
          }
        }
      }
    }
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -vSize * 2.0,
    originZ: -cz * vSize,
    skipBottomAtY0: true,
  });
}

/** Builds one subdued antique cinnabar-rust / mineral-ochre Palace Museum accent tree (微赭丹枫, vSize = 0.025) */
function buildAntiqueOchreTree(variant: number): THREE.BufferGeometry {
  const vSize = 0.025;
  const sx = 44;
  const sy = 70;
  const sz = 44;
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(6500 + variant * 811);

  const ochrePalettes: ReadonlyArray<readonly [readonly [number, number, number], readonly [number, number, number]]> = [
    [[0.225, 0.112, 0.040], [0.395, 0.238, 0.086]], // Aged mineral ochre gold
    [[0.215, 0.068, 0.030], [0.355, 0.132, 0.054]], // Antique cinnabar-rust maple (朱砂赭点染)
    [[0.210, 0.148, 0.046], [0.372, 0.275, 0.094]], // Warm silk ginkgo-ochre
  ];
  const [deepCol, lightCol] = ochrePalettes[variant % ochrePalettes.length];

  const forkY = 24 + (variant % 3) * 4;
  stampSlenderBranch(grid, cx, 0, cz, cx + (rand() - 0.5) * 3.0, forkY, cz + (rand() - 0.5) * 3.0, 0.6, 0.52, 0.30, BARK_WARM);

  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2 + variant * 0.62;
    const reach = 6.8 + rand() * 4.2;
    const ty = forkY + 15 + rand() * 10;
    const tx = cx + Math.cos(ang) * reach;
    const tz = cz + Math.sin(ang) * reach;
    stampSlenderBranch(grid, cx, forkY, cz, tx, ty, tz, 1.4, 0.30, 0.20, BARK_INK);
    stampLacySongFoliage(grid, tx, ty + 1.2, tz, 4.6 + rand() * 1.5, 3.0 + rand() * 1.0, 4.1 + rand() * 1.4, deepCol, lightCol, rand, 0.54);
  }
  stampLacySongFoliage(grid, cx, forkY + 23, cz, 5.2, 3.4, 4.8, deepCol, lightCol, rand, 0.56);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -vSize * 2.0,
    originZ: -cz * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Builds one iconic Wang Ximeng hilltop multi-trunk dark-ink moss-tree grove (山巅密簇焦墨远树群, vSize = 0.025):
 * Direct 1:1 match to `start.jpg` & `macro_emperor_fall.jpg` peak ridges — tight clusters of 5–7 tiny hair-thin vertical
 * dark-ink trunks topped with finely stippled dark-ink & malachite moss crowns!
 */
function buildSummitMossTree(variant: number): THREE.BufferGeometry {
  const vSize = 0.025;
  const sx = 42;
  const sy = 38;
  const sz = 36;
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(7600 + variant * 419);

  const inkMoss: readonly [number, number, number] = [0.010, 0.030, 0.018];
  const inkCrown: readonly [number, number, number] = [0.038, 0.098, 0.052];

  if (variant === 0) {
    // 6-trunk linear ridge-crest ink-tree grove (山脊连排焦墨小树林 — exact match to `macro_emperor_fall.jpg`!)
    const offsets: ReadonlyArray<readonly [number, number, number]> = [
      [-12, -1, 15], [-7, 2, 19], [-2, -2, 22], [3, 1, 20], [7, -1, 17], [12, 1, 14],
    ];
    for (const [ox, oz, th] of offsets) {
      const sway = (rand() - 0.5) * 2.0;
      stampSlenderBranch(grid, cx + ox, 0, cz + oz, cx + ox + sway, th, cz + oz, 0.3, 0.32, 0.20, BARK_INK);
      stampLacySongFoliage(grid, cx + ox + sway, th + 2.2, cz + oz, 3.5 + rand() * 1.1, 2.7 + rand() * 0.9, 3.1 + rand() * 1.0, inkMoss, inkCrown, rand, 0.62);
    }
  } else if (variant === 1) {
    // 5-trunk alpine windswept pine-and-ink cluster hugging a peak summit (`start.jpg` crests!)
    const offsets: ReadonlyArray<readonly [number, number, number]> = [
      [-8, 1, 14], [-3, -1, 20], [1, 1, 24], [6, -2, 19], [10, 1, 13],
    ];
    for (const [ox, oz, th] of offsets) {
      const lean = 1.6 + rand() * 1.6;
      stampSlenderBranch(grid, cx + ox, 0, cz + oz, cx + ox + lean, th, cz + oz, 0.6, 0.32, 0.20, BARK_INK);
      stampFeatheryPineTier(grid, cx + ox + lean, th + 1.2, cz + oz, 4.0 + rand() * 1.3, 3.3 + rand() * 1.0, inkMoss, inkCrown, rand);
    }
  } else {
    // Clustered horizontal Wang Ximeng 胡椒点 / 苔点 dense ridge scrub + miniature ink saplings
    for (let i = 0; i < 7; i++) {
      const ox = (rand() - 0.5) * 18;
      const oz = (rand() - 0.5) * 13;
      const sh = 7 + Math.floor(rand() * 9);
      stampSlenderBranch(grid, cx + ox, 0, cz + oz, cx + ox + (rand() - 0.5) * 1.4, sh, cz + oz, 0.2, 0.28, 0.20, BARK_INK);
      stampLacySongFoliage(grid, cx + ox, sh + 1.6, cz + oz, 3.1 + rand() * 1.2, 2.1 + rand() * 0.9, 2.8 + rand() * 1.1, inkMoss, inkCrown, rand, 0.66);
    }
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -vSize * 2.0,
    originZ: -cz * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Generates all 24 non-repeating micro-voxel (vSize = 0.025) procedural fractal Song trees
 * across 7 ecological species buckets. Built once at startup and merged seamlessly per tile.
 */
export function buildFractalSongForestArchetypes(): THREE.BufferGeometry[] {
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < SONG_TREE_SPECIES.PINE_COUNT; i++) {
    geos.push(buildScholarOrCliffPine(i, false));
  }
  for (let i = 0; i < SONG_TREE_SPECIES.CLIFF_PINE_COUNT; i++) {
    geos.push(buildScholarOrCliffPine(i, true));
  }
  for (let i = 0; i < SONG_TREE_SPECIES.DECIDUOUS_COUNT; i++) {
    geos.push(buildSongDeciduousTree(i));
  }
  for (let i = 0; i < SONG_TREE_SPECIES.WILLOW_COUNT; i++) {
    geos.push(buildSongWeepingWillow(i));
  }
  for (let i = 0; i < SONG_TREE_SPECIES.BAMBOO_COUNT; i++) {
    geos.push(buildSongBambooThicket(i));
  }
  for (let i = 0; i < SONG_TREE_SPECIES.OCHRE_COUNT; i++) {
    geos.push(buildAntiqueOchreTree(i));
  }
  for (let i = 0; i < SONG_TREE_SPECIES.MOSS_COUNT; i++) {
    geos.push(buildSummitMossTree(i));
  }
  return geos;
}

export type WorldColorSampler = (
  wx: number,
  wy: number,
  wz: number,
  topH: number,
  outRgb: Float32Array
) => void;

export interface CliffOverhangBuildOptions {
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly variant: number;
  readonly scale?: number;
  readonly sampleWorldColor?: WorldColorSampler;
}

/**
 * Generates ONE seamless organic 3D volumetric overhanging Northern Song rock crag (悬崖挑岩, vSize = 0.050):
 * Samples the EXACT parent mountain mineral pigment via `sampleWorldColor(wx, wy, wz)` so it grows organically
 * out of ochre, malachite, or cobalt cliffs with ZERO pasted-patch color seams!
 */
export function buildSeamlessCliffOverhang(opts: CliffOverhangBuildOptions): THREE.BufferGeometry {
  const { worldX, worldY, worldZ, variant, scale = 1.0, sampleWorldColor } = opts;
  const vSize = 0.050 * scale;
  const sx = 54;
  const sy = 50;
  const sz = 44;
  const cx = Math.floor(sx / 2);
  const cz = 15;
  const grid = new VoxelGrid(sx, sy, sz);
  const rgb = new Float32Array(3);

  const asymDir = variant % 2 === 1 ? -1 : 1;
  const seedOff = variant * 17.3 + worldX * 0.11;
  const overhangReach = 12.5 + (variant % 3) * 1.8;

  for (let y = 0; y < sy; y++) {
    const ty = y / (sy - 1);
    const verticalEnv = Math.sin(Math.pow(ty, 0.78) * Math.PI);
    const peakTaper = ty > 0.72 ? Math.pow(Math.max(0, 1.0 - (ty - 0.72) / 0.28), 0.65) : 1.0;

    const overhangCurve =
      ty < 0.44
        ? -3.5 + Math.pow(ty / 0.44, 2.1) * 5.0
        : 1.5 + Math.sin(((ty - 0.44) / 0.56) * Math.PI * 0.88) * overhangReach;

    const strataStep = Math.sin(ty * 15.0 + seedOff) * 0.9;
    const halfW = (3.5 + verticalEnv * 15.5) * peakTaper;
    const shiftX = asymDir * ((ty - 0.4) * 5.2 + Math.sin(ty * 4.5 + seedOff) * 1.6);

    for (let z = 0; z < sz; z++) {
      const lz = z - cz;
      for (let x = 0; x < sx; x++) {
        const lx = x - (cx + shiftX);
        const nBroad = noise2D(x * 0.13 + seedOff, y * 0.14 + z * 0.11) - 0.5;
        const nFacet = 1.0 - Math.abs(noise2D(x * 0.23 - seedOff, y * 0.11 + z * 0.19) * 2.0 - 1.0);

        const localHalfW = halfW * (0.84 + nBroad * 0.44) - Math.max(0, lz) * 0.52;
        if (localHalfW <= 0.6 || Math.abs(lx) > localHalfW) continue;

        const edgeCurve = Math.sqrt(Math.max(0, 1.0 - (lx * lx) / (localHalfW * localHalfW + 0.05)));
        const maxZ = (overhangCurve + strataStep) * edgeCurve * peakTaper + nBroad * 2.6 - (1.0 - nFacet) * 1.6;
        const minZ = -12.0 + (1.0 - edgeCurve) * 6.0;
        if (lz < minZ || lz > maxZ) continue;

        const wx = worldX + (x - cx) * vSize;
        const wy = worldY + (y - sy * 0.48) * vSize;
        const wz = worldZ + (z - cz) * vSize;
        const topWorldH = worldY + (sy * 0.52) * vSize;

        let r: number;
        let g: number;
        let b: number;
        if (sampleWorldColor) {
          sampleWorldColor(wx, Math.max(0.2, wy), wz, Math.max(wy + 0.5, topWorldH), rgb);
          r = rgb[0];
          g = rgb[1];
          b = rgb[2];
        } else {
          const mt = Math.max(0, Math.min(1, ty));
          r = 0.35 * (1 - mt) + 0.16 * mt;
          g = 0.24 * (1 - mt) + 0.31 * mt;
          b = 0.08 * (1 - mt) + 0.15 * mt;
        }

        const isUnderside = ty < 0.52 && lz > 1.5 && lz > maxZ - 4.5;
        if (isUnderside) {
          r = r * 0.66 + 0.08;
          g = g * 0.64 + 0.05;
          b = b * 0.58 + 0.015;
        } else if (ty > 0.72 && nFacet > 0.78 && nBroad > 0.16) {
          r *= 0.35;
          g *= 0.45;
          b *= 0.40;
        }

        grid.set(x, y, z, r, g, b, VOXEL_MAT.TERRAIN, 0);
      }
    }
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: -sy * 0.48 * vSize,
    originZ: -cz * vSize,
    skipBottomAtY0: false,
  });
}

/** Convenience generator for 3 baseline cliff overhang variants */
export function buildCliffOverhangSculptures(): THREE.BufferGeometry[] {
  return [0, 1, 2].map((variant) =>
    buildSeamlessCliffOverhang({ worldX: 0, worldY: 6.0, worldZ: -14.0, variant })
  );
}
