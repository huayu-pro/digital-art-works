import * as THREE from 'three';
import {
  BRIDGE_CONFIG,
  getBridgeDeckHeight,
  getTerrainHeight,
} from '../config/worldLayout';
import { SplatCollector } from '../systems/splatBuilder';
import { mergeMeshParts } from './geomUtils';

export interface JapaneseBridgeParts {
  woodGeometry: THREE.BufferGeometry;
  stoneAbutmentGeometry: THREE.BufferGeometry;
}

/**
 * Build Monet's iconic green Japanese Bridge at (0, 0, -24):
 * - Span 7.6m (X in [-3.8, 3.8]), Width 1.85m, Peak Y = 1.25m
 * - Arched main twin beams, 38 wooden deck planks, double-tier curved handrails,
 *   vertical balusters, 4 curved wooden wisteria trellis arches, and stone abutment steps.
 * - Also populates flowering wisteria racemes & vine foliage into SplatCollectors.
 */
export function buildJapaneseBridge(
  foliageSplats: SplatCollector,
  floralSplats: SplatCollector,
  rng: () => number
): JapaneseBridgeParts {
  const { centerX, centerZ, halfSpan, halfWidth } = BRIDGE_CONFIG;
  const woodParts: THREE.BufferGeometry[] = [];
  const stoneParts: THREE.BufferGeometry[] = [];

  // 1. Twin curved main structural arch beams (North & South sides) + central stringer
  const beamZOffsets = [-halfWidth + 0.06, 0, halfWidth - 0.06];
  for (const bz of beamZOffsets) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const x = centerX - halfSpan + (i / 24) * BRIDGE_CONFIG.span;
      const y = getBridgeDeckHeight(x) - 0.11;
      pts.push(new THREE.Vector3(x, y, centerZ + bz));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 32, bz === 0 ? 0.07 : 0.095, 6, false);
    woodParts.push(tube);
  }

  // 2. 38 wooden deck planks following the parabolic arch
  const plankCount = 38;
  for (let i = 0; i < plankCount; i++) {
    const t = (i + 0.5) / plankCount;
    const x = centerX - halfSpan + t * BRIDGE_CONFIG.span;
    const y = getBridgeDeckHeight(x);
    const dx = 0.05;
    const slope = (getBridgeDeckHeight(x + dx) - getBridgeDeckHeight(x - dx)) / (2 * dx);
    const angleZ = Math.atan(slope);

    const plank = new THREE.BoxGeometry(0.165, 0.055, BRIDGE_CONFIG.width + 0.06);
    plank.rotateZ(angleZ);
    plank.translate(x, y - 0.028, centerZ);
    woodParts.push(plank);
  }

  // 3. Double-tier curved handrails (top + mid rail) on both sides
  for (const side of [-1, 1]) {
    const rz = centerZ + side * (halfWidth - 0.04);
    for (const railOffsetY of [0.52, 0.92]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const x = centerX - halfSpan + (i / 24) * BRIDGE_CONFIG.span;
        pts.push(new THREE.Vector3(x, getBridgeDeckHeight(x) + railOffsetY, rz));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      woodParts.push(new THREE.TubeGeometry(curve, 32, railOffsetY > 0.7 ? 0.048 : 0.032, 6, false));
    }

    // Vertical balusters every ~0.24m + thicker corner/trellis posts
    const balusterCount = 32;
    for (let i = 0; i <= balusterCount; i++) {
      const x = centerX - halfSpan + (i / balusterCount) * BRIDGE_CONFIG.span;
      const deckY = getBridgeDeckHeight(x);
      const isMajorPost = i === 0 || i === balusterCount || i % 8 === 0;
      const radius = isMajorPost ? 0.062 : 0.026;
      const h = isMajorPost ? 1.08 : 0.94;
      const post = new THREE.BoxGeometry(radius * 2, h, radius * 2);
      post.translate(x, deckY + h * 0.5 - 0.06, rz);
      woodParts.push(post);
    }
  }

  // 4. 4 curved wooden wisteria trellis arches spanning across the bridge width
  const trellisXs = [-2.4, -0.8, 0.8, 2.4];
  for (const tx of trellisXs) {
    const deckY = getBridgeDeckHeight(tx);
    const archPts: THREE.Vector3[] = [];
    for (let j = 0; j <= 16; j++) {
      const u = (j / 16) * 2 - 1; // -1 to 1 across Z
      const pz = centerZ + u * (halfWidth - 0.04);
      const py = deckY + 0.92 + 1.38 * Math.sqrt(Math.max(0, 1 - u * u * 0.78));
      archPts.push(new THREE.Vector3(tx, py, pz));
    }
    const archCurve = new THREE.CatmullRomCurve3(archPts);
    woodParts.push(new THREE.TubeGeometry(archCurve, 20, 0.042, 6, false));
  }

  // Longitudinal overhead purlins connecting the 4 wisteria arches
  for (const pzOff of [-0.65, 0, 0.65]) {
    const u = pzOff / (halfWidth - 0.04);
    const purlinPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const x = centerX - 2.85 + (i / 16) * 5.7;
      const deckY = getBridgeDeckHeight(x);
      const py = deckY + 0.92 + 1.38 * Math.sqrt(Math.max(0, 1 - u * u * 0.78));
      purlinPts.push(new THREE.Vector3(x, py, centerZ + pzOff));
    }
    woodParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(purlinPts), 20, 0.03, 6, false));
  }

  // 5. Stone abutment threshold ramps at both ends (+/-3.8, -24) anchoring solidly into earth
  for (const side of [-1, 1]) {
    for (let s = 0; s < 3; s++) {
      const sx = centerX + side * (halfSpan + 0.14 + s * 0.34);
      const terrY = getTerrainHeight(sx, centerZ);
      const targetTop = BRIDGE_CONFIG.endHeight * (1 - s * 0.32) + terrY * (s * 0.32);
      const stepH = Math.max(0.18, targetTop - terrY + 0.16);
      const step = new THREE.BoxGeometry(0.42, stepH, BRIDGE_CONFIG.width + 0.24);
      step.translate(sx, targetTop - stepH * 0.5, centerZ);
      stoneParts.push(step);
    }
  }

  // 6. Populate cascading Wisteria vine foliage & hanging lavender/white blossoms on the 4 arches
  const vineGreenColors = [
    new THREE.Color('#4a6e44'),
    new THREE.Color('#61854f'),
    new THREE.Color('#3c5c43'),
  ];
  const wisteriaColors = [
    new THREE.Color('#b4a4d6'), // pale lilac
    new THREE.Color('#8c82c7'), // blue-violet
    new THREE.Color('#c7b8e0'), // soft lavender
    new THREE.Color('#ece6dc'), // creamy white
  ];

  // Top vine canopy over trellises
  for (let i = 0; i < 420; i++) {
    const x = centerX - 2.9 + rng() * 5.8;
    const u = (rng() - 0.5) * 1.95;
    const z = centerZ + u * (halfWidth - 0.04);
    const deckY = getBridgeDeckHeight(x);
    const archY = deckY + 0.96 + 1.38 * Math.sqrt(Math.max(0, 1 - Math.min(1, u * u * 0.78)));
    const y = archY + (rng() - 0.35) * 0.34;

    foliageSplats.push({
      position: new THREE.Vector3(x, y, z),
      clusterNormal: new THREE.Vector3(0, 0.85, u * 0.35).normalize(),
      color: vineGreenColors[Math.floor(rng() * vineGreenColors.length)].clone(),
      scaleX: 0.28 + rng() * 0.24,
      scaleY: 0.22 + rng() * 0.18,
      brushIndex: 12 + Math.floor(rng() * 4),
      strokeSeed: rng(),
      swayWeight: 0.35,
      mode: 0,
      yaw: rng() * Math.PI * 2,
    });
  }

  // 140 hanging wisteria blossom racemes (vertical clusters cascading down 0.25-0.75m)
  const racemeCount = 140;
  for (let r = 0; r < racemeCount; r++) {
    const tx = trellisXs[r % trellisXs.length] + (rng() - 0.5) * 1.15;
    const u = (rng() - 0.5) * 1.85;
    const tz = centerZ + u * (halfWidth - 0.04);
    const deckY = getBridgeDeckHeight(tx);
    const topY = deckY + 0.94 + 1.36 * Math.sqrt(Math.max(0, 1 - Math.min(1, u * u * 0.78)));
    const racemeLen = 0.28 + rng() * 0.45;
    const col = wisteriaColors[Math.floor(rng() * wisteriaColors.length)];

    const dots = 4 + Math.floor(rng() * 3);
    for (let d = 0; d < dots; d++) {
      const f = d / dots;
      floralSplats.push({
        position: new THREE.Vector3(
          tx + (rng() - 0.5) * 0.06,
          topY - f * racemeLen,
          tz + (rng() - 0.5) * 0.06
        ),
        clusterNormal: new THREE.Vector3(
          (tx - centerX) * 0.12,
          0.35 - f * 0.25,
          u * 0.85
        ).normalize(),
        color: col.clone(),
        scaleX: (0.14 + (1 - f) * 0.08) * (0.85 + rng() * 0.3),
        scaleY: 0.18 + rng() * 0.1,
        brushIndex: 8 + Math.floor(rng() * 4),
        strokeSeed: rng(),
        swayWeight: 0.25 + f * 0.55,
        mode: 0,
        yaw: rng() * Math.PI * 2,
      });
    }
  }

  return {
    woodGeometry: mergeMeshParts(woodParts),
    stoneAbutmentGeometry: mergeMeshParts(stoneParts),
  };
}
