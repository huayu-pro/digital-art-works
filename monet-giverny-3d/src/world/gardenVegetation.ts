import * as THREE from 'three';
import {
  ALLEY_CONFIG,
  POND_BOUNDS,
  getPondSignedDistance,
  getTerrainHeight,
  getTransitionPathCenterX,
} from '../config/worldLayout';
import { SplatCollector, buildLilyMaskTexture } from '../systems/splatBuilder';
import { createLilyPadGeometry, mergeMeshParts } from './geomUtils';

export interface VegetationBuildResult {
  trunkGeometry: THREE.BufferGeometry;
  foliageMesh: THREE.InstancedMesh;
  verticalMesh: THREE.InstancedMesh;
  floralMesh: THREE.InstancedMesh;
  lilyPadMesh: THREE.InstancedMesh;
  lilyMaskTex: THREE.DataTexture;
  totalInstances: number;
}

/**
 * Populate the complete Giverny botanical ecosystem:
 * - 7 horizontally elongated Water Lily Islands (1050 V-notched pads + 165 blossoms) leaving central S-channel clear
 * - 5 Giant Weeping Willows + 1 eastern bank framing willow with hanging curtains skimming Y=0.08m
 * - Shoreline Agapanthus, Flag Irises, Reeds, Bamboo groves
 * - Middle transition zone Hydrangeas, Shrub Roses, Boxwood Hedges
 * - Clos Normand Stepped Symmetrical Flowerbeds + Blossoming Orchard Trees
 * - 360-degree enclosing distant woodland belt
 */
export function buildGardenVegetation(params: {
  foliageSplats: SplatCollector;
  verticalSplats: SplatCollector;
  floralSplats: SplatCollector;
  splatMaterial: THREE.ShaderMaterial;
  padMaterial: THREE.ShaderMaterial;
  rng: () => number;
}): VegetationBuildResult {
  const { foliageSplats, verticalSplats, floralSplats, splatMaterial, padMaterial, rng } = params;
  const trunkParts: THREE.BufferGeometry[] = [];

  // =========================================================================
  // 1. ORGANIC WATER LILY COLONIES (7 horizontally elongated islands, S-channel open)
  // =========================================================================
  // Carefully positioned away from central bridge reflection corridor (|x|<2.8, Z in [-25,-12])
  const lilyIslands = [
    { cx: -7.6, cz: -14.8, rx: 4.8, rz: 2.1, count: 175 },
    { cx:  6.4, cz: -13.2, rx: 4.0, rz: 1.9, count: 145 },
    { cx: -11.5, cz: -20.5, rx: 5.4, rz: 2.3, count: 185 },
    { cx:  8.5, cz: -19.8, rx: 4.9, rz: 2.2, count: 165 },
    { cx: -15.8, cz: -25.4, rx: 4.5, rz: 2.0, count: 145 },
    { cx:  13.2, cz: -25.8, rx: 4.6, rz: 2.0, count: 140 },
    { cx: -3.2, cz: -28.8, rx: 3.4, rz: 1.5, count: 95 },
  ];

  const padPlacements: Array<{ x: number; z: number; radius: number; yaw: number; color: THREE.Color }> = [];
  const padPalette = [
    new THREE.Color('#5a7d52'),
    new THREE.Color('#6f8e5e'),
    new THREE.Color('#47674d'),
    new THREE.Color('#839b66'),
  ];
  const lilyBloomColors = [
    new THREE.Color('#e8a3b2'),
    new THREE.Color('#d66f83'),
    new THREE.Color('#ece5d4'),
    new THREE.Color('#ede098'),
  ];

  let blossomCount = 0;
  for (const isl of lilyIslands) {
    for (let i = 0; i < isl.count; i++) {
      // Elliptical horizontal island distribution with soft edge scatter
      const ang = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * (0.85 + rng() * 0.25);
      const px = isl.cx + Math.cos(ang) * rad * isl.rx;
      const pz = isl.cz + Math.sin(ang) * rad * isl.rz;

      // Ensure inside deep water (>= 0.85m from dry shore) & clear of bridge footprint
      if (getPondSignedDistance(px, pz) > -0.85) continue;
      if (Math.abs(px) < 2.2 && pz > -25.5 && pz < -18.5) continue; // keep S-channel under bridge crisp!

      const padRadius = 0.22 + rng() * 0.16;
      const col = padPalette[Math.floor(rng() * padPalette.length)].clone();
      padPlacements.push({
        x: px,
        z: pz,
        radius: padRadius,
        yaw: rng() * Math.PI * 2,
        color: col,
      });

      // Place ~165 multi-layered 3D water lily blossoms atop pads (~16% of pads)
      if (blossomCount < 168 && rng() < 0.17) {
        const bCol = lilyBloomColors[Math.floor(rng() * lilyBloomColors.length)];
        const bx = px + (rng() - 0.5) * padRadius * 0.6;
        const bz = pz + (rng() - 0.5) * padRadius * 0.6;
        // 3 overlapping cupped petals + bright golden center stamen
        for (let p = 0; p < 3; p++) {
          const pAng = (p / 3) * Math.PI * 2 + rng() * 0.6;
          floralSplats.push({
            position: new THREE.Vector3(
              bx + Math.cos(pAng) * 0.035,
              0.045 + p * 0.008,
              bz + Math.sin(pAng) * 0.035
            ),
            clusterNormal: new THREE.Vector3(Math.cos(pAng) * 0.35, 0.92, Math.sin(pAng) * 0.35).normalize(),
            color: bCol.clone(),
            scaleX: 0.16 + rng() * 0.06,
            scaleY: 0.14 + rng() * 0.05,
            brushIndex: 8 + (p % 4),
            strokeSeed: rng(),
            swayWeight: 0.02,
            mode: 0,
            yaw: pAng,
          });
        }
        // Golden yellow center
        floralSplats.push({
          position: new THREE.Vector3(bx, 0.065, bz),
          clusterNormal: new THREE.Vector3(0, 1, 0),
          color: new THREE.Color('#ebd05e'),
          scaleX: 0.08,
          scaleY: 0.08,
          brushIndex: 9,
          strokeSeed: rng(),
          swayWeight: 0.02,
          mode: 0,
        });
        blossomCount++;
      }
    }
  }

  // Build custom V-notched Lily Pad InstancedMesh (1 draw call!)
  const lilyGeom = createLilyPadGeometry(22);
  const lilyPadMesh = new THREE.InstancedMesh(lilyGeom, padMaterial, padPlacements.length);
  lilyPadMesh.name = 'WaterLilyPads';
  lilyPadMesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < padPlacements.length; i++) {
    const p = padPlacements[i];
    dummy.position.set(p.x, 0.016 + (i % 5) * 0.002, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    const s = p.radius * 2.0;
    dummy.scale.set(s, 1.0, s * (0.9 + (i % 3) * 0.06));
    dummy.updateMatrix();
    lilyPadMesh.setMatrixAt(i, dummy.matrix);
    lilyPadMesh.setColorAt(i, p.color);
  }
  lilyPadMesh.instanceMatrix.needsUpdate = true;
  if (lilyPadMesh.instanceColor) lilyPadMesh.instanceColor.needsUpdate = true;

  const lilyMaskTex = buildLilyMaskTexture(padPlacements, POND_BOUNDS, 512);

  // =========================================================================
  // 2. FIVE GIANT WEEPING WILLOWS (CatmullRomCurve3 trunks + hanging curtains to Y=0.08m)
  // =========================================================================
  const willows = [
    { x: -16.2, z: -15.2, leanX:  2.8, leanZ: -1.6, height: 8.6, spread: 5.8 },
    { x: -11.4, z: -31.2, leanX:  1.8, leanZ:  2.2, height: 9.2, spread: 6.2 },
    { x:  15.6, z: -19.8, leanX: -3.0, leanZ: -0.6, height: 8.9, spread: 5.9 },
    { x:  10.8, z: -31.4, leanX: -1.6, leanZ:  2.1, height: 8.8, spread: 5.6 },
    { x: -21.8, z: -24.5, leanX:  3.2, leanZ:  0.4, height: 8.4, spread: 5.5 },
  ];

  const willowCrownGreens = [
    new THREE.Color('#47674b'),
    new THREE.Color('#5a7a56'),
    new THREE.Color('#3c5947'),
    new THREE.Color('#6f8c60'),
  ];
  const willowCurtainGreens = [
    new THREE.Color('#426149'),
    new THREE.Color('#527454'),
    new THREE.Color('#365243'),
    new THREE.Color('#66855c'),
  ];

  for (const w of willows) {
    const baseY = Math.max(0.05, getTerrainHeight(w.x, w.z));
    // Main curved trunk via CatmullRomCurve3
    const trunkPts = [
      new THREE.Vector3(w.x, baseY - 0.35, w.z),
      new THREE.Vector3(w.x + w.leanX * 0.22, baseY + w.height * 0.28, w.z + w.leanZ * 0.22),
      new THREE.Vector3(w.x + w.leanX * 0.58, baseY + w.height * 0.56, w.z + w.leanZ * 0.58),
      new THREE.Vector3(w.x + w.leanX * 0.85, baseY + w.height * 0.76, w.z + w.leanZ * 0.85),
    ];
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    trunkParts.push(new THREE.TubeGeometry(trunkCurve, 14, 0.42, 7, false));

    const crownOrigin = trunkPts[3];

    // 7 secondary arched weeping boughs radiating out and curving downward
    const branchCount = 7;
    for (let b = 0; b < branchCount; b++) {
      const bAng = (b / branchCount) * Math.PI * 2 + rng() * 0.35;
      const bLen = w.spread * (0.78 + rng() * 0.32);
      const midR = bLen * 0.52;
      const tipX = crownOrigin.x + Math.cos(bAng) * bLen;
      const tipZ = crownOrigin.z + Math.sin(bAng) * bLen;
      const midX = crownOrigin.x + Math.cos(bAng) * midR;
      const midZ = crownOrigin.z + Math.sin(bAng) * midR;

      const bCurve = new THREE.CatmullRomCurve3([
        crownOrigin.clone().add(new THREE.Vector3(0, -0.3, 0)),
        new THREE.Vector3(midX, crownOrigin.y + 1.35 + rng() * 0.6, midZ),
        new THREE.Vector3(tipX, crownOrigin.y + 0.15 + rng() * 0.5, tipZ),
      ]);
      trunkParts.push(new THREE.TubeGeometry(bCurve, 10, 0.12, 5, false));

      // Upper canopy crown foliage clusters along the branch and around branch tip (hides bare stick ends)
      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(midX, crownOrigin.y + 1.15, midZ),
        radiusX: 1.9,
        radiusY: 1.35,
        radiusZ: 1.9,
        count: 220,
        baseColors: willowCrownGreens,
        brushIndices: [4, 5, 12, 13, 14],
        scaleRange: [0.46, 0.82],
        aspect: 1.15,
        swayWeight: 0.42,
        rng,
      });
      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(tipX, crownOrigin.y + 0.35, tipZ),
        radiusX: 1.25,
        radiusY: 0.95,
        radiusZ: 1.25,
        count: 85,
        baseColors: willowCrownGreens,
        brushIndices: [4, 5, 12, 13],
        scaleRange: [0.40, 0.68],
        aspect: 1.1,
        swayWeight: 0.48,
        rng,
      });

      // Vertical hanging weeping willow curtains (feathery strands trailing down to Y = 0.08m)
      const strandCount = 26;
      for (let s = 0; s < strandCount; s++) {
        const u = 0.28 + rng() * 0.72;
        const anchor = bCurve.getPoint(u);
        const sx = anchor.x + (rng() - 0.5) * 1.55;
        const sz = anchor.z + (rng() - 0.5) * 1.55;
        const waterOrGround = Math.max(0.0, getTerrainHeight(sx, sz));
        const bottomY = Math.max(waterOrGround + 0.08, 0.08 + rng() * 0.42);
        const topY = anchor.y + (rng() - 0.3) * 0.5;
        const strandSpan = Math.max(1.2, topY - bottomY);

        const segs = Math.max(3, Math.ceil(strandSpan / 0.85));
        for (let k = 0; k < segs; k++) {
          const f = (k + 0.5) / segs;
          const sy = topY - f * strandSpan;
          const sway = 0.25 + f * 0.75;
          const col = willowCurtainGreens[Math.floor(rng() * willowCurtainGreens.length)].clone();
          verticalSplats.push({
            position: new THREE.Vector3(sx + (rng() - 0.5) * 0.14, sy, sz + (rng() - 0.5) * 0.14),
            clusterNormal: new THREE.Vector3(
              (sx - w.x) * 0.12,
              0.38 - f * 0.25,
              (sz - w.z) * 0.12
            ).normalize(),
            color: col,
            scaleX: 0.17 + rng() * 0.13,
            scaleY: 0.90 + rng() * 0.42,
            brushIndex: 4 + Math.floor(rng() * 4), // Vertical willow cells 4..7
            strokeSeed: rng(),
            swayWeight: sway,
            mode: 1,
          });
        }
      }
    }
  }

  // =========================================================================
  // 3. SHORELINE VEGETATION (Agapanthus, Yellow/Purple Irises, Reeds, Bamboo)
  // =========================================================================
  const irisYellow = [new THREE.Color('#e3c34b'), new THREE.Color('#d4ad3b')];
  const irisPurple = [new THREE.Color('#6a68b8'), new THREE.Color('#867ec9')];
  const agapanthusBlue = [new THREE.Color('#6f84c9'), new THREE.Color('#8999d6')];
  const reedGreens = [new THREE.Color('#4e6e44'), new THREE.Color('#688751')];
  const bambooGreens = [new THREE.Color('#4a7446'), new THREE.Color('#648d53')];

  // Sample shoreline perimeter rings around pond (SDF in [0.1, 2.3])
  for (let i = 0; i < 950; i++) {
    const px = -24 + rng() * 48;
    const pz = -34 + rng() * 28;
    const sdf = getPondSignedDistance(px, pz);
    if (sdf < 0.08 || sdf > 2.4) continue;
    // Keep cam1 & cam3 direct eye line (sightline wedge toward pond center) and bridge walkways clear
    if (Math.abs(px) < 2.2 && pz > -10.5 && pz < -5.0) continue;
    // Clear wedge in front of cam3 (11, -15) looking toward (-4, -22)
    const dx3 = px - 11.0;
    const dz3 = pz + 15.0;
    const dist3 = Math.hypot(dx3, dz3);
    if (dist3 < 4.5 && dx3 < 0.6 && Math.abs(dz3 - dx3 * 0.467) < 2.4) continue;
    if (dist3 < 2.4) continue;
    if (Math.hypot(px - 11.0, pz + 15.0) < 2.2) continue;
    if (Math.abs(pz + 24.0) < 1.35 && Math.abs(px) < 4.6) continue;

    const py = getTerrainHeight(px, pz);
    const clusterType = rng();

    if (clusterType < 0.42) {
      // Reeds & Iris blades (vertical mode 1)
      verticalSplats.push({
        position: new THREE.Vector3(px, py + 0.48, pz),
        clusterNormal: new THREE.Vector3(0, 0.75, 0.25).normalize(),
        color: reedGreens[Math.floor(rng() * reedGreens.length)].clone(),
        scaleX: 0.24 + rng() * 0.14,
        scaleY: 0.85 + rng() * 0.45,
        brushIndex: 4 + Math.floor(rng() * 4),
        strokeSeed: rng(),
        swayWeight: 0.55,
        mode: 1,
      });
      if (rng() < 0.48) {
        const isYellow = rng() < 0.52;
        const cArr = isYellow ? irisYellow : irisPurple;
        floralSplats.push({
          position: new THREE.Vector3(px, py + 0.78 + rng() * 0.2, pz),
          clusterNormal: new THREE.Vector3(0, 0.85, 0.15).normalize(),
          color: cArr[Math.floor(rng() * cArr.length)].clone(),
          scaleX: 0.22 + rng() * 0.1,
          scaleY: 0.24 + rng() * 0.1,
          brushIndex: 8 + Math.floor(rng() * 4),
          strokeSeed: rng(),
          swayWeight: 0.65,
          mode: 0,
        });
      }
    } else if (clusterType < 0.72) {
      // Agapanthus spherical blue-violet umbels
      verticalSplats.push({
        position: new THREE.Vector3(px, py + 0.38, pz),
        clusterNormal: new THREE.Vector3(0, 0.85, 0.2).normalize(),
        color: reedGreens[0].clone(),
        scaleX: 0.28,
        scaleY: 0.55,
        brushIndex: 5,
        strokeSeed: rng(),
        swayWeight: 0.35,
        mode: 1,
      });
      floralSplats.push({
        position: new THREE.Vector3(px, py + 0.85 + rng() * 0.2, pz),
        clusterNormal: new THREE.Vector3((rng() - 0.5) * 0.3, 0.9, (rng() - 0.5) * 0.3).normalize(),
        color: agapanthusBlue[Math.floor(rng() * agapanthusBlue.length)].clone(),
        scaleX: 0.28 + rng() * 0.12,
        scaleY: 0.28 + rng() * 0.12,
        brushIndex: 9,
        strokeSeed: rng(),
        swayWeight: 0.45,
        mode: 0,
      });
    } else {
      // Lush bank ferns & grass clumps
      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(px, py + 0.32, pz),
        radiusX: 0.55,
        radiusY: 0.36,
        radiusZ: 0.55,
        count: 6,
        baseColors: reedGreens,
        brushIndices: [12, 13, 14, 15],
        scaleRange: [0.30, 0.48],
        swayWeight: 0.25,
        rng,
      });
    }
  }

  // Bamboo groves along Northwest & North-Central back banks (echoing Giverny's real bamboo!)
  const bambooGroves = [
    { cx: -18.5, cz: -33.5, count: 65 },
    { cx:  17.5, cz: -33.8, count: 60 },
    { cx: -24.5, cz: -17.5, count: 50 },
  ];
  for (const bg of bambooGroves) {
    for (let i = 0; i < bg.count; i++) {
      const bx = bg.cx + (rng() - 0.5) * 4.8;
      const bz = bg.cz + (rng() - 0.5) * 3.8;
      const by = getTerrainHeight(bx, bz);
      const bh = 3.8 + rng() * 2.2;
      const culm = new THREE.CylinderGeometry(0.035, 0.055, bh, 5);
      culm.rotateZ((rng() - 0.5) * 0.12);
      culm.translate(bx, by + bh * 0.5 - 0.1, bz);
      trunkParts.push(culm);

      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(bx, by + bh * 0.82, bz),
        radiusX: 0.85,
        radiusY: 1.1,
        radiusZ: 0.85,
        count: 14,
        baseColors: bambooGreens,
        brushIndices: [4, 5, 13, 14],
        scaleRange: [0.34, 0.56],
        swayWeight: 0.6,
        rng,
      });
    }
  }

  // =========================================================================
  // 4. MIDDLE TRANSITION ZONE (Z in [-4, 14]): Hydrangeas, Shrub Roses & Hedges
  // =========================================================================
  const hydrangeaColors = [
    new THREE.Color('#7b8ec9'),
    new THREE.Color('#8dabda'),
    new THREE.Color('#a489c4'),
    new THREE.Color('#d49bb2'),
  ];
  const hedgeGreens = [new THREE.Color('#3b5b36'), new THREE.Color('#4c7042'), new THREE.Color('#5c7e49')];
  const shrubRoseColors = [new THREE.Color('#e38a9b'), new THREE.Color('#f0c2c9'), new THREE.Color('#d15b6a')];

  for (let z = -4.5; z <= 14.0; z += 0.95) {
    const pathCx = getTransitionPathCenterX(z);
    for (const side of [-1, 1]) {
      // Mounded hydrangeas and shrub roses hugging the shaded curving flagstone path
      const hx = pathCx + side * (1.7 + rng() * 2.1);
      if (getPondSignedDistance(hx, z) < 0.6) continue;
      const hy = getTerrainHeight(hx, z);

      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(hx, hy + 0.68, z),
        radiusX: 1.05,
        radiusY: 0.72,
        radiusZ: 1.05,
        count: 28,
        baseColors: hedgeGreens,
        brushIndices: [12, 13, 14],
        scaleRange: [0.34, 0.54],
        swayWeight: 0.25,
        rng,
      });

      const isHydrangea = rng() < 0.6;
      const bloomCol = isHydrangea
        ? hydrangeaColors[Math.floor(rng() * hydrangeaColors.length)]
        : shrubRoseColors[Math.floor(rng() * shrubRoseColors.length)];
      for (let b = 0; b < 14; b++) {
        const ang = rng() * Math.PI * 2;
        const r = 0.45 + rng() * 0.55;
        floralSplats.push({
          position: new THREE.Vector3(hx + Math.cos(ang) * r, hy + 0.55 + rng() * 0.65, z + Math.sin(ang) * r),
          clusterNormal: new THREE.Vector3(Math.cos(ang) * 0.55, 0.75, Math.sin(ang) * 0.55).normalize(),
          color: bloomCol.clone(),
          scaleX: isHydrangea ? 0.28 : 0.20,
          scaleY: isHydrangea ? 0.26 : 0.20,
          brushIndex: 8 + Math.floor(rng() * 4),
          strokeSeed: rng(),
          swayWeight: 0.28,
          mode: 0,
        });
      }
    }

    // Visual screening tree-hedges along outer flanks of transition zone (creates "先抑后扬" reveal!)
    for (const side of [-1, 1]) {
      const tx = side * (6.2 + rng() * 14.0);
      const tz = z + (rng() - 0.5) * 1.2;
      if (getPondSignedDistance(tx, tz) < 1.2) continue;
      const ty = getTerrainHeight(tx, tz);
      const treeH = 2.4 + rng() * 2.2;
      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(tx, ty + treeH * 0.62, tz),
        radiusX: 1.85,
        radiusY: 1.55,
        radiusZ: 1.85,
        count: 75,
        baseColors: hedgeGreens,
        brushIndices: [12, 13, 14, 15],
        scaleRange: [0.42, 0.72],
        swayWeight: 0.35,
        rng,
      });
    }
  }

  // =========================================================================
  // 5. CLOS NORMAND STEPPED SYMMETRICAL FLOWERBEDS & ORCHARD TREES (Z in [15.5, 44.5])
  // =========================================================================
  const nasturtiumColors = [
    new THREE.Color('#e06834'),
    new THREE.Color('#eb8c34'),
    new THREE.Color('#ebb83a'),
  ];
  const pansyColors = [
    new THREE.Color('#6b5299'),
    new THREE.Color('#d9b94e'),
    new THREE.Color('#8e64a8'),
  ];
  const poppyColors = [
    new THREE.Color('#cc4843'),
    new THREE.Color('#df6855'),
  ];
  const peonyColors = [
    new THREE.Color('#e598a6'),
    new THREE.Color('#ede2d6'),
    new THREE.Color('#cf697c'),
  ];
  const sunflowerColors = [
    new THREE.Color('#e6bc3b'),
    new THREE.Color('#d99c32'),
  ];
  const hollyhockColors = [
    new THREE.Color('#d9788b'),
    new THREE.Color('#eadbd0'),
    new THREE.Color('#b85d7a'),
  ];
  const bedLeafGreens = [
    new THREE.Color('#4c703e'),
    new THREE.Color('#62864b'),
    new THREE.Color('#789855'),
  ];
  const blossomTreeColors = [
    new THREE.Color('#f0dce0'),
    new THREE.Color('#e8b8c4'),
    new THREE.Color('#6a8e52'),
    new THREE.Color('#88a662'),
  ];

  // Foreground Tier (0.4m): Nasturtiums spilling organically over Grande Allée edges + Pansies
  for (let z = 14.2; z <= 44.8; z += 0.24) {
    for (const side of [-1, 1]) {
      // Spill freely onto the gravel edges while keeping cam2 (-1.2, 20) immediate lens clear
      const spillNoise = 0.5 + 0.5 * Math.sin(z * 0.85 + side * 1.3);
      const edgeX = side * (1.42 + spillNoise * 0.55 + rng() * 1.85);
      if (Math.hypot(edgeX + 1.2, z - 20.0) < 1.75) continue;
      const gy = getTerrainHeight(edgeX, z);
      foliageSplats.push({
        position: new THREE.Vector3(edgeX, gy + 0.14 + rng() * 0.16, z + (rng() - 0.5) * 0.22),
        clusterNormal: new THREE.Vector3(0, 0.9, -side * 0.2).normalize(),
        color: bedLeafGreens[Math.floor(rng() * bedLeafGreens.length)].clone(),
        scaleX: 0.28 + rng() * 0.16,
        scaleY: 0.22 + rng() * 0.12,
        brushIndex: 12 + Math.floor(rng() * 4),
        strokeSeed: rng(),
        swayWeight: 0.18,
        mode: 0,
      });

      const isNasturtium = Math.abs(edgeX) < 2.9 || rng() < 0.72;
      const colArr = isNasturtium ? nasturtiumColors : pansyColors;
      for (let b = 0; b < 3; b++) {
        floralSplats.push({
          position: new THREE.Vector3(
            edgeX + (rng() - 0.5) * 0.45,
            gy + 0.18 + rng() * 0.22,
            z + (rng() - 0.5) * 0.32
          ),
          clusterNormal: new THREE.Vector3((rng() - 0.5) * 0.3, 0.95, (rng() - 0.5) * 0.3).normalize(),
          color: colArr[Math.floor(rng() * colArr.length)].clone(),
          scaleX: 0.16 + rng() * 0.10,
          scaleY: 0.15 + rng() * 0.09,
          brushIndex: 8 + Math.floor(rng() * 4),
          strokeSeed: rng(),
          swayWeight: 0.22,
          mode: 0,
        });
      }
    }
  }

  // Midground Tier (1.0m): Dense Impressionist ribbons of Blue-Violet Irises, Poppies, Peonies
  // X in [3.4, 15.8] & [-15.8, -3.4], Z in [16.0, 44.0]
  for (let z = 16.0; z <= 43.8; z += 0.55) {
    for (const side of [-1, 1]) {
      for (let band = 0; band < 3; band++) {
        const bx = side * (4.4 + band * 3.8 + (rng() - 0.5) * 1.4);
        const bz = z + (rng() - 0.5) * 0.45;
        const by = getTerrainHeight(bx, bz);

        // Foliage base clump
        foliageSplats.push({
          position: new THREE.Vector3(bx, by + 0.42, bz),
          clusterNormal: new THREE.Vector3(0, 0.88, 0.15).normalize(),
          color: bedLeafGreens[Math.floor(rng() * bedLeafGreens.length)].clone(),
          scaleX: 0.55 + rng() * 0.28,
          scaleY: 0.52 + rng() * 0.26,
          brushIndex: band === 0 ? 5 : 13,
          strokeSeed: rng(),
          swayWeight: 0.28,
          mode: band === 0 ? 1 : 0,
        });

        // Distinct Monet color drifts by band & Z wave
        const driftPhase = Math.sin(z * 0.28 + band * 1.7);
        const palette =
          band === 0
            ? irisPurple
            : driftPhase > 0.15
              ? poppyColors
              : driftPhase < -0.25
                ? peonyColors
                : irisPurple;

        const bloomCount = 8;
        for (let k = 0; k < bloomCount; k++) {
          floralSplats.push({
            position: new THREE.Vector3(
              bx + (rng() - 0.5) * 1.35,
              by + 0.58 + rng() * 0.48,
              bz + (rng() - 0.5) * 0.75
            ),
            clusterNormal: new THREE.Vector3((rng() - 0.5) * 0.35, 0.92, (rng() - 0.5) * 0.35).normalize(),
            color: palette[Math.floor(rng() * palette.length)].clone(),
            scaleX: 0.26 + rng() * 0.15,
            scaleY: 0.26 + rng() * 0.16,
            brushIndex: 8 + Math.floor(rng() * 4),
            strokeSeed: rng(),
            swayWeight: 0.36,
            mode: 0,
          });
        }
      }
    }
  }

  // Background Tier (2.2m): Sunflowers, Hollyhocks & Blossoming Orchard Trees (X in [16, 26] & [-26, -16])
  for (let z = 16.5; z <= 43.5; z += 1.2) {
    for (const side of [-1, 1]) {
      const tx = side * (16.5 + rng() * 8.5);
      const tz = z + (rng() - 0.5) * 0.8;
      const ty = getTerrainHeight(tx, tz);
      const isSunflower = ((Math.floor(z) + (side > 0 ? 1 : 0)) % 2) === 0;
      const tallPalette = isSunflower ? sunflowerColors : hollyhockColors;

      for (let s = 0; s < 4; s++) {
        const sx = tx + (rng() - 0.5) * 1.4;
        const sz = tz + (rng() - 0.5) * 1.1;
        const sh = 1.55 + rng() * 0.85;
        verticalSplats.push({
          position: new THREE.Vector3(sx, ty + sh * 0.46, sz),
          clusterNormal: new THREE.Vector3(0, 0.75, 0.2).normalize(),
          color: bedLeafGreens[Math.floor(rng() * bedLeafGreens.length)].clone(),
          scaleX: 0.36,
          scaleY: sh * 0.85,
          brushIndex: 4 + Math.floor(rng() * 4),
          strokeSeed: rng(),
          swayWeight: 0.4,
          mode: 1,
        });
        floralSplats.push({
          position: new THREE.Vector3(sx, ty + sh, sz),
          clusterNormal: new THREE.Vector3(0, 0.7, -0.5).normalize(),
          color: tallPalette[Math.floor(rng() * tallPalette.length)].clone(),
          scaleX: 0.34 + rng() * 0.14,
          scaleY: 0.34 + rng() * 0.14,
          brushIndex: 8 + Math.floor(rng() * 4),
          strokeSeed: rng(),
          swayWeight: 0.48,
          mode: 0,
        });
      }
    }
  }

  // Blossoming Orchard Trees flanking Clos Normand (echoing Springtime in Giverny 1886!)
  const orchardPositions = [
    [-19.5, 21.0], [-21.5, 31.0], [-18.5, 40.0],
    [ 19.5, 21.0], [ 21.5, 31.0], [ 18.5, 40.0],
    [-13.0, 39.2], [ 13.0, 39.2], // frame house corners without blocking windows
  ];
  for (const [ox, oz] of orchardPositions) {
    const oy = getTerrainHeight(ox, oz);
    const trunkPts = [
      new THREE.Vector3(ox, oy - 0.25, oz),
      new THREE.Vector3(ox + (rng() - 0.5) * 0.35, oy + 1.5, oz + (rng() - 0.5) * 0.35),
      new THREE.Vector3(ox + (rng() - 0.5) * 0.55, oy + 2.9, oz + (rng() - 0.5) * 0.45),
    ];
    trunkParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trunkPts), 8, 0.18, 6, false));

    const crownTop = trunkPts[2];
    foliageSplats.addFoliageCluster({
      center: new THREE.Vector3(crownTop.x, crownTop.y + 1.1, crownTop.z),
      radiusX: 2.35,
      radiusY: 1.75,
      radiusZ: 2.35,
      count: 380,
      baseColors: blossomTreeColors,
      brushIndices: [8, 9, 12, 13, 14],
      scaleRange: [0.24, 0.44],
      swayWeight: 0.42,
      rng,
    });
  }

  // Scattered broken-color gravel pebble & fallen petal dabs across Grande Allée path
  const gravelDabColors = [
    new THREE.Color('#a4978b'),
    new THREE.Color('#868294'),
    new THREE.Color('#c2a988'),
    new THREE.Color('#e29da9'),
    new THREE.Color('#958f8a'),
  ];
  for (let i = 0; i < 850; i++) {
    const px = (rng() - 0.5) * 3.8;
    const pz = 14.5 + rng() * 30.5;
    const py = getTerrainHeight(px, pz);
    foliageSplats.push({
      position: new THREE.Vector3(px, py + 0.025, pz),
      clusterNormal: new THREE.Vector3(0, 1, 0),
      color: gravelDabColors[Math.floor(rng() * gravelDabColors.length)].clone(),
      scaleX: 0.24 + rng() * 0.18,
      scaleY: 0.16 + rng() * 0.12,
      brushIndex: 12 + Math.floor(rng() * 4),
      strokeSeed: rng(),
      swayWeight: 0.0,
      mode: 2,
      pitch: -Math.PI / 2,
      yaw: rng() * Math.PI * 2,
    });
  }

  // Also add scattered lawn/meadow grass dabs across open Clos Normand & pond banks
  for (let i = 0; i < 3200; i++) {
    const gx = -32 + rng() * 64;
    const gz = -36 + rng() * 84;
    if (getPondSignedDistance(gx, gz) < 0.35) continue;
    if (Math.abs(gx) < ALLEY_CONFIG.halfWidth + 0.2 && gz > 13.5 && gz < 47.0) continue;
    if (Math.abs(gx) < 14.5 && gz > 44.5 && gz < 55.5) continue;

    const gy = getTerrainHeight(gx, gz);
    foliageSplats.push({
      position: new THREE.Vector3(gx, gy + 0.16, gz),
      clusterNormal: new THREE.Vector3(0, 1, 0),
      color: bedLeafGreens[Math.floor(rng() * bedLeafGreens.length)].clone(),
      scaleX: 0.38 + rng() * 0.22,
      scaleY: 0.34 + rng() * 0.20,
      brushIndex: 12 + Math.floor(rng() * 4),
      strokeSeed: rng(),
      swayWeight: 0.22,
      mode: 0,
    });
  }

  // =========================================================================
  // 6. 360° ENCLOSING HORIZON FOREST BELT (zero empty world edges from any view!)
  // =========================================================================
  const distantForestColors = [
    new THREE.Color('#4c6858'),
    new THREE.Color('#5a7768'),
    new THREE.Color('#42595e'),
    new THREE.Color('#6a8466'),
  ];

  const ringSpecs = [
    { rx: 38, rz: 46, cz: 3, count: 52, minH: 6.0, maxH: 10.5, rad: 3.8 },
    { rx: 50, rz: 54, cz: 4, count: 68, minH: 8.0, maxH: 13.5, rad: 4.8 },
  ];

  for (const ring of ringSpecs) {
    for (let i = 0; i < ring.count; i++) {
      const ang = (i / ring.count) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      const fx = Math.cos(ang) * (ring.rx + (rng() - 0.5) * 6.0);
      const fz = ring.cz + Math.sin(ang) * (ring.rz + (rng() - 0.5) * 6.0);
      const fy = getTerrainHeight(fx, fz);
      const h = ring.minH + rng() * (ring.maxH - ring.minH);

      // Subtle distant tree trunk silhouette
      const tr = new THREE.CylinderGeometry(0.18, 0.32, h * 0.65, 5);
      tr.translate(fx, fy + h * 0.32, fz);
      trunkParts.push(tr);

      foliageSplats.addFoliageCluster({
        center: new THREE.Vector3(fx, fy + h * 0.72, fz),
        radiusX: ring.rad * (0.85 + rng() * 0.35),
        radiusY: ring.rad * (0.95 + rng() * 0.40),
        radiusZ: ring.rad * (0.85 + rng() * 0.35),
        count: 190,
        baseColors: distantForestColors,
        brushIndices: [12, 13, 14, 15],
        scaleRange: [0.85, 1.45],
        aspect: 1.1,
        swayWeight: 0.25,
        rng,
      });
    }
  }

  // Shuffle uniformly so quality density presets (low/medium/high) thin every zone evenly
  foliageSplats.shuffle(rng);
  verticalSplats.shuffle(rng);
  floralSplats.shuffle(rng);

  // Build unified InstancedMeshes (only 4 Draw Calls total!)
  const foliageMesh = foliageSplats.buildInstancedMesh(splatMaterial, 'GivernyFoliageSplats');
  const verticalMesh = verticalSplats.buildInstancedMesh(splatMaterial, 'GivernyVerticalSplats');
  const floralMesh = floralSplats.buildInstancedMesh(splatMaterial, 'GivernyFloralSplats');

  const totalInstances =
    foliageMesh.count + verticalMesh.count + floralMesh.count + lilyPadMesh.count;

  return {
    trunkGeometry: mergeMeshParts(trunkParts),
    foliageMesh,
    verticalMesh,
    floralMesh,
    lilyPadMesh,
    lilyMaskTex,
    totalInstances,
  };
}
