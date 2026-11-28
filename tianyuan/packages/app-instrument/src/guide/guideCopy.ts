/**
 * Round 13 exhibition copy.
 *
 * Every string the editorial layer can typeset lives here, so the MSDF
 * atlas generator (`tools/msdf-pipeline/editorial_atlas.ts`) bakes exactly
 * the glyphs the guide draws. Live values (scale digits, solar term, 元会运世
 * and 干支 names) come from printable ASCII and the Rust name tables, which
 * the generator reads directly. Erasable TypeScript only: Node's strip-types
 * runner loads this module too.
 */

/** Realm-local actions the halo whisper can suggest; the bit is `1 << index`. */
export const GuideAction = Object.freeze({
  STRUM: 0,
  HOVER: 1,
  CUT: 2,
  BRUSH: 3,
  GATHER: 4,
  GILD: 5,
  COLLAPSE: 6,
  ORBIT_4D: 7,
  SLICE_4D: 8,
  LENS: 9,
} as const);
export type GuideAction = (typeof GuideAction)[keyof typeof GuideAction];
export const GUIDE_ACTION_COUNT = 10;

/** The five core gestures of the lower-left compass, in display order. */
export const CompassGesture = Object.freeze({
  GLIDE: 0,
  TAP: 1,
  BRUSH: 2,
  GATHER: 3,
  CUT: 4,
} as const);
export type CompassGesture = (typeof CompassGesture)[keyof typeof CompassGesture];
export const COMPASS_GESTURE_COUNT = 5;

export interface CompassMarkCopy {
  readonly mark: string;
  readonly description: string;
}

export const COMPASS_COPY: readonly CompassMarkCopy[] = Object.freeze([
  { mark: "滑", description: "轻滑 · 移动笔锋唤起金墨" },
  { mark: "点", description: "轻点 · 激发编钟或观测坍缩" },
  { mark: "毫", description: "按住拖曳 · 挥毫或旋转四维" },
  { mark: "聚", description: "长按 · 聚气成渊或扰动透镜" },
  { mark: "切", description: "Shift 拖曳 · 划穿殿墙" },
]);

export interface RealmHintCopy {
  readonly action: GuideAction;
  readonly text: string;
}

export interface RealmCopy {
  /** Vertical bookmark numeral, e.g. 壹. */
  readonly numeral: string;
  /** Two-character realm name, e.g. 观澜. */
  readonly name: string;
  /** Realm title shown in the note caption, e.g. 碑铭声光境. */
  readonly title: string;
  /** Single glyph marking the realm on the right vernier. */
  readonly vernierMark: string;
  /** The two lines of the 此境玩法笺. */
  readonly noteLines: readonly [string, string];
  /** Untried actions the halo whisper suggests, in priority order. */
  readonly hints: readonly RealmHintCopy[];
  /** Whether the caption appends the live architecture name. */
  readonly showsArchitecture: boolean;
}

/** Spine order matches `EXHIBITION_REALM_LOG10` in shared-abi. */
export const REALM_COPY: readonly RealmCopy[] = Object.freeze([
  {
    numeral: "壹",
    name: "观澜",
    title: "碑铭声光境",
    vernierMark: "澜",
    noteLines: ["轻点激发编钟声光涟漪 · 轻滑唤起游龙金墨", "Shift 划穿殿墙听回响变幻"],
    hints: [
      { action: GuideAction.STRUM, text: "轻点 · 激发编钟声光" },
      { action: GuideAction.HOVER, text: "轻滑 · 唤起游龙金墨" },
      { action: GuideAction.CUT, text: "Shift 拖曳 · 划穿殿墙" },
    ],
    showsArchitecture: true,
  },
  {
    numeral: "贰",
    name: "潜墨",
    title: "流变松烟境",
    vernierMark: "墨",
    noteLines: ["按住拖曳挥毫泼洒松烟飞白", "长按聚气成渊 · 双击点石金缮"],
    hints: [
      { action: GuideAction.BRUSH, text: "按住拖曳 · 挥毫飞白" },
      { action: GuideAction.GATHER, text: "长按 · 聚气成渊" },
      { action: GuideAction.GILD, text: "双击 · 点石金缮" },
    ],
    showsArchitecture: false,
  },
  {
    numeral: "叁",
    name: "测微",
    title: "量子双缝境",
    vernierMark: "微",
    noteLines: ["轻点任意处坍缩波函数", "观察德布罗意干涉波穿过古殿双缝"],
    hints: [{ action: GuideAction.COLLAPSE, text: "轻点 · 观测坍缩" }],
    showsArchitecture: false,
  },
  {
    numeral: "肆",
    name: "窥维",
    title: "四维玉鉴境",
    vernierMark: "维",
    noteLines: ["按住拖曳旋转四维正二十四胞体", "滚轮切穿高维超平面"],
    hints: [
      { action: GuideAction.ORBIT_4D, text: "按住拖曳 · 旋转四维" },
      { action: GuideAction.SLICE_4D, text: "滚轮 · 切穿超平面" },
    ],
    showsArchitecture: false,
  },
  {
    numeral: "伍",
    name: "巡天",
    title: "黑洞星宿境",
    vernierMark: "天",
    noteLines: ["长按扰动史瓦西引力透镜", "观真实二十八星宿经纬时空弯折"],
    hints: [{ action: GuideAction.LENS, text: "长按 · 扰动引力透镜" }],
    showsArchitecture: false,
  },
]);

/** Left-margin spine. */
export const SPINE_COPY = Object.freeze({
  toggle: "卷目",
  separator: "·",
});

/** Bottom status string. Architecture names come from `ARCHITECTURAL_PRESETS`. */
export const STATUS_COPY = Object.freeze({
  modes: ["一·观", "二·度", "三·析", "四·衍"] as readonly string[],
  scaleBase: "10",
  polarityYang: "阳刻",
  polarityYin: "阴拓",
  polaritySlash: "/",
  atlas: "图谱 ?",
});

export interface AtlasEntryCopy {
  readonly key: string;
  readonly text: string;
}

export const ATLAS_COPY = Object.freeze({
  title: "《天元雅览图谱》",
  latin: "ATLAS OF THE COMPUTABLE COSMOS",
  lawsHeading: "宇宙法则",
  gesturesHeading: "手势图解",
  instrumentsHeading: "四器与快捷键",
  laws: [
    { key: "内存即画卷", text: "64 KB 内存逐字映作 256 × 128 字格 · 所见即机器此刻所思" },
    { key: "几何即声腔", text: "殿墙笔画即声波边界 · 殿宇形制决定回响音色" },
    { key: "万物皆连续", text: "光 · 墨 · 波函数 · 时空曲率 · 皆由连续方程实时演化" },
  ] as readonly AtlasEntryCopy[],
  nowHeading: "此刻",
  solarLongitude: "太阳黄经",
  degree: "°",
  huangjiHeading: "皇极经世",
  yuan: "元",
  hui: "会",
  yun: "运",
  shi: "世",
  ordinal: "第",
  yunHexLabel: "运卦",
  shiHexLabel: "世卦",
  nianHexLabel: "年卦",
  ganzhiHeading: "干支",
  ganzhiYear: "年",
  ganzhiMonth: "月",
  ganzhiDay: "日",
  ganzhiHour: "时",
  gestures: [
    { key: "轻滑", text: "移动笔锋 · 金墨随之游走" },
    { key: "单击", text: "激发编钟 · 声光涟漪四散" },
    { key: "拖曳", text: "挥毫泼墨 · 窥维境中旋转四维" },
    { key: "长按", text: "聚气成渊 · 巡天境中扰动引力透镜" },
    { key: "双击", text: "点石金缮 · 墨迹化作金痕" },
    { key: "Shift 划切", text: "划穿殿墙 · 回响随之变幻" },
    { key: "滚轮潜尺", text: "跨越十二数量级 · 由殿宇潜入量子" },
  ] as readonly AtlasEntryCopy[],
  instruments: [
    { key: "1 · 观", text: "纯境漫游" },
    { key: "2 · 度", text: "精密测绘" },
    { key: "3 · 析", text: "裸金属手术" },
    { key: "4 · 衍", text: "天元术与 λ 演算" },
    { key: "Space", text: "流年暂驻 · 以 [ ] 逐帧倒流" },
    { key: "E", text: "寻白钤印 · 归档全息卷轴" },
    { key: "?", text: "展阅或合拢图谱" },
    { key: "Esc", text: "合卷 · 归于观境" },
  ] as readonly AtlasEntryCopy[],
  footer: "点击空白处或按 Esc 合卷",
});

/** Screen-reader narration for the guide (the live region, not the canvas). */
export const NARRATION_COPY = Object.freeze({
  atlasOpened: "已展阅《天元雅览图谱》：左栏宇宙法则，中栏手势图解，右栏四器与快捷键。按 Esc 合卷。",
  atlasClosed: "图谱已合拢。",
  spineCollapsed: "五境书签已收折为卷目。",
  spineExpanded: "五境书签已展开。",
  realmArrived: "已抵达",
  compassLit: "已领悟手势",
  presetChanged: "殿宇布阵切换为",
  unfurl: "启卷：黄钟一响，辰砂灯起。",
});

/**
 * Round 15 「流年刻漏」time-ribbon copy and the 「古今对照镜」compare mirror.
 * These strings are typeset by the editorial layer, so their characters must
 * be part of the baked editorial atlas inventory.
 */
export const TIMELINE_COPY = Object.freeze({
  title: "流年刻漏",
  frame: "帧",
  branch: "分支",
  seeking: "定位中",
  seekError: "定位失败",
  compareTitle: "古今对照镜",
  anchor: "锚",
  head: "此刻",
});

/**
 * Every static string the editorial layer may draw. The atlas generator
 * bakes the union of these characters; the runtime treats any other
 * codepoint as a hard inventory error.
 */
export function editorialStaticStrings(): string[] {
  const out: string[] = [];
  for (const mark of COMPASS_COPY) out.push(mark.mark, mark.description);
  for (const realm of REALM_COPY) {
    out.push(realm.numeral, realm.name, realm.title, realm.vernierMark, realm.noteLines[0], realm.noteLines[1]);
    for (const hint of realm.hints) out.push(hint.text);
  }
  out.push(SPINE_COPY.toggle, SPINE_COPY.separator);
  out.push(...STATUS_COPY.modes, STATUS_COPY.scaleBase, STATUS_COPY.polarityYang, STATUS_COPY.polarityYin, STATUS_COPY.polaritySlash, STATUS_COPY.atlas);
  for (const value of Object.values(ATLAS_COPY)) {
    if (typeof value === "string") out.push(value);
    else for (const entry of value) out.push(entry.key, entry.text);
  }
  for (const value of Object.values(TIMELINE_COPY)) out.push(value);
  return out;
}
