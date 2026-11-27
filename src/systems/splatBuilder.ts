import * as THREE from 'three';

export interface SplatInstanceData {
  position: THREE.Vector3;
  clusterNormal: THREE.Vector3;
  color: THREE.Color;
  scaleX: number;
  scaleY: number;
  brushIndex: number; // 0..15
  strokeSeed: number; // 0..1
  swayWeight: number; // 0..1
  mode: 0 | 1 | 2;    // 0: foliage half-billboard, 1: vertical willow/reed, 2: flat lily pad/petal
  yaw?: number;
  pitch?: number;
  roll?: number;
}

export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export class SplatCollector {
  private readonly items: SplatInstanceData[] = [];

  public get count(): number {
    return this.items.length;
  }

  public push(item: SplatInstanceData): void {
    this.items.push(item);
  }

  public shuffle(rng: () => number): void {
    for (let i = this.items.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = this.items[i];
      this.items[i] = this.items[j];
      this.items[j] = tmp;
    }
  }

  public addFoliageCluster(opts: {
    center: THREE.Vector3;
    radiusX: number;
    radiusY: number;
    radiusZ: number;
    count: number;
    baseColors: THREE.Color[];
    brushIndices: number[];
    scaleRange: [number, number];
    aspect?: number;
    swayWeight?: number;
    rng: () => number;
  }): void {
    const {
      center,
      radiusX,
      radiusY,
      radiusZ,
      count,
      baseColors,
      brushIndices,
      scaleRange,
      aspect = 1.15,
      swayWeight = 0.45,
      rng,
    } = opts;

    for (let i = 0; i < count; i++) {
      // Uniform-ish spherical shell biased toward outer canopy volume
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const rNorm = 0.35 + 0.65 * Math.cbrt(rng());

      const dx = Math.sin(phi) * Math.cos(theta) * rNorm;
      const dy = Math.cos(phi) * rNorm;
      const dz = Math.sin(phi) * Math.sin(theta) * rNorm;

      const pos = new THREE.Vector3(
        center.x + dx * radiusX,
        center.y + dy * radiusY,
        center.z + dz * radiusZ
      );

      const clusterNormal = new THREE.Vector3(
        dx / Math.max(radiusX, 0.05),
        dy / Math.max(radiusY, 0.05) + 0.18,
        dz / Math.max(radiusZ, 0.05)
      ).normalize();

      const c = baseColors[Math.floor(rng() * baseColors.length)].clone();
      const s = scaleRange[0] + (scaleRange[1] - scaleRange[0]) * rng();

      this.items.push({
        position: pos,
        clusterNormal,
        color: c,
        scaleX: s * aspect,
        scaleY: s,
        brushIndex: brushIndices[Math.floor(rng() * brushIndices.length)],
        strokeSeed: rng(),
        swayWeight,
        mode: 0,
        yaw: rng() * Math.PI * 2,
        pitch: (rng() - 0.5) * 0.6,
        roll: (rng() - 0.5) * 0.6,
      });
    }
  }

  public buildInstancedMesh(
    material: THREE.ShaderMaterial,
    name: string,
    maxInstances?: number
  ): THREE.InstancedMesh {
    const n = maxInstances ? Math.min(this.items.length, maxInstances) : this.items.length;
    const baseGeom = new THREE.PlaneGeometry(1, 1);

    const clusterNormals = new Float32Array(n * 3);
    const brushIndices = new Float32Array(n);
    const strokeSeeds = new Float32Array(n);
    const splatScales = new Float32Array(n * 2);
    const swayWeights = new Float32Array(n);
    const modes = new Float32Array(n);

    baseGeom.setAttribute('aClusterNormal', new THREE.InstancedBufferAttribute(clusterNormals, 3));
    baseGeom.setAttribute('aBrushIndex', new THREE.InstancedBufferAttribute(brushIndices, 1));
    baseGeom.setAttribute('aStrokeSeed', new THREE.InstancedBufferAttribute(strokeSeeds, 1));
    baseGeom.setAttribute('aSplatScale', new THREE.InstancedBufferAttribute(splatScales, 2));
    baseGeom.setAttribute('aSwayWeight', new THREE.InstancedBufferAttribute(swayWeights, 1));
    baseGeom.setAttribute('aOrientationMode', new THREE.InstancedBufferAttribute(modes, 1));

    const mesh = new THREE.InstancedMesh(baseGeom, material, n);
    mesh.name = name;
    mesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const it = this.items[i];
      dummy.position.copy(it.position);
      dummy.rotation.set(it.pitch ?? 0, it.yaw ?? 0, it.roll ?? 0, 'YXZ');
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, it.color);

      clusterNormals[i * 3] = it.clusterNormal.x;
      clusterNormals[i * 3 + 1] = it.clusterNormal.y;
      clusterNormals[i * 3 + 2] = it.clusterNormal.z;
      brushIndices[i] = it.brushIndex;
      strokeSeeds[i] = it.strokeSeed;
      splatScales[i * 2] = it.scaleX;
      splatScales[i * 2 + 1] = it.scaleY;
      swayWeights[i] = it.swayWeight;
      modes[i] = it.mode;
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }
}

/**
 * Generates an offscreen Water-Lily Mask DataTexture (R = soft halo shadow, G = pad interior)
 * directly from placed lily pad positions and radii so water renders 8-15cm contact halos.
 */
export function buildLilyMaskTexture(
  pads: Array<{ x: number; z: number; radius: number }>,
  bounds: { minX: number; minZ: number; width: number; depth: number },
  size = 512
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const { minX, minZ, width, depth } = bounds;

  for (const pad of pads) {
    // 14cm soft halo around each pad
    const haloRadius = pad.radius + 0.14;
    const pxMin = Math.max(0, Math.floor(((pad.x - haloRadius - minX) / width) * size));
    const pxMax = Math.min(size - 1, Math.ceil(((pad.x + haloRadius - minX) / width) * size));
    const pzMin = Math.max(0, Math.floor(((pad.z - haloRadius - minZ) / depth) * size));
    const pzMax = Math.min(size - 1, Math.ceil(((pad.z + haloRadius - minZ) / depth) * size));

    for (let pz = pzMin; pz <= pzMax; pz++) {
      const wz = minZ + ((pz + 0.5) / size) * depth;
      for (let px = pxMin; px <= pxMax; px++) {
        const wx = minX + ((px + 0.5) / size) * width;
        const dist = Math.hypot(wx - pad.x, wz - pad.z);
        if (dist <= haloRadius) {
          const idx = (pz * size + px) * 4;
          const haloVal = dist <= pad.radius
            ? 255
            : Math.round(255 * Math.pow(1 - (dist - pad.radius) / 0.14, 1.6));
          const interiorVal = dist <= pad.radius * 0.96 ? 255 : 0;
          if (haloVal > data[idx]) data[idx] = haloVal;
          if (interiorVal > data[idx + 1]) data[idx + 1] = interiorVal;
          data[idx + 3] = 255;
        }
      }
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.flipY = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
