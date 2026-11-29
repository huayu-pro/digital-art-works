import * as THREE from 'three';

/**
 * Material tags encoded into per-vertex `aMeta.x`:
 * 0.0 = natural terrain / rock / mountain mineral pigment
 * 0.25 = foliage / pine needles / autumn maple
 * 0.50 = architecture (timber, plaster, glazed tiles, stone masonry)
 * 0.75 = water foam / snow / cloud
 */
export const VOXEL_MAT = {
  TERRAIN: 0.0,
  FOLIAGE: 0.25,
  ARCH: 0.5,
  CLOUD: 0.75,
} as const;

/**
 * Standard MagicaVoxel / Minecraft 3-neighbor corner Ambient Occlusion.
 * Returns occlusion factor in [0.44 .. 1.0] (1.0 = fully open, 0.44 = deep 3-wall crevice).
 */
export function computeVoxelCornerAo(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return 0.44;
  const occ = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  if (occ === 0) return 1.0;
  if (occ === 1) return 0.80;
  if (occ === 2) return 0.62;
  return 0.44;
}

function toByte(v: number): number {
  const n = Math.round(v * 255);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/**
 * Compact flat-array 3D Voxel Grid for fast sculptural trees and ultra-fine micro-voxel Song architecture.
 * Zero per-voxel JS object allocation.
 */
export class VoxelGrid {
  public readonly sx: number;
  public readonly sy: number;
  public readonly sz: number;
  private readonly strideZ: number;
  private readonly strideY: number;

  public readonly solid: Uint8Array;
  public readonly r: Uint8Array;
  public readonly g: Uint8Array;
  public readonly b: Uint8Array;
  public readonly mat: Uint8Array;
  public readonly emissive: Uint8Array;

  // Tight dirty bounding box for instant meshing of large sparse architectural grids
  public minX: number;
  public maxX = -1;
  public minY: number;
  public maxY = -1;
  public minZ: number;
  public maxZ = -1;

  constructor(sx: number, sy: number, sz: number) {
    this.sx = sx;
    this.sy = sy;
    this.sz = sz;
    this.minX = sx;
    this.minY = sy;
    this.minZ = sz;
    this.strideZ = sx;
    this.strideY = sx * sz;
    const total = sx * sy * sz;
    this.solid = new Uint8Array(total);
    this.r = new Uint8Array(total);
    this.g = new Uint8Array(total);
    this.b = new Uint8Array(total);
    this.mat = new Uint8Array(total);
    this.emissive = new Uint8Array(total);
  }

  public inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.sx && y >= 0 && y < this.sy && z >= 0 && z < this.sz;
  }

  public index(x: number, y: number, z: number): number {
    return x + z * this.strideZ + y * this.strideY;
  }

  public isSolid(x: number, y: number, z: number): boolean {
    if (x < 0 || x >= this.sx || y < 0 || y >= this.sy || z < 0 || z >= this.sz) return false;
    return this.solid[x + z * this.strideZ + y * this.strideY] !== 0;
  }

  public set(
    x: number,
    y: number,
    z: number,
    cr: number,
    cg: number,
    cb: number,
    matType: number = VOXEL_MAT.TERRAIN,
    emissive = 0.0
  ): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    if (ix < 0 || ix >= this.sx || iy < 0 || iy >= this.sy || iz < 0 || iz >= this.sz) return;
    if (ix < this.minX) this.minX = ix;
    if (ix > this.maxX) this.maxX = ix;
    if (iy < this.minY) this.minY = iy;
    if (iy > this.maxY) this.maxY = iy;
    if (iz < this.minZ) this.minZ = iz;
    if (iz > this.maxZ) this.maxZ = iz;

    const idx = ix + iz * this.strideZ + iy * this.strideY;
    this.solid[idx] = 1;
    this.r[idx] = toByte(cr);
    this.g[idx] = toByte(cg);
    this.b[idx] = toByte(cb);
    this.mat[idx] = toByte(matType);
    this.emissive[idx] = toByte(emissive);
  }

  public clear(x: number, y: number, z: number): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    if (ix < 0 || ix >= this.sx || iy < 0 || iy >= this.sy || iz < 0 || iz >= this.sz) return;
    this.solid[ix + iz * this.strideZ + iy * this.strideY] = 0;
  }

  public fillBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    cr: number,
    cg: number,
    cb: number,
    matType: number = VOXEL_MAT.ARCH,
    emissive = 0.0
  ): void {
    const minX = Math.max(0, Math.round(Math.min(x0, x1)));
    const maxX = Math.min(this.sx - 1, Math.round(Math.max(x0, x1)));
    const minY = Math.max(0, Math.round(Math.min(y0, y1)));
    const maxY = Math.min(this.sy - 1, Math.round(Math.max(y0, y1)));
    const minZ = Math.max(0, Math.round(Math.min(z0, z1)));
    const maxZ = Math.min(this.sz - 1, Math.round(Math.max(z0, z1)));
    if (minX > maxX || minY > maxY || minZ > maxZ) return;

    if (minX < this.minX) this.minX = minX;
    if (maxX > this.maxX) this.maxX = maxX;
    if (minY < this.minY) this.minY = minY;
    if (maxY > this.maxY) this.maxY = maxY;
    if (minZ < this.minZ) this.minZ = minZ;
    if (maxZ > this.maxZ) this.maxZ = maxZ;

    const rb = toByte(cr);
    const gb = toByte(cg);
    const bb = toByte(cb);
    const mb = toByte(matType);
    const eb = toByte(emissive);

    for (let y = minY; y <= maxY; y++) {
      const yOff = y * this.strideY;
      for (let z = minZ; z <= maxZ; z++) {
        const rowOff = yOff + z * this.strideZ;
        for (let x = minX; x <= maxX; x++) {
          const idx = rowOff + x;
          this.solid[idx] = 1;
          this.r[idx] = rb;
          this.g[idx] = gb;
          this.b[idx] = bb;
          this.mat[idx] = mb;
          this.emissive[idx] = eb;
        }
      }
    }
  }
}

interface FaceDef {
  readonly dir: readonly [number, number, number];
  readonly corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  readonly uvBytes: readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  readonly uAxis: readonly [number, number, number];
  readonly vAxis: readonly [number, number, number];
  readonly cornerSigns: readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
}

const VOXEL_FACES: readonly FaceDef[] = [
  // 0: +Y (Top)
  {
    dir: [0, 1, 0],
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    uvBytes: [[0, 0], [255, 0], [255, 255], [0, 255]],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, -1],
    cornerSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  },
  // 1: -Y (Bottom)
  {
    dir: [0, -1, 0],
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uvBytes: [[0, 0], [255, 0], [255, 255], [0, 255]],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    cornerSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  },
  // 2: +Z (Front)
  {
    dir: [0, 0, 1],
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uvBytes: [[0, 0], [255, 0], [255, 255], [0, 255]],
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    cornerSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  },
  // 3: -Z (Back)
  {
    dir: [0, 0, -1],
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uvBytes: [[0, 0], [255, 0], [255, 255], [0, 255]],
    uAxis: [-1, 0, 0],
    vAxis: [0, 1, 0],
    cornerSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  },
  // 4: +X (Right)
  {
    dir: [1, 0, 0],
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uvBytes: [[0, 0], [255, 0], [255, 255], [0, 255]],
    uAxis: [0, 0, -1],
    vAxis: [0, 1, 0],
    cornerSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  },
  // 5: -X (Left)
  {
    dir: [-1, 0, 0],
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uvBytes: [[0, 0], [255, 0], [255, 255], [0, 255]],
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    cornerSigns: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  },
];

export interface VoxelMeshOptions {
  readonly voxelSize: number;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly skipBottomAtY0?: boolean;
}

/**
 * Converts a VoxelGrid into a GPU-compact (23 bytes/vertex) exposed-face-culled BufferGeometry
 * using normalized Int8/Uint8 vertex attributes, baked 3-neighbor MagicaVoxel corner AO, and face UVs.
 */
export function buildCulledVoxelGeometry(grid: VoxelGrid, opts: VoxelMeshOptions): THREE.BufferGeometry {
  const { sx, sy, sz, solid, r, g, b, mat, emissive } = grid;
  const { voxelSize, originX, originY, originZ, skipBottomAtY0 = false } = opts;
  const strideZ = sx;
  const strideY = sx * sz;

  const yMin = grid.maxY >= 0 ? grid.minY : 0;
  const yMax = grid.maxY >= 0 ? grid.maxY : -1;
  const zMin = grid.maxZ >= 0 ? grid.minZ : 0;
  const zMax = grid.maxZ >= 0 ? grid.maxZ : -1;
  const xMin = grid.maxX >= 0 ? grid.minX : 0;
  const xMax = grid.maxX >= 0 ? grid.maxX : -1;

  // Pass 1: count exposed faces inside active bounds
  let faceCount = 0;
  for (let y = yMin; y <= yMax; y++) {
    const yOff = y * strideY;
    for (let z = zMin; z <= zMax; z++) {
      const rowOff = yOff + z * strideZ;
      for (let x = xMin; x <= xMax; x++) {
        if (solid[rowOff + x] === 0) continue;
        for (let f = 0; f < 6; f++) {
          if (skipBottomAtY0 && f === 1 && y === 0) continue;
          const d = VOXEL_FACES[f].dir;
          const nx = x + d[0];
          const ny = y + d[1];
          const nz = z + d[2];
          if (nx < 0 || nx >= sx || ny < 0 || ny >= sy || nz < 0 || nz >= sz) {
            faceCount++;
          } else if (solid[nx + nz * strideZ + ny * strideY] === 0) {
            faceCount++;
          }
        }
      }
    }
  }

  const vertCount = faceCount * 4;
  const indexCount = faceCount * 6;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Int8Array(vertCount * 3);
  const colors = new Uint8Array(vertCount * 3);
  const faceUvs = new Uint8Array(vertCount * 2);
  const aos = new Uint8Array(vertCount);
  const metas = new Uint8Array(vertCount * 2);
  const indices = vertCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

  let vCursor = 0;
  let iCursor = 0;

  for (let y = yMin; y <= yMax; y++) {
    const yOff = y * strideY;
    const wy0 = originY + y * voxelSize;
    for (let z = zMin; z <= zMax; z++) {
      const rowOff = yOff + z * strideZ;
      const wz0 = originZ + z * voxelSize;
      for (let x = xMin; x <= xMax; x++) {
        const idx = rowOff + x;
        if (solid[idx] === 0) continue;

        const wx0 = originX + x * voxelSize;
        const rb = r[idx];
        const gb = g[idx];
        const bb = b[idx];
        const mb = mat[idx];
        const eb = emissive[idx];

        for (let f = 0; f < 6; f++) {
          if (skipBottomAtY0 && f === 1 && y === 0) continue;
          const face = VOXEL_FACES[f];
          const d = face.dir;
          const nx = x + d[0];
          const ny = y + d[1];
          const nz = z + d[2];
          if (
            nx >= 0 && nx < sx &&
            ny >= 0 && ny < sy &&
            nz >= 0 && nz < sz &&
            solid[nx + nz * strideZ + ny * strideY] !== 0
          ) {
            continue;
          }

          const ndx = d[0] * 127;
          const ndy = d[1] * 127;
          const ndz = d[2] * 127;

          const baseV = vCursor;
          let ao0 = 1;
          let ao1 = 1;
          let ao2 = 1;
          let ao3 = 1;

          for (let c = 0; c < 4; c++) {
            const corner = face.corners[c];
            const uv = face.uvBytes[c];
            const sign = face.cornerSigns[c];
            const su = sign[0];
            const sv = sign[1];

            const s1 = grid.isSolid(
              nx + face.uAxis[0] * su,
              ny + face.uAxis[1] * su,
              nz + face.uAxis[2] * su
            );
            const s2 = grid.isSolid(
              nx + face.vAxis[0] * sv,
              ny + face.vAxis[1] * sv,
              nz + face.vAxis[2] * sv
            );
            const sc = grid.isSolid(
              nx + face.uAxis[0] * su + face.vAxis[0] * sv,
              ny + face.uAxis[1] * su + face.vAxis[1] * sv,
              nz + face.uAxis[2] * su + face.vAxis[2] * sv
            );
            const ao = computeVoxelCornerAo(s1, s2, sc);
            if (c === 0) ao0 = ao;
            else if (c === 1) ao1 = ao;
            else if (c === 2) ao2 = ao;
            else ao3 = ao;

            const p3 = vCursor * 3;
            positions[p3] = wx0 + corner[0] * voxelSize;
            positions[p3 + 1] = wy0 + corner[1] * voxelSize;
            positions[p3 + 2] = wz0 + corner[2] * voxelSize;

            normals[p3] = ndx;
            normals[p3 + 1] = ndy;
            normals[p3 + 2] = ndz;

            colors[p3] = rb;
            colors[p3 + 1] = gb;
            colors[p3 + 2] = bb;

            const p2 = vCursor * 2;
            faceUvs[p2] = uv[0];
            faceUvs[p2 + 1] = uv[1];

            aos[vCursor] = toByte(ao);

            metas[p2] = mb;
            metas[p2 + 1] = eb;

            vCursor++;
          }

          if (ao0 + ao2 > ao1 + ao3) {
            indices[iCursor++] = baseV;
            indices[iCursor++] = baseV + 1;
            indices[iCursor++] = baseV + 2;
            indices[iCursor++] = baseV;
            indices[iCursor++] = baseV + 2;
            indices[iCursor++] = baseV + 3;
          } else {
            indices[iCursor++] = baseV + 1;
            indices[iCursor++] = baseV + 2;
            indices[iCursor++] = baseV + 3;
            indices[iCursor++] = baseV + 1;
            indices[iCursor++] = baseV + 3;
            indices[iCursor++] = baseV;
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3, true));
  geo.setAttribute('aFaceUv', new THREE.BufferAttribute(faceUvs, 2, true));
  geo.setAttribute('aAo', new THREE.BufferAttribute(aos, 1, true));
  geo.setAttribute('aMeta', new THREE.BufferAttribute(metas, 2, true));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

export interface HeightfieldVoxelOptions {
  readonly sx: number;
  readonly sz: number;
  /** Integer top voxel Y per column (sx * sz); -1 means empty/submerged water */
  readonly heights: Int16Array;
  readonly voxelSize: number;
  /** Optional vertical voxel step (defaults to voxelSize) for ultra-fine micro-strata on gentle slopes */
  readonly voxelSizeY?: number;
  /** Skip -Z faces guaranteed to be back-facing from the handscroll front camera */
  readonly skipBackFaceZ?: boolean;
  readonly originX: number;
  readonly originY: number;
  readonly originZ: number;
  readonly chunkCountX: number;
  readonly xStartIdx?: number;
  readonly xEndIdx?: number;
  readonly matType?: number;
  /** Fills outRgb[0..2] with linear RGB pigment for voxel center (wx, wy, wz) */
  readonly sampleColor: (
    wx: number,
    wy: number,
    wz: number,
    topWorldH: number,
    outRgb: Float32Array
  ) => void;
}

/**
 * Ultra-compact GPU-packed heightfield micro-voxel mesher capable of rendering 1M+ ultra-fine
 * columns with anisotropic vertical micro-strata, zero 3D volume allocation, 23-byte packed GPU vertices,
 * spatial X-chunking for automatic frustum culling, and exact MagicaVoxel 3-neighbor corner AO.
 */
export function buildHeightfieldVoxelChunks(opts: HeightfieldVoxelOptions): THREE.BufferGeometry[] {
  const {
    sx,
    sz,
    heights,
    voxelSize,
    voxelSizeY = voxelSize,
    skipBackFaceZ = false,
    originX,
    originY,
    originZ,
    chunkCountX,
    xStartIdx = 0,
    xEndIdx = sx,
    matType = VOXEL_MAT.TERRAIN,
    sampleColor,
  } = opts;

  const emitMinX = Math.max(0, Math.min(sx, xStartIdx));
  const emitMaxX = Math.max(emitMinX, Math.min(sx, xEndIdx));
  const emitSpanX = emitMaxX - emitMinX;
  if (emitSpanX <= 0) return [];

  const isSolid = (x: number, y: number, z: number): boolean => {
    if (x < 0 || x >= sx || z < 0 || z >= sz || y < 0) return false;
    return y <= heights[x + z * sx];
  };

  const getColH = (x: number, z: number): number => {
    if (x < 0 || x >= sx || z < 0 || z >= sz) return -1;
    return heights[x + z * sx];
  };

  const chunks: THREE.BufferGeometry[] = [];
  const rgbScratch = new Float32Array(3);
  const chunkWidth = Math.ceil(emitSpanX / Math.max(1, chunkCountX));
  const matByte = toByte(matType);
  const sideFaceIndices = [2, 3, 4, 5] as const;

  for (let cIdx = 0; cIdx < chunkCountX; cIdx++) {
    const xStart = emitMinX + cIdx * chunkWidth;
    const xEnd = Math.min(emitMaxX, xStart + chunkWidth);
    if (xStart >= xEnd) continue;

    // Pass 1: count exposed micro-voxel faces in this X chunk
    let faceCount = 0;
    for (let z = 0; z < sz; z++) {
      const zOff = z * sx;
      for (let x = xStart; x < xEnd; x++) {
        const h = heights[zOff + x];
        if (h < 0) continue;
        faceCount++;
        const hPz = getColH(x, z + 1);
        if (h > hPz) faceCount += h - Math.max(-1, hPz);
        if (!skipBackFaceZ) {
          const hMz = getColH(x, z - 1);
          if (h > hMz) faceCount += h - Math.max(-1, hMz);
        }
        const hPx = getColH(x + 1, z);
        if (h > hPx) faceCount += h - Math.max(-1, hPx);
        const hMx = getColH(x - 1, z);
        if (h > hMx) faceCount += h - Math.max(-1, hMx);
      }
    }

    if (faceCount === 0) continue;

    const vertCount = faceCount * 4;
    const indexCount = faceCount * 6;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Int8Array(vertCount * 3);
    const colors = new Uint8Array(vertCount * 3);
    const faceUvs = new Uint8Array(vertCount * 2);
    const aos = new Uint8Array(vertCount);
    const metas = new Uint8Array(vertCount * 2);
    const indices = vertCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

    let vCursor = 0;
    let iCursor = 0;

    const emitFace = (
      x: number,
      y: number,
      z: number,
      faceIdx: number,
      rb: number,
      gb: number,
      bb: number
    ) => {
      const face = VOXEL_FACES[faceIdx];
      const d = face.dir;
      const nx = x + d[0];
      const ny = y + d[1];
      const nz = z + d[2];
      const ndx = d[0] * 127;
      const ndy = d[1] * 127;
      const ndz = d[2] * 127;

      const wx0 = originX + x * voxelSize;
      const wy0 = originY + y * voxelSizeY;
      const wz0 = originZ + z * voxelSize;

      const baseV = vCursor;
      let ao0 = 1;
      let ao1 = 1;
      let ao2 = 1;
      let ao3 = 1;

      for (let c = 0; c < 4; c++) {
        const corner = face.corners[c];
        const uv = face.uvBytes[c];
        const sign = face.cornerSigns[c];
        const su = sign[0];
        const sv = sign[1];

        const s1 = isSolid(
          nx + face.uAxis[0] * su,
          ny + face.uAxis[1] * su,
          nz + face.uAxis[2] * su
        );
        const s2 = isSolid(
          nx + face.vAxis[0] * sv,
          ny + face.vAxis[1] * sv,
          nz + face.vAxis[2] * sv
        );
        const sc = isSolid(
          nx + face.uAxis[0] * su + face.vAxis[0] * sv,
          ny + face.uAxis[1] * su + face.vAxis[1] * sv,
          nz + face.uAxis[2] * su + face.vAxis[2] * sv
        );
        const ao = computeVoxelCornerAo(s1, s2, sc);
        if (c === 0) ao0 = ao;
        else if (c === 1) ao1 = ao;
        else if (c === 2) ao2 = ao;
        else ao3 = ao;

        const p3 = vCursor * 3;
        positions[p3] = wx0 + corner[0] * voxelSize;
        positions[p3 + 1] = wy0 + corner[1] * voxelSizeY;
        positions[p3 + 2] = wz0 + corner[2] * voxelSize;

        normals[p3] = ndx;
        normals[p3 + 1] = ndy;
        normals[p3 + 2] = ndz;

        colors[p3] = rb;
        colors[p3 + 1] = gb;
        colors[p3 + 2] = bb;

        const p2 = vCursor * 2;
        faceUvs[p2] = uv[0];
        faceUvs[p2 + 1] = uv[1];

        aos[vCursor] = toByte(ao);

        metas[p2] = matByte;
        metas[p2 + 1] = 0;

        vCursor++;
      }

      if (ao0 + ao2 > ao1 + ao3) {
        indices[iCursor++] = baseV;
        indices[iCursor++] = baseV + 1;
        indices[iCursor++] = baseV + 2;
        indices[iCursor++] = baseV;
        indices[iCursor++] = baseV + 2;
        indices[iCursor++] = baseV + 3;
      } else {
        indices[iCursor++] = baseV + 1;
        indices[iCursor++] = baseV + 2;
        indices[iCursor++] = baseV + 3;
        indices[iCursor++] = baseV + 1;
        indices[iCursor++] = baseV + 3;
        indices[iCursor++] = baseV;
      }
    };

    // Pass 2: emit exposed top & side faces
    for (let z = 0; z < sz; z++) {
      const zOff = z * sx;
      const wzCenter = originZ + (z + 0.5) * voxelSize;
      for (let x = xStart; x < xEnd; x++) {
        const h = heights[zOff + x];
        if (h < 0) continue;

        const wxCenter = originX + (x + 0.5) * voxelSize;
        const topWorldH = originY + (h + 1) * voxelSizeY;

        // Top (+Y) face
        sampleColor(wxCenter, originY + (h + 0.5) * voxelSizeY, wzCenter, topWorldH, rgbScratch);
        emitFace(x, h, z, 0, toByte(rgbScratch[0]), toByte(rgbScratch[1]), toByte(rgbScratch[2]));

        // Exposed side faces (+Z, optional -Z, +X, -X)
        const hPz = getColH(x, z + 1);
        const hPx = getColH(x + 1, z);
        const hMx = getColH(x - 1, z);

        if (h > hPz) {
          for (let y = Math.max(0, hPz + 1); y <= h; y++) {
            sampleColor(wxCenter, originY + (y + 0.5) * voxelSizeY, wzCenter, topWorldH, rgbScratch);
            emitFace(x, y, z, sideFaceIndices[0], toByte(rgbScratch[0]), toByte(rgbScratch[1]), toByte(rgbScratch[2]));
          }
        }
        if (!skipBackFaceZ) {
          const hMz = getColH(x, z - 1);
          if (h > hMz) {
            for (let y = Math.max(0, hMz + 1); y <= h; y++) {
              sampleColor(wxCenter, originY + (y + 0.5) * voxelSizeY, wzCenter, topWorldH, rgbScratch);
              emitFace(x, y, z, sideFaceIndices[1], toByte(rgbScratch[0]), toByte(rgbScratch[1]), toByte(rgbScratch[2]));
            }
          }
        }
        if (h > hPx) {
          for (let y = Math.max(0, hPx + 1); y <= h; y++) {
            sampleColor(wxCenter, originY + (y + 0.5) * voxelSizeY, wzCenter, topWorldH, rgbScratch);
            emitFace(x, y, z, sideFaceIndices[2], toByte(rgbScratch[0]), toByte(rgbScratch[1]), toByte(rgbScratch[2]));
          }
        }
        if (h > hMx) {
          for (let y = Math.max(0, hMx + 1); y <= h; y++) {
            sampleColor(wxCenter, originY + (y + 0.5) * voxelSizeY, wzCenter, topWorldH, rgbScratch);
            emitFace(x, y, z, sideFaceIndices[3], toByte(rgbScratch[0]), toByte(rgbScratch[1]), toByte(rgbScratch[2]));
          }
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3, true));
    geo.setAttribute('aFaceUv', new THREE.BufferAttribute(faceUvs, 2, true));
    geo.setAttribute('aAo', new THREE.BufferAttribute(aos, 1, true));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(metas, 2, true));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeBoundingSphere();
    chunks.push(geo);
  }

  return chunks;
}

export interface VoxelGeometryPlacement {
  readonly geo: THREE.BufferGeometry;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly quarterTurn: number;
  readonly scale: number;
}

/**
 * Merges multiple placed packed-attribute micro-voxel BufferGeometries into a single
 * frustum-cullable BufferGeometry sharing the exact mainVoxelMat pipeline.
 */
export function mergePlacedVoxelGeometries(placements: readonly VoxelGeometryPlacement[]): THREE.BufferGeometry | null {
  if (placements.length === 0) return null;

  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < placements.length; i++) {
    const g = placements[i].geo;
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : 0;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Int8Array(totalVerts * 3);
  const colors = new Uint8Array(totalVerts * 3);
  const faceUvs = new Uint8Array(totalVerts * 2);
  const aos = new Uint8Array(totalVerts);
  const metas = new Uint8Array(totalVerts * 2);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let p = 0; p < placements.length; p++) {
    const pl = placements[p];
    const g = pl.geo;
    const posArr = g.attributes.position.array as Float32Array;
    const normArr = g.attributes.normal.array as Int8Array;
    const colArr = g.attributes.aColor.array as Uint8Array;
    const uvArr = g.attributes.aFaceUv.array as Uint8Array;
    const aoArr = g.attributes.aAo.array as Uint8Array;
    const metaArr = g.attributes.aMeta.array as Uint8Array;
    const idxArr = g.index!.array;
    const vCount = g.attributes.position.count;

    const qt = ((pl.quarterTurn % 4) + 4) % 4;
    const cosR = qt === 0 ? 1 : qt === 2 ? -1 : 0;
    const sinR = qt === 1 ? 1 : qt === 3 ? -1 : 0;
    const sc = pl.scale;

    for (let v = 0; v < vCount; v++) {
      const s3 = v * 3;
      const d3 = (vOffset + v) * 3;
      const lx = posArr[s3] * sc;
      const ly = posArr[s3 + 1] * sc;
      const lz = posArr[s3 + 2] * sc;
      positions[d3] = lx * cosR + lz * sinR + pl.x;
      positions[d3 + 1] = ly + pl.y;
      positions[d3 + 2] = -lx * sinR + lz * cosR + pl.z;

      const nx = normArr[s3];
      const ny = normArr[s3 + 1];
      const nz = normArr[s3 + 2];
      normals[d3] = nx * cosR + nz * sinR;
      normals[d3 + 1] = ny;
      normals[d3 + 2] = -nx * sinR + nz * cosR;
    }

    colors.set(colArr, vOffset * 3);
    faceUvs.set(uvArr, vOffset * 2);
    aos.set(aoArr, vOffset);
    metas.set(metaArr, vOffset * 2);

    for (let k = 0; k < idxArr.length; k++) {
      indices[iOffset++] = idxArr[k] + vOffset;
    }
    vOffset += vCount;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
  out.setAttribute('aColor', new THREE.BufferAttribute(colors, 3, true));
  out.setAttribute('aFaceUv', new THREE.BufferAttribute(faceUvs, 2, true));
  out.setAttribute('aAo', new THREE.BufferAttribute(aos, 1, true));
  out.setAttribute('aMeta', new THREE.BufferAttribute(metas, 2, true));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeBoundingSphere();
  return out;
}
