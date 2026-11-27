import * as THREE from 'three';
import {
  ALLEY_CONFIG,
  POND_BOUNDS,
  WORLD_BOUNDS,
  getPondSignedDistance,
  getTerrainHeight,
  getTransitionPathCenterX,
} from '../config/worldLayout';
import { mulberry32 } from '../systems/splatBuilder';
import { mergeMeshParts } from './geomUtils';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Continuous vertex-colored Giverny estate terrain covering [-65, 65] x [-55, 65].
 */
export function buildGivernyTerrainGeometry(): THREE.BufferGeometry {
  const width = WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX;
  const depth = WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ;
  const segX = 190;
  const segZ = 180;

  const geom = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geom.rotateX(-Math.PI / 2);
  geom.translate(
    (WORLD_BOUNDS.minX + WORLD_BOUNDS.maxX) * 0.5,
    0,
    (WORLD_BOUNDS.minZ + WORLD_BOUNDS.maxZ) * 0.5
  );

  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  // Monet-authentic sRGB base tones converted cleanly into linear vertex colors
  const cDeepSilt = new THREE.Color('#2c3c3a');
  const cBankMoss = new THREE.Color('#4d6946');
  const cMeadowGreen = new THREE.Color('#5a7a47');
  const cSunlitMeadow = new THREE.Color('#7c9455');
  const cGravelAlley = new THREE.Color('#a79a8c');
  const cGravelShadow = new THREE.Color('#71728a');
  const cGravelWarm = new THREE.Color('#c2a988');
  const cSoilBed = new THREE.Color('#5c5241');
  const cSlateVerge = new THREE.Color('#777c72');

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const pondDist = getPondSignedDistance(x, z);
    const noiseVar = 0.5 + 0.5 * Math.sin(x * 0.37 + z * 0.29) * Math.cos(x * 0.19 - z * 0.41);

    if (pondDist < 0.0) {
      const t = smoothstep(-3.0, 0.0, pondDist);
      c.copy(cDeepSilt).lerp(cBankMoss, t * 0.72);
    } else {
      c.copy(cMeadowGreen).lerp(cSunlitMeadow, noiseVar * 0.55);

      // Bank moss along pond rim
      const bankMask = 1.0 - smoothstep(0.0, 2.4, pondDist);
      c.lerp(cBankMoss, bankMask * 0.72);

      // Shaded stepping path verge (Z in [-7, 14])
      if (z >= -7.5 && z <= 14.5) {
        const pathCx = getTransitionPathCenterX(z);
        const pathDist = Math.abs(x - pathCx);
        const pathMask = (1.0 - smoothstep(0.75, 1.85, pathDist)) * smoothstep(-7.5, -5.5, z);
        c.lerp(cSlateVerge, pathMask * 0.75);
      }

      // Grande Allée warm golden-ochre gravel path with dappled arch shadows (|x| <= 2.4, Z in [13.5, 46.5])
      if (z >= 13.0 && z <= 47.2) {
        const gravelHalf = ALLEY_CONFIG.halfWidth + 0.15 * Math.sin(z * 0.6);
        const alleyMask =
          (1.0 - smoothstep(gravelHalf - 0.35, gravelHalf + 0.35, Math.abs(x))) *
          smoothstep(13.0, 14.2, z) *
          (1.0 - smoothstep(46.2, 47.4, z));

        // Dappled violet-mauve cast shadows from the 6 rose arches + edge floral shade
        let archShadow = 0.0;
        for (const az of ALLEY_CONFIG.archZs) {
          const dz = z - (az + 0.85);
          archShadow = Math.max(archShadow, Math.exp(-dz * dz * 0.85));
        }
        const edgeShade = smoothstep(1.1, 2.35, Math.abs(x)) * 0.45;
        const gravelTone = cGravelAlley.clone()
          .lerp(cGravelWarm, noiseVar * 0.6)
          .lerp(cGravelShadow, Math.min(0.72, archShadow * 0.55 + edgeShade * (0.5 + 0.5 * noiseVar)));
        c.lerp(gravelTone, alleyMask * 0.96);

        // House front terrace gravel apron (|x| < 14, Z in [43.5, 47])
        const terraceMask =
          (1.0 - smoothstep(12.5, 14.8, Math.abs(x))) *
          smoothstep(43.0, 44.2, z) *
          (1.0 - smoothstep(46.2, 47.4, z));
        c.lerp(cGravelAlley, terraceMask * 0.85);

        // Dark rich garden soil underneath Clos Normand flowerbeds
        const bedMask =
          smoothstep(2.6, 3.2, Math.abs(x)) *
          (1.0 - smoothstep(25.0, 27.0, Math.abs(x))) *
          smoothstep(15.2, 16.2, z) *
          (1.0 - smoothstep(43.2, 44.5, z));
        c.lerp(cSoilBed, bedMask * 0.65);
      }
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Irregular hand-laid blue-slate flagstones along the middle shaded transition path
 * and shoreline path linking to the Japanese bridge abutments.
 */
export function buildFlagstonePathGeometry(): THREE.BufferGeometry {
  const rng = mulberry32(4102);
  const stones: THREE.BufferGeometry[] = [];

  // 1. Middle shaded S-curved transition path (Z from -6.2 to 13.6)
  for (let z = -6.2; z <= 13.6; z += 0.68) {
    const cx = getTransitionPathCenterX(z) + (rng() - 0.5) * 0.24;
    const countInRow = rng() > 0.45 ? 2 : 1;
    for (let k = 0; k < countInRow; k++) {
      const sx = cx + (countInRow === 2 ? (k === 0 ? -0.34 : 0.34) : 0) + (rng() - 0.5) * 0.12;
      const sz = z + (rng() - 0.5) * 0.16;
      const y = getTerrainHeight(sx, sz);
      if (y < 0.03) continue;

      const rad = 0.28 + rng() * 0.14;
      const slab = new THREE.CylinderGeometry(rad, rad * 1.08, 0.07, 7);
      slab.scale(1.1 + rng() * 0.35, 1.0, 0.85 + rng() * 0.3);
      slab.rotateY(rng() * Math.PI);
      slab.translate(sx, y + 0.012, sz);
      stones.push(slab);
    }
  }

  // 2. Gentle stepping path along west & east pond rim leading up to bridge abutments (+/-3.8, -24)
  const addShoreTrail = (sideSign: number) => {
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Arc smoothly from (sideSign*3.5, -7.2) around shore to bridge abutment (sideSign*4.4, -24.0)
      const angle = t * Math.PI * 0.68;
      const sx = sideSign * (4.2 + Math.sin(angle) * 14.5 * (1 - t * 0.45));
      const sz = -7.2 - t * 16.8;
      // Push outward gently if near pond edge
      let px = sx;
      if (getPondSignedDistance(px, sz) < 0.45) {
        px += sideSign * 1.6;
      }
      const y = getTerrainHeight(px, sz);
      if (y < 0.02) continue;

      const rad = 0.26 + rng() * 0.12;
      const slab = new THREE.CylinderGeometry(rad, rad * 1.08, 0.06, 7);
      slab.rotateY(rng() * Math.PI);
      slab.translate(px, y + 0.01, sz);
      stones.push(slab);
    }
  };
  addShoreTrail(-1);
  addShoreTrail(1);

  return mergeMeshParts(stones);
}

/**
 * Water surface covering the crescent pond bounds at Y = 0.0 with exact per-vertex water depth.
 */
export function buildPondWaterGeometry(): THREE.BufferGeometry {
  const segX = 96;
  const segZ = 64;
  const geom = new THREE.PlaneGeometry(POND_BOUNDS.width, POND_BOUNDS.depth, segX, segZ);
  geom.rotateX(-Math.PI / 2);
  geom.translate(
    POND_BOUNDS.minX + POND_BOUNDS.width * 0.5,
    0.0,
    POND_BOUNDS.minZ + POND_BOUNDS.depth * 0.5
  );

  const pos = geom.attributes.position;
  const depths = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const th = getTerrainHeight(x, z);
    depths[i] = Math.max(0.0, -th);
  }
  geom.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));
  return geom;
}
