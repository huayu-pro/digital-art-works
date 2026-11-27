import type { EraId } from './eras';

export type CameraId = 'cam1' | 'cam2' | 'cam3' | 'cam4' | 'cam5';

export interface CameraPreset {
  id: CameraId;
  title: string;
  subtitle: string;
  position: [number, number, number];
  target: [number, number, number];
  defaultEra: EraId;
  fov: number;
}

export const WORLD_BOUNDS = {
  minX: -65,
  maxX: 65,
  minZ: -55,
  maxZ: 65,
  defaultFov: 40,
} as const;

export const BRIDGE_CONFIG = {
  centerX: 0.0,
  centerZ: -24.0,
  span: 7.6,        // X in [-3.8, 3.8]
  halfSpan: 3.8,
  width: 1.85,      // Z in [-24.925, -23.075]
  halfWidth: 0.925,
  endHeight: 0.22,
  peakHeight: 1.25,
} as const;

export const HOUSE_CONFIG = {
  centerX: 0.0,
  centerZ: 50.0,    // Front -Z facade at Z = 45.75, rear at Z = 54.25
  width: 26.0,
  depth: 8.5,
  eaveHeight: 6.8,
  ridgeHeight: 9.8,
} as const;

export const ALLEY_CONFIG = {
  halfWidth: 2.4,
  zStart: 14.0,
  zEnd: 44.0,
  archZs: [16.0, 21.0, 26.0, 31.0, 36.0, 41.0],
  archSpan: 4.8,
  archHeight: 3.8,
} as const;

export const POND_BOUNDS = {
  minX: -24.0,
  minZ: -35.0,
  width: 48.0,
  depth: 28.0,
} as const;

export const CAMERA_PRESETS: Record<CameraId, CameraPreset> = {
  cam1: {
    id: 'cam1',
    title: '《睡莲池与日本桥》（1899）',
    subtitle: 'Le Bassin aux Nymphéas, harmonie verte',
    position: [0.0, 1.9, -6.0],
    target: [0.0, 1.6, -24.0],
    defaultEra: 'morning_1899',
    fov: 40,
  },
  cam2: {
    id: 'cam2',
    title: '《吉维尼艺术家花园》（1900）',
    subtitle: "Le Jardin de l'artiste à Giverny",
    position: [-1.2, 1.6, 20.0],
    target: [0.8, 2.5, 48.0],
    defaultEra: 'summer_1900',
    fov: 40,
  },
  cam3: {
    id: 'cam3',
    title: '《垂柳与睡莲》（橘园暮色）',
    subtitle: 'Les Nymphéas : Saule pleureur, soleil couchant',
    position: [11.0, 1.3, -15.0],
    target: [-4.0, 0.4, -22.0],
    defaultEra: 'sunset_orangerie',
    fov: 40,
  },
  cam4: {
    id: 'cam4',
    title: '《玫瑰拱门漫步》',
    subtitle: "L'Allée des rosiers, Giverny",
    position: [0.0, 1.65, 30.0],
    target: [0.0, 2.1, 48.0],
    defaultEra: 'summer_1900',
    fov: 40,
  },
  cam5: {
    id: 'cam5',
    title: '《吉维尼全景鸟瞰》',
    subtitle: 'Vue panoramique du domaine de Claude Monet',
    position: [38.0, 28.0, 36.0],
    target: [0.0, 0.0, 4.0],
    defaultEra: 'summer_1900',
    fov: 40,
  },
};

export const CAMERA_ORDER: CameraId[] = ['cam1', 'cam2', 'cam3', 'cam4', 'cam5'];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Signed distance (meters) to the organic crescent lily pond shoreline:
 *   < 0 : inside pond water
 *   = 0 : shoreline at Y = 0.0
 *   > 0 : dry surrounding garden land
 */
export function getPondSignedDistance(x: number, z: number): number {
  // Crescent bend curves wings slightly north while keeping ~44m E-W x ~24m N-S
  const wingNorm = Math.min(1.0, Math.abs(x) / 22.0);
  const crescentBend = -2.4 * wingNorm * wingNorm;
  const cz = -20.0 + crescentBend;
  const rx = 22.0;
  const rz = 11.4;

  // Approximate Euclidean distance to base ellipse
  const qx = x / rx;
  const qz = (z - cz) / rz;
  const rEll = Math.hypot(qx, qz);
  let d = (rEll - 1.0) * Math.min(rx, rz);

  // Subtle organic bank undulation
  d += 0.65 * Math.sin(x * 0.24 + 0.5) * Math.cos(z * 0.21);

  // Two gentle mossy peninsulas anchoring the Japanese bridge abutments at (+/-3.8, -24.0)
  // while leaving a deep ~5.6m wide water channel directly under the bridge arch (|x| < 2.8)
  const penLeft = Math.hypot((x + 6.4) / 3.7, (z + 24.8) / 2.9) - 1.0;
  const penRight = Math.hypot((x - 6.4) / 3.7, (z + 24.8) / 2.9) - 1.0;
  const bridgeAbutmentCarve = Math.min(penLeft, penRight) * 3.2;
  if (bridgeAbutmentCarve < 0) {
    d = Math.max(d, -bridgeAbutmentCarve);
  } else if (d < 0) {
    d = Math.max(d, -bridgeAbutmentCarve);
  }

  // Gentle eastern viewing spit near cam3 (11.0, -15.0) so photographer stands cleanly on dry shore
  const eastSpit = (Math.hypot((x - 12.8) / 2.6, (z + 14.6) / 2.2) - 1.0) * 2.2;
  if (eastSpit < 0) {
    d = Math.max(d, -eastSpit);
  } else if (d < 0) {
    d = Math.max(d, -eastSpit);
  }

  return d;
}

/**
 * Center X coordinate of the shaded stepping path in the middle transition zone (Z in [-7, 14]).
 */
export function getTransitionPathCenterX(z: number): number {
  const t = smoothstep(-7.0, 14.0, z);
  // Subtle S-curve guiding visitors from the south lily pond terrace into the Grande Allée
  return Math.sin(t * Math.PI * 1.35) * 2.6 * (1 - smoothstep(10.0, 14.0, z));
}

/**
 * Continuous terrain height Y(x, z) across the entire 130m x 120m estate.
 */
export function getTerrainHeight(x: number, z: number): number {
  const pondDist = getPondSignedDistance(x, z);

  if (pondDist < 0) {
    // Smooth pond basin depth from 0.0m at shoreline down to -1.4m
    const depthFactor = smoothstep(0.0, -4.8, pondDist);
    return -1.4 * depthFactor;
  }

  // Gentle shoreline rise (0.0 -> 0.25m in first 3m from water)
  let h = 0.24 * smoothstep(0.0, 3.2, pondDist);

  // Subtle rolling Normandy meadow rise toward the South House terrace (Z >= 12)
  const southSlope = smoothstep(6.0, 48.0, z) * 0.42;
  h += southSlope;

  // Keep Grande Allée & House terrace level transversely
  const alleyFlatten = 1.0 - smoothstep(2.6, 8.0, Math.abs(x)) * smoothstep(12.0, 52.0, z);
  const microUndulation =
    (Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.14 +
      Math.sin(x * 0.27 - z * 0.19) * 0.06) *
    (1.0 - 0.85 * alleyFlatten) *
    smoothstep(1.5, 5.0, pondDist);
  h += microUndulation;

  // Raise outer estate perimeter hills gently so distant woods sit organically on slight slopes
  const radial = Math.hypot(x / 52.0, (z - 5.0) / 50.0);
  h += smoothstep(0.88, 1.35, radial) * 2.6;

  return h;
}

/**
 * Parabolic deck height of the green Japanese bridge (X in [-3.8, 3.8], Z in [-24.925, -23.075]).
 */
export function getBridgeDeckHeight(x: number): number {
  const u = Math.max(-1.0, Math.min(1.0, (x - BRIDGE_CONFIG.centerX) / BRIDGE_CONFIG.halfSpan));
  return BRIDGE_CONFIG.endHeight + (BRIDGE_CONFIG.peakHeight - BRIDGE_CONFIG.endHeight) * (1.0 - u * u);
}

/**
 * Walkable height for free-roam navigation, seamlessly stepping onto the Japanese bridge deck
 * and clamping out deep water or house walls.
 */
export function isPointOnBridge(x: number, z: number, margin = 0.15): boolean {
  return (
    Math.abs(x - BRIDGE_CONFIG.centerX) <= BRIDGE_CONFIG.halfSpan + margin &&
    Math.abs(z - BRIDGE_CONFIG.centerZ) <= BRIDGE_CONFIG.halfWidth + margin
  );
}

export function isPointInsideHouse(x: number, z: number, padding = 0.65): boolean {
  const hx = HOUSE_CONFIG.width * 0.5 + padding;
  const hz = HOUSE_CONFIG.depth * 0.5 + padding;
  return (
    Math.abs(x - HOUSE_CONFIG.centerX) <= hx &&
    Math.abs(z - HOUSE_CONFIG.centerZ) <= hz
  );
}

export function getWalkableHeight(x: number, z: number): number {
  if (isPointOnBridge(x, z, 0.2)) {
    return getBridgeDeckHeight(x);
  }
  return Math.max(0.06, getTerrainHeight(x, z));
}
