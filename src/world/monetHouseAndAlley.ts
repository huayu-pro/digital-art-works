import * as THREE from 'three';
import {
  ALLEY_CONFIG,
  HOUSE_CONFIG,
  getTerrainHeight,
} from '../config/worldLayout';
import { SplatCollector } from '../systems/splatBuilder';
import { mergeMeshParts } from './geomUtils';

export interface HouseAndAlleyParts {
  stuccoWallGeometry: THREE.BufferGeometry;
  slateRoofGeometry: THREE.BufferGeometry;
  shutterGreenGeometry: THREE.BufferGeometry;
  windowGlassGeometry: THREE.BufferGeometry;
  stoneTrimGeometry: THREE.BufferGeometry;
  ironArchGeometry: THREE.BufferGeometry;
}

/**
 * Build Monet's Pink Stucco House at (0, 0, 50) facing -Z,
 * plus 6 parabolic wrought-iron rose arches along the Grande Allée (Z = 16..41).
 */
export function buildMonetHouseAndAlley(
  foliageSplats: SplatCollector,
  floralSplats: SplatCollector,
  rng: () => number
): HouseAndAlleyParts {
  const stuccoParts: THREE.BufferGeometry[] = [];
  const roofParts: THREE.BufferGeometry[] = [];
  const shutterParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const stoneParts: THREE.BufferGeometry[] = [];
  const ironParts: THREE.BufferGeometry[] = [];

  const baseY = getTerrainHeight(HOUSE_CONFIG.centerX, HOUSE_CONFIG.centerZ);
  const cx = HOUSE_CONFIG.centerX;
  const cz = HOUSE_CONFIG.centerZ;
  const w = HOUSE_CONFIG.width;        // 26m
  const d = HOUSE_CONFIG.depth;        // 8.5m
  const eaveH = HOUSE_CONFIG.eaveHeight; // 6.8m
  const ridgeH = HOUSE_CONFIG.ridgeHeight; // 9.8m
  const frontZ = cz - d * 0.5;         // 45.75

  // 1. Main house volume (extends 0.4m below baseY so foundation is anchored cleanly)
  const mainBody = new THREE.BoxGeometry(w, eaveH + 0.4, d);
  mainBody.translate(cx, baseY + (eaveH - 0.4) * 0.5, cz);
  stuccoParts.push(mainBody);

  // Side end gables (triangular prisms at X = -13 and X = +13)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-d * 0.5, 0);
  gableShape.lineTo(d * 0.5, 0);
  gableShape.lineTo(0, ridgeH - eaveH);
  gableShape.closePath();

  const gableGeom = new THREE.ExtrudeGeometry(gableShape, {
    depth: w,
    bevelEnabled: false,
  });
  // Extrude runs along +Z by default; rotate so span along X (width=26) and triangle in YZ
  gableGeom.rotateY(Math.PI / 2);
  gableGeom.translate(cx - w * 0.5, baseY + eaveH, cz);
  stuccoParts.push(gableGeom);

  // 2. Pitched Slate Roof with eaves overhang + 5 Dormers + 2 Chimneys
  const overhangX = 0.55;
  const overhangZ = 0.48;
  const halfRun = d * 0.5 + overhangZ;
  const rise = ridgeH - eaveH + 0.32;
  const slopeLen = Math.hypot(halfRun, rise);
  const slopeAngle = Math.atan2(rise, halfRun);

  for (const side of [-1, 1]) {
    const slab = new THREE.BoxGeometry(w + overhangX * 2, 0.24, slopeLen);
    slab.rotateX(side * slopeAngle);
    slab.translate(
      cx,
      baseY + eaveH - 0.08 + rise * 0.5,
      cz + side * halfRun * 0.5
    );
    roofParts.push(slab);
  }

  // Ridge cap beam
  const ridgeCap = new THREE.BoxGeometry(w + overhangX * 2 + 0.1, 0.26, 0.36);
  ridgeCap.translate(cx, baseY + ridgeH + 0.06, cz);
  roofParts.push(ridgeCap);

  // 5 Front Dormer Windows (老虎窗) along the -Z slate slope
  const dormerXs = [-8.4, -4.2, 0.0, 4.2, 8.4];
  for (const dx of dormerXs) {
    const dormerY = baseY + eaveH + 1.05;
    const dormerZ = frontZ + 1.65;
    const dBox = new THREE.BoxGeometry(1.35, 1.45, 1.85);
    dBox.translate(dx, dormerY, dormerZ);
    stuccoParts.push(dBox);

    // Gable roof cap on dormer
    const dRoofL = new THREE.BoxGeometry(0.86, 0.14, 2.05);
    dRoofL.rotateZ(0.55);
    dRoofL.translate(dx - 0.34, dormerY + 0.92, dormerZ - 0.05);
    roofParts.push(dRoofL);

    const dRoofR = new THREE.BoxGeometry(0.86, 0.14, 2.05);
    dRoofR.rotateZ(-0.55);
    dRoofR.translate(dx + 0.34, dormerY + 0.92, dormerZ - 0.05);
    roofParts.push(dRoofR);

    // Dormer dark window pane
    const dGlass = new THREE.BoxGeometry(0.78, 0.96, 0.12);
    dGlass.translate(dx, dormerY - 0.05, dormerZ - 0.94);
    glassParts.push(dGlass);
  }

  // 2 Brick/Stucco Chimneys
  for (const chX of [-7.5, 7.5]) {
    const ch = new THREE.BoxGeometry(0.95, 2.1, 0.85);
    ch.translate(chX, baseY + ridgeH + 0.55, cz + 0.2);
    stuccoParts.push(ch);
    const cap = new THREE.BoxGeometry(1.12, 0.16, 1.02);
    cap.translate(chX, baseY + ridgeH + 1.64, cz + 0.2);
    stoneParts.push(cap);
  }

  // 3. Two-Story Symmetrical Windows, Emerald-Green Louvered Shutters & Flower Boxes
  const windowXs = [-10.8, -8.1, -5.4, -2.7, 0.0, 2.7, 5.4, 8.1, 10.8];
  const flowerBoxGreens = [new THREE.Color('#3b633c'), new THREE.Color('#4f7a49')];
  const geraniumColors = [
    new THREE.Color('#d64f54'),
    new THREE.Color('#e37888'),
    new THREE.Color('#f0c2c9'),
  ];

  const addWindowWithShutters = (wx: number, wy: number, winW: number, winH: number, isDoor: boolean) => {
    // Window recess glass
    const pane = new THREE.BoxGeometry(winW, winH, 0.12);
    pane.translate(wx, wy, frontZ - 0.03);
    glassParts.push(pane);

    // Painted cream window frame & cross muntin bars (French window grid)
    const vBar = new THREE.BoxGeometry(0.055, winH, 0.14);
    vBar.translate(wx, wy, frontZ - 0.05);
    stoneParts.push(vBar);
    const rows = isDoor ? 3 : 2;
    for (let r = 1; r <= rows; r++) {
      const hBar = new THREE.BoxGeometry(winW, 0.05, 0.14);
      hBar.translate(wx, wy - winH * 0.5 + (winH * r) / (rows + 1), frontZ - 0.05);
      stoneParts.push(hBar);
    }

    // Painted cream stone sill & lintel
    const lintel = new THREE.BoxGeometry(winW + 0.32, 0.14, 0.18);
    lintel.translate(wx, wy + winH * 0.5 + 0.07, frontZ - 0.05);
    stoneParts.push(lintel);

    if (!isDoor) {
      const sill = new THREE.BoxGeometry(winW + 0.28, 0.12, 0.24);
      sill.translate(wx, wy - winH * 0.5 - 0.06, frontZ - 0.08);
      stoneParts.push(sill);

      // Terracotta / stone flower box with overflowing geranium splats
      const box = new THREE.BoxGeometry(winW + 0.12, 0.22, 0.26);
      box.translate(wx, wy - winH * 0.5 + 0.06, frontZ - 0.18);
      stoneParts.push(box);

      for (let k = 0; k < 9; k++) {
        const fx = wx + (rng() - 0.5) * (winW + 0.05);
        const fy = wy - winH * 0.5 + 0.18 + rng() * 0.14;
        const fz = frontZ - 0.24 - rng() * 0.08;
        foliageSplats.push({
          position: new THREE.Vector3(fx, fy, fz),
          clusterNormal: new THREE.Vector3(0, 0.6, -0.8).normalize(),
          color: flowerBoxGreens[Math.floor(rng() * flowerBoxGreens.length)].clone(),
          scaleX: 0.22,
          scaleY: 0.18,
          brushIndex: 13,
          strokeSeed: rng(),
          swayWeight: 0.15,
          mode: 0,
        });
        if (k % 2 === 0) {
          floralSplats.push({
            position: new THREE.Vector3(fx, fy + 0.06, fz - 0.05),
            clusterNormal: new THREE.Vector3(0, 0.5, -0.85).normalize(),
            color: geraniumColors[Math.floor(rng() * geraniumColors.length)].clone(),
            scaleX: 0.17,
            scaleY: 0.17,
            brushIndex: 8 + Math.floor(rng() * 4),
            strokeSeed: rng(),
            swayWeight: 0.2,
            mode: 0,
          });
        }
      }
    }

    // Twin emerald-green wooden shutters hinged outward with subtle varied open angles
    const shutterW = winW * 0.49;
    for (const side of [-1, 1]) {
      const openAngle = 0.2 + rng() * 0.34; // ~11 to 31 deg slightly ajar against wall
      const sh = new THREE.BoxGeometry(shutterW, winH, 0.07);
      // Pivot around outer edge next to window frame
      sh.translate(-side * shutterW * 0.5, 0, 0);
      sh.rotateY(-side * openAngle);
      sh.translate(wx + side * (winW * 0.5 + shutterW + 0.04), wy, frontZ - 0.08);
      shutterParts.push(sh);
    }
  };

  for (let i = 0; i < windowXs.length; i++) {
    const wx = windowXs[i];
    const isCenterDoor = i === 4;
    // Ground floor (French doors/tall windows)
    addWindowWithShutters(wx, baseY + (isCenterDoor ? 1.55 : 1.75), isCenterDoor ? 1.45 : 1.05, isCenterDoor ? 2.55 : 2.15, isCenterDoor);
    // Upper floor windows
    addWindowWithShutters(wx, baseY + 4.75, 1.05, 1.95, false);
  }

  // 4. Central & Side Stone Entrance Steps (double-sided stone terrace stair at center front)
  const terrace = new THREE.BoxGeometry(3.8, 0.52, 1.6);
  terrace.translate(cx, baseY + 0.12, frontZ - 0.78);
  stoneParts.push(terrace);

  for (let s = 0; s < 3; s++) {
    const step = new THREE.BoxGeometry(3.8 - s * 0.2, 0.16, 0.42);
    step.translate(cx, baseY + 0.28 - s * 0.14, frontZ - 1.65 - s * 0.38);
    stoneParts.push(step);
  }
  // Low stone cheek walls / balustrades flanking front steps
  for (const side of [-1, 1]) {
    const rail = new THREE.BoxGeometry(0.26, 0.58, 1.8);
    rail.translate(cx + side * 1.85, baseY + 0.38, frontZ - 1.25);
    stoneParts.push(rail);
  }

  // 5. Climbing Green Ivy Vines along the pink plaster front facade (tight organic wall clusters)
  const ivyColors = [
    new THREE.Color('#3b5e38'),
    new THREE.Color('#4f7842'),
    new THREE.Color('#668c4c'),
  ];
  for (const ivyX of [-11.9, -6.75, -1.35, 1.35, 6.75, 11.9]) {
    for (let k = 0; k < 110; k++) {
      const tH = rng();
      const spread = 0.25 + (1 - tH) * 0.65;
      const vx = ivyX + (rng() - 0.5) * spread;
      const vy = baseY + 0.25 + tH * 5.8;
      const vz = frontZ - 0.08 - rng() * 0.08;
      foliageSplats.push({
        position: new THREE.Vector3(vx, vy, vz),
        clusterNormal: new THREE.Vector3(0, 0.25, -0.95).normalize(),
        color: ivyColors[Math.floor(rng() * ivyColors.length)].clone(),
        scaleX: 0.18 + rng() * 0.15,
        scaleY: 0.18 + rng() * 0.15,
        brushIndex: 12 + Math.floor(rng() * 4),
        strokeSeed: rng(),
        swayWeight: 0.15,
        mode: 0,
      });
    }
  }

  // 6. Six Parabolic Wrought-Iron Rose Arches along the Grande Allée (Z = 16..41)
  const roseColors = [
    new THREE.Color('#e698a7'), // blush rose
    new THREE.Color('#d45d6a'), // coral crimson rose
    new THREE.Color('#f0dcd0'), // creamy white rose
    new THREE.Color('#de7c8d'), // warm pink rose
  ];
  const roseLeafColors = [
    new THREE.Color('#3e6239'),
    new THREE.Color('#517843'),
    new THREE.Color('#6a8c4e'),
  ];

  const halfSpan = ALLEY_CONFIG.archSpan * 0.5; // 2.4m
  const archH = ALLEY_CONFIG.archHeight;       // 3.8m

  for (const az of ALLEY_CONFIG.archZs) {
    const groundY = getTerrainHeight(0, az);
    const archCurvePts = (zOff: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const u = (i / 24) * 2 - 1; // -1..1
        const px = u * halfSpan;
        const py = groundY - 0.15 + (archH + 0.15) * (1 - u * u);
        pts.push(new THREE.Vector3(px, py, az + zOff));
      }
      return pts;
    };

    // Twin parallel wrought-iron ribs + lattice rungs
    for (const zOff of [-0.22, 0.22]) {
      const curve = new THREE.CatmullRomCurve3(archCurvePts(zOff));
      ironParts.push(new THREE.TubeGeometry(curve, 24, 0.032, 6, false));
    }
    for (let r = 0; r <= 12; r++) {
      const u = (r / 12) * 2 - 1;
      const px = u * halfSpan;
      const py = groundY + archH * (1 - u * u);
      const rung = new THREE.CylinderGeometry(0.018, 0.018, 0.46, 5);
      rung.rotateX(Math.PI / 2);
      rung.translate(px, py, az);
      ironParts.push(rung);
    }

    // Densely wrap climbing rose foliage & pink/coral/cream blooms around each arch
    for (let i = 0; i < 680; i++) {
      const u = (rng() - 0.5) * 2.02;
      const px = u * halfSpan + (rng() - 0.5) * 0.44;
      const py = groundY + 0.2 + (archH - 0.2) * (1 - Math.min(1, u * u)) + (rng() - 0.5) * 0.44;
      const pz = az + (rng() - 0.5) * 0.88;
      if (py < groundY + 0.12) continue;

      const normal = new THREE.Vector3(-u * 0.55, 0.8, (pz - az) * 0.6).normalize();
      const tooCloseCam2 = Math.hypot(px + 1.2, pz - 20.0) < 1.35 && py < 2.3;
      if (tooCloseCam2) continue;

      foliageSplats.push({
        position: new THREE.Vector3(px, py, pz),
        clusterNormal: normal,
        color: roseLeafColors[Math.floor(rng() * roseLeafColors.length)].clone(),
        scaleX: 0.22 + rng() * 0.16,
        scaleY: 0.20 + rng() * 0.15,
        brushIndex: 12 + Math.floor(rng() * 4),
        strokeSeed: rng(),
        swayWeight: 0.32,
        mode: 0,
      });

      if (i % 2 === 0 || rng() < 0.25) {
        floralSplats.push({
          position: new THREE.Vector3(
            px + (rng() - 0.5) * 0.18,
            py + (rng() - 0.5) * 0.18,
            pz + (rng() - 0.5) * 0.18
          ),
          clusterNormal: normal,
          color: roseColors[Math.floor(rng() * roseColors.length)].clone(),
          scaleX: 0.16 + rng() * 0.14,
          scaleY: 0.16 + rng() * 0.13,
          brushIndex: 8 + Math.floor(rng() * 4),
          strokeSeed: rng(),
          swayWeight: 0.38,
          mode: 0,
        });
      }
    }
  }

  return {
    stuccoWallGeometry: mergeMeshParts(stuccoParts),
    slateRoofGeometry: mergeMeshParts(roofParts),
    shutterGreenGeometry: mergeMeshParts(shutterParts),
    windowGlassGeometry: mergeMeshParts(glassParts),
    stoneTrimGeometry: mergeMeshParts(stoneParts),
    ironArchGeometry: mergeMeshParts(ironParts),
  };
}
