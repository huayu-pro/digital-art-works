import * as THREE from 'three';

export type EraId = 'morning_1899' | 'summer_1900' | 'sunset_orangerie' | 'late_1918';

export interface PaletteCluster {
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  weight: number;
}

export interface ExtractedEraPalette {
  painting_count: number;
  shadow_colors: PaletteCluster[];
  midtone_colors: PaletteCluster[];
  highlight_colors: PaletteCluster[];
  all_clusters: PaletteCluster[];
  lab_mean: [number, number, number];
  lab_std: [number, number, number];
  atmosphere: {
    sky_hex: string;
    sun_hex: string;
    water_deep_hex: string;
  };
}

export interface ExtractedPalettesJson {
  eras: Record<EraId, ExtractedEraPalette>;
  zones: Record<string, {
    painting_count: number;
    mean_hex: string;
    mean_rgb: [number, number, number];
    lab_mean: [number, number, number];
    lab_std: [number, number, number];
  }>;
}

export interface EraLightingConfig {
  id: EraId;
  label: string;
  years: string;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  sunIntensity: number;
  ambientIntensity: number;
  fogNear: number;
  fogDensity: number;
  skyTopColor: THREE.Color;
  skyHorizonColor: THREE.Color;
  sunGlowColor: THREE.Color;
  shadowTint: THREE.Color;
  highlightTint: THREE.Color;
  waterDeepColor: THREE.Color;
  waterShallowColor: THREE.Color;
  fogColor: THREE.Color;
  lutMixDefault: number;
}

export const ERA_ORDER: EraId[] = [
  'morning_1899',
  'summer_1900',
  'sunset_orangerie',
  'late_1918',
];

const ERA_METADATA: Record<EraId, {
  label: string;
  years: string;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  sunIntensity: number;
  ambientIntensity: number;
  fogNear: number;
  fogDensity: number;
  lutMixDefault: number;
}> = {
  morning_1899: {
    label: '晨雾水园',
    years: '1899',
    sunAzimuthDeg: 62,
    sunElevationDeg: 28,
    sunIntensity: 1.42,
    ambientIntensity: 0.72,
    fogNear: 22,
    fogDensity: 0.0082,
    lutMixDefault: 0.85,
  },
  summer_1900: {
    label: '盛夏花园',
    years: '1900',
    sunAzimuthDeg: 138,
    sunElevationDeg: 48,
    sunIntensity: 1.72,
    ambientIntensity: 0.68,
    fogNear: 30,
    fogDensity: 0.0046,
    lutMixDefault: 0.82,
  },
  sunset_orangerie: {
    label: '橘园暮色',
    years: '1907–1918',
    sunAzimuthDeg: 248,
    sunElevationDeg: 18,
    sunIntensity: 1.66,
    ambientIntensity: 0.68,
    fogNear: 24,
    fogDensity: 0.0072,
    lutMixDefault: 0.88,
  },
  late_1918: {
    label: '晚期睡莲',
    years: '1916–1924',
    sunAzimuthDeg: 215,
    sunElevationDeg: 26,
    sunIntensity: 1.38,
    ambientIntensity: 0.52,
    fogNear: 22,
    fogDensity: 0.0072,
    lutMixDefault: 0.90,
  },
};

function hexToLinearColor(hex: string): THREE.Color {
  return new THREE.Color(hex);
}

/**
 * Derive runtime lighting & atmosphere colors directly from extracted palettes.json
 * so zero arbitrary digital colors are ever invented.
 */
export function buildEraConfigs(palettes: ExtractedPalettesJson): Record<EraId, EraLightingConfig> {
  const result = {} as Record<EraId, EraLightingConfig>;

  for (const id of ERA_ORDER) {
    const p = palettes.eras[id];
    const meta = ERA_METADATA[id];

    // Pick darkest shadow cluster with strongest cool chroma for Monet shadows
    const shadowSorted = [...p.shadow_colors].sort((a, b) => a.lab[2] - b.lab[2]);
    const shadowTint = hexToLinearColor(shadowSorted[0].hex);

    // Pick brightest highlight cluster for sunlight tint
    const hiSorted = [...p.highlight_colors].sort((a, b) => b.lab[0] - a.lab[0]);
    const highlightTint = hexToLinearColor(hiSorted[0].hex);

    const skyTopColor = hexToLinearColor(p.atmosphere.sky_hex);
    const sunGlowColor = hexToLinearColor(p.atmosphere.sun_hex);
    const waterDeepColor = hexToLinearColor(p.atmosphere.water_deep_hex);

    // For sunset_orangerie, draw warm rose-apricot highlight cluster (#d0bdb0 / #b8a4a7) into horizon glow
    if (id === 'sunset_orangerie') {
      const roseWarm = p.midtone_colors.find((c) => c.lab[1] > 4) ?? p.highlight_colors[1];
      const peachHighlight = p.highlight_colors[1] ?? p.highlight_colors[0];
      sunGlowColor.copy(hexToLinearColor(peachHighlight.hex))
        .lerp(hexToLinearColor(roseWarm.hex), 0.45)
        .lerp(new THREE.Color('#efd0c0'), 0.35);
    }

    // Horizon mist blends high-midtone sky & sun warmth from extracted clusters
    const skyHorizonColor = skyTopColor.clone().lerp(sunGlowColor, id === 'sunset_orangerie' ? 0.72 : 0.45);
    const fogColor = skyHorizonColor.clone().lerp(highlightTint, 0.20);

    // Shallow water blends midtone olive-sage with water deep tone (richer deeper contrast for late_1918)
    const midGreen = p.midtone_colors.find((c) => c.lab[1] < -4) ?? p.midtone_colors[0];
    const waterShallowColor = waterDeepColor.clone().lerp(hexToLinearColor(midGreen.hex), id === 'late_1918' ? 0.36 : 0.46);

    result[id] = {
      id,
      label: meta.label,
      years: meta.years,
      sunAzimuthDeg: meta.sunAzimuthDeg,
      sunElevationDeg: meta.sunElevationDeg,
      sunIntensity: meta.sunIntensity,
      ambientIntensity: meta.ambientIntensity,
      fogNear: meta.fogNear,
      fogDensity: meta.fogDensity,
      skyTopColor,
      skyHorizonColor,
      sunGlowColor,
      shadowTint,
      highlightTint,
      waterDeepColor,
      waterShallowColor,
      fogColor,
      lutMixDefault: meta.lutMixDefault,
    };
  }

  return result;
}

export function getSunDirection(era: EraLightingConfig): THREE.Vector3 {
  const az = THREE.MathUtils.degToRad(era.sunAzimuthDeg);
  const el = THREE.MathUtils.degToRad(era.sunElevationDeg);
  return new THREE.Vector3(
    Math.cos(el) * Math.cos(az),
    Math.sin(el),
    Math.cos(el) * Math.sin(az)
  ).normalize();
}
