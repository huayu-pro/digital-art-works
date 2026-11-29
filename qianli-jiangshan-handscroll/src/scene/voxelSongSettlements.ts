import * as THREE from 'three';
import { buildCulledVoxelGeometry, VOXEL_MAT, VoxelGrid } from './voxelEngine';

export type SongSettlementStyle = 'opening' | 'eastValley' | 'valleyBridge' | 'scholars' | 'mountain' | 'estuary';

export interface AdaptiveSettlementOptions {
  readonly centerX: number;
  readonly centerZ: number;
  readonly seed: number;
  readonly style: SongSettlementStyle;
  readonly groundHeightAt: (x: number, z: number) => number;
}

export interface AdaptiveSettlementResult {
  readonly geometry: THREE.BufferGeometry;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly chimneyWorldPositions: ReadonlyArray<readonly [number, number, number]>;
}

// 1:1 Palace Museum 《千里江山图》 authentic Northern Song 界画 settlement palette (linear RGB)
const SPAL = {
  timberDark: [0.062, 0.040, 0.022] as const,
  timberWarm: [0.158, 0.098, 0.048] as const,
  columnRusset: [0.172, 0.096, 0.048] as const, // Aged dark-chestnut columns (zero neon red)
  tileDark: [0.044, 0.056, 0.062] as const,     // Song charcoal-slate roof tiles (青灰黛瓦)
  tileRib: [0.082, 0.096, 0.104] as const,
  ridgeAsh: [0.375, 0.345, 0.265] as const,     // Refined chalk-ash roof ridges (白灰正脊)
  thatchBase: [0.345, 0.235, 0.102] as const,   // Antique golden-straw thatch (茅舍)
  thatchLight: [0.455, 0.322, 0.142] as const,
  thatchShadow: [0.245, 0.165, 0.072] as const,
  plaster: [0.535, 0.445, 0.285] as const,      // Warm Song silk-ivory limewash wall (素粉墙)
  plasterShade: [0.415, 0.335, 0.208] as const,
  stone: [0.265, 0.190, 0.108] as const,        // Ochre Song masonry retaining wall & plinth
  stoneLight: [0.355, 0.260, 0.148] as const,
  stoneDark: [0.165, 0.118, 0.068] as const,
  windowLattice: [0.205, 0.150, 0.084] as const,// Shaded cedar lattice in day, blooms amber at night
  bambooFence: [0.255, 0.215, 0.108] as const,
  bambooPost: [0.155, 0.118, 0.058] as const,
  netHemp: [0.420, 0.365, 0.238] as const,      // Sun-bleached hemp fishing nets on drying racks
  robeIndigo: [0.078, 0.148, 0.205] as const,   // Miniature Song traveler / scholar robes (寸马豆人)
  robeIvory: [0.620, 0.545, 0.365] as const,
  robeOchre: [0.315, 0.195, 0.095] as const,
  hatBamboo: [0.445, 0.335, 0.155] as const,    // Conical bamboo hat (斗笠)
  skinWarm: [0.480, 0.345, 0.225] as const,
};

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Stamps a single miniature 5-voxel tall "寸马豆人" Northern Song traveler/scholar/fisherman */
function stampSongFigure(
  grid: VoxelGrid,
  gx: number,
  groundIy: number,
  gz: number,
  robeCol: readonly [number, number, number],
  hasHat: boolean,
  hasPole = false
): void {
  const y = groundIy;
  // Legs / lower robe
  grid.set(gx, y, gz, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx, y + 1, gz, robeCol[0], robeCol[1], robeCol[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx, y + 2, gz, robeCol[0], robeCol[1], robeCol[2], VOXEL_MAT.ARCH, 0);
  // Head
  grid.set(gx, y + 3, gz, SPAL.skinWarm[0], SPAL.skinWarm[1], SPAL.skinWarm[2], VOXEL_MAT.ARCH, 0);
  if (hasHat) {
    // Classic Northern Song broad bamboo conical hat (斗笠)
    grid.set(gx, y + 4, gz, SPAL.hatBamboo[0], SPAL.hatBamboo[1], SPAL.hatBamboo[2], VOXEL_MAT.ARCH, 0);
    grid.set(gx - 1, y + 4, gz, SPAL.hatBamboo[0] * 0.9, SPAL.hatBamboo[1] * 0.9, SPAL.hatBamboo[2] * 0.9, VOXEL_MAT.ARCH, 0);
    grid.set(gx + 1, y + 4, gz, SPAL.hatBamboo[0] * 0.9, SPAL.hatBamboo[1] * 0.9, SPAL.hatBamboo[2] * 0.9, VOXEL_MAT.ARCH, 0);
    grid.set(gx, y + 4, gz - 1, SPAL.hatBamboo[0] * 0.9, SPAL.hatBamboo[1] * 0.9, SPAL.hatBamboo[2] * 0.9, VOXEL_MAT.ARCH, 0);
    grid.set(gx, y + 4, gz + 1, SPAL.hatBamboo[0] * 0.9, SPAL.hatBamboo[1] * 0.9, SPAL.hatBamboo[2] * 0.9, VOXEL_MAT.ARCH, 0);
  } else {
    // Scholar topknot
    grid.set(gx, y + 4, gz, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.ARCH, 0);
  }
  if (hasPole) {
    // Shoulder carrying pole & twin firewood/fish baskets (负薪担夫)
    for (let dx = -3; dx <= 3; dx++) {
      grid.set(gx + dx, y + 2, gz, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0);
    }
    grid.set(gx - 3, y + 1, gz, SPAL.thatchBase[0], SPAL.thatchBase[1], SPAL.thatchBase[2], VOXEL_MAT.ARCH, 0);
    grid.set(gx + 3, y + 1, gz, SPAL.thatchBase[0], SPAL.thatchBase[1], SPAL.thatchBase[2], VOXEL_MAT.ARCH, 0);
  }
}

/** Stamps an authentic Song wooden fishing-net drying rack (晒网架) with draped pale-hemp net */
function stampFishingNetRack(grid: VoxelGrid, gx: number, gy: number, gz: number, alongX: boolean): void {
  const len = 10;
  const h = 7;
  for (let t = -Math.floor(len / 2); t <= Math.floor(len / 2); t++) {
    const x = alongX ? gx + t : gx;
    const z = alongX ? gz : gz + t;
    // Twin end support stakes driven into ground
    if (Math.abs(t) === Math.floor(len / 2)) {
      grid.fillBox(x, Math.max(0, gy - 4), z, x, gy + h, z, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.ARCH, 0);
    }
    // Top horizontal pole
    grid.set(x, gy + h, z, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0);
    // Catenary draped fishing net mesh
    if (Math.abs(t) < Math.floor(len / 2)) {
      const sag = Math.round((1 - (t * t) / ((len * 0.5) * (len * 0.5))) * 2.5);
      for (let dy = 1; dy <= 3 + sag; dy++) {
        if ((t + dy) % 2 === 0 || dy === 1) {
          grid.set(x, gy + h - dy, z, SPAL.netHemp[0], SPAL.netHemp[1], SPAL.netHemp[2], VOXEL_MAT.ARCH, 0);
        }
      }
    }
  }
}

interface SongHouseSpec {
  readonly lx: number; // local grid center X
  readonly lz: number; // local grid center Z
  readonly halfW: number;
  readonly halfD: number;
  readonly wallH: number;
  readonly roofH: number;
  readonly isThatch: boolean;
  readonly hasChimney: boolean;
  readonly hasVeranda: boolean;
}

/**
 * Stamps ONE terrain-conforming Song dwelling (either golden-straw thatched cottage 茅舍 or
 * charcoal-tile hip-and-gable hall 青瓦民居) with deep stone masonry foundation skirting down to exact terrain!
 * Returns optional chimney top [gx, gy, gz] in local grid units.
 */
function stampTerrainConformingHouse(
  grid: VoxelGrid,
  spec: SongHouseSpec,
  localGroundIyAt: (gx: number, gz: number) => number,
  rand: () => number
): readonly [number, number, number] | null {
  const { lx, lz, halfW, halfD, wallH, roofH, isThatch, hasChimney, hasVeranda } = spec;

  // Sample exact terrain under the entire footprint so the stone plinth hugs steep slopes with ZERO floating corners!
  let maxG = 2;
  let minG = 999;
  for (let dx = -halfW - 1; dx <= halfW + 1; dx += 2) {
    for (let dz = -halfD - 1; dz <= halfD + 1; dz += 2) {
      const g = localGroundIyAt(lx + dx, lz + dz);
      if (g > maxG) maxG = g;
      if (g < minG) minG = g;
    }
  }
  const floorIy = Math.max(4, Math.min(grid.sy - wallH - roofH - 8, maxG + 1));

  // 1) Solid Song stone retaining plinth & foundation skirt descending well below lowest terrain point
  const plinthMargin = hasVeranda ? 2 : 1;
  for (let dx = -halfW - plinthMargin; dx <= halfW + plinthMargin; dx++) {
    for (let dz = -halfD - plinthMargin; dz <= halfD + plinthMargin + (hasVeranda ? 2 : 0); dz++) {
      const gx = lx + dx;
      const gz = lz + dz;
      const gIy = localGroundIyAt(gx, gz);
      const yBot = Math.max(0, Math.min(minG, gIy) - 5);
      const isEdge =
        Math.abs(dx) === halfW + plinthMargin ||
        dz === -halfD - plinthMargin ||
        dz === halfD + plinthMargin + (hasVeranda ? 2 : 0);
      for (let y = yBot; y <= floorIy; y++) {
        // Only fill perimeter walls below top deck to keep vertex count lean while guaranteeing 100% solid outer skirt
        if (!isEdge && y < floorIy) continue;
        const checker = ((gx + gz + y) & 1) === 0;
        const col = y === floorIy ? SPAL.stoneLight : checker ? SPAL.stone : SPAL.stoneDark;
        grid.set(gx, y, gz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
      }
    }
  }

  // Front stone entry steps leading down to terrain
  const stepZ = lz + halfD + plinthMargin + (hasVeranda ? 2 : 0) + 1;
  const frontGround = localGroundIyAt(lx, stepZ + 2);
  const stepDrop = Math.max(1, Math.min(6, floorIy - frontGround));
  for (let s = 0; s < stepDrop; s++) {
    const sy = floorIy - s;
    const sz = stepZ + s;
    grid.fillBox(lx - 2, Math.max(0, sy - 3), sz, lx + 2, sy, sz, SPAL.stoneLight[0], SPAL.stoneLight[1], SPAL.stoneLight[2], VOXEL_MAT.ARCH, 0);
  }

  // 2) Timber post-and-beam frame (木构梁柱), Song ivory limewash walls (粉墙) & glowing night lattice windows (花格窗)
  const wallTopY = floorIy + wallH;
  for (let y = floorIy + 1; y <= wallTopY; y++) {
    for (let dx = -halfW; dx <= halfW; dx++) {
      for (let dz = -halfD; dz <= halfD; dz++) {
        const isWallX = Math.abs(dx) === halfW;
        const isWallZ = Math.abs(dz) === halfD;
        if (!isWallX && !isWallZ) continue;

        const isCornerCol = isWallX && isWallZ;
        const isMidCol = (isWallZ && Math.abs(dx) === Math.floor(halfW * 0.5)) || (isWallX && dz === 0);
        const isTopBeam = y === wallTopY;
        const isBaseWainscot = y <= floorIy + 2;

        // Centered doorway on front (+Z) wall
        const isDoor = dz === halfD && Math.abs(dx) <= 1 && y <= floorIy + Math.min(6, wallH - 2);
        // Lattice windows on front & side walls
        const isFrontWin =
          dz === halfD &&
          Math.abs(dx) >= 3 &&
          Math.abs(dx) <= halfW - 2 &&
          Math.abs(dx) !== Math.floor(halfW * 0.5) &&
          y >= floorIy + 3 &&
          y <= wallTopY - 2;
        const isSideWin =
          isWallX &&
          Math.abs(dz) >= 1 &&
          Math.abs(dz) <= halfD - 2 &&
          y >= floorIy + 3 &&
          y <= wallTopY - 2;

        if (isDoor) {
          // Deep shaded doorway recess + warm lantern glow inside at night
          grid.set(lx + dx, y, lz + dz, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.ARCH, 0.35);
          continue;
        }

        if (isCornerCol || isMidCol || isTopBeam) {
          const col = isCornerCol ? SPAL.columnRusset : SPAL.timberDark;
          grid.set(lx + dx, y, lz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
        } else if (isFrontWin || isSideWin) {
          const isMullion = (dx + y) % 2 === 0 && (dz + y) % 2 === 0;
          if (isMullion) {
            grid.set(lx + dx, y, lz + dz, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0.2);
          } else {
            // Subtle shaded cedar-paper in daylight, glowing warm 2100K amber candle-paper at night!
            grid.set(lx + dx, y, lz + dz, SPAL.windowLattice[0], SPAL.windowLattice[1], SPAL.windowLattice[2], VOXEL_MAT.ARCH, 0.72);
          }
        } else if (isBaseWainscot) {
          grid.set(lx + dx, y, lz + dz, SPAL.plasterShade[0], SPAL.plasterShade[1], SPAL.plasterShade[2], VOXEL_MAT.ARCH, 0);
        } else {
          const wallTint = rand() < 0.18 ? SPAL.plasterShade : SPAL.plaster;
          grid.set(lx + dx, y, lz + dz, wallTint[0], wallTint[1], wallTint[2], VOXEL_MAT.ARCH, 0);
        }
      }
    }
  }

  // Optional open front timber veranda columns & balustrade (前廊栏杆)
  if (hasVeranda) {
    const vz = lz + halfD + 3;
    for (let dx = -halfW; dx <= halfW; dx++) {
      if (Math.abs(dx) <= 1) continue; // step opening
      grid.set(lx + dx, floorIy + 2, vz, SPAL.columnRusset[0], SPAL.columnRusset[1], SPAL.columnRusset[2], VOXEL_MAT.ARCH, 0);
      if (Math.abs(dx) % 2 === 0) {
        grid.set(lx + dx, floorIy + 1, vz, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0);
      }
    }
    for (const px of [-halfW, halfW]) {
      grid.fillBox(lx + px, floorIy + 1, vz, lx + px, wallTopY, vz, SPAL.columnRusset[0], SPAL.columnRusset[1], SPAL.columnRusset[2], VOXEL_MAT.ARCH, 0);
    }
  }

  // 3) Roof: Golden-straw layered thatch (茅舍) OR Song concave grey-tile hip-and-gable roof (青瓦歇山顶)
  const eaveW = halfW + 2;
  const eaveD = halfD + (hasVeranda ? 4 : 2);
  const roofBaseY = wallTopY + 1;

  for (let layer = 0; layer <= roofH; layer++) {
    const t = layer / Math.max(1, roofH);
    const curve = isThatch ? Math.pow(t, 0.92) : Math.pow(t, 0.78);
    const hw = isThatch
      ? Math.max(halfW - 1, Math.round(eaveW - curve * 2.5))
      : Math.max(2, Math.round(eaveW - curve * Math.max(2, eaveW - Math.max(3, Math.floor(eaveW * 0.42)))));
    const hd = Math.max(0, Math.round(eaveD - curve * eaveD));
    const y = roofBaseY + layer;

    for (let dx = -hw; dx <= hw; dx++) {
      for (let dz = -hd; dz <= hd; dz++) {
        const isEdgeX = Math.abs(dx) === hw;
        const isEdgeZ = Math.abs(dz) === hd;
        const isCorner = isEdgeX && isEdgeZ;
        const isTopRidge = layer === roofH;

        if (isThatch) {
          // Layered golden-straw thatch with thick eave overhang & bamboo ridge pole
          const isStrawBand = (Math.abs(dx) + layer) % 3 === 0;
          const col = isTopRidge
            ? SPAL.timberWarm
            : layer === 0 && (isEdgeX || isEdgeZ)
              ? SPAL.thatchShadow
              : isStrawBand
                ? SPAL.thatchLight
                : SPAL.thatchBase;
          grid.set(lx + dx, y, lz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
        } else {
          // Concave charcoal-slate Song tile roof with white-ash ridges & 2-step upturned flying eaves!
          const isDiagHip = Math.abs(Math.abs(dx) - Math.abs(dz) - (hw - hd)) <= 0 && layer > 0;
          const isTileRib = (Math.abs(dx) % 2 === 0 && isEdgeZ) || (Math.abs(dz) % 2 === 0 && isEdgeX);
          const col = isTopRidge || isCorner || isDiagHip ? SPAL.ridgeAsh : isTileRib ? SPAL.tileRib : SPAL.tileDark;
          grid.set(lx + dx, y, lz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);

          if (layer === 0 && isCorner) {
            const ox = dx > 0 ? 1 : -1;
            const oz = dz > 0 ? 1 : -1;
            grid.set(lx + dx + ox, y + 1, lz + dz + oz, SPAL.ridgeAsh[0], SPAL.ridgeAsh[1], SPAL.ridgeAsh[2], VOXEL_MAT.ARCH, 0);
            grid.set(lx + dx + ox, y + 2, lz + dz + oz, SPAL.ridgeAsh[0], SPAL.ridgeAsh[1], SPAL.ridgeAsh[2], VOXEL_MAT.ARCH, 0);
          }
          if (isTopRidge && Math.abs(dx) === hw && dz === 0) {
            grid.set(lx + dx, y + 1, lz, SPAL.ridgeAsh[0], SPAL.ridgeAsh[1], SPAL.ridgeAsh[2], VOXEL_MAT.ARCH, 0);
            grid.set(lx + dx, y + 2, lz, SPAL.ridgeAsh[0], SPAL.ridgeAsh[1], SPAL.ridgeAsh[2], VOXEL_MAT.ARCH, 0);
          }
        }
      }
    }
  }

  // Optional Song rustic plaster chimney stack for hearth smoke!
  if (hasChimney) {
    const chX = lx + Math.max(2, halfW - 3);
    const chZ = lz - Math.max(1, halfD - 2);
    const chTopY = roofBaseY + roofH + 2;
    grid.fillBox(chX, roofBaseY + 2, chZ, chX + 1, chTopY, chZ + 1, SPAL.stone[0], SPAL.stone[1], SPAL.stone[2], VOXEL_MAT.ARCH, 0);
    return [chX + 0.5, chTopY + 1, chZ + 0.5];
  }
  return null;
}

/** Stamps a curved terrain-hugging woven bamboo courtyard fence (临水竹篱) */
function stampBambooFenceArc(
  grid: VoxelGrid,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  angStart: number,
  angEnd: number,
  localGroundIyAt: (gx: number, gz: number) => number
): void {
  const steps = Math.max(16, Math.round(Math.abs(angEnd - angStart) * Math.max(rx, rz) * 1.4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = angStart + (angEnd - angStart) * t;
    // Leave an inviting rustic courtyard gate gap right near center-front
    if (Math.abs(t - 0.5) < 0.09) continue;

    const gx = Math.round(cx + Math.cos(ang) * rx);
    const gz = Math.round(cz + Math.sin(ang) * rz);
    if (gx < 2 || gx >= grid.sx - 2 || gz < 2 || gz >= grid.sz - 2) continue;
    const gy = localGroundIyAt(gx, gz);
    const isPost = i % 5 === 0;
    const h = isPost ? 4 : 3;
    const col = isPost ? SPAL.bambooPost : SPAL.bambooFence;
    for (let dy = -2; dy <= h; dy++) {
      if (dy < 0 || dy === 0 || dy === 2 || isPost || dy === h) {
        grid.set(gx, Math.max(0, gy + dy), gz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
      }
    }
  }
}

/** Stamps a miniature Northern Song pack-donkey/horse with rider or attendant (寸马豆人) */
function stampDonkeyTraveler(
  grid: VoxelGrid,
  gx: number,
  groundIy: number,
  gz: number,
  facingX: 1 | -1,
  riderRobe: readonly [number, number, number]
): void {
  const y = groundIy;
  const coat: readonly [number, number, number] = [0.225, 0.165, 0.105];
  const coatDark: readonly [number, number, number] = [0.135, 0.095, 0.062];
  // 4 slender legs
  grid.set(gx - 2, y, gz, coatDark[0], coatDark[1], coatDark[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx - 2, y + 1, gz, coatDark[0], coatDark[1], coatDark[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx + 2, y, gz, coatDark[0], coatDark[1], coatDark[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx + 2, y + 1, gz, coatDark[0], coatDark[1], coatDark[2], VOXEL_MAT.ARCH, 0);
  // Compact body
  for (let dx = -2; dx <= 2; dx++) {
    grid.set(gx + dx, y + 2, gz, coat[0], coat[1], coat[2], VOXEL_MAT.ARCH, 0);
  }
  // Neck & head
  grid.set(gx + facingX * 3, y + 3, gz, coat[0], coat[1], coat[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx + facingX * 4, y + 3, gz, coatDark[0], coatDark[1], coatDark[2], VOXEL_MAT.ARCH, 0);
  // Rider in Song robe + bamboo hat
  grid.set(gx, y + 3, gz, riderRobe[0], riderRobe[1], riderRobe[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx, y + 4, gz, riderRobe[0], riderRobe[1], riderRobe[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx, y + 5, gz, SPAL.skinWarm[0], SPAL.skinWarm[1], SPAL.skinWarm[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx, y + 6, gz, SPAL.hatBamboo[0], SPAL.hatBamboo[1], SPAL.hatBamboo[2], VOXEL_MAT.ARCH, 0);
  grid.set(gx - 1, y + 6, gz, SPAL.hatBamboo[0] * 0.9, SPAL.hatBamboo[1] * 0.9, SPAL.hatBamboo[2] * 0.9, VOXEL_MAT.ARCH, 0);
  grid.set(gx + 1, y + 6, gz, SPAL.hatBamboo[0] * 0.9, SPAL.hatBamboo[1] * 0.9, SPAL.hatBamboo[2] * 0.9, VOXEL_MAT.ARCH, 0);
}

/** Stamps a warm ochre-earth village footpath & stone courtyard paving so zero settlements sit on bare green lawns */
function stampOchreCourtyardPath(
  grid: VoxelGrid,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  halfWidth: number,
  localGroundIyAt: (gx: number, gz: number) => number,
  rand: () => number
): void {
  const steps = Math.max(12, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 1.4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = Math.round(x0 + (x1 - x0) * t + Math.sin(t * Math.PI * 2.0) * 1.4);
    const pz = Math.round(z0 + (z1 - z0) * t);
    for (let dx = -halfWidth; dx <= halfWidth; dx++) {
      for (let dz = -halfWidth; dz <= halfWidth; dz++) {
        if (dx * dx + dz * dz > halfWidth * halfWidth + 0.5) continue;
        const gx = px + dx;
        const gz = pz + dz;
        if (gx < 3 || gx >= grid.sx - 3 || gz < 3 || gz >= grid.sz - 3) continue;
        const gy = localGroundIyAt(gx, gz);
        const flagstone = (gx + gz) % 4 === 0 && rand() < 0.45;
        const col = flagstone ? SPAL.stoneLight : rand() < 0.35 ? SPAL.stone : SPAL.thatchBase;
        grid.set(gx, gy, gz, col[0] * 0.92, col[1] * 0.88, col[2] * 0.82, VOXEL_MAT.ARCH, 0);
      }
    }
  }
}

/** Stamps a traditional Song stone well (村口古井) with twin timber windlass posts */
function stampCourtyardWell(grid: VoxelGrid, gx: number, gy: number, gz: number): void {
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const m = Math.max(Math.abs(dx), Math.abs(dz));
      if (m === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
      const isRim = m >= 2 || (Math.abs(dx) === 1 && Math.abs(dz) === 1);
      const col = isRim ? SPAL.stoneLight : SPAL.stoneDark;
      grid.fillBox(gx + dx, Math.max(0, gy - 2), gz + dz, gx + dx, gy + (isRim ? 3 : 1), gz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
    }
  }
  grid.fillBox(gx - 2, gy + 4, gz, gx - 2, gy + 7, gz, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.ARCH, 0);
  grid.fillBox(gx + 2, gy + 4, gz, gx + 2, gy + 7, gz, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.ARCH, 0);
  grid.fillBox(gx - 2, gy + 7, gz, gx + 2, gy + 7, gz, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0);
}

/** Stamps an integrated courtyard Song tree (tall slender dark-ink pine, pale-celadon spring tree, or cinnabar maple) right inside the yard */
function stampCourtyardTree(
  grid: VoxelGrid,
  gx: number,
  gy: number,
  gz: number,
  kind: 'pine' | 'plum' | 'maple',
  rand: () => number
): void {
  const h = kind === 'pine' ? 22 : 17;
  // Tall razor-slender 1-voxel charcoal-ink trunk (55%+ clear exposed stem, matching 故宫原画)
  for (let dy = -2; dy <= h; dy++) {
    const sway = dy > 11 ? (kind === 'pine' ? 1 : -1) : 0;
    grid.set(gx + sway, Math.max(0, gy + dy), gz, SPAL.timberDark[0], SPAL.timberDark[1], SPAL.timberDark[2], VOXEL_MAT.FOLIAGE, 0);
  }
  const deep: readonly [number, number, number] =
    kind === 'pine' ? [0.014, 0.048, 0.032] : kind === 'plum' ? [0.46, 0.56, 0.36] : [0.22, 0.082, 0.036];
  const hi: readonly [number, number, number] =
    kind === 'pine' ? [0.056, 0.145, 0.078] : kind === 'plum' ? [0.68, 0.72, 0.54] : [0.36, 0.155, 0.064];
  const pads: ReadonlyArray<readonly [number, number, number, number, number]> =
    kind === 'pine'
      ? [
          [1, h + 1, 0, 6, 2],
          [-4, h - 3, 1, 5, 2],
          [5, h - 5, -1, 5, 2],
        ]
      : [
          [-1, h + 1, 0, 5, 2],
          [-4, h - 3, 1, 4, 2],
          [3, h - 2, -1, 4, 2],
        ];
  for (const [ox, oy, oz, rx, ry] of pads) {
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dz = -rx; dz <= rx; dz++) {
        for (let dx = -rx; dx <= rx; dx++) {
          const d = (dx * dx + dz * dz) / (rx * rx + 0.2) + (dy * dy) / (ry * ry + 0.2);
          if (d > 0.94 || (d > 0.44 && rand() < 0.42)) continue;
          const t = Math.max(0, Math.min(1, 0.38 + (dy / Math.max(1, ry)) * 0.45 + (rand() - 0.5) * 0.25));
          grid.set(
            gx + ox + dx,
            gy + oy + dy,
            gz + oz + dz,
            deep[0] * (1 - t) + hi[0] * t,
            deep[1] * (1 - t) + hi[1] * t,
            deep[2] * (1 - t) + hi[2] * t,
            VOXEL_MAT.FOLIAGE,
            0
          );
        }
      }
    }
  }
}

/** Stamps a delicate timber connecting corridor gallery (游廊) linking adjacent courtyard halls */
function stampCoveredCorridor(
  grid: VoxelGrid,
  x0: number,
  x1: number,
  gz: number,
  localGroundIyAt: (gx: number, gz: number) => number
): void {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  let baseIy = 2;
  for (let x = minX; x <= maxX; x += 2) {
    baseIy = Math.max(baseIy, localGroundIyAt(x, gz));
  }
  const deckY = Math.min(grid.sy - 16, baseIy + 1);
  for (let x = minX; x <= maxX; x++) {
    for (let dz = -2; dz <= 2; dz++) {
      const gIy = localGroundIyAt(x, gz + dz);
      grid.fillBox(x, Math.max(0, gIy - 3), gz + dz, x, deckY, gz + dz, SPAL.stone[0], SPAL.stone[1], SPAL.stone[2], VOXEL_MAT.ARCH, 0);
    }
    if ((x - minX) % 5 === 0 || x === maxX) {
      grid.fillBox(x, deckY + 1, gz - 2, x, deckY + 7, gz - 2, SPAL.columnRusset[0], SPAL.columnRusset[1], SPAL.columnRusset[2], VOXEL_MAT.ARCH, 0);
      grid.fillBox(x, deckY + 1, gz + 2, x, deckY + 7, gz + 2, SPAL.columnRusset[0], SPAL.columnRusset[1], SPAL.columnRusset[2], VOXEL_MAT.ARCH, 0);
    }
    grid.set(x, deckY + 2, gz + 2, SPAL.columnRusset[0], SPAL.columnRusset[1], SPAL.columnRusset[2], VOXEL_MAT.ARCH, 0);
    grid.set(x, deckY + 7, gz - 2, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0);
    grid.set(x, deckY + 7, gz + 2, SPAL.timberWarm[0], SPAL.timberWarm[1], SPAL.timberWarm[2], VOXEL_MAT.ARCH, 0);
    // Low grey-tile pitched corridor roof
    for (let dz = -3; dz <= 3; dz++) {
      const ry = deckY + 8 + (3 - Math.abs(dz) > 1 ? 1 : 0);
      const col = dz === 0 ? SPAL.ridgeAsh : Math.abs(x) % 2 === 0 ? SPAL.tileRib : SPAL.tileDark;
      grid.set(x, ry, gz + dz, col[0], col[1], col[2], VOXEL_MAT.ARCH, 0);
    }
  }
}

/**
 * Builds ONE unique terrain-conforming ultra-fine Northern Song village compound (vSize = 0.036)
 * where every cottage, courtyard hall, connecting corridor, ochre footpath, courtyard tree, stone well,
 * bamboo fence, fishing-net rack, and miniature "寸马豆人" figure adapts directly to exact `groundHeightAt(wx, wz)`!
 */
export function buildAdaptiveSongCompound(opts: AdaptiveSettlementOptions): AdaptiveSettlementResult {
  const { centerX, centerZ, seed, style, groundHeightAt } = opts;
  const vSize = 0.032;
  const sx = 198;
  const sy = 114;
  const sz = 152;
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const originX = centerX - cx * vSize;
  const originZ = centerZ - cz * vSize;

  // Measure baseline terrain across compound footprint
  let minWorldY = Infinity;
  for (let gx = 10; gx < sx - 10; gx += 12) {
    for (let gz = 10; gz < sz - 10; gz += 12) {
      const h = groundHeightAt(originX + gx * vSize, originZ + gz * vSize);
      if (h > -0.3 && h < minWorldY) minWorldY = h;
    }
  }
  if (!Number.isFinite(minWorldY)) minWorldY = 0.5;
  const originY = Math.max(-0.25, minWorldY - 0.32);

  const localGroundIyAt = (gx: number, gz: number): number => {
    const wx = originX + gx * vSize;
    const wz = originZ + gz * vSize;
    const h = Math.max(0.15, groundHeightAt(wx, wz));
    return Math.max(2, Math.min(sy - 36, Math.round((h - originY) / vSize)));
  };

  const grid = new VoxelGrid(sx, sy, sz);
  const rand = seededRng(seed);
  const chimneys: Array<readonly [number, number, number]> = [];

  // Curated per-region rich 5–6 building architectural compounds (ZERO sparse lawns or repeated boxes!)
  let houses: SongHouseSpec[];
  let includeNetRacks = false;
  let corridorSpan: readonly [number, number, number] | null = null;

  if (style === 'opening') {
    // 卷首初入茅茨: Warm riverside hamlet — double-bay main hall + side courtyard wings + thatch granaries
    houses = [
      { lx: cx - 8,  lz: cz - 18, halfW: 19, halfD: 11, wallH: 12, roofH: 12, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx + 32, lz: cz - 10, halfW: 13, halfD: 9,  wallH: 10, roofH: 10, isThatch: false, hasChimney: false, hasVeranda: false },
      { lx: cx + 36, lz: cz + 12, halfW: 13, halfD: 9,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: true,  hasVeranda: false },
      { lx: cx - 42, lz: cz + 8,  halfW: 13, halfD: 9,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx - 36, lz: cz - 16, halfW: 11, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: false, hasChimney: false, hasVeranda: false },
    ];
    corridorSpan = [cx + 12, cx + 22, cz - 14];
    includeNetRacks = true;
  } else if (style === 'eastValley') {
    // 东段溪谷村落: Terraced hillside cluster stepping organically up the ochre valley slope
    houses = [
      { lx: cx + 4,  lz: cz - 20, halfW: 20, halfD: 11, wallH: 12, roofH: 12, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx - 36, lz: cz - 12, halfW: 14, halfD: 9,  wallH: 10, roofH: 10, isThatch: false, hasChimney: false, hasVeranda: true },
      { lx: cx + 38, lz: cz + 4,  halfW: 13, halfD: 9,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: true,  hasVeranda: false },
      { lx: cx - 14, lz: cz + 14, halfW: 12, halfD: 8,  wallH: 9,  roofH: 8,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx + 32, lz: cz - 24, halfW: 11, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: false, hasChimney: false, hasVeranda: false },
    ];
    corridorSpan = [cx - 22, cx - 12, cz - 16];
  } else if (style === 'valleyBridge') {
    // 负薪过桥溪村: Winding road-side inn & thatched cottages welcoming woodcutters from the footbridge
    houses = [
      { lx: cx - 16, lz: cz - 18, halfW: 17, halfD: 10, wallH: 11, roofH: 11, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx + 24, lz: cz - 14, halfW: 15, halfD: 10, wallH: 10, roofH: 10, isThatch: true,  hasChimney: true,  hasVeranda: false },
      { lx: cx - 40, lz: cz + 10, halfW: 12, halfD: 8,  wallH: 9,  roofH: 8,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx + 10, lz: cz + 14, halfW: 12, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: false, hasChimney: false, hasVeranda: true },
      { lx: cx + 44, lz: cz + 8,  halfW: 10, halfD: 7,  wallH: 8,  roofH: 8,  isThatch: true,  hasChimney: false, hasVeranda: false },
    ];
    corridorSpan = [cx + 2, cx + 12, cz - 16];
  } else if (style === 'scholars') {
    // 松下清谈雅筑: Refined Song literati courtyard estate with main lecture hall, east/west study wings & corridors
    houses = [
      { lx: cx,      lz: cz - 22, halfW: 21, halfD: 11, wallH: 13, roofH: 12, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx - 38, lz: cz - 2,  halfW: 13, halfD: 10, wallH: 10, roofH: 10, isThatch: false, hasChimney: false, hasVeranda: true },
      { lx: cx + 38, lz: cz - 2,  halfW: 13, halfD: 9,  wallH: 10, roofH: 10, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx - 22, lz: cz + 18, halfW: 11, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: false, hasChimney: false, hasVeranda: false },
      { lx: cx + 22, lz: cz + 18, halfW: 11, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: false, hasVeranda: false },
    ];
    corridorSpan = [cx - 26, cx - 16, cz - 14];
  } else if (style === 'mountain') {
    // 溪山行旅山坳村舍: Rich terraced hamlet tucked beneath Emperor Peak western cascade
    houses = [
      { lx: cx + 8,  lz: cz - 20, halfW: 18, halfD: 10, wallH: 12, roofH: 11, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx - 32, lz: cz - 8,  halfW: 14, halfD: 9,  wallH: 10, roofH: 10, isThatch: true,  hasChimney: true,  hasVeranda: false },
      { lx: cx + 38, lz: cz + 8,  halfW: 12, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx - 6,  lz: cz + 14, halfW: 12, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: false, hasChimney: false, hasVeranda: true },
      { lx: cx - 42, lz: cz + 14, halfW: 10, halfD: 7,  wallH: 8,  roofH: 8,  isThatch: true,  hasChimney: false, hasVeranda: false },
    ];
    corridorSpan = [cx - 18, cx - 8, cz - 16];
  } else {
    // 临水竹篱渔村 (estuary): Dense iconic lakeside fishing settlement packing the cove with 6 cottages, paths & drying racks!
    houses = [
      { lx: cx - 12, lz: cz - 18, halfW: 18, halfD: 10, wallH: 11, roofH: 11, isThatch: true,  hasChimney: true,  hasVeranda: true },
      { lx: cx + 30, lz: cz - 12, halfW: 15, halfD: 9,  wallH: 10, roofH: 10, isThatch: false, hasChimney: true,  hasVeranda: true },
      { lx: cx - 44, lz: cz + 4,  halfW: 13, halfD: 9,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx + 8,  lz: cz + 12, halfW: 13, halfD: 8,  wallH: 9,  roofH: 9,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx + 44, lz: cz + 12, halfW: 11, halfD: 8,  wallH: 9,  roofH: 8,  isThatch: true,  hasChimney: false, hasVeranda: false },
      { lx: cx - 26, lz: cz + 22, halfW: 11, halfD: 7,  wallH: 8,  roofH: 8,  isThatch: false, hasChimney: false, hasVeranda: false },
    ];
    corridorSpan = [cx + 6, cx + 16, cz - 14];
    includeNetRacks = true;
  }

  // Ochre-earth footpaths & courtyard stone paving tying the whole settlement organically into the landscape
  stampOchreCourtyardPath(grid, cx - 52, cz + 24, cx + 52, cz + 16, 4, localGroundIyAt, rand);
  stampOchreCourtyardPath(grid, cx - 4, cz - 4, cx + 2, cz + 38, 4, localGroundIyAt, rand);
  stampOchreCourtyardPath(grid, cx - 28, cz + 2, cx + 26, cz + 6, 3, localGroundIyAt, rand);

  for (let i = 0; i < houses.length; i++) {
    const ch = stampTerrainConformingHouse(grid, houses[i], localGroundIyAt, rand);
    if (ch) {
      chimneys.push([originX + ch[0] * vSize, originY + ch[1] * vSize, originZ + ch[2] * vSize]);
    }
  }

  if (corridorSpan) {
    stampCoveredCorridor(grid, corridorSpan[0], corridorSpan[1], corridorSpan[2], localGroundIyAt);
  }

  // Curved woven bamboo courtyard fence enclosing the front lakeside yard
  stampBambooFenceArc(grid, cx, cz + 6, 62, 40, 0.14 * Math.PI, 0.86 * Math.PI, localGroundIyAt);

  // Courtyard stone well (古井) & integrated courtyard plum/pine/maple trees
  const wellX = cx + 18;
  const wellZ = cz + 24;
  stampCourtyardWell(grid, wellX, localGroundIyAt(wellX, wellZ), wellZ);
  stampCourtyardTree(grid, cx - 22, localGroundIyAt(cx - 22, cz + 4), cz + 4, style === 'scholars' ? 'plum' : 'pine', rand);
  stampCourtyardTree(grid, cx + 26, localGroundIyAt(cx + 26, cz + 20), cz + 20, style === 'estuary' ? 'maple' : 'plum', rand);
  stampCourtyardTree(grid, cx - 50, localGroundIyAt(cx - 50, cz - 14), cz - 14, 'pine', rand);

  // Authentic lakeside fishing-net drying racks (晒网架) in coastal & estuary settlements
  if (includeNetRacks) {
    const r1x = cx + 46;
    const r1z = cz + 34;
    stampFishingNetRack(grid, r1x, localGroundIyAt(r1x, r1z), r1z, true);
    const r2x = cx - 48;
    const r2z = cz + 32;
    stampFishingNetRack(grid, r2x, localGroundIyAt(r2x, r2z), r2z, true);
  }

  // "寸马豆人" rich Northern Song village life: conversing scholars, firewood carriers & pack-donkey travelers!
  const figSpots: ReadonlyArray<readonly [number, number, readonly [number, number, number], boolean, boolean]> = [
    [cx - 6,  cz + 16, SPAL.robeIvory,  false, false], // Conversing scholar 1
    [cx + 1,  cz + 18, SPAL.robeIndigo, false, false], // Conversing scholar 2
    [cx - 26, cz + 28, SPAL.robeOchre,  true,  true],  // Woodcutter / traveler with carrying pole
    [cx + 24, cz + 30, SPAL.robeIndigo, true,  false], // Villager strolling by fence
    [cx + 12, cz + 22, SPAL.robeIvory,  true,  false], // Villager by courtyard well
  ];
  for (let i = 0; i < figSpots.length; i++) {
    const [fx, fz, robe, hat, pole] = figSpots[i];
    const fy = localGroundIyAt(fx, fz);
    stampSongFigure(grid, fx, fy, fz, robe, hat, pole);
  }
  // Miniature Song scholar riding a donkey approaching the village gate (骑驴访友)
  const dx = cx - 10;
  const dz = cz + 36;
  stampDonkeyTraveler(grid, dx, localGroundIyAt(dx, dz), dz, 1, SPAL.robeIndigo);

  const geometry = buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: 0,
    originY: 0,
    originZ: 0,
    skipBottomAtY0: true,
  });

  return {
    geometry,
    originX,
    originY,
    originZ,
    chimneyWorldPositions: chimneys,
  };
}

/**
 * Builds miniature "寸马豆人" Song travelers, scholars, pole-carriers & a pack-donkey rider crossing the iconic
 * Cruciform Cross-Pavilion Bridge (x = 84.0) at ultra-fine vSize = 0.034!
 */
export function buildBridgeTravelersGeometry(): THREE.BufferGeometry {
  const vSize = 0.034;
  const sx = 460;
  const sy = 48;
  const sz = 24;
  const cx = Math.floor(sx / 2);
  const cz = Math.floor(sz / 2);
  const grid = new VoxelGrid(sx, sy, sz);

  // Exact match to buildVoxelCrossPavilionBridge() (vSize = 0.056, waterIy = 18, placed at scale [1.0, 0.90, 0.88])
  const bridgeDeckWorldY = (worldDx: number): number => {
    const bridgeLx = worldDx / (0.056 * 1.0);
    const a = Math.abs(bridgeLx);
    const deckIy =
      a <= 24
        ? 18 + 24
        : 18 + Math.round(24 - Math.pow(Math.min(1, (a - 24) / 128), 0.92) * 18.0);
    return (deckIy + 1 - 18) * 0.056 * 0.90;
  };

  const travelers: ReadonlyArray<readonly [number, number, readonly [number, number, number], boolean, boolean]> = [
    [-7.0,  0.06, SPAL.robeOchre,  true,  true],  // Woodcutter ascending east trestle ramp
    [-5.1, -0.05, SPAL.robeIvory,  false, false], // Scholar strolling toward central cruciform pavilion
    [-3.8,  0.05, SPAL.robeIndigo, false, false], // Companion scholar
    [-1.1, -0.04, SPAL.robeIvory,  false, false], // Visitor gazing over water from pavilion deck
    [ 0.8,  0.04, SPAL.robeIndigo, false, false], // Scholar pausing inside cross-pavilion
    [ 2.1, -0.05, SPAL.robeIndigo, true,  false], // Traveler descending west ramp
    [ 4.6,  0.05, SPAL.robeOchre,  true,  true],  // Pole-carrier returning toward village
    [ 6.9, -0.05, SPAL.robeIvory,  true,  false], // West bridgehead pedestrian
  ];

  const baseWorldY = 0.36;
  for (let i = 0; i < travelers.length; i++) {
    const [dx, dz, robe, hat, pole] = travelers[i];
    const gx = Math.round(cx + dx / vSize);
    const gz = Math.round(cz + dz / vSize);
    const wy = bridgeDeckWorldY(dx);
    const gy = Math.max(1, Math.round((wy - baseWorldY) / vSize));
    stampSongFigure(grid, gx, gy, gz, robe, hat, pole);
  }
  // Pack-donkey scholar crossing the west trestle span
  const donkeyDx = 3.2;
  const donkeyGx = Math.round(cx + donkeyDx / vSize);
  const donkeyGy = Math.max(1, Math.round((bridgeDeckWorldY(donkeyDx) - baseWorldY) / vSize));
  stampDonkeyTraveler(grid, donkeyGx, donkeyGy, cz, -1, SPAL.robeIvory);

  return buildCulledVoxelGeometry(grid, {
    voxelSize: vSize,
    originX: -cx * vSize,
    originY: baseWorldY,
    originZ: -cz * vSize,
    skipBottomAtY0: false,
  });
}
