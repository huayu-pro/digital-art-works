import type { MindscapeMode } from '@/store/useMindscapeStore';

export type FragmentOrigin = 'curated' | 'original';

export type FragmentTheme =
  | 'gravity' // 沉重与失重
  | 'sensitivity' // 敏感与通透器皿
  | 'memory' // 被铭记的模糊与潜影
  | 'fracture-light' // 光与裂隙的共生
  | 'chaos-love' // 混沌里的热望
  | 'time-pulse'; // 未完成的年轮与时间脉搏

export interface InspirationFragment {
  id: string;
  origin: FragmentOrigin;
  zh: string;
  en: string;
  /** 灵感来源或栖梧署名 */
  source: string;
  /** 对应的视觉与哲学谱系 */
  lineage: string;
  /** 最契合的张力极区 */
  pole: MindscapeMode;
  theme: FragmentTheme;
  /** 可选延伸注记 */
  note?: string;
}

/**
 * 一、从工作区参考资料（12 篇《视野記》与無山图文）中提炼的 16 组真实金句
 * 第五轮升维：中英双语讲求互文与回声（Counterpoint & Echo），字句遵循“少一字太轻，多一字太满”的文学分寸。
 */
export const CURATED_FRAGMENTS: readonly InspirationFragment[] = [
  {
    id: 'curated-is0film-blur',
    origin: 'curated',
    zh: '愿模糊的一切，都能被清晰铭记。',
    en: 'What stays out of focus is what the heart refuses to let fade.',
    source: '@is0film',
    lineage: 'is0film · 旧相纸与模糊的尊严',
    pole: 'LIMINAL',
    theme: 'memory',
    note: '不必把每一帧往事都逼入高清，旧相纸的失焦本身便是时间留出的温柔。',
  },
  {
    id: 'curated-lopez-chaos',
    origin: 'curated',
    zh: '即使混沌，也要一直追随自己的心。',
    en: 'Love in chaos, every day.',
    source: 'Charles Lopez (vagabondiary)',
    lineage: 'Charles Lopez · 钴蓝与炽焰对撞',
    pole: 'BLOOM',
    theme: 'chaos-love',
    note: '深海与火光对冲之处，人影退为符号，与旷野和热望共生。',
  },
  {
    id: 'curated-yao-eyes',
    origin: 'curated',
    zh: '我舍弃了双眼，好让灵魂得以看见。',
    en: 'I gave up my eyes so the soul could see.',
    source: 'Darren Yao (yaojadzn)',
    lineage: 'Darren Yao · 剪影与星云微粒',
    pole: 'ABYSS',
    theme: 'fracture-light',
    note: 'Learning & Making every day from emotions.',
  },
  {
    id: 'curated-yao-outlived',
    origin: 'curated',
    zh: '灵魂里的微光，比长夜更耐久。',
    en: 'The light within my soul outlived the darkness.',
    source: 'Darren Yao (yaojadzn)',
    lineage: 'Darren Yao · 星尘逆光',
    pole: 'BLOOM',
    theme: 'fracture-light',
  },
  {
    id: 'curated-yao-fire',
    origin: 'curated',
    zh: '你的爱，是最安静的火焰。',
    en: 'Your love is the softest kind of fire.',
    source: 'Darren Yao (yaojadzn)',
    lineage: 'Darren Yao · 炽焰余温',
    pole: 'BLOOM',
    theme: 'chaos-love',
  },
  {
    id: 'curated-tran-rosewine',
    origin: 'curated',
    zh: '如果这阳光能喝，应该是野玫瑰酒的味道。',
    en: 'Were this daylight drinkable, it would taste of wild rose wine.',
    source: '奥尔加·托卡尔丘克 · via James Tran',
    lineage: 'James Tran · 莫奈式日光画布',
    pole: 'BLOOM',
    theme: 'fracture-light',
    note: '花田、云霞与水面停驻在「似与不似之间」。',
  },
  {
    id: 'curated-yangyang-bluebird',
    origin: 'curated',
    zh: '双手探入风的叶簇，青鸟自梦境飞渡。',
    en: "Hands in the wind's foliage — a bluebird crosses the sleep of watercolors.",
    source: '艾利蒂斯 · via Yangyang',
    lineage: 'Yangyang · 水彩晕染与独处',
    pole: 'LIMINAL',
    theme: 'memory',
  },
  {
    id: 'curated-digidiary-stillness',
    origin: 'curated',
    zh: '林间的光斑落满空椅，内心的宁静高于一切。',
    en: 'Dappled light on an empty bench — your inner quiet outlasts the noise.',
    source: 'digidiaryarchive',
    lineage: 'digidiaryarchive · 山野与老式 CCD',
    pole: 'LIMINAL',
    theme: 'memory',
  },
  {
    id: 'curated-pessimysm-remember',
    origin: 'curated',
    zh: '纵使岁月远行，你仍在光的背面。',
    en: 'Even as time drifts away, I will remember you forever.',
    source: 'pessimysm',
    lineage: 'pessimysm · 丁达尔逆光与旧梦',
    pole: 'LIMINAL',
    theme: 'time-pulse',
  },
  {
    id: 'curated-pessimysm-trees',
    origin: 'curated',
    zh: '十五棵树，二十五年，替天空计数安静的脉搏。',
    en: 'Fifteen trees across twenty-five years — the sky measures time in unfinished rings.',
    source: 'pessimysm · 树是天空的脉搏',
    lineage: 'pessimysm · 四季更迭与未竟之境',
    pole: 'BLOOM',
    theme: 'time-pulse',
  },
  {
    id: 'curated-wushan-fog',
    origin: 'curated',
    zh: '困在大雾里太久的人，避开了暴雨寒霜，也缺席了晚霞朝阳。',
    en: 'To shelter forever in dense fog is to escape the storm by forfeiting both dawn and dusk.',
    source: '無山 · 人生缓缓 自有答案',
    lineage: '人生缓缓 · 辩证与破雾',
    pole: 'ABYSS',
    theme: 'gravity',
  },
  {
    id: 'curated-wushan-symbolic-order',
    origin: 'curated',
    zh: '当一切从符号秩序里退场，生命的真实才开始显影。',
    en: 'Only when the symbols withdraw does the raw weight of living appear.',
    source: '無山 · 人生缓缓 自有答案',
    lineage: '人生缓缓 · 退场与真实',
    pole: 'LIMINAL',
    theme: 'gravity',
  },
  {
    id: 'curated-wushan-rings',
    origin: 'curated',
    zh: '一层层生长刻入年轮，在春雾里试探未竟的新叶。',
    en: 'Rings engraved into quiet wood, testing unfinished leaves against the spring mist.',
    source: '無山 · 人生缓缓 自有答案',
    lineage: '人生缓缓 · 年轮与留白',
    pole: 'BLOOM',
    theme: 'time-pulse',
  },
  {
    id: 'curated-wushan-perception',
    origin: 'curated',
    zh: '慧极必伤，聪明并非智慧；敏感而不动摇，才是感知力。',
    en: 'Cleverness fractures where wisdom holds; sensitivity without trembling is perception.',
    source: '無山 · 杀死敏感的自己',
    lineage: '通透之器 · 感知的天线',
    pole: 'LIMINAL',
    theme: 'sensitivity',
  },
  {
    id: 'curated-wushan-mirror-thorn',
    origin: 'curated',
    zh: '不必八面玲珑；留两面给自己，一面作镜，一面作刺。',
    en: 'Leave two facets unpolished for yourself alone — one a mirror, one a thorn.',
    source: '無山 · 杀死敏感的自己',
    lineage: '通透之器 · 自我边界',
    pole: 'ABYSS',
    theme: 'sensitivity',
  },
  {
    id: 'curated-wushan-divinity',
    origin: 'curated',
    zh: '接纳阅历中的各有盈亏，便是凡人身上流出的神性。',
    en: 'To hold both the waxing and the waning without haste is the quiet divinity of a mortal.',
    source: '無山 · 杀死敏感的自己',
    lineage: '通透之器 · 盈亏自足',
    pole: 'BLOOM',
    theme: 'sensitivity',
  },
] as const;

/**
 * 二、栖梧（QIWU）原创中英双语哲学碎片（12 组）
 * 涵盖：选择的不可逆重量、被铭记的模糊、未完成的年轮、作为通透器皿的敏感
 */
export const QIWU_ORIGINAL_FRAGMENTS: readonly InspirationFragment[] = [
  {
    id: 'qiwu-fracture-silence',
    origin: 'original',
    zh: '裂开沉默，让光渗进来。',
    en: 'To fracture the silence, and let the light bleed in.',
    source: '栖梧 · QIWU',
    lineage: '临界宣言 · The Threshold',
    pole: 'LIMINAL',
    theme: 'fracture-light',
  },
  {
    id: 'qiwu-dusk-042',
    origin: 'original',
    zh: '秩序赋人重力，自由许人悬空。',
    en: 'Between the weight of order and the vertigo of bloom, dusk holds its breath.',
    source: '栖梧 · QIWU',
    lineage: '临界黄昏 · 0.42 Equilibrium',
    pole: 'LIMINAL',
    theme: 'gravity',
  },
  {
    id: 'qiwu-dusk-aftermath',
    origin: 'original',
    zh: '每一次向两极的跋涉，都会在归途的光影里留下重量。',
    en: 'No return to equilibrium is ever untouched; the light remembers where it burned.',
    source: '栖梧 · QIWU',
    lineage: '不可逆之痕 · Hysteresis',
    pole: 'LIMINAL',
    theme: 'gravity',
  },
  {
    id: 'qiwu-sink-weight',
    origin: 'original',
    zh: '下坠并非折服，只是确认灵魂尚有分量。',
    en: 'To descend is not to yield, but to measure what the soul still weighs.',
    source: '栖梧 · QIWU',
    lineage: '沉渊重力 · Abyss Gravity',
    pole: 'ABYSS',
    theme: 'gravity',
  },
  {
    id: 'qiwu-unclasp-gravity',
    origin: 'original',
    zh: '当重压越过临界，所有棱角都在强光里松开重力。',
    en: 'Past the threshold, every sharp edge unclasps its gravity.',
    source: '栖梧 · QIWU',
    lineage: '破茧失重 · Unclasped',
    pole: 'BLOOM',
    theme: 'gravity',
  },
  {
    id: 'qiwu-numbness-buries-light',
    origin: 'original',
    zh: '钝感固然能隔绝寒霜，却也最先掩埋微光。',
    en: 'Numbness shelters you from frost only by burying the faintest light first.',
    source: '栖梧 · QIWU',
    lineage: '通透之器 · Against Numbness',
    pole: 'ABYSS',
    theme: 'sensitivity',
  },
  {
    id: 'qiwu-silver-halide',
    origin: 'original',
    zh: '敏感不是易碎的玻璃，而是替世界显影的暗房银盐。',
    en: 'Sensitivity is not brittle glass, but the silver halide that develops an unseen world.',
    source: '栖梧 · QIWU',
    lineage: '通透之器 · Silver Perception',
    pole: 'LIMINAL',
    theme: 'sensitivity',
  },
  {
    id: 'qiwu-dignity-of-blur',
    origin: 'original',
    zh: '并非所有记忆都渴望大白于天下；模糊，是时间替温柔留下的余地。',
    en: 'Not every memory asks for harsh daylight; blur is the grace time leaves for tenderness.',
    source: '栖梧 · QIWU',
    lineage: '潜影的尊严 · Dignity of Blur',
    pole: 'LIMINAL',
    theme: 'memory',
  },
  {
    id: 'qiwu-developer-blur',
    origin: 'original',
    zh: '有些瞬间不必被完全拆解；退成失焦的余温，反而更难忘怀。',
    en: 'Some moments need not be dissected; steeped in silver bath, they endure as tender blur.',
    source: '栖梧 · QIWU',
    lineage: '记忆的显影 · Silver Bath',
    pole: 'LIMINAL',
    theme: 'memory',
  },
  {
    id: 'qiwu-overexposed-heartbeat',
    origin: 'original',
    zh: '每一帧过曝的旧相纸，都曾是一次来不及命名的心跳。',
    en: 'Every overexposed frame was once a heartbeat too sudden to name.',
    source: '栖梧 · QIWU',
    lineage: '记忆的显影 · Overexposure',
    pole: 'BLOOM',
    theme: 'memory',
  },
  {
    id: 'qiwu-vignette-tyndall',
    origin: 'original',
    zh: '若无暗角收束视野，谁能辨认那一束斜光来自何方。',
    en: 'Without the dark vignette narrowing the frame, no eye could trace where the beam began.',
    source: '栖梧 · QIWU',
    lineage: '光与暗角 · Shadow & Beam',
    pole: 'LIMINAL',
    theme: 'fracture-light',
  },
  {
    id: 'qiwu-light-moves-in',
    origin: 'original',
    zh: '光从不修补裂缝，它只是沿着裂痕住下来，让器皿变得通透。',
    en: 'Light never mends a fracture; it simply dwells along the seam until the vessel turns translucent.',
    source: '栖梧 · QIWU',
    lineage: '通透之器 · Translucent Vessel',
    pole: 'BLOOM',
    theme: 'fracture-light',
  },
] as const;

export const ALL_FRAGMENTS: readonly InspirationFragment[] = [
  ...CURATED_FRAGMENTS,
  ...QIWU_ORIGINAL_FRAGMENTS,
];

export function getFragmentById(id: string): InspirationFragment {
  const found = ALL_FRAGMENTS.find((item) => item.id === id);
  if (!found) {
    return QIWU_ORIGINAL_FRAGMENTS[0];
  }
  return found;
}

/**
 * 第一幕随心境极区与“是否经历过两极跋涉”动态返回互文碎语：
 * - 当访客曾潜入深渊或破茧绽放，回归 0.42 临界黄昏时，呈现“选择的代价与不可逆之痕”专属诗行
 */
export function getHeroWhisperByMode(
  mode: MindscapeMode,
  hasTraversedExtremes = false,
): InspirationFragment {
  switch (mode) {
    case 'ABYSS':
      return getFragmentById('qiwu-sink-weight');
    case 'BLOOM':
      return getFragmentById('qiwu-unclasp-gravity');
    default:
      return hasTraversedExtremes
        ? getFragmentById('qiwu-dusk-aftermath')
        : getFragmentById('qiwu-dusk-042');
  }
}

/* ============================================================================
 * 先锋跃迁第三阶段：古典金石刻本 × 欧洲解构主义排印语料
 * ============================================================================ */

export interface InterlinearGlossSpec {
  id: string;
  /** 右行夹注（先读） */
  rightLine: string;
  /** 左行夹注（复调回应） */
  leftLine: string;
}

export const INTERLINEAR_GLOSSES: Record<string, InterlinearGlossSpec> = {
  'hero-threshold': {
    id: 'hero-threshold',
    rightLine: '所谓零点四二，非静止之数',
    leftLine: '乃沉降与破茧擦肩的呼吸缝隙',
  },
  'plates-clarity': {
    id: 'plates-clarity',
    rightLine: '所谓清晰非指纤毫毕现',
    leftLine: '而是承认雾气本就是光的一部分',
  },
  'plates-ledger': {
    id: 'plates-ledger',
    rightLine: '银盐不记年月日之先后',
    leftLine: '唯记当时心跳过曝之深浅',
  },
  'sandbox-gravity': {
    id: 'sandbox-gravity',
    rightLine: '重者令魂魄不致飘散于虚无',
    leftLine: '轻者使秩序不致凝固为牢笼',
  },
  'rings-unfinished': {
    id: 'rings-unfinished',
    rightLine: '年轮凡二十五匝而故意留缺',
    leftLine: '缺口所在，即来年新风吹入之处',
  },
  'colophon-seal': {
    id: 'colophon-seal',
    rightLine: '感官太薄，则风过亦可成雷',
    leftLine: '然则成雷之后，器皿愈见通透',
  },
};

export interface MarginaliaNoteSpec {
  id: string;
  actIndex: 0 | 1 | 2 | 3;
  romanCode: string;
  zh: string;
  en: string;
  tone: 'vermilion' | 'silver';
  side: 'left' | 'right';
}

export const MARGINALIA_NOTES: readonly MarginaliaNoteSpec[] = [
  {
    id: 'marginalia-act-1',
    actIndex: 0,
    romanCode: 'MARGINALIA // I · 眉批',
    zh: '黄昏并非白昼的残余，而是黑白尚未彼此说服的那一刻。',
    en: 'Dusk is not daylight in decay, but the truce before dark and ember persuade each other.',
    tone: 'vermilion',
    side: 'right',
  },
  {
    id: 'marginalia-act-2',
    actIndex: 1,
    romanCode: 'MARGINALIA // II · 朱批',
    zh: '逼问往事的分辨率，往往只换来更干燥的失真。',
    en: 'To interrogate memory for sharper resolution is often to bleach away its warmth.',
    tone: 'silver',
    side: 'left',
  },
  {
    id: 'marginalia-act-3',
    actIndex: 2,
    romanCode: 'MARGINALIA // III · 眉批',
    zh: '所有看起来像失控的漂浮，其实都在寻找另一种中心。',
    en: 'What looks like weightless drift is merely gravity negotiating a quieter orbit.',
    tone: 'vermilion',
    side: 'right',
  },
  {
    id: 'marginalia-act-4',
    actIndex: 3,
    romanCode: 'MARGINALIA // IV · 墨批',
    zh: '未竟不是匮乏，而是拒绝把生命提前装订成册。',
    en: 'To remain unfinished is to refuse binding a living season into a closed archive.',
    tone: 'silver',
    side: 'left',
  },
] as const;

export interface SousRaturePair {
  id: string;
  coordinate: string;
  erasedZh: string;
  finalZh: string;
  erasedEn: string;
  finalEn: string;
}

export const SOUS_RATURE_PAIRS: Record<string, SousRaturePair> = {
  'rature-sensitivity': {
    id: 'rature-sensitivity',
    coordinate: 'SOUS RATURE // 01 · 器皿',
    erasedZh: '杀死那个过于敏感的自己',
    finalZh: '保留这具薄壁器皿，让最轻的风也能在体内成雷',
    erasedEn: 'Escape the suffocating symmetry',
    finalEn: 'Breathe inside the fracture where order forgets to close',
  },
  'rature-blur': {
    id: 'rature-blur',
    coordinate: 'SOUS RATURE // 02 · 显影',
    erasedZh: '把每一帧往事都逼入高清',
    finalZh: '愿模糊的一切，都能在时间背面保留余温',
    erasedEn: 'Force every memory into harsh daylight',
    finalEn: 'What stays out of focus is what the heart refuses to let fade',
  },
  'rature-gravity': {
    id: 'rature-gravity',
    coordinate: 'SOUS RATURE // 03 · 坠落',
    erasedZh: '逃离沉重的秩序与边界',
    finalZh: '下坠并非折服，只是确认灵魂尚有分量',
    erasedEn: 'Flee the weight of gravity and form',
    finalEn: 'To descend is not to yield, but to measure what the soul still weighs',
  },
  'rature-rings': {
    id: 'rature-rings',
    coordinate: 'SOUS RATURE // 04 · 未竟',
    erasedZh: '等一切尘埃落定再开始',
    finalZh: '在未竟的年轮里，与尚未命名的微光同行',
    erasedEn: 'Wait until the rings are complete',
    finalEn: 'Walk beside the unfinished rings where the light is still unnamed',
  },
};

export interface OulipoMorpheme {
  zh: string;
  en: string;
}

export const OULIPO_STELE_TRACKS: readonly [
  readonly OulipoMorpheme[],
  readonly OulipoMorpheme[],
  readonly OulipoMorpheme[],
] = [
  [
    { zh: '在未定影的黄昏', en: 'In an unfixed dusk,' },
    { zh: '于秩序微裂的缝隙', en: 'Inside a hairline seam of order,' },
    { zh: '沿银盐褪色的边缘', en: 'Along the fading silver margin,' },
    { zh: '趁暴雨尚未落尽的夜', en: 'While the storm still pauses overhead,' },
    { zh: '向廿五载无声的逆光', en: 'Toward twenty-five years of quiet backlight,' },
  ],
  [
    { zh: '借一寸缓慢的风', en: 'we borrow a slow breath of wind' },
    { zh: '把未说完的停顿', en: 'we fold an unspoken pause' },
    { zh: '将过于锋利的触觉', en: 'we steep a sharpened sensitivity' },
    { zh: '以屏息般的克制', en: 'with breathless restraint, we let' },
    { zh: '用半透明的沉默', en: 'through translucent silence, we carry' },
  ],
  [
    { zh: '安放进廿五载年轮的盲区', en: 'into the blind spot of unfinished rings.' },
    { zh: '折成一片失重的梧桐', en: 'into a single weightless wutong leaf.' },
    { zh: '显影为不必高清的旧梦', en: 'to surface as a tender, unforced dream.' },
    { zh: '留给下一场微光自行生长', en: 'for the next faint gleam to grow unhurried.' },
    { zh: '写成一封不急于寄出的信', en: 'into a letter in no haste to be sent.' },
  ],
] as const;
