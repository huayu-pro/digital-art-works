/**
 * 100% Procedural Three.js 3D Northern Song Terrain & Geomorphology Field
 * Full 23.2 : 1 Palace Museum 11.9-meter 《千里江山图》 millimeter-grade topography:
 * - Multi-lobed Northern Song 矾头 (alum-lump) clustered peaks & asymmetrical 斧劈皴 faceted cliffs
 * - Hydraulic erosion gullies & winding mountain creeks flowing from waterfall plunge pools to the river
 * - Six authentic grand massifs separated by three tranquil Pingyuan (平远) open-water bays
 * - Exact river-depth & shoreline-distance field baking for real-time optical water absorption
 */

export const WORLD_3D = {
  xStart: 250,  // progress = 0.0 (rightmost opening)
  xEnd: -250,   // progress = 1.0 (leftmost coda)
  xMin: -288,
  xMax: 288,
  waterY: 0.0,
} as const;

export interface PeakSpec {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly height: number;
  readonly angle: number;
  readonly sharpness: number; // higher = steeper Northern Song axe-cut cliff
  readonly flatTop?: number;  // optional terrace plateau for monasteries/pavilions/villages
  readonly skewX?: number;    // authentic Song asymmetrical cliff drop vs sweeping ochre slope
}

export interface WaterfallSiteSpec {
  readonly x: number;
  readonly zTop: number;
  readonly zBot: number;
  readonly yTop: number;
  readonly yBot: number;
}

/** Three authentic high-cliff cascading waterfall gorges along the 11.9-meter scroll */
export const WATERFALL_SITES: readonly WaterfallSiteSpec[] = [
  { x: 122.0, zTop: -17.4, zBot: -13.0, yTop: 10.6, yBot: 0.45 }, // Massif 2: Twin Waterfall Gorge (峭壁飞练)
  { x: 45.5,  zTop: -17.6, zBot: -13.2, yTop: 9.8,  yBot: 0.55 }, // Massif 3: Mid-East Hidden Cliff Cascade
  { x: -63.0, zTop: -17.8, zBot: -13.4, yTop: 11.0, yBot: 0.55 }, // Massif 4: Emperor Peak Western Gorge Cascade
] as const;

/** Winding mountain creeks carved from waterfall plunge pools & valleys down into the main river */
export const MOUNTAIN_CREEKS: ReadonlyArray<{ readonly xMouth: number; readonly bendAmp: number; readonly width: number }> = [
  { xMouth: 227.0, bendAmp: 1.4, width: 1.55 }, // Opening Village Creek (bridged at x=227)
  { xMouth: 134.0, bendAmp: 1.6, width: 1.60 }, // Eastern Valley Creek (bridged at x=134)
  { xMouth: 120.5, bendAmp: 1.9, width: 1.75 }, // Twin Waterfall Gorge Outflow Stream (past Waterwheel Mill!)
  { xMouth: 52.5,  bendAmp: 1.5, width: 1.55 }, // Mid-East Valley Creek (bridged at x=52.5)
  { xMouth: 45.2,  bendAmp: 1.7, width: 1.65 }, // Second Waterfall Outflow Stream
  { xMouth: -63.8, bendAmp: 1.8, width: 1.75 }, // Emperor Western Waterfall Outflow Stream
  { xMouth: -70.5, bendAmp: 1.4, width: 1.50 }, // Mountain Valley Village Creek (bridged at x=-70.5)
  { xMouth: -157.5, bendAmp: 1.5, width: 1.60 }, // Estuary Village Creek (bridged at x=-157.5)
  { xMouth: -220.0, bendAmp: 1.4, width: 1.55 }, // Finale Creek (bridged at x=-220)
];

// Deterministic 2D hash & smooth value noise (Zero external deps)
function hash2(ix: number, iz: number): number {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.49;
  }
  return value;
}

/** Northern Song ridged-multifractal fold for crisp rocky mountain spines (披麻皴 / 斧劈皴) */
export function ridgedFbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2D(x * freq, z * freq) * 2 - 1);
    n = n * n * weight;
    weight = Math.max(0.25, Math.min(1, n * 1.65));
    value += n * amp;
    freq *= 2.14;
    amp *= 0.46;
  }
  return value;
}

/**
 * Full 11.9-Meter (23.2 : 1) Palace Museum 《千里江山图》 Mountain Massif Topography:
 * 6 Authentic Grand Massifs + 3 Broad Open-Water Pingyuan Bays from right (+272) to left (-272).
 */
export const MAIN_RANGE_PEAKS: readonly PeakSpec[] = [
  // =========================================================================
  // MASSIF 1: 卷首起势 · 溪村港湾与初岚石矶 (x = +270 .. +196, progress 0.00..0.11)
  // =========================================================================
  { x: 266.0, z: -14.2, rx: 6.0, rz: 4.2, height: 7.4, angle: 0.24, sharpness: 1.50, skewX: 0.22 },
  { x: 256.5, z: -9.8,  rx: 4.6, rz: 3.2, height: 6.4, angle: -0.20, sharpness: 1.52, skewX: -0.22 },
  { x: 250.2, z: -18.4, rx: 6.6, rz: 4.8, height: 10.6, angle: -0.22, sharpness: 1.66, skewX: -0.20 },
  { x: 243.5, z: -15.8, rx: 5.2, rz: 3.8, height: 9.4, angle: 0.34, sharpness: 1.66, skewX: 0.22 },
  { x: 237.8, z: -11.4, rx: 4.2, rz: 3.0, height: 6.2, angle: 0.20, sharpness: 1.54, skewX: -0.18 },
  { x: 232.0, z: -6.2,  rx: 5.8, rz: 3.4, height: 1.30, angle: -0.06, sharpness: 1.05, flatTop: 1.08 }, // Unobstructed green Opening Village Cove (初入茅茨)
  { x: 225.5, z: -13.2, rx: 4.8, rz: 3.6, height: 8.6, angle: 0.28, sharpness: 1.60, skewX: 0.22 },
  { x: 218.8, z: -17.6, rx: 6.0, rz: 4.4, height: 9.8, angle: -0.24, sharpness: 1.62, skewX: -0.20 },
  { x: 213.6, z: -8.6,  rx: 4.0, rz: 2.8, height: 5.2, angle: 0.22, sharpness: 1.48, skewX: 0.20 },
  { x: 205.4, z: -11.8, rx: 4.6, rz: 3.2, height: 6.4, angle: -0.18, sharpness: 1.50, skewX: -0.18 },
  { x: 199.2, z: -6.4,  rx: 3.4, rz: 2.0, height: 3.1, angle: 0.16, sharpness: 1.40 },
  // Opening shoreline rocky spits (石矶)
  { x: 251.5, z: -2.0,  rx: 2.8, rz: 1.4, height: 2.4, angle: -0.18, sharpness: 1.38 },
  { x: 239.0, z: -2.2,  rx: 2.4, rz: 1.3, height: 2.1, angle: 0.18, sharpness: 1.38 },
  { x: 219.5, z: -2.2,  rx: 2.6, rz: 1.4, height: 2.3, angle: -0.20, sharpness: 1.40 },
  { x: 206.0, z: -2.4,  rx: 2.8, rz: 1.5, height: 2.0, angle: 0.22, sharpness: 1.36 },

  // =========================================================================
  // OPEN BAY 1: 东湾平远大阔水 (x = +194 .. +156, progress 0.11..0.19)
  // =========================================================================
  { x: 185.0, z: -9.5,  rx: 4.2, rz: 2.0, height: 1.6, angle: 0.12, sharpness: 1.12, flatTop: 1.05 }, // Low grassy sandbar (沙洲泊舟)
  { x: 168.5, z: -12.8, rx: 4.8, rz: 2.4, height: 2.4, angle: -0.15, sharpness: 1.32 },              // Distant low cobalt river shoal

  // =========================================================================
  // MASSIF 2: 东段叠嶂群峰 · 峭壁双瀑与水碓磨坊 (x = +155 .. +96, progress 0.19..0.31)
  // =========================================================================
  { x: 151.5, z: -11.4, rx: 4.6, rz: 3.4, height: 7.2, angle: 0.24, sharpness: 1.56, skewX: 0.22 },
  { x: 146.2, z: -17.8, rx: 6.2, rz: 4.6, height: 11.4, angle: -0.22, sharpness: 1.68, skewX: -0.24 },
  { x: 141.5, z: -6.4,  rx: 5.4, rz: 3.2, height: 1.32, angle: 0.08, sharpness: 1.06, flatTop: 1.08 }, // Eastern mountain village cove
  { x: 138.4, z: -14.2, rx: 5.0, rz: 3.8, height: 10.2, angle: 0.30, sharpness: 1.66, skewX: 0.20 },
  { x: 132.8, z: -19.2, rx: 6.0, rz: 4.8, height: 13.6, angle: -0.26, sharpness: 1.78, skewX: 0.24 },
  { x: 130.0, z: -10.6, rx: 4.2, rz: 3.0, height: 6.8, angle: 0.24, sharpness: 1.56, skewX: -0.18 },
  { x: 125.5, z: -8.2,  rx: 3.8, rz: 2.6, height: 3.0, angle: -0.14, sharpness: 1.18, flatTop: 2.15 }, // Waterfall Viewing Pavilion crag (观瀑亭)
  { x: 122.0, z: -21.0, rx: 5.6, rz: 4.6, height: 11.0, angle: 0.08, sharpness: 1.48 },               // Twin Waterfall headwall
  { x: 116.5, z: -6.8,  rx: 4.2, rz: 2.8, height: 1.38, angle: 0.06, sharpness: 1.08, flatTop: 1.12 }, // Waterwheel Millhouse cove (水碓舂米)
  { x: 115.2, z: -17.2, rx: 5.8, rz: 4.6, height: 13.8, angle: 0.28, sharpness: 1.78, skewX: -0.26 },
  { x: 109.4, z: -13.6, rx: 4.6, rz: 3.4, height: 9.6, angle: -0.28, sharpness: 1.64, skewX: 0.22 },
  { x: 103.8, z: -16.8, rx: 5.4, rz: 4.2, height: 10.4, angle: 0.22, sharpness: 1.60, skewX: -0.20 },
  { x: 99.6,  z: -9.8,  rx: 4.0, rz: 2.8, height: 5.4, angle: -0.26, sharpness: 1.48, skewX: 0.22 },
  // Massif 2 rocky promontories
  { x: 147.8, z: -2.2,  rx: 3.0, rz: 1.5, height: 2.7, angle: 0.24, sharpness: 1.42 },
  { x: 132.4, z: -2.4,  rx: 2.8, rz: 1.4, height: 2.4, angle: -0.22, sharpness: 1.40 },
  { x: 111.2, z: -2.6,  rx: 2.6, rz: 1.4, height: 2.3, angle: 0.18, sharpness: 1.40 },
  { x: 98.8,  z: -2.4,  rx: 2.8, rz: 1.5, height: 2.2, angle: -0.20, sharpness: 1.38 },

  // =========================================================================
  // CHAPTER 3A: 长虹卧波 · 十字亭桥阔水湾 (x = +95 .. +72, progress 0.31..0.36)
  // =========================================================================
  { x: 92.6,  z: -2.2,  rx: 4.4, rz: 2.2, height: 1.65, angle: 0.16, sharpness: 1.10, flatTop: 1.08 }, // East grassy bridge spit
  { x: 75.4,  z: -2.2,  rx: 4.4, rz: 2.2, height: 1.70, angle: -0.20, sharpness: 1.10, flatTop: 1.08 }, // West grassy bridge spit
  { x: 84.0,  z: -26.5, rx: 10.5, rz: 5.6, height: 7.6, angle: 0.06, sharpness: 1.28, skewX: 0.14 },  // Calm distant ridge behind Cross-Pavilion Bridge

  // =========================================================================
  // MASSIF 3: 中东连绵奇峰 · 负薪过桥与松下清谈 (x = +72 .. +12, progress 0.36..0.48)
  // =========================================================================
  { x: 69.2,  z: -12.4, rx: 4.8, rz: 3.6, height: 8.4, angle: 0.24, sharpness: 1.60, skewX: -0.22 },
  { x: 64.0,  z: -18.2, rx: 6.2, rz: 4.6, height: 12.6, angle: -0.20, sharpness: 1.72, skewX: 0.24 },
  { x: 58.2,  z: -6.4,  rx: 5.2, rz: 3.2, height: 1.30, angle: 0.08, sharpness: 1.06, flatTop: 1.08 }, // Valley Bridge Village cove (负薪过桥)
  { x: 56.5,  z: -14.6, rx: 5.0, rz: 3.8, height: 10.8, angle: 0.28, sharpness: 1.66, skewX: -0.20 },
  { x: 50.8,  z: -19.0, rx: 5.8, rz: 4.6, height: 14.2, angle: -0.26, sharpness: 1.78, skewX: 0.24 }, // Towering Mid-East Twin Spire
  { x: 45.5,  z: -21.2, rx: 5.4, rz: 4.4, height: 10.4, angle: 0.06, sharpness: 1.46 },              // Second Mountain Cascade headwall
  { x: 40.2,  z: -16.8, rx: 5.6, rz: 4.4, height: 13.0, angle: 0.26, sharpness: 1.74, skewX: -0.24 },
  { x: 42.6,  z: -9.8,  rx: 4.0, rz: 2.8, height: 6.4, angle: -0.22, sharpness: 1.54, skewX: 0.18 },
  { x: 33.4,  z: -6.6,  rx: 5.2, rz: 3.2, height: 1.42, angle: -0.06, sharpness: 1.06, flatTop: 1.18 }, // Scholars' Pine Terrace (松下清谈)
  { x: 32.0,  z: -16.2, rx: 5.8, rz: 4.4, height: 11.2, angle: -0.24, sharpness: 1.64, skewX: 0.22 },
  { x: 25.4,  z: -13.6, rx: 4.8, rz: 3.6, height: 9.2, angle: 0.26, sharpness: 1.58, skewX: -0.20 },
  { x: 18.8,  z: -10.8, rx: 4.4, rz: 3.2, height: 6.6, angle: -0.20, sharpness: 1.50, skewX: 0.20 },
  { x: 14.2,  z: -6.8,  rx: 3.4, rz: 2.2, height: 3.4, angle: 0.18, sharpness: 1.42 },
  // Massif 3 rocky shoreline promontories
  { x: 64.5,  z: -2.2,  rx: 2.8, rz: 1.4, height: 2.5, angle: 0.20, sharpness: 1.40 },
  { x: 48.0,  z: -2.4,  rx: 2.6, rz: 1.4, height: 2.3, angle: -0.22, sharpness: 1.40 },
  { x: 29.0,  z: -2.2,  rx: 2.8, rz: 1.5, height: 2.2, angle: 0.24, sharpness: 1.38 },
  { x: 15.8,  z: -2.6,  rx: 2.4, rz: 1.3, height: 2.0, angle: -0.18, sharpness: 1.38 },

  // =========================================================================
  // OPEN BAY 2: 中段烟波海湾 (x = +12 .. -16, progress 0.48..0.53)
  // =========================================================================
  { x: 2.5,   z: -11.5, rx: 4.2, rz: 2.0, height: 2.1, angle: 0.14, sharpness: 1.32 },
  { x: -9.0,  z: -9.8,  rx: 3.8, rz: 1.8, height: 1.7, angle: -0.18, sharpness: 1.24, flatTop: 1.10 },

  // =========================================================================
  // MASSIF 4: 千仞主峰与云中禅寺 (x = -16 .. -96, progress 0.53..0.69)
  // =========================================================================
  { x: -20.8, z: -12.2, rx: 4.8, rz: 3.6, height: 7.8, angle: 0.26, sharpness: 1.56, skewX: -0.20 },
  { x: -27.4, z: -16.8, rx: 5.8, rz: 4.4, height: 10.6, angle: -0.22, sharpness: 1.64, skewX: 0.22 },
  { x: -34.8, z: -12.0, rx: 4.6, rz: 3.4, height: 8.6, angle: 0.24, sharpness: 1.60, skewX: -0.20 },
  { x: -41.5, z: -16.4, rx: 5.4, rz: 4.2, height: 11.2, angle: 0.26, sharpness: 1.66, skewX: -0.22 },
  { x: -44.6, z: -11.4, rx: 4.2, rz: 3.2, height: 7.6, angle: -0.22, sharpness: 1.62, skewX: -0.20 }, // Foreground right framing peak
  { x: -47.5, z: -10.0, rx: 4.8, rz: 3.2, height: 3.8, angle: -0.06, sharpness: 1.14, flatTop: 2.75 }, // Cloud Monastery terrace (山阿古寺)
  { x: -48.6, z: -18.8, rx: 4.6, rz: 3.6, height: 13.0, angle: 0.30, sharpness: 1.72, skewX: -0.18 }, // Emperor Twin Cleft Spire
  { x: -52.0, z: -21.4, rx: 8.6, rz: 6.4, height: 16.8, angle: -0.10, sharpness: 1.86, skewX: 0.16 }, // SUPREME CENTRAL EMPEROR PEAK (千仞中峰)
  { x: -56.4, z: -12.6, rx: 4.8, rz: 3.6, height: 9.2, angle: 0.32, sharpness: 1.68, skewX: 0.24 },  // Foreground left framing peak
  { x: -63.0, z: -21.0, rx: 5.6, rz: 4.6, height: 11.4, angle: 0.08, sharpness: 1.50 },              // Emperor Western Gorge Waterfall headwall
  { x: -68.8, z: -17.4, rx: 6.0, rz: 4.6, height: 12.8, angle: -0.26, sharpness: 1.72, skewX: -0.22 },
  { x: -76.5, z: -6.4,  rx: 5.6, rz: 3.2, height: 1.32, angle: 0.06, sharpness: 1.06, flatTop: 1.10 }, // Mountain Valley Village cove (溪山行旅)
  { x: -77.6, z: -15.4, rx: 5.6, rz: 4.2, height: 10.4, angle: 0.24, sharpness: 1.62, skewX: 0.22 },
  { x: -85.2, z: -17.8, rx: 6.0, rz: 4.4, height: 11.0, angle: -0.24, sharpness: 1.64, skewX: -0.22 },
  { x: -91.4, z: -11.2, rx: 4.4, rz: 3.0, height: 6.4, angle: 0.22, sharpness: 1.52, skewX: 0.20 },
  // Massif 4 rocky promontories
  { x: -24.0, z: -2.2,  rx: 2.8, rz: 1.5, height: 2.2, angle: -0.22, sharpness: 1.40 },
  { x: -40.5, z: -2.4,  rx: 2.6, rz: 1.4, height: 2.3, angle: 0.20, sharpness: 1.40 },
  { x: -53.2, z: -4.2,  rx: 3.0, rz: 1.9, height: 3.1, angle: 0.14, sharpness: 1.46 },
  { x: -67.5, z: -2.2,  rx: 2.8, rz: 1.5, height: 2.4, angle: -0.24, sharpness: 1.42 },
  { x: -88.2, z: -2.4,  rx: 2.6, rz: 1.4, height: 2.1, angle: 0.18, sharpness: 1.38 },

  // =========================================================================
  // MASSIF 5: 烟波阔水 · 孤屿奇峰与临水渔村 (x = -96 .. -174, progress 0.69..0.85)
  // =========================================================================
  { x: -106.5, z: -13.6, rx: 5.0, rz: 3.6, height: 8.2, angle: -0.22, sharpness: 1.58, skewX: -0.20 },
  { x: -113.8, z: -17.8, rx: 6.2, rz: 4.6, height: 12.4, angle: 0.24, sharpness: 1.72, skewX: 0.22 }, // River-Bend Twin Peak
  { x: -119.5, z: -12.4, rx: 4.6, rz: 3.2, height: 7.4, angle: -0.26, sharpness: 1.56, skewX: -0.18 },
  { x: -125.0, z: -7.2,  rx: 4.2, rz: 2.4, height: 2.6, angle: 0.18, sharpness: 1.34 },
  { x: -144.0, z: -6.8,  rx: 6.0, rz: 3.4, height: 1.45, angle: 0.08, sharpness: 1.05, flatTop: 1.08 }, // Green Estuary Fishing Village spit (临水竹篱)
  { x: -148.0, z: -15.4, rx: 6.2, rz: 4.4, height: 10.6, angle: 0.20, sharpness: 1.66, skewX: 0.22 },   // Iconic Isolated Estuary Island Peak
  { x: -142.2, z: -11.8, rx: 3.8, rz: 2.8, height: 5.6, angle: -0.22, sharpness: 1.52 },
  { x: -155.4, z: -12.6, rx: 4.6, rz: 3.2, height: 6.2, angle: -0.24, sharpness: 1.54, skewX: -0.18 },
  { x: -162.8, z: -16.8, rx: 5.8, rz: 4.2, height: 8.0, angle: 0.18, sharpness: 1.46, skewX: 0.18 },
  { x: -168.5, z: -8.6,  rx: 4.0, rz: 2.6, height: 3.4, angle: -0.18, sharpness: 1.38 },
  // Estuary shoreline rock ledges
  { x: -112.0, z: -2.2,  rx: 2.8, rz: 1.4, height: 2.3, angle: 0.20, sharpness: 1.40 },
  { x: -138.2, z: -2.0,  rx: 2.5, rz: 1.3, height: 2.0, angle: 0.18, sharpness: 1.38 },
  { x: -154.0, z: -2.2,  rx: 2.8, rz: 1.4, height: 2.2, angle: -0.20, sharpness: 1.40 },

  // =========================================================================
  // OPEN BAY 3: 西段浩渺平远江面 (x = -174 .. -214, progress 0.85..0.93)
  // =========================================================================
  { x: -186.0, z: -11.5, rx: 4.6, rz: 2.0, height: 1.8, angle: 0.10, sharpness: 1.20, flatTop: 1.15 }, // Low misty islet (远浦归帆)
  { x: -203.5, z: -13.2, rx: 5.0, rz: 2.2, height: 2.2, angle: -0.14, sharpness: 1.30 },

  // =========================================================================
  // MASSIF 6: 沧溟收卷 · 孤峰双峭与蔡京/溥光题跋 (x = -214 .. -270, progress 0.93..1.00)
  // =========================================================================
  { x: -222.5, z: -10.4, rx: 4.2, rz: 3.0, height: 5.6, angle: 0.24, sharpness: 1.54, skewX: 0.18 },
  { x: -228.0, z: -7.5,  rx: 4.4, rz: 2.8, height: 1.9, angle: 0.12, sharpness: 1.12, flatTop: 1.18 }, // Quiet Coda Pavilion terrace
  { x: -234.5, z: -12.6, rx: 4.4, rz: 3.2, height: 7.4, angle: -0.22, sharpness: 1.58, skewX: -0.20 },
  { x: -239.2, z: -17.0, rx: 6.2, rz: 4.6, height: 13.4, angle: 0.22, sharpness: 1.78, skewX: -0.24 }, // Sharp ascending Finale Peak (沧溟孤峰)
  { x: -246.5, z: -19.8, rx: 5.6, rz: 4.4, height: 9.2, angle: -0.22, sharpness: 1.54, skewX: 0.20 },
  { x: -255.0, z: -15.2, rx: 5.4, rz: 3.8, height: 5.8, angle: 0.16, sharpness: 1.42 },
  { x: -265.0, z: -22.0, rx: 8.0, rz: 5.0, height: 3.8, angle: 0.06, sharpness: 1.14 },
  // Finale rocky promontories
  { x: -224.0, z: -2.2,  rx: 2.8, rz: 1.4, height: 2.3, angle: 0.20, sharpness: 1.40 },
  { x: -242.5, z: -2.4,  rx: 2.8, rz: 1.4, height: 2.2, angle: -0.18, sharpness: 1.38 },
];

export const FAR_HORIZON_PEAKS: readonly PeakSpec[] = [
  { x: 266,  z: -44, rx: 15, rz: 9, height: 9.2,  angle: 0.12, sharpness: 1.24, skewX: 0.16 },
  { x: 240,  z: -46, rx: 16, rz: 9, height: 12.2, angle: -0.16, sharpness: 1.38, skewX: -0.18 },
  { x: 212,  z: -45, rx: 15, rz: 9, height: 10.4, angle: 0.15, sharpness: 1.30 },
  { x: 180,  z: -48, rx: 18, rz: 9, height: 6.4,  angle: -0.08, sharpness: 1.12 },
  { x: 148,  z: -45, rx: 16, rz: 9, height: 13.8, angle: 0.18, sharpness: 1.42, skewX: 0.18 },
  { x: 118,  z: -44, rx: 15, rz: 9, height: 14.6, angle: -0.16, sharpness: 1.46, skewX: -0.20 },
  { x: 86,   z: -48, rx: 18, rz: 10, height: 7.8, angle: -0.08, sharpness: 1.18 },
  { x: 52,   z: -45, rx: 16, rz: 9, height: 14.4, angle: 0.16, sharpness: 1.44, skewX: 0.18 },
  { x: 22,   z: -46, rx: 15, rz: 9, height: 11.2, angle: -0.14, sharpness: 1.34 },
  { x: -4,   z: -48, rx: 17, rz: 9, height: 6.6,  angle: 0.08, sharpness: 1.14 },
  { x: -32,  z: -45, rx: 15, rz: 9, height: 12.6, angle: -0.18, sharpness: 1.40 },
  { x: -54,  z: -46, rx: 17, rz: 10, height: 16.4, angle: 0.14, sharpness: 1.48, skewX: -0.22 },
  { x: -84,  z: -45, rx: 16, rz: 9, height: 12.8, angle: -0.16, sharpness: 1.38 },
  { x: -116, z: -46, rx: 15, rz: 9, height: 11.4, angle: 0.16, sharpness: 1.32 },
  { x: -150, z: -46, rx: 16, rz: 9, height: 9.8,  angle: -0.16, sharpness: 1.24 },
  { x: -188, z: -48, rx: 18, rz: 9, height: 6.2,  angle: 0.06, sharpness: 1.12 },
  { x: -214, z: -47, rx: 16, rz: 9, height: 7.2,  angle: -0.12, sharpness: 1.18 },
  { x: -242, z: -44, rx: 15, rz: 9, height: 12.2, angle: 0.14, sharpness: 1.36 },
  { x: -272, z: -48, rx: 15, rz: 9, height: 5.4,  angle: -0.06, sharpness: 1.10 },
];

export const NEAR_ISLET_PEAKS: readonly PeakSpec[] = [
  { x: 256.0, z: 7.8, rx: 3.8, rz: 1.7, height: 2.3, angle: 0.22, sharpness: 1.40, skewX: 0.20 },
  { x: 224.0, z: 8.3, rx: 3.4, rz: 1.6, height: 2.0, angle: -0.18, sharpness: 1.36, skewX: -0.18 },
  { x: 182.0, z: 8.4, rx: 3.8, rz: 1.6, height: 1.7, angle: 0.14, sharpness: 1.28 },
  { x: 144.0, z: 7.7, rx: 3.6, rz: 1.7, height: 2.4, angle: -0.22, sharpness: 1.42 },
  { x: 108.0, z: 8.1, rx: 3.6, rz: 1.7, height: 2.2, angle: 0.20, sharpness: 1.38 },
  { x: 62.0,  z: 7.9, rx: 3.8, rz: 1.7, height: 2.4, angle: -0.24, sharpness: 1.42 },
  { x: 28.0,  z: 8.2, rx: 3.4, rz: 1.6, height: 2.0, angle: 0.18, sharpness: 1.36 },
  { x: -6.0,  z: 8.4, rx: 3.6, rz: 1.6, height: 1.8, angle: -0.16, sharpness: 1.32 },
  { x: -42.0, z: 7.8, rx: 3.8, rz: 1.7, height: 2.3, angle: 0.22, sharpness: 1.40 },
  { x: -78.0, z: 8.0, rx: 3.6, rz: 1.7, height: 2.1, angle: -0.20, sharpness: 1.38 },
  { x: -116.0, z: 7.8, rx: 3.6, rz: 1.7, height: 2.2, angle: 0.18, sharpness: 1.38 },
  { x: -152.0, z: 8.1, rx: 3.8, rz: 1.7, height: 2.1, angle: -0.16, sharpness: 1.36 },
  { x: -194.0, z: 8.4, rx: 3.6, rz: 1.6, height: 1.7, angle: 0.14, sharpness: 1.28 },
  { x: -232.0, z: 7.8, rx: 3.6, rz: 1.6, height: 2.0, angle: -0.22, sharpness: 1.36 },
];

/** Fast spatial pre-filter returning only peaks whose support overlaps [xMin, xMax] */
export function filterPeaksForXRange(peaks: readonly PeakSpec[], xMin: number, xMax: number): PeakSpec[] {
  const out: PeakSpec[] = [];
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i];
    const margin = p.rx * 2.75 + 2.0;
    if (p.x + margin >= xMin && p.x - margin <= xMax) {
      out.push(p);
    }
  }
  return out;
}

/**
 * Evaluates winding Northern Song mountain creek carving depth [0..1.4] at (x, z),
 * sculpting organic water-worn channels from valley/waterfall pools straight down to the main river.
 */
export function sampleCreekChannelCarve(x: number, z: number): number {
  if (z < -14.0 || z > 1.8) return 0;
  let maxCarve = 0;
  for (let i = 0; i < MOUNTAIN_CREEKS.length; i++) {
    const cr = MOUNTAIN_CREEKS[i];
    if (Math.abs(x - cr.xMouth) > cr.bendAmp + cr.width + 2.2) continue;
    const meander = Math.sin(z * 0.42 + cr.xMouth * 0.17) * cr.bendAmp * Math.min(1, Math.max(0, -z / 9.5));
    const dist = Math.abs(x - (cr.xMouth + meander));
    if (dist < cr.width) {
      const t = Math.cos((dist / cr.width) * Math.PI * 0.5);
      // Deepest along lower valley floor (z ∈ [-10, 0.5]), softly opening into main river
      const zEnv = Math.min(1, Math.max(0, (z + 13.5) / 4.2)) * Math.min(1, Math.max(0, (1.6 - z) / 1.8));
      const carve = t * t * zEnv * 1.42;
      if (carve > maxCarve) maxCarve = carve;
    }
  }
  return maxCarve;
}

function evaluatePeakList(x: number, z: number, peaks: readonly PeakSpec[], ridgeAmp: number): number {
  let maxH = -1.6;
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx) > p.rx * 2.6 || Math.abs(dz) > p.rz * 2.6) continue;

    const c = Math.cos(p.angle);
    const s = Math.sin(p.angle);
    let lx = (dx * c - dz * s) / p.rx;
    const lz = (dx * s + dz * c) / p.rz;

    // Authentic Northern Song S-curved dragon-vein ridge spine (龙脉折脊)
    if (p.height > 3.6) {
      lx += Math.sin(lz * 1.55 + p.x * 0.13) * 0.28;
    }

    // Authentic Song asymmetrical sweeping rock-blade silhouette: crisp axe-cut cliff vs sweeping ochre shoulder
    if (p.skewX) {
      const asym = lx * p.skewX > 0 ? 1.0 + Math.abs(p.skewX) * 0.82 : 1.0 - Math.abs(p.skewX) * 0.42;
      lx *= asym;
    }

    // Sharp knife-edge Song ridge blade (instead of bloated round gumdrops!)
    const spine = Math.sqrt(lx * lx * 0.86 + lz * lz * 1.24 + 0.010);
    const r2 = spine * spine;
    if (r2 > 5.4) continue;

    const base = Math.exp(-Math.pow(r2, 0.80 * p.sharpness));
    let h = base * p.height;

    // Authentic Northern Song 矾头 (multi-crowned clustered rocky alum-lump crags) on tall peaks > 5.0m!
    if (p.height > 5.0 && p.flatTop === undefined && base > 0.22) {
      const l1 = Math.exp(-((lx - 0.36) * (lx - 0.36) * 5.6 + (lz + 0.22) * (lz + 0.22) * 6.4));
      const l2 = Math.exp(-((lx + 0.38) * (lx + 0.38) * 6.0 + (lz - 0.18) * (lz - 0.18) * 5.6));
      const l3 = Math.exp(-((lx - 0.06) * (lx - 0.06) * 7.8 + (lz + 0.34) * (lz + 0.34) * 7.4));
      const l4 = Math.exp(-((lx + 0.16) * (lx + 0.16) * 8.4 + (lz + 0.12) * (lz + 0.12) * 8.0));
      const fanTouBoost = (l1 * 0.18 + l2 * 0.16 + l3 * 0.13 + l4 * 0.10) * p.height;
      h = Math.max(h, h * 0.93 + fanTouBoost);
    }

    if (p.flatTop !== undefined && h > p.flatTop) {
      h = p.flatTop + (h - p.flatTop) * 0.14;
    }

    if (h > maxH) {
      const k = 1.15;
      const diff = Math.max(k - Math.abs(h - maxH), 0) / k;
      maxH = Math.max(h, maxH) + diff * diff * k * 0.18;
    } else if (h > 0.1) {
      const k = 1.15;
      const diff = Math.max(k - Math.abs(maxH - h), 0) / k;
      maxH = maxH + diff * diff * k * 0.18;
    }
  }

  if (maxH <= -0.9) return -1.6;

  // Authentic Northern Song fluted diagonal ridges (长披麻皴), angular 斧劈皴 strata & hydraulic rain-carved ravines!
  const aboveWater = Math.max(0, maxH);
  const ridged = ridgedFbm2D(x * 0.16 + 3.1, z * 0.21 - 1.7, 4);
  const diagRib = ridgedFbm2D(x * 0.29 + z * 0.14 - 1.4, z * 0.18 + 4.2, 3);
  const fine = fbm2D(x * 0.52, z * 0.52, 3) - 0.5;

  // Deep diagonal rain-carved rock ribs & gullies (雨淋沟壑) matching orig-4 Emperor Peak crags
  const erosionWave = Math.abs(noise2D(x * 0.52 + z * 0.19 + ridged * 0.95, z * 0.21 - 2.4) * 2.0 - 1.0);
  const erosionRavine = -Math.pow(Math.max(0, 1.0 - erosionWave * 2.25), 2.0) * 1.15;

  // Crisp stepped stone strata ledges (斧劈皴岩层折面) on mid-to-upper cliffs
  const strata = Math.sin(aboveWater * 2.65 + ridged * 3.9) * 0.21;

  const detailMask = Math.min(1, aboveWater / 3.4);
  const highCliffMask = Math.min(1, Math.max(0, (aboveWater - 2.2) / 4.2));
  const sculpted =
    maxH +
    (ridged - 0.42) * ridgeAmp * detailMask * (0.50 + aboveWater * 0.14) +
    (diagRib - 0.48) * 1.08 * detailMask +
    erosionRavine * highCliffMask +
    (fine * 0.75 + strata) * detailMask;

  return sculpted;
}

/** Main mid-to-back mountain range & river shoreline elevation (supports optional tile-filtered peak subset) */
export function sampleMainTerrainHeight(x: number, z: number, localPeaks: readonly PeakSpec[] = MAIN_RANGE_PEAKS): number {
  let h = evaluatePeakList(x, z, localPeaks, 2.75);

  // Carve the three waterfall canyons cleanly at x = +122, +45.5, and -63.0
  for (let i = 0; i < WATERFALL_SITES.length; i++) {
    const gorgeDist = Math.abs(x - WATERFALL_SITES[i].x);
    if (gorgeDist < 3.6 && z > -20 && z < -9.5) {
      const t = Math.cos((gorgeDist / 3.6) * Math.PI * 0.5);
      h -= t * t * 3.4;
    }
  }

  // Carve winding Northern Song mountain creeks feeding into the main river beneath footbridges & millhouse!
  const creekCarve = sampleCreekChannelCarve(x, z);
  if (creekCarve > 0.001 && h < 4.5) {
    const valleyFade = Math.max(0, Math.min(1, (4.5 - h) / 2.2));
    h -= creekCarve * valleyFade;
  }

  // Keep the broad river channel beneath the Cross-Pavilion Bridge span (x = +78..+90) open water
  const bridgeDist = Math.abs(x - 84.0);
  if (bridgeDist < 6.0 && z > -14.0 && z < 3.5) {
    const tx = Math.cos((bridgeDist / 6.0) * Math.PI * 0.5);
    const tz = Math.min(1, Math.max(0, (z + 14.0) / 5.0));
    h -= tx * tx * tz * 2.4;
  }
  return h;
}

/** Far misty horizon blue-green mountain chain */
export function sampleFarRangeHeight(x: number, z: number, localPeaks: readonly PeakSpec[] = FAR_HORIZON_PEAKS): number {
  return evaluatePeakList(x, z, localPeaks, 1.95);
}

/** Foreground framing rocky promontories & pine islets */
export function sampleNearBankHeight(x: number, z: number, localPeaks: readonly PeakSpec[] = NEAR_ISLET_PEAKS): number {
  return evaluatePeakList(x, z, localPeaks, 1.10);
}

/**
 * Returns smoothly blended owning peak lobe context at (x, z) (zero-GC) for seamless Wang Ximeng pigment washes:
 * out[0] = weighted owning peak summit height, out[1] = weighted signed flank [-1..1],
 * out[2] = weighted flat terrace factor [0..1], out[3] = weighted peak hash [0..1]
 */
export function samplePeakLobeContext(
  x: number,
  z: number,
  isNearIslet: boolean,
  out: Float32Array,
  localPeaks?: readonly PeakSpec[]
): void {
  const peaks = localPeaks ?? (isNearIslet ? NEAR_ISLET_PEAKS : MAIN_RANGE_PEAKS);
  let sumW = 0;
  let sumPeakH = 0;
  let sumSignedFlank = 0;
  let sumFlat = 0;
  let sumHash = 0;

  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx) > p.rx * 2.5 || Math.abs(dz) > p.rz * 2.5) continue;
    const c = Math.cos(p.angle);
    const s = Math.sin(p.angle);
    const lx = (dx * c - dz * s) / p.rx;
    const lz = (dx * s + dz * c) / p.rz;
    const r2 = lx * lx * 0.76 + lz * lz * 1.15 + 0.015;
    if (r2 > 5.2) continue;
    const contrib = Math.exp(-Math.pow(r2, 0.78 * p.sharpness)) * p.height;
    if (contrib < 0.02) continue;

    // Smooth cubic weight eliminates hard Voronoi seams between overlapping peaks while keeping crisp lobe identity
    const w = contrib * contrib * contrib;
    const peakH = p.flatTop !== undefined ? p.flatTop : p.height;
    const clampedLx = Math.max(-1.2, Math.min(1.2, lx));
    const isFlat = p.flatTop !== undefined && p.flatTop < 1.8 ? 1 : 0;
    const hs = Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453;
    const pHash = hs - Math.floor(hs);
    const flipSide = pHash > 0.5 ? 1.0 : -1.0;

    sumW += w;
    sumPeakH += peakH * w;
    sumSignedFlank += clampedLx * flipSide * w;
    sumFlat += isFlat * w;
    sumHash += pHash * w;
  }

  if (sumW > 0.00001) {
    out[0] = sumPeakH / sumW;
    out[1] = sumSignedFlank / sumW;
    out[2] = sumFlat / sumW;
    out[3] = sumHash / sumW;
  } else {
    out[0] = 4.0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0.5;
  }
}

/** Unified exact terrain height at any world (x, z) for flush bottom-center grounding */
export function groundHeightAt(x: number, z: number): number {
  const hMain = sampleMainTerrainHeight(x, z);
  const hNear = z > 1.0 ? sampleNearBankHeight(x, z) : -2.0;
  const hFar = z < -28.0 ? sampleFarRangeHeight(x, z) : -2.0;
  return Math.max(hMain, hNear, hFar);
}

/** Domain bounds of the baked shoreline water-depth texture covering the entire 11.9-meter river */
export const RIVER_DEPTH_BOUNDS = {
  xMin: WORLD_3D.xMin, // -288
  xMax: WORLD_3D.xMax, // +288
  zMin: -32.0,
  zMax: 16.0,
  width: 512,
  height: 64,
} as const;

/**
 * Bakes a 512x64 RGBA8 river-depth & shoreline proximity lookup texture in ~12ms using X-band peak filtering:
 * R = normalized water depth [0=land/shoreline .. 255=deep mid-river (1.55m+)]
 * G = shoreline ripple mask [255 right along beach/rock waterline, tapering smoothly outward]
 * B = submerged golden-ochre sandbar glow [255 in crystal-clear shallows]
 * A = 255
 */
export function bakeRiverDepthTextureData(): Uint8Array {
  const { width, height, xMin, xMax, zMin, zMax } = RIVER_DEPTH_BOUNDS;
  const data = new Uint8Array(width * height * 4);
  const stripCols = 32;

  for (let stripX = 0; stripX < width; stripX += stripCols) {
    const stripEnd = Math.min(width, stripX + stripCols);
    const sxMin = xMin + (stripX / width) * (xMax - xMin);
    const sxMax = xMin + (stripEnd / width) * (xMax - xMin);
    const localMain = filterPeaksForXRange(MAIN_RANGE_PEAKS, sxMin - 2, sxMax + 2);
    const localNear = filterPeaksForXRange(NEAR_ISLET_PEAKS, sxMin - 2, sxMax + 2);

    for (let iy = 0; iy < height; iy++) {
      const v = (iy + 0.5) / height;
      const wz = zMin + v * (zMax - zMin);
      const row = iy * width;

      for (let ix = stripX; ix < stripEnd; ix++) {
        const u = (ix + 0.5) / width;
        const wx = xMin + u * (xMax - xMin);

        const hMain = localMain.length > 0 ? sampleMainTerrainHeight(wx, wz, localMain) : -1.6;
        const hNear = wz > 1.5 && localNear.length > 0 ? sampleNearBankHeight(wx, wz, localNear) : -2.0;
        const h = Math.max(hMain, hNear);

        const depthMeters = Math.max(0, -h);
        const normDepth = Math.min(1, depthMeters / 1.55);

        const shoreDist = Math.abs(h + 0.08);
        const shoreBand = Math.max(0, 1.0 - shoreDist / 0.55);
        const sandbarShallow = Math.max(0, Math.min(1, 1.0 - depthMeters / 0.72));

        const o = (row + ix) * 4;
        data[o] = Math.round(normDepth * 255);
        data[o + 1] = Math.round(shoreBand * shoreBand * 255);
        data[o + 2] = Math.round(sandbarShallow * 255);
        data[o + 3] = 255;
      }
    }
  }
  return data;
}

/** Maps normalized right-to-left handscroll progress [0..1] to 3D world X coordinate (+250 -> -250) */
export function progressToWorldX(progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  return WORLD_3D.xStart + (WORLD_3D.xEnd - WORLD_3D.xStart) * p;
}

/** Computes the 128-sample full 11.9-meter scroll 3D skyline height profile for InkRiverNav */
export function computeFull3DRidgeProfile(samples = 128): Float32Array {
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const frac = i / Math.max(1, samples - 1);
    const x = WORLD_3D.xEnd + frac * (WORLD_3D.xStart - WORLD_3D.xEnd);
    let peak = 0;
    for (let z = -30; z <= -8; z += 3.5) {
      const h = sampleMainTerrainHeight(x, z);
      if (h > peak) peak = h;
    }
    out[i] = Math.max(0.10, Math.min(0.95, 0.11 + (peak / 21.0) * 0.82));
  }
  return out;
}

/** Computes 24 screen-space opening ridge points gracefully tracing the upper 3D Opening Massif silhouette */
export function computeOpening3DRidgePoints(count = 24): Float32Array {
  const pts = new Float32Array(count * 2);
  const rawY = new Float32Array(count);

  const xLeft = 220.0;
  const xRight = 258.0;
  for (let i = 0; i < count; i++) {
    const frac = i / Math.max(1, count - 1);
    const x = xLeft + frac * (xRight - xLeft);
    let maxH = 0;
    for (let z = -24; z <= -12; z += 2.0) {
      const h = sampleMainTerrainHeight(x, z);
      if (h > maxH) maxH = h;
    }
    rawY[i] = 0.52 + (maxH / 18.5) * 0.30;
  }

  for (let pass = 0; pass < 4; pass++) {
    const prev = rawY.slice();
    for (let i = 1; i < count - 1; i++) {
      rawY[i] = prev[i - 1] * 0.25 + prev[i] * 0.5 + prev[i + 1] * 0.25;
    }
  }

  for (let i = 0; i < count; i++) {
    pts[i * 2] = 0.06 + (i / Math.max(1, count - 1)) * 0.62;
    pts[i * 2 + 1] = Math.max(0.50, Math.min(0.86, rawY[i]));
  }
  return pts;
}
