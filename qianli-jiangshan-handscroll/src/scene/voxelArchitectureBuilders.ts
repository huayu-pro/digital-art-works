import * as THREE from 'three';
import { buildCulledVoxelGeometry, VOXEL_MAT, VoxelGrid } from './voxelEngine';

// Linear RGB 1:1 Palace Museum 《千里江山图》 authentic Northern Song 界画 architectural & ink-silk palette
const PAL = {
  darkTimber: [0.054, 0.036, 0.020] as const,        // Authentic aged Song ink-umber timber pilings & beams
  warmTimber: [0.168, 0.106, 0.052] as const,        // Warm weathered cedar deck & woodwork
  vermilion: [0.158, 0.088, 0.044] as const,         // Authentic Palace Museum aged dark-chestnut columns & railings
  vermilionBright: [0.228, 0.132, 0.064] as const,   // Subtle antique russet-cedar beam highlights
  roofTile: [0.036, 0.046, 0.052] as const,          // Deep Northern Song charcoal-slate roof tiles (墨黛瓦)
  roofTileLight: [0.074, 0.088, 0.094] as const,     // Subtle ceramic tile ribs
  roofRidge: [0.355, 0.325, 0.248] as const,         // Refined Song chalk-ash roof ridge lines (白灰正脊与垂脊)
  thatch: [0.365, 0.252, 0.110] as const,            // Antique golden-straw thatch roofs (茅舍/临水茅轩)
  thatchLight: [0.475, 0.342, 0.152] as const,
  plaster: [0.555, 0.468, 0.305] as const,           // Harmonious aged silk-ivory limewashed walls (素粉墙)
  plasterShade: [0.430, 0.352, 0.222] as const,
  stone: [0.275, 0.198, 0.112] as const,             // Warm natural-ochre Song masonry (赭石砌台)
  stoneLight: [0.365, 0.268, 0.152] as const,
  stoneDark: [0.172, 0.122, 0.070] as const,
  stoneMoss: [0.128, 0.285, 0.155] as const,         // Luminous celadon-malachite moss stone
  stoneCobalt: [0.064, 0.198, 0.475] as const,       // Authentic Wang Ximeng shoreline cobalt-blue river rock (石青矶石)
  stoneMint: [0.178, 0.375, 0.198] as const,         // Authentic pastel mint-malachite river rock (石绿矶石)
  windowPaper: [0.195, 0.145, 0.082] as const,       // Shaded Song cedar lattice screen in daylight (blooms amber at night)
  lanternCore: [0.88, 0.62, 0.24] as const,          // Soft paper lantern (emissive < 0.90 stays subtle silk by day, glows warm at night)
  scholarRobe: [0.092, 0.175, 0.232] as const,
  scholarWhite: [0.64, 0.56, 0.38] as const,
  canopy: [0.165, 0.112, 0.056] as const,
  canopyRib: [0.082, 0.055, 0.028] as const,
  craneWhite: [0.74, 0.66, 0.48] as const,
  craneBlack: [0.026, 0.025, 0.020] as const,
  craneCrown: [0.42, 0.075, 0.036] as const,
  pineBark: [0.024, 0.019, 0.012] as const,          // Authentic crisp Wang Ximeng dark-ink slender trunks (焦墨细干)
};

function tinyHash(x: number, y: number, z: number, seed: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 19.13) * 43758.5453;
  return n - Math.floor(n);
}

/** Stamps a delicate porous Song foliage spray inside architectural courtyards & shore shrubs */
function stampNanoFoliageCloud(
  grid: VoxelGrid,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  baseCol: readonly [number, number, number],
  sunCol: readonly [number, number, number],
  seed: number
): void {
  for (let dy = 0; dy <= ry; dy++) {
    const tY = ry > 0 ? dy / ry : 0.5;
    const ringScale = 1.0 - Math.abs(tY - 0.35) * 0.48;
    const ex = Math.max(1, Math.round(rx * ringScale));
    const ez = Math.max(1, Math.round(rz * ringScale));
    for (let dx = -ex; dx <= ex; dx++) {
      for (let dz = -ez; dz <= ez; dz++) {
        const dist2 =
          (dx * dx) / Math.max(1, (ex + 0.35) * (ex + 0.35)) +
          (dz * dz) / Math.max(1, (ez + 0.35) * (ez + 0.35));
        const j = tinyHash(px + dx, py + dy, pz + dz, seed);
        if (dist2 > 0.78 + (j - 0.35) * 0.45) continue;
        if (dist2 > 0.48 && j < 0.30) continue;
        const sunMix = Math.min(1, tY * 0.62 + j * 0.42);
        const r = baseCol[0] * (1 - sunMix) + sunCol[0] * sunMix;
        const g = baseCol[1] * (1 - sunMix) + sunCol[1] * sunMix;
        const b = baseCol[2] * (1 - sunMix) + sunCol[2] * sunMix;
        grid.set(px + dx, py + dy, pz + dz, r, g, b, VOXEL_MAT.FOLIAGE);
      }
    }
  }
}

/**
 * Stamps an ultra-fine hollow-shell Song concave hip-and-gable roof (歇山顶) with crisp瓦垄 tile ribs,
 * diagonal hip ridges (垂脊), delicate 2-step upturned flying eaves (飞檐翘角), and 鸱吻 finials.
 */
function stampSongNanoRoof(
  grid: VoxelGrid,
  cx: number,
  baseY: number,
  cz: number,
  halfW: number,
  halfD: number,
  height: number,
  tileCol: readonly [number, number, number],
  tileAlt: readonly [number, number, number],
  ridgeCol: readonly [number, number, number],
  ridgeAlongZ = false
): void {
  for (let layer = 0; layer <= height; layer++) {
    const t = layer / Math.max(1, height);
    const curve = Math.pow(t, 0.76);
    let hw: number;
    let hd: number;
    if (!ridgeAlongZ) {
      const shrinkW = Math.round(curve * Math.max(1, halfW - Math.max(2, Math.floor(halfW * 0.40))));
      const shrinkD = Math.round(curve * halfD);
      hw = Math.max(1, halfW - shrinkW);
      hd = Math.max(0, halfD - shrinkD);
    } else {
      const shrinkD = Math.round(curve * Math.max(1, halfD - Math.max(2, Math.floor(halfD * 0.40))));
      const shrinkW = Math.round(curve * halfW);
      hw = Math.max(0, halfW - shrinkW);
      hd = Math.max(1, halfD - shrinkD);
    }
    const y = baseY + layer;

    for (let dx = -hw; dx <= hw; dx++) {
      for (let dz = -hd; dz <= hd; dz++) {
        const isEdgeX = Math.abs(dx) === hw;
        const isEdgeZ = Math.abs(dz) === hd;
        const isTopRidge = layer === height;
        // Skip interior roof cavity voxels above layer 0 to keep geometry ultra-lean at pixel resolution
        if (layer > 0 && !isTopRidge && !isEdgeX && !isEdgeZ && Math.abs(dx) < hw - 1 && Math.abs(dz) < hd - 1) {
          continue;
        }
        const isCorner = isEdgeX && isEdgeZ;
        const isDiagHip = Math.abs(Math.abs(dx) - Math.abs(dz) - Math.abs(hw - hd)) <= 0 && layer > 0;
        const isRib = (!ridgeAlongZ && Math.abs(dx) % 2 === 0 && isEdgeZ) || (ridgeAlongZ && Math.abs(dz) % 2 === 0 && isEdgeX);
        const col = isTopRidge || isCorner || isDiagHip ? ridgeCol : isRib ? tileAlt : tileCol;
        grid.set(cx + dx, y, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);

        if (layer === 0 && isCorner) {
          const ox = dx >= 0 ? 1 : -1;
          const oz = dz >= 0 ? 1 : -1;
          grid.set(cx + dx + ox, y + 1, cz + dz + oz, ridgeCol[0], ridgeCol[1], ridgeCol[2], VOXEL_MAT.ARCH, 0);
          grid.set(cx + dx + ox * 2, y + 2, cz + dz + oz * 2, ridgeCol[0], ridgeCol[1], ridgeCol[2], VOXEL_MAT.ARCH, 0);
        }
        if (isTopRidge && ((!ridgeAlongZ && Math.abs(dx) === hw && dz === 0) || (ridgeAlongZ && Math.abs(dz) === hd && dx === 0))) {
          grid.fillBox(cx + dx, y + 1, cz + dz, cx + dx, y + 2, cz + dz, ridgeCol[0], ridgeCol[1], ridgeCol[2], VOXEL_MAT.ARCH, 0);
        }
      }
    }
  }
}

/** Stamps a concave Song pyramidal spire roof (攒尖顶) for the central peak of the Cruciform Bridge Pavilion */
function stampPyramidalSpireRoof(
  grid: VoxelGrid,
  cx: number,
  baseY: number,
  cz: number,
  baseRad: number,
  height: number,
  tileCol: readonly [number, number, number],
  tileAlt: readonly [number, number, number],
  ridgeCol: readonly [number, number, number]
): void {
  for (let layer = 0; layer <= height; layer++) {
    const t = layer / Math.max(1, height);
    const r = Math.max(0, Math.round(baseRad * Math.pow(1 - t, 1.28)));
    const y = baseY + layer;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const edge = Math.max(Math.abs(dx), Math.abs(dz));
        if (layer > 0 && r > 2 && edge < r - 1) continue;
        const isDiag = Math.abs(dx) === Math.abs(dz);
        const isCorner = Math.abs(dx) === r && Math.abs(dz) === r;
        const col = layer >= height - 1 || isDiag ? ridgeCol : (dx + dz) % 2 === 0 ? tileAlt : tileCol;
        grid.set(cx + dx, y, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
        if (layer === 0 && isCorner) {
          const ox = dx > 0 ? 1 : -1;
          const oz = dz > 0 ? 1 : -1;
          grid.set(cx + dx + ox, y + 1, cz + dz + oz, ridgeCol[0], ridgeCol[1], ridgeCol[2], VOXEL_MAT.ARCH, 0);
          grid.set(cx + dx + ox * 2, y + 2, cz + dz + oz * 2, ridgeCol[0], ridgeCol[1], ridgeCol[2], VOXEL_MAT.ARCH, 0);
        }
      }
    }
  }
  // Slender finial spire (宝顶)
  grid.fillBox(cx, baseY + height + 1, cz, cx, baseY + height + 4, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH, 0);
  grid.set(cx, baseY + height + 5, cz, PAL.roofRidge[0], PAL.roofRidge[1], PAL.roofRidge[2], VOXEL_MAT.ARCH, 0);
}

/**
 * Hero Pixel-Fine Landmark 1: 长虹卧波 · 真十字抱厦亭桥 (vSize = 0.056)
 * 1:1 structural & proportional replica of 故宫博物院《千里江山图》 `macro_bridge.jpg`:
 * - Long ultra-slender bowed timber trestle approaches descending to BOTH banks
 * - 28 dense pairs of thin 1-voxel vertical wooden pilings (密排细木桥桩) with cross-bracing struts!
 * - True CRUCIFORM (十字形) central Song pavilion: 4 projecting lower hip-and-gable cross-wings (四出抱厦)
 *   crowned by a central concave pyramidal spire roof (攒尖顶), open viewing bays & subtle dusk-only lanterns!
 */
export function buildVoxelCrossPavilionBridge(): THREE.BufferGeometry {
  const vSize = 0.056;
  const sx = 316;
  const sy = 104;
  const sz = 92;
  const cx = 158;
  const cz = 46;
  const waterIy = 18;
  const grid = new VoxelGrid(sx, sy, sz);

  // Authentic graceful arched trestle profile matching `macro_bridge.jpg`:
  // Flat central pavilion deck for |lx| <= 24, then long slender straight-to-gentle-curve sloping ramps down to water's edge!
  const deckYAt = (lx: number): number => {
    const a = Math.abs(lx);
    if (a <= 24) return waterIy + 24;
    const t = Math.min(1, (a - 24) / 128);
    return waterIy + Math.round(24 - Math.pow(t, 0.92) * 18.0);
  };

  // 1) Slender planked wooden bridge deck, twin side stringer beams & airy 1-voxel stick railings (细木勾栏)
  for (let x = 6; x <= sx - 7; x++) {
    const lx = x - cx;
    const dy = deckYAt(lx);
    for (let dz = -5; dz <= 5; dz++) {
      const isEdge = Math.abs(dz) === 5;
      const col = isEdge || x % 4 === 0 ? PAL.darkTimber : PAL.warmTimber;
      grid.set(x, dy, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH);
      if (isEdge) {
        grid.set(x, dy - 1, cz + dz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      }
    }

    if (Math.abs(lx) > 23) {
      for (const side of [-5, 5]) {
        // Fine Song open wooden handrail + slender balusters every 4 voxels
        grid.set(x, dy + 4, cz + side, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
        grid.set(x, dy + 2, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
        if (x % 4 === 0) {
          grid.fillBox(x, dy + 1, cz + side, x, dy + 4, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
        }
        if (Math.abs(lx) % 24 === 0) {
          grid.set(x, dy + 5, cz + side, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
        }
      }
    }
  }

  // 2) Dense rows of ultra-slender 1-voxel vertical wooden pilings (密排细木桥桩) + cross-bracing (`macro_bridge.jpg`!)
  for (let x = 14; x <= sx - 15; x += 9) {
    const lx = x - cx;
    if (Math.abs(lx) <= 22) continue;
    const dy = deckYAt(lx);
    for (const side of [-5, 0, 5]) {
      grid.fillBox(x, 0, cz + side, x, dy - 1, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    // Upper cross-cap beam & mid-height horizontal tie-beam
    grid.fillBox(x, dy - 2, cz - 5, x, dy - 2, cz + 5, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    if (dy > waterIy + 9) {
      const tieY = Math.round((waterIy + dy) * 0.52);
      grid.fillBox(x, tieY, cz - 5, x, tieY, cz + 5, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      // Subtle diagonal knee-braces stabilizing the trestle
      for (const dir of [-1, 1]) {
        for (let k = 1; k <= 3; k++) {
          const bx = x + dir * k;
          if (bx > 8 && bx < sx - 9 && Math.abs(bx - cx) > 22) {
            grid.set(bx, dy - 5 + k, cz - 5, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
            grid.set(bx, dy - 5 + k, cz + 5, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
          }
        }
      }
    }
  }

  // 3) Central Cruciform (十字形) Pavilion Stilt Pier Platform + Dense Cluster of Vertical Pilings
  const centerY = deckYAt(0);
  // East-West cross deck
  grid.fillBox(cx - 28, centerY - 1, cz - 13, cx + 28, centerY, cz + 13, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx - 27, centerY + 1, cz - 12, cx + 27, centerY + 1, cz + 12, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
  // North-South projecting cross-wing deck (真十字出抱厦!)
  grid.fillBox(cx - 13, centerY - 1, cz - 26, cx + 13, centerY, cz + 26, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx - 12, centerY + 1, cz - 25, cx + 12, centerY + 1, cz + 25, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);

  // Dense authentic forest of slender dark wooden pilings & horizontal cross-ties supporting the central cross-pavilion
  const centralPilesX = [-24, -18, -11, -5, 0, 5, 11, 18, 24];
  for (const px of centralPilesX) {
    const zPiles = Math.abs(px) <= 12 ? [-23, -16, -10, 0, 10, 16, 23] : [-11, 0, 11];
    for (const pz of zPiles) {
      grid.fillBox(cx + px, 0, cz + pz, cx + px, centerY - 2, cz + pz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  // Horizontal cross-bracing beams weaving through the central piling cluster
  for (const tieY of [waterIy + 6, waterIy + 14]) {
    for (const pz of [-11, 11]) {
      grid.fillBox(cx - 24, tieY, cz + pz, cx + 24, tieY, cz + pz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    for (const px of [-11, 11]) {
      grid.fillBox(cx + px, tieY, cz - 23, cx + px, tieY, cz + 23, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }

  // 4) Open Airy Cruciform Timber Colonnade, Delicate Balustrades & Subtle Interior Plaster Core
  const pBot = centerY + 2;
  const wingTop = centerY + 15;
  const centerTop = centerY + 21;

  // Perimeter railings around the 4 projecting viewing wings
  for (let dx = -26; dx <= 26; dx++) {
    if (Math.abs(dx) <= 11) continue;
    for (const pz of [-11, 11]) {
      grid.set(cx + dx, pBot + 1, cz + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      grid.set(cx + dx, pBot + 4, cz + pz, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
      if (dx % 3 === 0) {
        grid.fillBox(cx + dx, pBot + 2, cz + pz, cx + dx, pBot + 3, cz + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      }
    }
  }
  for (let dz = -24; dz <= 24; dz++) {
    if (Math.abs(dz) <= 11) continue;
    for (const px of [-11, 11]) {
      grid.set(cx + px, pBot + 1, cz + dz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      grid.set(cx + px, pBot + 4, cz + dz, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
      if (dz % 3 === 0) {
        grid.fillBox(cx + px, pBot + 2, cz + dz, cx + px, pBot + 3, cz + dz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      }
    }
  }
  // Front & back viewing balcony railings on N/S wings
  for (let dx = -11; dx <= 11; dx++) {
    for (const pz of [-24, 24]) {
      grid.set(cx + dx, pBot + 1, cz + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      grid.set(cx + dx, pBot + 4, cz + pz, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
      if (dx % 3 === 0) {
        grid.fillBox(cx + dx, pBot + 2, cz + pz, cx + dx, pBot + 3, cz + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      }
    }
  }

  // Slender dark-chestnut columns + eave tie-beams on all 4 wings
  const wingCols: ReadonlyArray<readonly [number, number]> = [
    [-26, -11], [-26, 11], [-18, -11], [-18, 11], [18, -11], [18, 11], [26, -11], [26, 11],
    [-11, -24], [11, -24], [-11, -17], [11, -17], [-11, 17], [11, 17], [-11, 24], [11, 24],
    [-11, -11], [11, -11], [-11, 11], [11, 11],
  ];
  for (const [px, pz] of wingCols) {
    grid.fillBox(cx + px, pBot, cz + pz, cx + px, wingTop, cz + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    // Subtle dougong bracket under eaves
    grid.fillBox(cx + px - 1, wingTop - 1, cz + pz - 1, cx + px + 1, wingTop, cz + pz + 1, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
  }
  for (const pz of [-11, 11]) {
    grid.fillBox(cx - 26, wingTop, cz + pz, cx + 26, wingTop, cz + pz, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
  }
  for (const px of [-11, 11]) {
    grid.fillBox(cx + px, wingTop, cz - 24, cx + px, wingTop, cz + 24, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
  }

  // Refined interior Song silk-plaster screen walls & dark lattice windows recessed inside the central crossing
  grid.fillBox(cx - 9, pBot, cz - 9, cx + 9, wingTop, cz + 9, PAL.plaster[0], PAL.plaster[1], PAL.plaster[2], VOXEL_MAT.ARCH);
  for (const wz of [-9, 9]) {
    grid.fillBox(cx - 6, pBot + 3, cz + wz, cx + 6, wingTop - 2, cz + wz, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.78);
    for (const mx of [-6, -3, 0, 3, 6]) {
      grid.fillBox(cx + mx, pBot + 3, cz + wz, cx + mx, wingTop - 2, cz + wz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    grid.fillBox(cx - 6, pBot + 7, cz + wz, cx + 6, pBot + 7, cz + wz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  }

  // 5) FOUR Projecting Cross-Wing Hip-and-Gable Roofs (四出抱厦歇山顶 — exact match to `macro_bridge.jpg`!)
  // East-West sweeping roof wings
  stampSongNanoRoof(grid, cx, wingTop + 1, cz, 32, 14, 9, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge, false);
  // North-South perpendicular cross-wings intersecting cleanly at the center!
  stampSongNanoRoof(grid, cx, wingTop + 1, cz, 14, 30, 9, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge, true);

  // 6) Raised Central Clerestory & Crowning Concave Pyramidal Spire Roof (中心攒尖重檐顶)
  const upBot = wingTop + 9;
  grid.fillBox(cx - 10, upBot, cz - 10, cx + 10, centerTop + 3, cz + 10, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
  for (const wz of [-10, 10]) {
    grid.fillBox(cx - 6, upBot + 1, cz + wz, cx + 6, centerTop + 2, cz + wz, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.82);
    for (const mx of [-6, -2, 2, 6]) {
      grid.fillBox(cx + mx, upBot + 1, cz + wz, cx + mx, centerTop + 2, cz + wz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  stampPyramidalSpireRoof(grid, cx, centerTop + 4, cz, 16, 13, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge);

  // Subtle hanging silk lanterns tucked under the 4 pavilion eaves (emissive 0.85 -> muted ivory by day, warm amber at night!)
  for (const [lx, lz] of [[-24, 0], [24, 0], [0, 22], [0, -22]] as const) {
    grid.set(cx + lx, wingTop - 1, cz + lz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    grid.fillBox(cx + lx, wingTop - 3, cz + lz, cx + lx, wingTop - 2, cz + lz, PAL.lanternCore[0], PAL.lanternCore[1], PAL.lanternCore[2], VOXEL_MAT.ARCH, 0.85);
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -waterIy * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Hero Pixel-Fine Landmark 2: 观瀑八角亭 (Ultra-fine vSize = 0.048)
 * Airy open 8-column Northern Song cliffside pavilion resting on slender wooden cliff stilts & natural mossy boulders
 * (ZERO bulky protruding cylindrical stone base!).
 */
export function buildVoxelOctagonalPavilion(): THREE.BufferGeometry {
  const vSize = 0.048;
  const sx = 68;
  const sy = 84;
  const sz = 68;
  const cx = 34;
  const cz = 34;
  const groundIy = 14;
  const grid = new VoxelGrid(sx, sy, sz);

  // 1) Natural low mossy cliff-hugging stone terrace + slender timber stilt legs anchoring into steep slopes
  for (let y = 0; y <= groundIy; y++) {
    const rad = y < 6 ? 13 : 12;
    for (let dx = -rad; dx <= rad; dx++) {
      for (let dz = -rad; dz <= rad; dz++) {
        if (Math.abs(dx) + Math.abs(dz) > Math.round(rad * 1.38)) continue;
        // Leave recessed shadow hollows on lower perimeter so only sturdy stilt piers & irregular moss rocks protrude!
        const isPier = (Math.abs(dx) >= 9 || Math.abs(dz) >= 9) && ((Math.abs(dx) <= 2) || (Math.abs(dz) <= 2) || (Math.abs(dx) >= 7 && Math.abs(dz) >= 7));
        if (y < groundIy - 3 && !isPier && Math.hypot(dx, dz) > 8.5) continue;
        const hash = (dx * 11 + dz * 19 + y * 7) & 7;
        const c = isPier && y < groundIy - 2 ? PAL.darkTimber : hash < 2 ? PAL.stoneMoss : hash < 4 ? PAL.stoneDark : PAL.stone;
        grid.set(cx + dx, y, cz + dz, c[0], c[1], c[2], VOXEL_MAT.ARCH);
      }
    }
  }
  for (let dx = -14; dx <= 14; dx++) {
    for (let dz = -14; dz <= 14; dz++) {
      if (Math.abs(dx) + Math.abs(dz) > 20) continue;
      grid.set(cx + dx, groundIy + 1, cz + dz, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    }
  }

  // 2) Eight ultra-slender 1-voxel chestnut pillars & open filigree 美人靠 balustrades
  const pBot = groundIy + 2;
  const pTop = groundIy + 24;
  const pillarCoords: ReadonlyArray<readonly [number, number]> = [
    [-10, -10], [10, -10], [-10, 10], [10, 10],
    [0, -14], [0, 14], [-14, 0], [14, 0],
  ];
  for (const [px, pz] of pillarCoords) {
    grid.fillBox(cx + px, pBot, cz + pz, cx + px, pTop, cz + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
  }
  for (let dx = -14; dx <= 14; dx++) {
    for (let dz = -14; dz <= 14; dz++) {
      const m = Math.max(Math.abs(dx), Math.abs(dz));
      const manh = Math.abs(dx) + Math.abs(dz);
      if ((m === 14 && manh <= 20) || (manh === 20 && m <= 14)) {
        if (!(dz > 8 && Math.abs(dx) <= 3)) {
          grid.set(cx + dx, pBot + 1, cz + dz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
          grid.set(cx + dx, pBot + 5, cz + dz, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
          if ((dx + dz) % 3 === 0) {
            grid.fillBox(cx + dx, pBot + 2, cz + dz, cx + dx, pBot + 4, cz + dz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
          }
        }
        grid.set(cx + dx, pTop, cz + dz, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
        grid.set(cx + dx, pTop - 1, cz + dz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      }
    }
  }

  // 3) Subtle hanging silk lantern (night glow) & gazing Song scholar
  grid.fillBox(cx, pTop - 2, cz, cx, pTop, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx, pTop - 4, cz, cx, pTop - 3, cz, PAL.lanternCore[0], PAL.lanternCore[1], PAL.lanternCore[2], VOXEL_MAT.ARCH, 0.85);
  grid.fillBox(cx + 3, pBot, cz + 2, cx + 3, pBot + 5, cz + 2, PAL.scholarRobe[0], PAL.scholarRobe[1], PAL.scholarRobe[2], VOXEL_MAT.ARCH);
  grid.set(cx + 3, pBot + 6, cz + 2, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);

  // 4) Graceful sweeping 8-ribbed concave octagonal roof (攒尖飞檐)
  const roofLayers = 22;
  for (let layer = 0; layer <= roofLayers; layer++) {
    const t = layer / roofLayers;
    const r = Math.max(0, Math.round(22 * Math.pow(1 - t, 1.24)));
    const y = pTop + 1 + layer;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const manh = Math.abs(dx) + Math.abs(dz);
        if (manh > Math.round(r * 1.44)) continue;
        if (layer > 0 && r > 2 && Math.max(Math.abs(dx), Math.abs(dz)) < r - 1 && manh < Math.round(r * 1.44) - 2) continue;
        const isRib = Math.abs(dx) === Math.abs(dz) || dx === 0 || dz === 0;
        const isTip = layer === 0 && (
          (Math.abs(dx) === r && dz === 0) ||
          (Math.abs(dz) === r && dx === 0) ||
          (Math.abs(dx) === Math.round(r * 0.72) && Math.abs(dz) === Math.round(r * 0.72))
        );
        const c = layer >= roofLayers - 2 || isRib || isTip ? PAL.roofRidge : (dx + dz) % 2 === 0 ? PAL.roofTileLight : PAL.roofTile;
        grid.set(cx + dx, y, cz + dz, c[0], c[1], c[2], VOXEL_MAT.ARCH);
        if (isTip) {
          grid.fillBox(cx + dx, y + 1, cz + dz, cx + dx, y + 3, cz + dz, PAL.roofRidge[0], PAL.roofRidge[1], PAL.roofRidge[2], VOXEL_MAT.ARCH);
        }
      }
    }
  }
  grid.fillBox(cx, pTop + roofLayers + 2, cz, cx, pTop + roofLayers + 5, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.set(cx, pTop + roofLayers + 6, cz, PAL.roofRidge[0], PAL.roofRidge[1], PAL.roofRidge[2], VOXEL_MAT.ARCH);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -groundIy * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Hero Pixel-Fine Landmark 3: 依山叠筑 · 云中禅院与重檐木阁 (vSize = 0.044)
 * Direct match to 故宫《千里江山图》 `macro_waterfall_village.jpg` & `macro_emperor_fall.jpg` mountain retreats!
 * Replaces boxy stone slabs with organic cascading timber-stilt terraces (吊脚木柱栈台), staggered dark-slate
 * courtyard halls, cliff-hugging covered corridors, slender pines peeking between roofs & a refined 3-story Song timber pavilion!
 */
export function buildVoxelMountainMonastery(): THREE.BufferGeometry {
  const vSize = 0.044;
  const sx = 188;
  const sy = 148;
  const sz = 112;
  const cx = 94;
  const cz = 54;
  const lowerDeckY = 24;
  const midDeckY = 38;
  const upperDeckY = 50;
  const grid = new VoxelGrid(sx, sy, sz);

  // Helper to stamp a slender timber stilt deck (吊脚木台) with vertical dark-timber posts & cross-beams
  const stampStiltTerrace = (x0: number, x1: number, z0: number, z1: number, deckY: number, postStep = 9) => {
    grid.fillBox(x0, deckY - 1, z0, x1, deckY, z1, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    grid.fillBox(x0 + 1, deckY, z0 + 1, x1 - 1, deckY, z1 - 1, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    for (let x = x0 + 1; x <= x1 - 1; x += postStep) {
      for (const z of [z0 + 1, Math.round((z0 + z1) * 0.5), z1 - 1]) {
        grid.fillBox(x, 0, z, x, deckY - 2, z, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      }
      // Horizontal tie-beam bracing stilts
      const midY = Math.max(4, Math.floor(deckY * 0.55));
      grid.fillBox(x, midY, z0 + 1, x, midY, z1 - 1, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    // Front tie beam
    const frontTie = Math.max(6, deckY - 9);
    grid.fillBox(x0 + 1, frontTie, z1 - 1, x1 - 1, frontTie, z1 - 1, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    // Low organic mossy cliff stones nestled around rear footing
    for (let x = x0; x <= x1; x += 2) {
      for (let z = z0; z <= z0 + 8; z += 2) {
        const rockH = Math.min(deckY - 2, 8 + ((x * 7 + z * 13) & 7));
        for (let y = 0; y <= rockH; y++) {
          const c = y > rockH - 2 ? PAL.stoneMoss : PAL.stone;
          grid.fillBox(x, y, z, Math.min(x1, x + 1), y, Math.min(z1, z + 1), c[0], c[1], c[2], VOXEL_MAT.TERRAIN);
        }
      }
    }
  };

  // Helper to stamp a slender Song timber courtyard pavilion on a terrace
  const stampHall = (hx: number, hz: number, deckY: number, hw: number, hd: number, wallH: number, roofH: number) => {
    const b = deckY + 1;
    const t = deckY + wallH;
    grid.fillBox(hx - hw, b, hz - hd, hx + hw, t, hz + hd, PAL.plaster[0], PAL.plaster[1], PAL.plaster[2], VOXEL_MAT.ARCH);
    // Recessed lattice windows on front wall
    const wSpan = Math.max(2, hw - 5);
    grid.fillBox(hx - wSpan, b + 3, hz + hd, hx + wSpan, t - 3, hz + hd, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.80);
    for (let mx = -wSpan; mx <= wSpan; mx += 4) {
      grid.fillBox(hx + mx, b + 3, hz + hd, hx + mx, t - 3, hz + hd, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    grid.fillBox(hx - wSpan, b + Math.floor(wallH * 0.52), hz + hd, hx + wSpan, b + Math.floor(wallH * 0.52), hz + hd, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    // Timber colonnade posts
    for (const px of [-hw, -Math.floor(hw * 0.5), 0, Math.floor(hw * 0.5), hw]) {
      grid.fillBox(hx + px, b, hz + hd + 2, hx + px, t, hz + hd + 2, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    }
    grid.fillBox(hx - hw, t, hz + hd + 2, hx + hw, t, hz + hd + 2, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
    stampSongNanoRoof(grid, hx, t + 1, hz, hw + 6, hd + 6, roofH, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge);
  };

  // 1) Lower Front Stilt Veranda & Cliffside Mountain Gatehouse (下层临崖栈道与山门)
  stampStiltTerrace(cx - 54, cx + 48, cz + 14, cz + 34, lowerDeckY, 8);
  // Delicate open veranda railing along front edge
  for (let dx = -53; dx <= 47; dx++) {
    if (Math.abs(dx + 4) <= 5) continue;
    grid.set(cx + dx, lowerDeckY + 1, cz + 33, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    grid.set(cx + dx, lowerDeckY + 4, cz + 33, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
    if (dx % 4 === 0) {
      grid.fillBox(cx + dx, lowerDeckY + 2, cz + 33, cx + dx, lowerDeckY + 3, cz + 33, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    }
  }
  // Mountain Gatehouse on lower veranda
  stampHall(cx - 4, cz + 23, lowerDeckY, 13, 5, 11, 7);
  // Connecting covered cliff corridor stretching left from Gatehouse
  for (let x = cx - 50; x <= cx - 18; x++) {
    if (x % 7 === 0) {
      grid.fillBox(x, lowerDeckY + 1, cz + 28, x, lowerDeckY + 9, cz + 28, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
      grid.fillBox(x, lowerDeckY + 1, cz + 20, x, lowerDeckY + 9, cz + 20, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    }
    for (let dz = -5; dz <= 5; dz++) {
      const ry = lowerDeckY + 10 + (5 - Math.abs(dz) > 2 ? 2 : 5 - Math.abs(dz) > 0 ? 1 : 0);
      const col = dz === 0 ? PAL.roofRidge : x % 2 === 0 ? PAL.roofTileLight : PAL.roofTile;
      grid.set(x, ry, cz + 24 + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    }
  }

  // 2) Mid-Terrace Staggered Courtyard Halls (中层依山院落)
  stampStiltTerrace(cx - 62, cx + 56, cz - 8, cz + 15, midDeckY, 9);
  // West Cloister Study Wing (西配殿)
  stampHall(cx - 40, cz + 2, midDeckY, 15, 8, 12, 8);
  // East Tea Pavilion Wing (东配轩)
  stampHall(cx + 38, cz + 4, midDeckY, 13, 7, 11, 7);
  // Covered stone-and-timber staircase ascending from Lower Gatehouse to Mid Courtyard
  for (let s = 0; s <= midDeckY - lowerDeckY; s++) {
    const syStep = midDeckY - s;
    const szStep = cz + 14 + Math.floor(s * 0.45);
    grid.fillBox(cx - 6, syStep, szStep, cx + 2, syStep, szStep + 1, PAL.stoneLight[0], PAL.stoneLight[1], PAL.stoneLight[2], VOXEL_MAT.ARCH);
  }

  // 3) Upper Sanctuary Double-Eave Main Hall (上层大雄宝殿) nestled deeply into the saddle!
  stampStiltTerrace(cx - 46, cx + 44, cz - 34, cz - 6, upperDeckY, 10);
  const mZ = cz - 20;
  stampHall(cx - 4, mZ, upperDeckY, 24, 10, 17, 11);
  // Second-story crowning hall roof (重檐歇山顶)
  const uBot = upperDeckY + 26;
  const uTop = uBot + 10;
  grid.fillBox(cx - 20, uBot, mZ - 7, cx + 12, uTop, mZ + 7, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx - 14, uBot + 2, mZ + 7, cx + 6, uTop - 2, mZ + 7, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.85);
  for (const mx of [-14, -9, -4, 1, 6]) {
    grid.fillBox(cx + mx, uBot + 2, mZ + 7, cx + mx, uTop - 2, mZ + 7, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  }
  stampSongNanoRoof(grid, cx - 4, uTop + 1, mZ, 24, 14, 10, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge);

  // 4) Refined Slender 3-Story Song Timber Bell-Pavilion Tower (东侧三重重檐木阁 — anchored squarely on upper terrace!)
  const pagX = cx + 29;
  const pagZ = cz - 9;
  let pyCur = upperDeckY + 1;
  const stories = [
    { hw: 10, h: 11, rW: 15, rH: 6 },
    { hw: 8,  h: 10, rW: 13, rH: 5 },
    { hw: 6,  h: 9,  rW: 11, rH: 7 },
  ];
  for (let s = 0; s < stories.length; s++) {
    const sp = stories[s];
    const bodyCol = s % 2 === 0 ? PAL.plaster : PAL.vermilion;
    grid.fillBox(pagX - sp.hw, pyCur, pagZ - sp.hw, pagX + sp.hw, pyCur + sp.h, pagZ + sp.hw, bodyCol[0], bodyCol[1], bodyCol[2], VOXEL_MAT.ARCH);
    const wSpan = Math.max(1, sp.hw - 3);
    grid.fillBox(pagX - wSpan, pyCur + 2, pagZ + sp.hw, pagX + wSpan, pyCur + sp.h - 2, pagZ + sp.hw, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.84);
    grid.fillBox(pagX, pyCur + 2, pagZ + sp.hw, pagX, pyCur + sp.h - 2, pagZ + sp.hw, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    if (s === stories.length - 1) {
      stampPyramidalSpireRoof(grid, pagX, pyCur + sp.h + 1, pagZ, sp.rW, sp.rH + 3, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge);
    } else {
      stampSongNanoRoof(grid, pagX, pyCur + sp.h + 1, pagZ, sp.rW, sp.rW, sp.rH, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge);
    }
    pyCur += sp.h + sp.rH + 1;
  }

  // 5) Slender tall dark-ink courtyard pines & pale-blossom spring tree rising organically through the terraces!
  const pineDeep: readonly [number, number, number] = [0.014, 0.048, 0.028];
  const pineSun: readonly [number, number, number] = [0.056, 0.148, 0.072];
  const blossomDeep: readonly [number, number, number] = [0.22, 0.31, 0.19];
  const blossomSun: readonly [number, number, number] = [0.54, 0.60, 0.42];
  const trees: ReadonlyArray<readonly [number, number, number, number, boolean]> = [
    [cx - 24, lowerDeckY, cz + 26, 26, false],
    [cx + 18, lowerDeckY, cz + 25, 24, true],
    [cx - 56, midDeckY,   cz + 10, 28, false],
    [cx + 18, midDeckY,   cz + 10, 26, false],
    [cx - 32, upperDeckY, cz - 8,  26, true],
  ];
  for (let i = 0; i < trees.length; i++) {
    const [tx, ty, tz, th, isBlossom] = trees[i];
    grid.fillBox(tx, ty + 1, tz, tx, ty + th, tz, PAL.pineBark[0], PAL.pineBark[1], PAL.pineBark[2], VOXEL_MAT.FOLIAGE);
    stampNanoFoliageCloud(grid, tx, ty + th - 2, tz, 9, 3, 7, isBlossom ? blossomDeep : pineDeep, isBlossom ? blossomSun : pineSun, 710 + i * 17);
    stampNanoFoliageCloud(grid, tx + (i % 2 === 0 ? 4 : -4), ty + th - 7, tz + 2, 7, 3, 6, isBlossom ? blossomDeep : pineDeep, isBlossom ? blossomSun : pineSun, 740 + i * 19);
  }

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -midDeckY * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Hero Pixel-Fine Landmark 6: 临水茅轩与青瓦水榭 (vSize = 0.048)
 * Direct 1:1 match to 故宫《千里江山图》 `macro_waterfall_village.jpg` bottom-left:
 * Combines a dark-slate tiled Song lakeside house with an open golden-straw thatched waterside stilt veranda
 * cantilevered gracefully over the green river on ultra-thin dark timber stilts!
 */
export function buildVoxelWatersideCorridor(): THREE.BufferGeometry {
  const vSize = 0.048;
  const sx = 126;
  const sy = 68;
  const sz = 72;
  const cx = 63;
  const cz = 36;
  const waterIy = 16;
  const deckY = waterIy + 8;
  const grid = new VoxelGrid(sx, sy, sz);

  // 1) Left Bank Dark-Tiled Song Lakeside Hall (青瓦临水厅堂)
  const pX = cx - 22;
  const pZ = cz - 2;
  grid.fillBox(pX - 20, deckY - 1, pZ - 13, pX + 20, deckY, pZ + 13, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(pX - 19, deckY + 1, pZ - 12, pX + 19, deckY + 1, pZ + 12, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
  for (const sxP of [-18, -9, 0, 9, 18]) {
    for (const szP of [-11, 0, 11]) {
      grid.fillBox(pX + sxP, 0, pZ + szP, pX + sxP, deckY - 2, pZ + szP, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  // Horizontal cross-bracing beneath deck
  grid.fillBox(pX - 18, waterIy + 2, pZ + 11, pX + 18, waterIy + 2, pZ + 11, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);

  const wBot = deckY + 2;
  const wTop = deckY + 17;
  grid.fillBox(pX - 14, wBot, pZ - 9, pX + 14, wTop, pZ + 9, PAL.plaster[0], PAL.plaster[1], PAL.plaster[2], VOXEL_MAT.ARCH);
  for (const wz of [-9, 9]) {
    grid.fillBox(pX - 9, wBot + 3, pZ + wz, pX + 9, wTop - 3, pZ + wz, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.80);
    for (const mx of [-9, -5, 0, 5, 9]) {
      grid.fillBox(pX + mx, wBot + 3, pZ + wz, pX + mx, wTop - 3, pZ + wz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    grid.fillBox(pX - 9, wBot + 7, pZ + wz, pX + 9, wBot + 7, pZ + wz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  }
  for (const px of [-18, -9, 0, 9, 18]) {
    for (const pz of [-11, 11]) {
      grid.fillBox(pX + px, wBot, pZ + pz, pX + px, wTop, pZ + pz, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    }
  }
  for (let dx = -18; dx <= 18; dx++) {
    grid.set(pX + dx, wBot + 1, pZ + 12, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    grid.set(pX + dx, wBot + 4, pZ + 12, PAL.vermilionBright[0], PAL.vermilionBright[1], PAL.vermilionBright[2], VOXEL_MAT.ARCH);
    if (dx % 4 === 0) {
      grid.fillBox(pX + dx, wBot + 2, pZ + 12, pX + dx, wBot + 3, pZ + 12, PAL.vermilion[0], PAL.vermilion[1], PAL.vermilion[2], VOXEL_MAT.ARCH);
    }
  }
  stampSongNanoRoof(grid, pX, wTop + 1, pZ, 24, 17, 12, PAL.roofTile, PAL.roofTileLight, PAL.roofRidge);

  // 2) Connected Open Golden-Thatch Waterside Stilt Veranda jutting over the river (`macro_waterfall_village.jpg`!)
  const gStart = pX + 19;
  const gEnd = cx + 48;
  const gZ = cz + 6;
  grid.fillBox(gStart, deckY - 1, gZ - 9, gEnd, deckY, gZ + 9, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(gStart, deckY + 1, gZ - 8, gEnd, deckY + 1, gZ + 8, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
  for (let x = gStart + 2; x <= gEnd - 2; x += 8) {
    for (const pz of [-8, 0, 8]) {
      grid.fillBox(x, 0, gZ + pz, x, deckY - 2, gZ + pz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    for (const pz of [-8, 8]) {
      grid.fillBox(x, wBot, gZ + pz, x, wBot + 12, gZ + pz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  // Slender horizontal brace across stilts over water
  grid.fillBox(gStart + 2, waterIy + 2, gZ + 8, gEnd - 2, waterIy + 2, gZ + 8, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  for (let x = gStart; x <= gEnd; x++) {
    grid.set(x, wBot + 1, gZ + 8, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    grid.set(x, wBot + 4, gZ + 8, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    if (x % 4 === 0) {
      grid.fillBox(x, wBot + 2, gZ + 8, x, wBot + 3, gZ + 8, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    grid.set(x, wBot + 12, gZ + 8, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    grid.set(x, wBot + 12, gZ - 8, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
  }
  // Golden-straw pitched thatch roof over the open waterside pavilion (`临水茅轩`!)
  stampSongNanoRoof(
    grid,
    Math.round((gStart + gEnd) * 0.5),
    wBot + 13,
    gZ,
    Math.round((gEnd - gStart) * 0.5) + 4,
    12,
    9,
    PAL.thatch,
    PAL.thatchLight,
    PAL.warmTimber
  );

  // Two tiny Song scholars conversing inside the breezy waterside veranda
  grid.fillBox(cx + 16, wBot, gZ + 4, cx + 16, wBot + 5, gZ + 4, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);
  grid.set(cx + 16, wBot + 6, gZ + 4, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx + 24, wBot, gZ + 3, cx + 24, wBot + 5, gZ + 3, PAL.scholarRobe[0], PAL.scholarRobe[1], PAL.scholarRobe[2], VOXEL_MAT.ARCH);
  grid.set(cx + 24, wBot + 6, gZ + 3, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -waterIy * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Hero Pixel-Fine Landmark 7: 溪涧木桥 (Ultra-slender bowed Song stilt footbridge, vSize = 0.044)
 * Direct 1:1 match to 故宫《千里江山图》 `macro_emperor_fall.jpg` center mountain gorge bridge!
 */
export function buildVoxelCreekFootbridge(): THREE.BufferGeometry {
  const vSize = 0.044;
  const sx = 112;
  const sy = 50;
  const sz = 29;
  const cx = 56;
  const cz = 14;
  const waterIy = 14;
  const grid = new VoxelGrid(sx, sy, sz);

  const deckYAt = (lx: number): number => {
    const t = Math.max(-1, Math.min(1, lx / 50));
    return waterIy + 6 + Math.round((1 - t * t) * 7.5);
  };

  for (let x = 5; x <= sx - 6; x++) {
    const lx = x - cx;
    const dy = deckYAt(lx);
    for (let dz = -4; dz <= 4; dz++) {
      const col = Math.abs(dz) === 4 || x % 4 === 0 ? PAL.darkTimber : PAL.warmTimber;
      grid.set(x, dy, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    }
    for (const side of [-4, 4]) {
      grid.set(x, dy + 4, cz + side, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
      grid.set(x, dy + 2, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      if (x % 6 === 0) {
        grid.fillBox(x, dy + 1, cz + side, x, dy + 4, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      }
    }
  }
  // Slender irregular Song wooden stilt posts with horizontal cross-ties (`macro_emperor_fall.jpg`!)
  for (const px of [-36, -24, -12, 0, 12, 24, 36]) {
    const dy = deckYAt(px);
    for (const side of [-4, 4]) {
      grid.fillBox(cx + px, 0, cz + side, cx + px, dy - 1, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
    grid.fillBox(cx + px, dy - 2, cz - 4, cx + px, dy - 2, cz + 4, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    if (Math.abs(px) <= 24) {
      grid.fillBox(cx + px, waterIy + 3, cz - 4, cx + px, waterIy + 3, cz + 4, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  // Miniature Song scholar with umbrella crossing the slender mountain creek bridge
  const sy0 = deckYAt(5) + 1;
  grid.fillBox(cx + 5, sy0, cz, cx + 5, sy0 + 4, cz, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);
  grid.set(cx + 5, sy0 + 5, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -waterIy * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Hero Pixel-Fine Landmark 8: 山涧水磨坊 (Authentic 《千里江山图》 Mountain Stream Waterwheel Millhouse, vSize = 0.042)
 */
export function buildVoxelWaterwheelMill(): THREE.BufferGeometry {
  const vSize = 0.042;
  const sx = 92;
  const sy = 68;
  const sz = 62;
  const cx = 46;
  const cz = 31;
  const baseIy = 18;
  const grid = new VoxelGrid(sx, sy, sz);

  // Natural mossy creek stone abutment & timber stilts
  for (let y = 0; y <= baseIy; y++) {
    for (let dx = -24; dx <= 16; dx++) {
      for (let dz = -14; dz <= 14; dz++) {
        if (y < baseIy - 4 && Math.abs(dx) + Math.abs(dz) > 33) continue;
        const hash = (dx * 11 + dz * 19 + y * 7) & 7;
        const c = hash < 2 ? PAL.stoneMoss : hash < 4 ? PAL.stoneDark : PAL.stone;
        grid.set(cx + dx, y, cz + dz, c[0], c[1], c[2], VOXEL_MAT.ARCH);
      }
    }
  }
  // Thatched timber millhouse
  const hBot = baseIy + 1;
  const hTop = baseIy + 18;
  grid.fillBox(cx - 21, hBot, cz - 11, cx + 13, hTop, cz + 11, PAL.plaster[0], PAL.plaster[1], PAL.plaster[2], VOXEL_MAT.ARCH);
  for (const px of [-21, -4, 13]) {
    for (const pz of [-11, 11]) {
      grid.fillBox(cx + px, hBot, cz + pz, cx + px, hTop, cz + pz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  grid.fillBox(cx - 15, hBot + 5, cz + 11, cx - 7, hTop - 5, cz + 11, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.80);
  grid.fillBox(cx + 2, hBot + 1, cz + 11, cx + 8, hBot + 11, cz + 11, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  stampSongNanoRoof(grid, cx - 4, hTop + 1, cz, 23, 16, 12, PAL.thatch, PAL.thatchLight, PAL.warmTimber);

  // Ultra-fine spoked circular wooden waterwheel (水车) mounted on the right gable wall
  const wx = cx + 17;
  const wy = baseIy + 7;
  const rWheel = 12;
  for (let a = 0; a < 48; a++) {
    const rad = (a / 48) * Math.PI * 2;
    const dy = Math.round(Math.sin(rad) * rWheel);
    const dz = Math.round(Math.cos(rad) * rWheel);
    grid.fillBox(wx, wy + dy, cz + dz, wx + 2, wy + dy, cz + dz, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
    if (a % 6 === 0) {
      for (let k = 0; k <= rWheel; k++) {
        grid.set(wx + 1, wy + Math.round(Math.sin(rad) * k), cz + Math.round(Math.cos(rad) * k), PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      }
    }
  }
  // Axle + elevated wooden flume aqueduct (引水槽)
  grid.fillBox(cx + 12, wy, cz, wx + 4, wy, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(wx, wy + rWheel + 2, cz - 24, wx + 2, wy + rWheel + 3, cz + 2, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(wx + 1, wy + rWheel + 3, cz - 24, wx + 1, wy + rWheel + 3, cz + 2, 0.70, 0.65, 0.46, VOXEL_MAT.CLOUD);

  // Miniature miller standing by the doorway
  grid.fillBox(cx + 5, hBot, cz + 13, cx + 5, hBot + 5, cz + 13, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);
  grid.set(cx + 5, hBot + 6, cz + 13, PAL.thatchLight[0], PAL.thatchLight[1], PAL.thatchLight[2], VOXEL_MAT.ARCH);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -baseIy * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}

/**
 * Hero Pixel-Fine Landmark 5: 乌篷渔舟 (Ultra-fine vSize = 0.042)
 */
export function buildVoxelFishingSkiff(): THREE.BufferGeometry {
  const vSize = 0.042;
  const sx = 67;
  const sy = 28;
  const sz = 21;
  const cx = 33;
  const cz = 10;
  const grid = new VoxelGrid(sx, sy, sz);

  for (let x = 4; x <= sx - 5; x++) {
    const dist = Math.abs(x - cx);
    const halfBeam = dist < 13 ? 6 : dist < 20 ? 5 : dist < 25 ? 3 : dist < 29 ? 2 : 0;
    const sheerY = dist >= 25 ? 4 : dist >= 19 ? 3 : dist >= 12 ? 2 : dist >= 7 ? 1 : 0;
    for (let dz = -halfBeam; dz <= halfBeam; dz++) {
      grid.set(x, sheerY, cz + dz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      if (Math.abs(dz) === halfBeam && dist < 25) {
        grid.fillBox(x, sheerY + 1, cz + dz, x, sheerY + 2, cz + dz, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
        if (dist < 18) {
          grid.set(x, sheerY + 3, cz + dz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
        }
      }
    }
  }
  grid.fillBox(2, 5, cz, 3, 6, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(sx - 4, 5, cz, sx - 3, 6, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);

  // Ribbed woven bamboo canopy (乌篷)
  for (let x = cx - 14; x <= cx + 7; x++) {
    const col = x % 4 === 0 ? PAL.canopyRib : PAL.canopy;
    grid.fillBox(x, 4, cz - 5, x, 6, cz - 5, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.fillBox(x, 4, cz + 5, x, 6, cz + 5, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 7, cz - 4, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 7, cz + 4, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 8, cz - 3, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 8, cz + 3, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    for (let dz = -2; dz <= 2; dz++) {
      grid.set(x, 9, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    }
  }

  // Oarsman in conical bamboo hat (斗笠)
  const ox = cx + 15;
  grid.fillBox(ox, 3, cz, ox, 9, cz, PAL.scholarRobe[0], PAL.scholarRobe[1], PAL.scholarRobe[2], VOXEL_MAT.ARCH);
  grid.set(ox, 10, cz, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);
  for (let dx = -3; dx <= 3; dx++) {
    for (let dz = -3; dz <= 3; dz++) {
      const m = Math.abs(dx) + Math.abs(dz);
      if (m > 4) continue;
      grid.set(ox + dx, m <= 1 ? 12 : 11, cz + dz, PAL.thatchLight[0], PAL.thatchLight[1], PAL.thatchLight[2], VOXEL_MAT.ARCH);
    }
  }
  for (let k = 0; k < 11; k++) {
    grid.set(ox + 2 + k, Math.max(0, 9 - Math.floor(k * 0.82)), cz + 3, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
  }
  // Subtle bow lantern (emissive 0.86 -> refined silk in day, warm glow at night)
  grid.fillBox(cx - 22, 4, cz, cx - 22, 10, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx - 25, 11, cz, cx - 23, 11, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx - 25, 9, cz, cx - 25, 10, cz, PAL.lanternCore[0], PAL.lanternCore[1], PAL.lanternCore[2], VOXEL_MAT.ARCH, 0.86);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -0.04,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: false,
  });
}

/**
 * Hero Pixel-Fine Landmark 5B: 宋代江舟 · 桅帆客船 (vSize = 0.040)
 * Direct 1:1 match to 故宫《千里江山图》 `macro_bridge.jpg` & `macro_trees_creek.jpg` Song river cargo boats:
 * Sleek upturned timber hull, long ribbed woven-bamboo arched cabin, tall slender rigged mast with angled
 * diagonal stay ropes (桅杆斜拉索), furled yardarm, and boatmen!
 */
export function buildVoxelSailFerry(): THREE.BufferGeometry {
  const vSize = 0.040;
  const sx = 92;
  const sy = 68;
  const sz = 25;
  const cx = 46;
  const cz = 12;
  const grid = new VoxelGrid(sx, sy, sz);

  for (let x = 4; x <= sx - 5; x++) {
    const dist = Math.abs(x - cx);
    const halfBeam = dist < 18 ? 7 : dist < 28 ? 6 : dist < 35 ? 4 : dist < 40 ? 2 : 0;
    const sheerY = dist >= 36 ? 5 : dist >= 28 ? 4 : dist >= 18 ? 2 : dist >= 10 ? 1 : 0;
    for (let dz = -halfBeam; dz <= halfBeam; dz++) {
      grid.set(x, sheerY, cz + dz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      if (Math.abs(dz) === halfBeam && dist < 36) {
        grid.fillBox(x, sheerY + 1, cz + dz, x, sheerY + 3, cz + dz, PAL.warmTimber[0], PAL.warmTimber[1], PAL.warmTimber[2], VOXEL_MAT.ARCH);
        grid.set(x, sheerY + 4, cz + dz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
      }
    }
  }
  grid.fillBox(2, 6, cz, 3, 7, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(sx - 4, 6, cz, sx - 3, 7, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);

  // Long woven-bamboo Song arched cabin with small side windows (竹篷大船舱 — `macro_trees_creek.jpg`!)
  for (let x = cx - 10; x <= cx + 22; x++) {
    const col = x % 4 === 0 ? PAL.canopyRib : PAL.thatch;
    grid.fillBox(x, 4, cz - 6, x, 7, cz - 6, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.fillBox(x, 4, cz + 6, x, 7, cz + 6, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    if (x % 7 === 0) {
      grid.fillBox(x, 5, cz + 6, x + 1, 6, cz + 6, PAL.windowPaper[0], PAL.windowPaper[1], PAL.windowPaper[2], VOXEL_MAT.ARCH, 0.78);
    }
    grid.set(x, 8, cz - 5, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 8, cz + 5, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 9, cz - 4, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    grid.set(x, 9, cz + 4, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    for (let dz = -3; dz <= 3; dz++) {
      grid.set(x, 10, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    }
  }

  // Tall slender Song wooden mast + angled diagonal rigging forestay & backstay (`macro_bridge.jpg` & `macro_trees_creek.jpg`!)
  const mastX = cx - 8;
  const mastTop = 58;
  grid.fillBox(mastX, 2, cz, mastX, mastTop, cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  // Diagonal forestay to prow & backstay to stern
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    grid.set(Math.round(mastX - t * 28), Math.round(mastTop - 4 - t * 48), cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    grid.set(Math.round(mastX + t * 30), Math.round(mastTop - 6 - t * 44), cz, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  }
  // Graceful furled/half-hoisted Song horizontal-battened silk sail pennant
  const sailSilk: readonly [number, number, number] = [0.64, 0.56, 0.37];
  const batten: readonly [number, number, number] = [0.22, 0.14, 0.07];
  for (let y = 26; y <= 50; y++) {
    const t = (y - 26) / 24;
    const isBatten = (y - 26) % 6 === 0;
    const wFwd = Math.round(4 + Math.sin(t * Math.PI) * 2);
    const wAft = Math.round(10 - t * 3);
    for (let dx = -wFwd; dx <= wAft; dx++) {
      const col = isBatten ? batten : sailSilk;
      grid.set(mastX + dx, y, cz + (dx > 0 ? 1 : 0), col[0], col[1], col[2], VOXEL_MAT.ARCH);
    }
  }

  // Stern helmsman & bow poleman
  const hx = cx + 28;
  grid.fillBox(hx, 4, cz, hx, 10, cz, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);
  grid.fillBox(hx - 1, 11, cz - 1, hx + 1, 11, cz + 1, PAL.thatchLight[0], PAL.thatchLight[1], PAL.thatchLight[2], VOXEL_MAT.ARCH);
  const bx = cx - 26;
  grid.fillBox(bx, 4, cz, bx, 10, cz, PAL.scholarRobe[0], PAL.scholarRobe[1], PAL.scholarRobe[2], VOXEL_MAT.ARCH);
  grid.set(bx, 11, cz, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -0.04,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: false,
  });
}

/** Razor-crisp nano-voxel soaring Song white crane (丹顶白鹤, vSize = 0.045) */
export function buildVoxelCrane(): THREE.BufferGeometry {
  const vSize = 0.045;
  const grid = new VoxelGrid(29, 9, 17);
  const cx = 14;
  const cz = 8;
  grid.fillBox(cx, 3, cz - 4, cx, 3, cz + 4, PAL.craneWhite[0], PAL.craneWhite[1], PAL.craneWhite[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx, 4, cz - 6, cx, 4, cz - 5, PAL.craneWhite[0], PAL.craneWhite[1], PAL.craneWhite[2], VOXEL_MAT.ARCH);
  grid.set(cx, 4, cz - 7, PAL.craneCrown[0], PAL.craneCrown[1], PAL.craneCrown[2], VOXEL_MAT.ARCH);
  grid.fillBox(cx, 3, cz + 5, cx, 3, cz + 6, PAL.craneBlack[0], PAL.craneBlack[1], PAL.craneBlack[2], VOXEL_MAT.ARCH);
  for (const side of [-1, 1]) {
    grid.fillBox(cx + side * 1, 3, cz - 1, cx + side * 3, 3, cz + 1, PAL.craneWhite[0], PAL.craneWhite[1], PAL.craneWhite[2], VOXEL_MAT.ARCH);
    grid.fillBox(cx + side * 4, 4, cz - 1, cx + side * 8, 4, cz + 1, PAL.craneWhite[0], PAL.craneWhite[1], PAL.craneWhite[2], VOXEL_MAT.ARCH);
    grid.fillBox(cx + side * 9, 5, cz, cx + side * 11, 5, cz + 1, PAL.craneBlack[0], PAL.craneBlack[1], PAL.craneBlack[2], VOXEL_MAT.ARCH);
    grid.set(cx + side * 12, 5, cz + 1, PAL.craneBlack[0], PAL.craneBlack[1], PAL.craneBlack[2], VOXEL_MAT.ARCH);
  }
  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -3.5 * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: false,
  });
}

/**
 * Builds 4 pixel-fine shoreline micro-voxel prop archetypes (vSize = 0.022):
 * 0: Wang Ximeng Cobalt-Blue & Ochre River Rock Ledge (石青卧波矶石 — exact match to `macro_bridge.jpg` & `macro_trees_creek.jpg`!)
 * 1: Hair-Thin Feathery Dark-Ink Riverside Reeds & Water-Grass (汀草芦苇)
 * 2: Low Flat Ochre-and-Moss Riverbank Stone Cluster (苔石平矶)
 * 3: Airy Waterside Ink-Malachite Brushwood & Cobalt Pebble Cluster (水岸墨灌苔石)
 */
export function buildVoxelShorelineProps(): THREE.BufferGeometry[] {
  const vSize = 0.022;
  const geos: THREE.BufferGeometry[] = [];
  const reedDark = [0.042, 0.072, 0.032] as const;
  const reedTip = [0.24, 0.21, 0.092] as const;
  const shrubDeep = [0.016, 0.048, 0.026] as const;
  const shrubHi = [0.095, 0.195, 0.088] as const;

  // 0: Irregular Asymmetrical Northern Song Cobalt-Capped River Rock Ledge (`macro_bridge.jpg` bottom-left!)
  {
    const g = new VoxelGrid(44, 18, 32);
    const cx = 22, cz = 16;
    const lobes: ReadonlyArray<readonly [number, number, number, number, number, boolean]> = [
      [-7, 0, 11, 8, 11, true],
      [8, 2, 9, 7, 8, false],
      [0, -3, 8, 6, 7, true],
    ];
    for (const [ox, oz, rx, rz, maxH, isCobalt] of lobes) {
      for (let y = 0; y <= maxH; y++) {
        const shrink = y / Math.max(1, maxH);
        const erx = Math.max(1, Math.round(rx * (1 - shrink * 0.68)));
        const erz = Math.max(1, Math.round(rz * (1 - shrink * 0.68)));
        for (let dx = -erx; dx <= erx; dx++) {
          for (let dz = -erz; dz <= erz; dz++) {
            const d2 = (dx * dx) / Math.max(1, erx * erx) + (dz * dz) / Math.max(1, erz * erz);
            const h = tinyHash(cx + ox + dx, y, cz + oz + dz, 910);
            if (d2 > 0.88 + (h - 0.5) * 0.36) continue;
            const col =
              y <= Math.floor(maxH * 0.40)
                ? (h < 0.35 ? PAL.stoneDark : PAL.stone)
                : isCobalt
                  ? (dx > 1 ? PAL.stoneMint : PAL.stoneCobalt)
                  : (h > 0.68 ? PAL.stoneCobalt : PAL.stoneMint);
            g.set(cx + ox + dx, y, cz + oz + dz, col[0], col[1], col[2], VOXEL_MAT.TERRAIN);
          }
        }
      }
    }
    geos.push(buildCulledVoxelGeometry(g, { voxelSize: vSize, originX: -(cx + 0.5) * vSize, originY: -1 * vSize, originZ: -(cz + 0.5) * vSize, skipBottomAtY0: true }));
  }

  // 1: Hair-Thin Feathery Dark-Ink Riverside Reeds & Sedge (`macro_bridge.jpg` & `macro_emperor_fall.jpg`!)
  {
    const g = new VoxelGrid(36, 36, 34);
    const cx = 18, cz = 17;
    const stalks: ReadonlyArray<readonly [number, number, number, number]> = [
      [-10, -4, 22, -1], [-6, 4, 28, 1], [-2, -6, 25, -1], [2, 2, 31, 1],
      [6, -3, 24, 1], [10, 3, 20, 1], [-8, 2, 19, -1], [0, 6, 23, 0],
      [5, 6, 21, 1], [-4, -2, 27, -1], [8, -6, 18, 1], [-1, 0, 29, 1],
      [-11, 1, 16, -1], [11, -1, 17, 1],
    ];
    for (const [sx0, sz0, sh, lean] of stalks) {
      for (let y = 0; y <= sh; y++) {
        const t = y / sh;
        const x = cx + sx0 + Math.round(t * t * lean * 3.0);
        const z = cz + sz0;
        const col = t > 0.78 ? reedTip : reedDark;
        g.set(x, y, z, col[0], col[1], col[2], VOXEL_MAT.FOLIAGE);
      }
    }
    geos.push(buildCulledVoxelGeometry(g, { voxelSize: vSize, originX: -(cx + 0.5) * vSize, originY: -2 * vSize, originZ: -(cz + 0.5) * vSize, skipBottomAtY0: true }));
  }

  // 2: Low Flat Ochre-and-Moss Riverbank Stone Cluster
  {
    const g = new VoxelGrid(38, 16, 30);
    const cx = 19, cz = 15;
    const stones: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [-6, 0, 9, 7, 7],
      [7, -1, 8, 6, 6],
      [1, 5, 7, 5, 5],
    ];
    for (const [ox, oz, rx, rz, maxH] of stones) {
      for (let y = 0; y <= maxH; y++) {
        const erx = Math.max(1, rx - y);
        const erz = Math.max(1, rz - Math.floor(y * 0.8));
        for (let dx = -erx; dx <= erx; dx++) {
          for (let dz = -erz; dz <= erz; dz++) {
            const h = tinyHash(cx + ox + dx, y, cz + oz + dz, 930);
            if ((dx * dx) / Math.max(1, erx * erx) + (dz * dz) / Math.max(1, erz * erz) > 0.92 + (h - 0.5) * 0.3) continue;
            const col = y >= maxH - 1 ? PAL.stoneMint : h < 0.32 ? PAL.stoneDark : PAL.stone;
            g.set(cx + ox + dx, y, cz + oz + dz, col[0], col[1], col[2], VOXEL_MAT.TERRAIN);
          }
        }
      }
    }
    geos.push(buildCulledVoxelGeometry(g, { voxelSize: vSize, originX: -(cx + 0.5) * vSize, originY: -1 * vSize, originZ: -(cz + 0.5) * vSize, skipBottomAtY0: true }));
  }

  // 3: Airy Waterside Ink-Malachite Shrub & Cobalt Pebble Cluster
  {
    const g = new VoxelGrid(42, 24, 34);
    const cx = 21, cz = 17;
    for (let y = 0; y <= 6; y++) {
      const r = 8 - y;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r + 1; dz <= r - 1; dz++) {
          if (dx * dx + dz * dz > r * r + 1) continue;
          const col = y >= 4 ? PAL.stoneCobalt : y >= 2 ? PAL.stoneMoss : PAL.stone;
          g.set(cx - 5 + dx, y, cz + dz, col[0], col[1], col[2], VOXEL_MAT.TERRAIN);
        }
      }
    }
    stampNanoFoliageCloud(g, cx + 6, 2, cz, 9, 7, 7, shrubDeep, shrubHi, 941);
    stampNanoFoliageCloud(g, cx - 6, 4, cz + 3, 7, 6, 6, shrubDeep, shrubHi, 942);
    stampNanoFoliageCloud(g, cx, 6, cz - 3, 8, 6, 6, shrubDeep, shrubHi, 943);
    geos.push(buildCulledVoxelGeometry(g, { voxelSize: vSize, originX: -(cx + 0.5) * vSize, originY: -1 * vSize, originZ: -(cz + 0.5) * vSize, skipBottomAtY0: true }));
  }

  return geos;
}

/**
 * Hero Pixel-Fine Landmark 9: 村口木栈码头 (Authentic Song Timber Riverside Jetty & Lantern Post, vSize = 0.044)
 */
export function buildVoxelRiversideJetty(): THREE.BufferGeometry {
  const vSize = 0.044;
  const sx = 54;
  const sy = 30;
  const sz = 32;
  const cx = 27;
  const cz = 16;
  const waterIy = 12;
  const deckY = waterIy + 4;
  const grid = new VoxelGrid(sx, sy, sz);

  for (let x = 4; x <= sx - 5; x++) {
    for (let dz = -4; dz <= 4; dz++) {
      const col = x % 4 === 0 || Math.abs(dz) === 4 ? PAL.darkTimber : PAL.warmTimber;
      grid.set(x, deckY, cz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH);
    }
  }
  for (let x = 6; x <= sx - 6; x += 8) {
    for (const side of [-4, 4]) {
      grid.fillBox(x, 0, cz + side, x, deckY + 2, cz + side, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
    }
  }
  grid.fillBox(sx - 6, deckY + 1, cz + 4, sx - 6, deckY + 12, cz + 4, PAL.darkTimber[0], PAL.darkTimber[1], PAL.darkTimber[2], VOXEL_MAT.ARCH);
  grid.fillBox(sx - 6, deckY + 9, cz + 5, sx - 6, deckY + 11, cz + 5, PAL.lanternCore[0], PAL.lanternCore[1], PAL.lanternCore[2], VOXEL_MAT.ARCH, 0.85);
  grid.fillBox(cx + 5, deckY + 1, cz, cx + 5, deckY + 6, cz, PAL.scholarWhite[0], PAL.scholarWhite[1], PAL.scholarWhite[2], VOXEL_MAT.ARCH);
  grid.set(cx + 5, deckY + 7, cz, PAL.thatchLight[0], PAL.thatchLight[1], PAL.thatchLight[2], VOXEL_MAT.ARCH);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -(cx + 0.5) * vSize,
    originY: -waterIy * vSize,
    originZ: -(cz + 0.5) * vSize,
    skipBottomAtY0: true,
  });
}
