import * as THREE from 'three';
import { WATERFALL_SITES, type WaterfallSiteSpec } from './songTerrainMath';
import { buildCulledVoxelGeometry, mergePlacedVoxelGeometries, VOXEL_MAT, VoxelGrid } from './voxelEngine';

/**
 * Appends one gracefully arched parabolic 3D Song waterfall curtain (弧形跌水帘) into raw buffer arrays.
 * Matches Wang Ximeng's curved cliff-lip water arches seen in 故宫《千里江山图》 close-ups!
 */
function appendArchedCascadeRibbon(
  positions: number[],
  normals: number[],
  uvs: number[],
  types: number[],
  indices: number[],
  xTop: number,
  yTop: number,
  zTop: number,
  xBot: number,
  yBot: number,
  zBot: number,
  wTop: number,
  wBot: number,
  archOutZ: number,
  segU = 10,
  segV = 18
): void {
  const baseVert = positions.length / 3;
  const cols = segU + 1;

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = upper lip -> 1 = lower basin impact
    const halfW = (wTop * (1 - v) + wBot * v) * 0.5;
    const cx = xTop + (xBot - xTop) * v;
    // Authentic parabolic gravity drop: rounds gently over rock lip then plunges cleanly downward
    const dropCurve = Math.pow(v, 1.28);
    const cy = yTop - (yTop - yBot) * dropCurve;
    // Projects gracefully forward over the cliff lip before descending into the plunge basin
    const cz = zTop + (zBot - zTop) * Math.pow(v, 0.78) + Math.sin(v * Math.PI) * archOutZ;

    // Exact symmetric tangent along the parabolic curve so normal is ALWAYS non-zero even at v = 1.0!
    const vA = Math.max(0, v - 0.02);
    const vB = Math.min(1, v + 0.02);
    const yA = yTop - (yTop - yBot) * Math.pow(vA, 1.28);
    const zA = zTop + (zBot - zTop) * Math.pow(vA, 0.78) + Math.sin(vA * Math.PI) * archOutZ;
    const yB = yTop - (yTop - yBot) * Math.pow(vB, 1.28);
    const zB = zTop + (zBot - zTop) * Math.pow(vB, 0.78) + Math.sin(vB * Math.PI) * archOutZ;
    const ty = yB - yA;
    const tz = zB - zA;
    const len = Math.hypot(ty, tz) || 1;
    // Normal pointing outward toward +Z and slightly upward over the arched lip
    const ny = tz / len;
    const nz = -ty / len;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const sx = (u - 0.5) * 2.0; // -1..+1
      // Subtle convex arch across ribbon width so water hugs the rock lip organically
      const bowZ = (1.0 - sx * sx) * 0.14;
      positions.push(cx + sx * halfW, cy, cz + bowZ);

      const nLen = Math.hypot(sx * 0.22, ny, nz) || 1;
      normals.push((sx * 0.22) / nLen, ny / nLen, nz / nLen);
      uvs.push(u, v);
      types.push(0.0);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = baseVert + iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
}

/**
 * Appends a flat horizontal plunge-pool concentric ripple & silk-foam disc (瀑潭涟漪) slightly tilted toward the river.
 */
function appendPlungeRippleDisc(
  positions: number[],
  normals: number[],
  uvs: number[],
  types: number[],
  indices: number[],
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  tiltX = 0.06
): void {
  const baseVert = positions.length / 3;
  const corners: ReadonlyArray<readonly [number, number, number, number]> = [
    [-1, -1, 0, 0],
    [1, -1, 1, 0],
    [-1, 1, 0, 1],
    [1, 1, 1, 1],
  ];
  for (let i = 0; i < 4; i++) {
    const [dx, dz, u, v] = corners[i];
    positions.push(cx + dx * rx, cy - dz * tiltX, cz + dz * rz);
    normals.push(0, 1, 0.12);
    uvs.push(u, v);
    types.push(1.0);
  }
  indices.push(baseVert, baseVert + 2, baseVert + 1, baseVert + 1, baseVert + 2, baseVert + 3);
}

/**
 * Builds ALL THREE Palace Museum 《千里江山图》 multi-tiered stepped silk cascades (三叠飞瀑 + 双股跌水 + 叠石滩水)
 * into a single zero-GC animated shader BufferGeometry!
 */
export function buildSongWaterfallRibbonsGeometry(
  sites: readonly WaterfallSiteSpec[] = WATERFALL_SITES
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const types: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < sites.length; s++) {
    const site = sites[s];
    const spanY = site.yTop - site.yBot;
    const midY = site.yBot + spanY * 0.48;
    const lowY = site.yBot + spanY * 0.16;
    const midZ = site.zTop + (site.zBot - site.zTop) * 0.42;
    const lowZ = site.zBot - 0.55;

    // TIER 1 (Upper High Cliff Fall — 上叠飞瀑): Primary arched silk curtain + slender secondary split thread
    appendArchedCascadeRibbon(
      positions, normals, uvs, types, indices,
      site.x - 0.18, site.yTop, site.zTop,
      site.x - 0.22, midY - 0.18, midZ,
      1.18, 1.42, 0.42, 12, 18
    );
    appendArchedCascadeRibbon(
      positions, normals, uvs, types, indices,
      site.x + 0.62, site.yTop - 0.35, site.zTop + 0.18,
      site.x + 0.72, midY - 0.12, midZ + 0.12,
      0.46, 0.58, 0.30, 6, 14
    );
    // Mid-cliff plunge ledge ripple foam
    appendPlungeRippleDisc(positions, normals, uvs, types, indices, site.x + 0.15, midY - 0.08, midZ + 0.42, 1.48, 0.92, 0.05);

    // TIER 2 (Mid-Cliff Twin Split Spillways — 中叠双股跌水): Water parts around a mossy cobalt-ochre boulder!
    appendArchedCascadeRibbon(
      positions, normals, uvs, types, indices,
      site.x - 0.68, midY - 0.05, midZ + 0.52,
      site.x - 0.85, lowY - 0.10, lowZ,
      0.86, 1.06, 0.38, 10, 14
    );
    appendArchedCascadeRibbon(
      positions, normals, uvs, types, indices,
      site.x + 0.66, midY - 0.08, midZ + 0.58,
      site.x + 0.82, lowY - 0.10, lowZ + 0.08,
      0.82, 1.02, 0.36, 10, 14
    );
    // Lower pool concentric silk ripple rings
    appendPlungeRippleDisc(positions, normals, uvs, types, indices, site.x - 0.78, lowY - 0.04, lowZ + 0.55, 1.25, 0.86, 0.04);
    appendPlungeRippleDisc(positions, normals, uvs, types, indices, site.x + 0.78, lowY - 0.04, lowZ + 0.62, 1.22, 0.84, 0.04);

    // TIER 3 (Lower Stepped Rapids — 下叠石滩跌水, exact match to 故宫原画 bottom waterfall rapids!):
    // Three graceful low arched spillways stepping over rounded river boulders into the creek mouth!
    const rapids: ReadonlyArray<readonly [number, number, number, number]> = [
      [-1.08, lowY, lowZ + 0.85, 0.78],
      [0.02,  lowY + 0.12, lowZ + 0.75, 0.92],
      [1.06,  lowY - 0.06, lowZ + 0.95, 0.74],
    ];
    for (let r = 0; r < rapids.length; r++) {
      const [rx, ry, rz, rw] = rapids[r];
      appendArchedCascadeRibbon(
        positions, normals, uvs, types, indices,
        site.x + rx, ry, rz,
        site.x + rx * 1.12, site.yBot - 0.36, rz + 1.25,
        rw, rw * 1.22, 0.28, 8, 10
      );
      appendPlungeRippleDisc(
        positions, normals, uvs, types, indices,
        site.x + rx * 1.14, Math.max(0.06, site.yBot - 0.28), rz + 1.72,
        rw * 1.08, 0.78, 0.02
      );
    }

    // Secondary low step spilling forward into the green stream
    appendArchedCascadeRibbon(
      positions, normals, uvs, types, indices,
      site.x - 0.45, Math.max(0.32, site.yBot + 0.18), lowZ + 2.15,
      site.x - 0.52, 0.02, lowZ + 3.10,
      0.88, 1.06, 0.18, 8, 8
    );
    appendArchedCascadeRibbon(
      positions, normals, uvs, types, indices,
      site.x + 0.58, Math.max(0.28, site.yBot + 0.12), lowZ + 2.25,
      site.x + 0.68, 0.02, lowZ + 3.22,
      0.82, 0.98, 0.18, 8, 8
    );
    appendPlungeRippleDisc(positions, normals, uvs, types, indices, site.x, 0.05, lowZ + 3.55, 1.85, 1.15, 0.01);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aCascadeType', new THREE.Float32BufferAttribute(types, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds sculpted micro-voxel (vSize = 0.036) Wang Ximeng cobalt-and-ochre stepped cascade rock ledges &
 * mossy river boulders (瀑布叠石滩矶) nestled inside all 3 waterfall basins so water physically splits around them!
 */
export function buildWaterfallCascadeRocksGeometry(
  sites: readonly WaterfallSiteSpec[] = WATERFALL_SITES
): THREE.BufferGeometry | null {
  const vSize = 0.036;

  // Build one reusable asymmetric cobalt-ochre mossy waterfall boulder cluster archetype
  const buildBoulder = (seed: number, rx: number, ry: number, rz: number, cobaltCrown: boolean): THREE.BufferGeometry => {
    const sx = rx * 2 + 5;
    const sy = ry + 4;
    const sz = rz * 2 + 5;
    const cx = Math.floor(sx / 2);
    const cz = Math.floor(sz / 2);
    const grid = new VoxelGrid(sx, sy, sz);

    const ochreBase: readonly [number, number, number] = [0.34, 0.22, 0.088];
    const ochreDark: readonly [number, number, number] = [0.20, 0.13, 0.055];
    const mossMid: readonly [number, number, number] = [0.11, 0.26, 0.135];
    const cobaltTop: readonly [number, number, number] = [0.058, 0.188, 0.455];

    for (let y = 0; y <= ry; y++) {
      const ty = y / Math.max(1, ry);
      const shrink = Math.sqrt(Math.max(0.05, 1.0 - ty * ty * 0.82));
      const erx = Math.max(1, Math.round(rx * shrink));
      const erz = Math.max(1, Math.round(rz * shrink));
      for (let dx = -erx; dx <= erx; dx++) {
        for (let dz = -erz; dz <= erz; dz++) {
          const d2 = (dx * dx) / (erx * erx + 0.2) + (dz * dz) / (erz * erz + 0.2);
          const h = Math.abs(Math.sin((dx + seed) * 12.9898 + (dz - seed) * 78.233 + y * 37.719) * 43758.5453) % 1;
          if (d2 > 0.90 + (h - 0.5) * 0.34) continue;
          let col: readonly [number, number, number];
          if (ty > 0.58) {
            col = cobaltCrown ? (dx > 0 && h > 0.45 ? mossMid : cobaltTop) : mossMid;
          } else if (ty > 0.34) {
            col = h > 0.48 ? mossMid : ochreBase;
          } else {
            col = h < 0.35 ? ochreDark : ochreBase;
          }
          grid.set(cx + dx, y, cz + dz, col[0], col[1], col[2], VOXEL_MAT.TERRAIN, 0);
        }
      }
    }

    return buildCulledVoxelGeometry(grid, {
      voxelSize: vSize,
      originX: -cx * vSize,
      originY: -vSize * 1.5,
      originZ: -cz * vSize,
      skipBottomAtY0: true,
    });
  };

  const bLarge = buildBoulder(11, 14, 15, 12, true);
  const bMed = buildBoulder(29, 11, 11, 10, true);
  const bLow = buildBoulder(47, 10, 8, 9, false);

  const placements: Array<{ geo: THREE.BufferGeometry; x: number; y: number; z: number; quarterTurn: number; scale: number }> = [];

  for (let s = 0; s < sites.length; s++) {
    const site = sites[s];
    const spanY = site.yTop - site.yBot;
    const midY = site.yBot + spanY * 0.48;
    const lowY = site.yBot + spanY * 0.16;
    const midZ = site.zTop + (site.zBot - site.zTop) * 0.42;
    const lowZ = site.zBot - 0.55;

    // Central splitting boulder at mid-cliff ledge (splits Tier 2 into twin spillways!)
    placements.push({ geo: bLarge, x: site.x + 0.02, y: midY - 0.55, z: midZ + 0.55, quarterTurn: s % 4, scale: 1.05 });
    // Flanking mossy canyon rock shoulders at mid-ledge
    placements.push({ geo: bMed, x: site.x - 1.38, y: midY - 0.45, z: midZ + 0.45, quarterTurn: (s + 1) % 4, scale: 0.96 });
    placements.push({ geo: bMed, x: site.x + 1.42, y: midY - 0.42, z: midZ + 0.52, quarterTurn: (s + 2) % 4, scale: 0.98 });

    // Lower rapids boulders creating the iconic 《千里江山图》 stepped blue-rock cascade mouth!
    placements.push({ geo: bLarge, x: site.x - 0.55, y: Math.max(0.02, lowY - 0.72), z: lowZ + 1.05, quarterTurn: (s + 1) % 4, scale: 0.92 });
    placements.push({ geo: bMed,   x: site.x + 0.58, y: Math.max(0.02, lowY - 0.76), z: lowZ + 1.15, quarterTurn: (s + 3) % 4, scale: 0.90 });
    placements.push({ geo: bLow,   x: site.x - 1.55, y: Math.max(0.02, site.yBot - 0.35), z: lowZ + 1.75, quarterTurn: s % 4, scale: 1.10 });
    placements.push({ geo: bLow,   x: site.x + 1.52, y: Math.max(0.02, site.yBot - 0.38), z: lowZ + 1.92, quarterTurn: (s + 2) % 4, scale: 1.06 });
    placements.push({ geo: bMed,   x: site.x + 0.08, y: 0.02, z: lowZ + 2.55, quarterTurn: (s + 1) % 4, scale: 0.85 });
    placements.push({ geo: bLow,   x: site.x - 1.18, y: 0.02, z: lowZ + 3.15, quarterTurn: (s + 2) % 4, scale: 0.88 });
    placements.push({ geo: bLow,   x: site.x + 1.24, y: 0.02, z: lowZ + 3.25, quarterTurn: (s + 3) % 4, scale: 0.84 });
  }

  const merged = mergePlacedVoxelGeometries(placements);
  bLarge.dispose();
  bMed.dispose();
  bLow.dispose();
  return merged;
}
