// Immutable configuration for Paper, Ink & Wind (0.4mm Xuan Paper Kinetic Concrete Poetry)

export const TIME_MODES = Object.freeze(['dawn', 'afternoon', 'dusk', 'moonlight']);

export const THEME_PALETTES = Object.freeze({
  dawn: Object.freeze({
    id: 'dawn',
    label: '晨光',
    enLabel: 'DAWN',
    paperBg: '#EEF1F0',
    paperLit: '#FAFDFC',
    inkStrong: '#171C1E',
    inkRgb: Object.freeze([23, 28, 30]),
    wetInkRgb: Object.freeze([20, 44, 62]),
    dryInkRgb: Object.freeze([42, 44, 42]),
    accent: '#28548A',
    sunAngle: 18,
    isDark: false,
  }),
  afternoon: Object.freeze({
    id: 'afternoon',
    label: '午后',
    enLabel: 'AFTERNOON',
    paperBg: '#EFE6D5',
    paperLit: '#FAF4E6',
    inkStrong: '#181715',
    inkRgb: Object.freeze([28, 27, 24]),
    wetInkRgb: Object.freeze([24, 38, 46]),
    dryInkRgb: Object.freeze([52, 44, 36]),
    accent: '#C83E2B',
    sunAngle: 42,
    isDark: false,
  }),
  dusk: Object.freeze({
    id: 'dusk',
    label: '暮色',
    enLabel: 'DUSK',
    paperBg: '#EFE6DA',
    paperLit: '#FDF2E0',
    inkStrong: '#211A16',
    inkRgb: Object.freeze([38, 29, 24]),
    wetInkRgb: Object.freeze([32, 34, 42]),
    dryInkRgb: Object.freeze([66, 46, 36]),
    accent: '#B8432E',
    sunAngle: 138,
    isDark: false,
  }),
  moonlight: Object.freeze({
    id: 'moonlight',
    label: '月夜磁青笺',
    enLabel: 'MOONLIGHT',
    paperBg: '#161B21',
    paperLit: '#242E3A',
    inkStrong: '#DFDCD2',
    inkRgb: Object.freeze([218, 214, 202]),
    wetInkRgb: Object.freeze([186, 212, 224]),
    dryInkRgb: Object.freeze([216, 204, 188]),
    accent: '#C96A52',
    sunAngle: 210,
    isDark: true,
  }),
});

// 2D Directional Glyph Matrix (primary optical calibration anchor):
// 5 density levels (0..4) x 5 angular/flow columns
// Col 0: Horizontal (0deg) | Col 1: Up-Right (45deg) | Col 2: Vertical (90deg)
// Col 3: Down-Right (135deg) | Col 4: Vortex / Stagnant
export const GLYPH_MATRIX = Object.freeze([
  Object.freeze([' ', ' ', ' ', ' ', ' ']),
  Object.freeze(['·', "'", ':', ',', '°']),
  Object.freeze(['-', '/', '|', '\\', '~']),
  Object.freeze(['=', '╱', '│', '╲', '≈']),
  Object.freeze(['≡', '%', '‖', '#', '◈']),
]);

// Refined Curated Calligraphic ASCII Wind Palette (airy poetic strokes & mist — zero noisy digits or heavy ASCII static)
export const GLYPH_VARIANTS = Object.freeze([
  // Level 0: Blank paper
  Object.freeze([[' '], [' '], [' '], [' '], [' ']]),
  // Level 1: Whisper / Mist / Dew
  Object.freeze([
    ['·', '˙', '◦', '·'],
    ["'", '`', '′', '✧'],
    [':', '·', '˙', '¡'],
    [',', '‚', '·', '˛'],
    ['°', '◦', '˙', '☆'],
  ]),
  // Level 2: Light Flowing Breeze
  Object.freeze([
    ['─', '-', '~', '֊'],
    ['╱', '/', '∕', 'ﾉ'],
    ['│', '¦', '|', ':'],
    ['╲', '\\', '∖', 'ヽ'],
    ['~', '-', '⌒', '◦'],
  ]),
  // Level 3: Silk Calligraphic Current
  Object.freeze([
    ['=', '─', '—', '~'],
    ['╱', '∕', '✦', '/'],
    ['│', '║', '¦', '│'],
    ['╲', '∖', '╲', '×'],
    ['~', '⌒', '◦', '⊕'],
  ]),
  // Level 4: Core Sumi-e Crest (clean calligraphic strokes so monuments pop cleanly!)
  Object.freeze([
    ['≡', '═', '=', '※'],
    ['╱', '✦', '❖', '╱'],
    ['‖', '║', '│', '§'],
    ['╲', '×', '÷', '╲'],
    ['◈', '※', '◦', '✦'],
  ]),
]);

// Curated Localized Iridescent Mother-of-Pearl Prism Mineral Palettes (controllable by user)
export const PRISM_PALETTES = Object.freeze({
  opal: Object.freeze({
    id: 'opal',
    label: '霓',
    name: '螺钿霓彩',
    stops: Object.freeze([
      [78, 224, 218],  // opalescent cyan
      [242, 128, 174], // sakura rose
      [246, 198, 94],  // warm mineral gold
      [154, 132, 246], // iris violet
    ]),
  }),
  jade: Object.freeze({
    id: 'jade',
    label: '碧',
    name: '石青浮光',
    stops: Object.freeze([
      [62, 212, 186],  // malachite jade
      [92, 186, 242],  // celadon azure
      [168, 232, 178], // spring bamboo glow
      [134, 152, 238], // twilight indigo
    ]),
  }),
  amber: Object.freeze({
    id: 'amber',
    label: '霞',
    name: '朝霞流金',
    stops: Object.freeze([
      [246, 174, 88],  // spun gold
      [238, 114, 134], // vermilion blush
      [248, 216, 126], // sunlit pearl
      [196, 128, 224], // dusk orchid
    ]),
  }),
});

export const CAST_PHRASES = Object.freeze([
  '风起青萍',
  '疏影横斜',
  '行云流水',
  '空山新雨',
]);

export const SHADOW_VERSES = Object.freeze([
  '风起于青萍之末，浪成于微澜之间',
  '疏影横斜水清浅，暗香浮动月黄昏',
  '行到水穷处，坐看云起时',
  '松风吹解带，山月照弹琴',
  '晴空一鹤排云上，便引诗情到碧霄',
  '竹喧归浣女，莲动下渔舟',
]);

export const CORRIDOR_VERSES = Object.freeze([
  '清风徐来水波不兴',
  '山气日夕佳飞鸟相与还',
  '竹杖芒鞋轻胜马',
  '一蓑烟雨任平生',
  '落花人独立微雨燕双飞',
  '云破月来花弄影',
  '松花酿酒春水煎茶',
  '人间有味是清欢',
  '风吹仙袂飘飖举',
  '明月松间照清泉石上流',
  '行云流水自在飞花',
  '笔落惊风雨诗成泣鬼神',
]);

export const DUST_GLYPHS = Object.freeze(['·', ',', '/', '~', '✧', '°', '╱', '╲', '⌒', '☆']);
export const SPLASH_GLYPHS = Object.freeze(['·', '°', '✧', '◦', ',']);
export const DRY_HALO_GLYPHS = Object.freeze(['.', ':', '·', '◦', ',']);

export const SEMANTIC_PRESETS = Object.freeze({
  ambient: Object.freeze({
    id: 'ambient',
    label: '常风',
    speedScale: 1.15,
    biasVx: 0.34,
    biasVy: -0.12,
    curlScale: 0.88,
    densityOffset: 0.0,
    breathGain: 1.0,
    damping: 1.0,
    vortexStrength: 0.0,
    rainMode: 0.0,
    voidWave: 0.0,
  }),
  gust: Object.freeze({
    id: 'gust',
    label: '疾风',
    speedScale: 2.9,
    biasVx: 2.2,
    biasVy: -0.92,
    curlScale: 1.1,
    densityOffset: 0.14,
    breathGain: 0.55,
    damping: 1.0,
    vortexStrength: 0.0,
    rainMode: 0.0,
    voidWave: 0.0,
  }),
  rain: Object.freeze({
    id: 'rain',
    label: '骤雨',
    speedScale: 2.3,
    biasVx: -0.32,
    biasVy: 2.35,
    curlScale: 0.14,
    densityOffset: 0.12,
    breathGain: 0.3,
    damping: 1.0,
    vortexStrength: 0.0,
    rainMode: 1.0,
    voidWave: 0.0,
  }),
  still: Object.freeze({
    id: 'still',
    label: '屏息',
    speedScale: 0.04,
    biasVx: 0.008,
    biasVy: 0.0,
    curlScale: 0.06,
    densityOffset: -0.05,
    breathGain: 0.06,
    damping: 0.04,
    vortexStrength: 0.0,
    rainMode: 0.0,
    voidWave: 0.0,
  }),
  vortex: Object.freeze({
    id: 'vortex',
    label: '回旋',
    speedScale: 1.35,
    biasVx: 0.02,
    biasVy: 0.0,
    curlScale: 0.38,
    densityOffset: 0.12,
    breathGain: 0.55,
    damping: 1.0,
    vortexStrength: 2.65,
    rainMode: 0.0,
    voidWave: 0.0,
  }),
  void: Object.freeze({
    id: 'void',
    label: '留白',
    speedScale: 1.4,
    biasVx: 0.04,
    biasVy: -0.04,
    curlScale: 0.3,
    densityOffset: -0.42,
    breathGain: 0.35,
    damping: 1.0,
    vortexStrength: 0.0,
    rainMode: 0.0,
    voidWave: 1.0,
  }),
});

export const IMPRINT_META = Object.freeze({
  ridge: Object.freeze({ id: 'ridge', num: '01', name: '远山', subtitle: '01 · 远山 · 提灯见岚' }),
  moon: Object.freeze({ id: 'moon', num: '02', name: '残月', subtitle: '02 · 残月 · 清辉透纸' }),
  wave: Object.freeze({ id: 'wave', num: '03', name: '折浪', subtitle: '03 · 折浪 · 沧波随风' }),
  pine: Object.freeze({ id: 'pine', num: '04', name: '独松', subtitle: '04 · 独松 · 拂针听涛' }),
  crane: Object.freeze({ id: 'crane', num: '05', name: '飞鹤', subtitle: '05 · 飞鹤 · 羽影凌云' }),
  bamboo: Object.freeze({ id: 'bamboo', num: '06', name: '翠竹', subtitle: '06 · 翠竹 · 疏叶摇风' }),
});

export const CONFIG = Object.freeze({
  FONT_MONO: "'IBM Plex Mono', 'Fragment Mono', 'JetBrains Mono', ui-monospace, monospace",
  LAYERS: Object.freeze({
    far: Object.freeze({
      fontSize: 11.0,
      lineHeightRatio: 1.44,
      opacity: 0.048,
      parallax: 0.22,
      updateSkip: 2,
    }),
    main: Object.freeze({
      fontSize: 15.5,
      lineHeightRatio: 1.38,
      bucketAlphas: Object.freeze([0.032, 0.068, 0.115, 0.175]),
      wetAlpha: 0.88,
      dryAlpha: 0.56,
      dryEdgeAlpha: 0.74,
    }),
    fg: Object.freeze({
      fontSize: 22,
      count: 7,
      minDepth: 1.25,
      maxDepth: 2.1,
      parallax: -1.65,
      opacity: 0.11,
    }),
  }),
  BREATH_HZ: 0.18,
  BREATH_AMP: 0.11,
  HYSTERESIS_BAND: 0.03,
  STAGNANT_SPEED: 0.18,
  WET_TO_DRY_SEC: 3.2,
  WET_ACCEL_SEC: 1.6,
  DRY_FADE_SEC: 58.0,
  OPENING_DURATION: 1.8,
  CAPTURE_DURATION_MS: 800,
  IDLE_CALM_SEC: 3.0,
  IDLE_CALM_RADIUS: 42,
  SEMANTIC_LERP: 0.045,
  BACKLIGHT_LERP: 0.09,
  REEF_PAD: 14,
  REEF_RADIUS: 26,
  REEF_INFLUENCE: 44,
  VENTURI_ENTRY_PAD: 60,
  VENTURI_EXIT_PAD: 80,
  VENTURI_MAX_VY_GAIN: 2.25,
  VENTURI_VX_DAMP: 0.28,
  CURL_EPS: 0.0015,
  NOISE_SEED: 20260418,
  GLYPH_MATRIX,
  GLYPH_VARIANTS,
  PRISM_PALETTES,
  SEMANTIC_PRESETS,
  THEME_PALETTES,
  IMPRINT_META,
});

export function getTimeModeForHour(hour) {
  if (hour >= 5 && hour < 10) return 'dawn';
  if (hour >= 10 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'moonlight';
}
