/**
 * Offline reproducible extractor for Northern Song radical vector outlines,
 * stroke counts, Green's-theorem ink weights, and 2D ink centroids from
 * vendored `NotoSerifSC-Regular.ttf`.
 *
 * Run:
 *   node --experimental-strip-types packages/gpu-nca/scripts/build_asemic_data.ts
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as opentype from "../../../tools/msdf-pipeline/node_modules/opentype.js/dist/opentype.module.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const FONT_PATH = resolve(ROOT, "tools/msdf-pipeline/vendor/fonts/NotoSerifSC-Regular.ttf");
const OUT_PATH = resolve(HERE, "../src/asemic/radical_outlines.ts");

export type RadicalSlot =
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "center"
  | "inner"
  | "surround_full"
  | "surround_top"
  | "surround_bottom"
  | "surround_left"
  | "surround_tl"
  | "surround_tr"
  | "surround_bl";

interface RadicalSpec {
  readonly id: string;
  readonly glyph: string;
  readonly strokes: number;
  readonly slots: readonly RadicalSlot[];
  readonly aspectOverrides?: Partial<Record<RadicalSlot, number>>;
}

const RADICAL_SPECS: readonly RadicalSpec[] = [
  // --- Strict Left-Only Radicals (19) ---
  { id: "氵", glyph: "氵", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.34 } },
  { id: "亻", glyph: "亻", strokes: 2, slots: ["left"], aspectOverrides: { left: 0.32 } },
  { id: "扌", glyph: "扌", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.36 } },
  { id: "忄", glyph: "忄", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.34 } },
  { id: "犭", glyph: "犭", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.36 } },
  { id: "彳", glyph: "彳", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.35 } },
  { id: "礻", glyph: "礻", strokes: 4, slots: ["left"], aspectOverrides: { left: 0.38 } },
  { id: "衤", glyph: "衤", strokes: 5, slots: ["left"], aspectOverrides: { left: 0.38 } },
  { id: "纟", glyph: "纟", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.36 } },
  { id: "钅", glyph: "钅", strokes: 5, slots: ["left"], aspectOverrides: { left: 0.38 } },
  { id: "讠", glyph: "讠", strokes: 2, slots: ["left"], aspectOverrides: { left: 0.34 } },
  { id: "饣", glyph: "饣", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.36 } },
  { id: "牜", glyph: "牜", strokes: 4, slots: ["left"], aspectOverrides: { left: 0.38 } },
  { id: "⻊", glyph: "⻊", strokes: 7, slots: ["left"], aspectOverrides: { left: 0.42 } },
  { id: "阝_L", glyph: "阝", strokes: 2, slots: ["left"], aspectOverrides: { left: 0.34 } },
  { id: "冫", glyph: "冫", strokes: 2, slots: ["left"], aspectOverrides: { left: 0.30 } },
  { id: "丬", glyph: "丬", strokes: 3, slots: ["left"], aspectOverrides: { left: 0.34 } },
  { id: "釒", glyph: "釒", strokes: 8, slots: ["left"], aspectOverrides: { left: 0.44 } },
  { id: "糹", glyph: "糹", strokes: 6, slots: ["left"], aspectOverrides: { left: 0.40 } },

  // --- Strict Right-Only Radicals (12) ---
  { id: "刂", glyph: "刂", strokes: 2, slots: ["right"], aspectOverrides: { right: 0.30 } },
  { id: "攵", glyph: "攵", strokes: 4, slots: ["right"], aspectOverrides: { right: 0.45 } },
  { id: "阝_R", glyph: "阝", strokes: 2, slots: ["right"], aspectOverrides: { right: 0.34 } },
  { id: "彡", glyph: "彡", strokes: 3, slots: ["right"], aspectOverrides: { right: 0.36 } },
  { id: "卩", glyph: "卩", strokes: 2, slots: ["right"], aspectOverrides: { right: 0.38 } },
  { id: "欠", glyph: "欠", strokes: 4, slots: ["right"], aspectOverrides: { right: 0.48 } },
  { id: "页", glyph: "页", strokes: 6, slots: ["right"], aspectOverrides: { right: 0.48 } },
  { id: "殳", glyph: "殳", strokes: 4, slots: ["right"], aspectOverrides: { right: 0.46 } },
  { id: "隹", glyph: "隹", strokes: 8, slots: ["right"], aspectOverrides: { right: 0.50 } },
  { id: "斤", glyph: "斤", strokes: 4, slots: ["right", "inner"], aspectOverrides: { right: 0.46 } },
  { id: "戈", glyph: "戈", strokes: 4, slots: ["right", "inner"], aspectOverrides: { right: 0.50 } },
  { id: "鸟", glyph: "鸟", strokes: 5, slots: ["right", "bottom", "inner"], aspectOverrides: { right: 0.48 } },

  // --- Strict Top-Only Radicals (9) ---
  { id: "艹", glyph: "艹", strokes: 3, slots: ["top"], aspectOverrides: { top: 2.6 } },
  { id: "⺮", glyph: "⺮", strokes: 6, slots: ["top"], aspectOverrides: { top: 2.4 } },
  { id: "宀", glyph: "宀", strokes: 3, slots: ["top"], aspectOverrides: { top: 2.5 } },
  { id: "冖", glyph: "冖", strokes: 2, slots: ["top"], aspectOverrides: { top: 2.8 } },
  { id: "雨_T", glyph: "雨", strokes: 8, slots: ["top"], aspectOverrides: { top: 2.1 } },
  { id: "罒", glyph: "罒", strokes: 5, slots: ["top"], aspectOverrides: { top: 2.4 } },
  { id: "覀", glyph: "覀", strokes: 6, slots: ["top"], aspectOverrides: { top: 2.3 } },
  { id: "癶", glyph: "癶", strokes: 5, slots: ["top"], aspectOverrides: { top: 2.2 } },
  { id: "穴", glyph: "穴", strokes: 5, slots: ["top"], aspectOverrides: { top: 2.1 } },

  // --- Strict Bottom-Only Radicals (6) ---
  { id: "灬", glyph: "灬", strokes: 4, slots: ["bottom"], aspectOverrides: { bottom: 2.8 } },
  { id: "心_B", glyph: "心", strokes: 4, slots: ["bottom"], aspectOverrides: { bottom: 2.2 } },
  { id: "皿", glyph: "皿", strokes: 5, slots: ["bottom"], aspectOverrides: { bottom: 2.3 } },
  { id: "儿", glyph: "儿", strokes: 2, slots: ["bottom"], aspectOverrides: { bottom: 2.1 } },
  { id: "水_B", glyph: "水", strokes: 4, slots: ["bottom"], aspectOverrides: { bottom: 1.6 } },
  { id: "衣_B", glyph: "衣", strokes: 6, slots: ["bottom"], aspectOverrides: { bottom: 1.7 } },

  // --- Surround-Specific Radicals (17) ---
  { id: "囗", glyph: "囗", strokes: 3, slots: ["surround_full"] },
  { id: "冂", glyph: "冂", strokes: 2, slots: ["surround_top"] },
  { id: "门", glyph: "门", strokes: 3, slots: ["surround_top"] },
  { id: "門", glyph: "門", strokes: 8, slots: ["surround_top"] },
  { id: "凵", glyph: "凵", strokes: 2, slots: ["surround_bottom"] },
  { id: "匚", glyph: "匚", strokes: 2, slots: ["surround_left"] },
  { id: "广", glyph: "广", strokes: 3, slots: ["surround_tl"] },
  { id: "疒", glyph: "疒", strokes: 5, slots: ["surround_tl"] },
  { id: "厂", glyph: "厂", strokes: 2, slots: ["surround_tl"] },
  { id: "尸", glyph: "尸", strokes: 3, slots: ["surround_tl"] },
  { id: "户", glyph: "户", strokes: 4, slots: ["surround_tl"] },
  { id: "虍", glyph: "虍", strokes: 6, slots: ["surround_tl"] },
  { id: "勹", glyph: "勹", strokes: 2, slots: ["surround_tr"] },
  { id: "气", glyph: "气", strokes: 4, slots: ["surround_tr"] },
  { id: "弋", glyph: "弋", strokes: 3, slots: ["surround_tr"] },
  { id: "辶", glyph: "辶", strokes: 3, slots: ["surround_bl"] },
  { id: "廴", glyph: "廴", strokes: 2, slots: ["surround_bl"] },
  { id: "走", glyph: "走", strokes: 7, slots: ["surround_bl", "left"] },

  // --- Multi-Slot Classical Radicals & Components (122) ---
  { id: "木", glyph: "木", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "火", glyph: "火", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "土", glyph: "土", strokes: 3, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "日", glyph: "日", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "月", glyph: "月", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "口", glyph: "口", strokes: 3, slots: ["left", "right", "top", "bottom", "inner", "center"] },
  { id: "田", glyph: "田", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "石", glyph: "石", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "山", glyph: "山", strokes: 3, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "目", glyph: "目", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "白", glyph: "白", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "王", glyph: "王", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "禾", glyph: "禾", strokes: 5, slots: ["left", "right", "top", "inner"] },
  { id: "米", glyph: "米", strokes: 6, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "虫", glyph: "虫", strokes: 6, slots: ["left", "right", "bottom", "inner"] },
  { id: "女", glyph: "女", strokes: 3, slots: ["left", "right", "bottom", "inner"] },
  { id: "子", glyph: "子", strokes: 3, slots: ["left", "right", "bottom", "inner"] },
  { id: "工", glyph: "工", strokes: 3, slots: ["left", "right", "top", "bottom", "inner", "center"] },
  { id: "寸", glyph: "寸", strokes: 3, slots: ["right", "bottom", "inner"] },
  { id: "力", glyph: "力", strokes: 2, slots: ["left", "right", "bottom", "inner"] },
  { id: "又", glyph: "又", strokes: 2, slots: ["left", "right", "bottom", "inner"] },
  { id: "士", glyph: "士", strokes: 3, slots: ["top", "bottom", "inner"] },
  { id: "大", glyph: "大", strokes: 3, slots: ["top", "bottom", "inner", "left"] },
  { id: "小", glyph: "小", strokes: 3, slots: ["top", "bottom", "inner"] },
  { id: "天", glyph: "天", strokes: 4, slots: ["top", "bottom", "inner"] },
  { id: "中", glyph: "中", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "上", glyph: "上", strokes: 3, slots: ["top", "bottom", "inner"] },
  { id: "下", glyph: "下", strokes: 3, slots: ["top", "bottom", "inner"] },
  { id: "干", glyph: "干", strokes: 3, slots: ["left", "right", "top", "inner"] },
  { id: "玉", glyph: "玉", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "示", glyph: "示", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "立", glyph: "立", strokes: 5, slots: ["left", "top", "bottom", "inner"] },
  { id: "音", glyph: "音", strokes: 9, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "辛", glyph: "辛", strokes: 7, slots: ["left", "right", "bottom", "inner"] },
  { id: "言", glyph: "言", strokes: 7, slots: ["left", "right", "bottom", "center", "inner"] },
  { id: "贝", glyph: "贝", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "车", glyph: "车", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "马", glyph: "马", strokes: 3, slots: ["left", "right", "bottom", "inner"] },
  { id: "鱼", glyph: "鱼", strokes: 8, slots: ["left", "right", "bottom", "inner"] },
  { id: "羊", glyph: "羊", strokes: 6, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "牛", glyph: "牛", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "犬", glyph: "犬", strokes: 4, slots: ["right", "bottom", "inner"] },
  { id: "虎", glyph: "虎", strokes: 8, slots: ["left", "right", "inner"] },
  { id: "龙", glyph: "龙", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "羽", glyph: "羽", strokes: 6, slots: ["left", "right", "top", "bottom"] },
  { id: "糸", glyph: "糸", strokes: 6, slots: ["left", "right", "bottom", "inner"] },
  { id: "肉", glyph: "肉", strokes: 6, slots: ["right", "bottom", "inner"] },
  { id: "舟", glyph: "舟", strokes: 6, slots: ["left", "right", "inner"] },
  { id: "见", glyph: "见", strokes: 4, slots: ["right", "bottom", "inner"] },
  { id: "舌", glyph: "舌", strokes: 6, slots: ["left", "right", "inner"] },
  { id: "自", glyph: "自", strokes: 6, slots: ["top", "bottom", "inner"] },
  { id: "至", glyph: "至", strokes: 6, slots: ["left", "right", "bottom", "inner"] },
  { id: "艮", glyph: "艮", strokes: 6, slots: ["left", "right", "bottom", "inner"] },
  { id: "谷", glyph: "谷", strokes: 7, slots: ["left", "right", "bottom", "inner"] },
  { id: "豆", glyph: "豆", strokes: 7, slots: ["left", "right", "bottom", "inner"] },
  { id: "豕", glyph: "豕", strokes: 7, slots: ["right", "bottom", "inner"] },
  { id: "辰", glyph: "辰", strokes: 7, slots: ["right", "bottom", "inner"] },
  { id: "酉", glyph: "酉", strokes: 7, slots: ["left", "right", "bottom", "inner"] },
  { id: "里", glyph: "里", strokes: 7, slots: ["left", "right", "bottom", "inner"] },
  { id: "金", glyph: "金", strokes: 8, slots: ["left", "right", "bottom", "inner"] },
  { id: "矢", glyph: "矢", strokes: 5, slots: ["left", "right", "inner"] },
  { id: "矛", glyph: "矛", strokes: 5, slots: ["left", "right", "inner"] },
  { id: "瓦", glyph: "瓦", strokes: 4, slots: ["right", "bottom", "inner"] },
  { id: "甘", glyph: "甘", strokes: 5, slots: ["left", "right", "top", "inner"] },
  { id: "生", glyph: "生", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "用", glyph: "用", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "皮", glyph: "皮", strokes: 5, slots: ["left", "right", "inner"] },
  { id: "竹", glyph: "竹", strokes: 6, slots: ["top", "inner"] },
  { id: "而", glyph: "而", strokes: 6, slots: ["right", "bottom", "inner"] },
  { id: "耳", glyph: "耳", strokes: 6, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "臣", glyph: "臣", strokes: 6, slots: ["left", "right", "inner"] },
  { id: "行", glyph: "行", strokes: 6, slots: ["center", "inner"] },
  { id: "角", glyph: "角", strokes: 7, slots: ["left", "right", "inner"] },
  { id: "赤", glyph: "赤", strokes: 7, slots: ["left", "right", "inner"] },
  { id: "身", glyph: "身", strokes: 7, slots: ["left", "inner"] },
  { id: "长", glyph: "长", strokes: 4, slots: ["left", "right", "inner"] },
  { id: "青", glyph: "青", strokes: 8, slots: ["left", "right", "bottom", "inner"] },
  { id: "非", glyph: "非", strokes: 8, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "面", glyph: "面", strokes: 9, slots: ["left", "right", "inner"] },
  { id: "革", glyph: "革", strokes: 9, slots: ["left", "right", "inner"] },
  { id: "风", glyph: "风", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "飞", glyph: "飞", strokes: 3, slots: ["right", "inner"] },
  { id: "食", glyph: "食", strokes: 9, slots: ["left", "right", "bottom", "inner"] },
  { id: "首", glyph: "首", strokes: 9, slots: ["left", "right", "inner"] },
  { id: "香", glyph: "香", strokes: 9, slots: ["left", "right", "inner"] },
  { id: "高", glyph: "高", strokes: 10, slots: ["left", "right", "top", "inner"] },
  { id: "鬼", glyph: "鬼", strokes: 9, slots: ["left", "right", "inner"] },
  { id: "麦", glyph: "麦", strokes: 7, slots: ["left", "right", "inner"] },
  { id: "黄", glyph: "黄", strokes: 11, slots: ["left", "right", "inner"] },
  { id: "黑", glyph: "黑", strokes: 12, slots: ["left", "right", "bottom", "inner"] },
  { id: "齐", glyph: "齐", strokes: 6, slots: ["right", "top", "inner"] },
  { id: "齿", glyph: "齿", strokes: 8, slots: ["left", "right", "inner"] },
  { id: "古", glyph: "古", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "可", glyph: "可", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "台", glyph: "台", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "司", glyph: "司", strokes: 5, slots: ["left", "right", "inner"] },
  { id: "各", glyph: "各", strokes: 6, slots: ["right", "top", "bottom", "inner"] },
  { id: "合", glyph: "合", strokes: 6, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "巴", glyph: "巴", strokes: 4, slots: ["right", "bottom", "inner"] },
  { id: "巾", glyph: "巾", strokes: 3, slots: ["left", "right", "bottom", "inner"] },
  { id: "市", glyph: "市", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "氏", glyph: "氏", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "民", glyph: "民", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "毛", glyph: "毛", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "牙", glyph: "牙", strokes: 4, slots: ["left", "right", "inner"] },
  { id: "瓜", glyph: "瓜", strokes: 5, slots: ["left", "right", "inner"] },
  { id: "斗", glyph: "斗", strokes: 4, slots: ["right", "inner"] },
  { id: "方", glyph: "方", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "文", glyph: "文", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "予", glyph: "予", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "亡", glyph: "亡", strokes: 3, slots: ["left", "top", "bottom", "inner"] },
  { id: "交", glyph: "交", strokes: 6, slots: ["left", "right", "bottom", "inner"] },
  { id: "京", glyph: "京", strokes: 8, slots: ["left", "right", "inner"] },
  { id: "今", glyph: "今", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "令", glyph: "令", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "分", glyph: "分", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "公", glyph: "公", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "几", glyph: "几", strokes: 2, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "凡", glyph: "凡", strokes: 3, slots: ["right", "bottom", "inner"] },
  { id: "刀", glyph: "刀", strokes: 2, slots: ["right", "top", "bottom", "inner"] },
  { id: "匕", glyph: "匕", strokes: 2, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "卜", glyph: "卜", strokes: 2, slots: ["left", "right", "top", "inner"] },
  { id: "占", glyph: "占", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "己", glyph: "己", strokes: 3, slots: ["right", "bottom", "inner"] },
  { id: "弓", glyph: "弓", strokes: 3, slots: ["left", "right", "bottom", "inner"] },
  { id: "支", glyph: "支", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "歹", glyph: "歹", strokes: 4, slots: ["left", "inner"] },
  { id: "比", glyph: "比", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "爪", glyph: "爪", strokes: 4, slots: ["top", "inner"] },
  { id: "父", glyph: "父", strokes: 4, slots: ["left", "top", "bottom", "inner"] },
  { id: "爻", glyph: "爻", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "老", glyph: "老", strokes: 6, slots: ["top", "left", "inner"] },
  { id: "色", glyph: "色", strokes: 6, slots: ["right", "bottom", "inner"] },
  { id: "血", glyph: "血", strokes: 6, slots: ["left", "right", "bottom", "inner"] },
  { id: "足", glyph: "足", strokes: 7, slots: ["bottom", "inner"] },
  { id: "井", glyph: "井", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "五", glyph: "五", strokes: 4, slots: ["left", "right", "top", "bottom", "inner"] },
  { id: "主", glyph: "主", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "义", glyph: "义", strokes: 3, slots: ["left", "right", "bottom", "inner"] },
  { id: "云", glyph: "云", strokes: 4, slots: ["left", "right", "bottom", "inner"] },
  { id: "元", glyph: "元", strokes: 4, slots: ["right", "bottom", "inner"] },
  { id: "兄", glyph: "兄", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "且", glyph: "且", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "世", glyph: "世", strokes: 5, slots: ["right", "top", "bottom", "inner"] },
  { id: "东", glyph: "东", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "申", glyph: "申", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "甲", glyph: "甲", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "由", glyph: "由", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "句", glyph: "句", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "召", glyph: "召", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "史", glyph: "史", strokes: 5, slots: ["right", "inner"] },
  { id: "正", glyph: "正", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "平", glyph: "平", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "半", glyph: "半", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "出", glyph: "出", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "卯", glyph: "卯", strokes: 5, slots: ["left", "right", "inner"] },
  { id: "去", glyph: "去", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "示", glyph: "示", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "永", glyph: "永", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "玄", glyph: "玄", strokes: 5, slots: ["left", "right", "bottom", "inner"] },
  { id: "玉", glyph: "玉", strokes: 5, slots: ["right", "bottom", "inner"] },
  { id: "石", glyph: "石", strokes: 5, slots: ["left", "right", "top", "bottom", "inner"] },
];

// Deduplicate by id while preserving order
const UNIQUE_SPECS = (() => {
  const seen = new Set<string>();
  return RADICAL_SPECS.filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    return true;
  });
})();

type Vec2 = readonly [number, number];

function flattenPath(commands: readonly opentype.PathCommand[]): Vec2[][] {
  const polys: Vec2[][] = [];
  let cur: Vec2[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const finish = () => {
    if (cur.length >= 3) polys.push(cur);
    cur = [];
  };
  for (const cmd of commands) {
    if (cmd.type === "M") {
      finish();
      x = cmd.x;
      y = cmd.y;
      sx = x;
      sy = y;
      cur.push([x, y]);
    } else if (cmd.type === "L") {
      x = cmd.x;
      y = cmd.y;
      cur.push([x, y]);
    } else if (cmd.type === "Q") {
      const x0 = x;
      const y0 = y;
      for (let i = 1; i <= 8; i += 1) {
        const t = i / 8;
        const s = 1 - t;
        x = s * s * x0 + 2 * s * t * cmd.x1 + t * t * cmd.x;
        y = s * s * y0 + 2 * s * t * cmd.y1 + t * t * cmd.y;
        cur.push([x, y]);
      }
    } else if (cmd.type === "C") {
      const x0 = x;
      const y0 = y;
      for (let i = 1; i <= 10; i += 1) {
        const t = i / 10;
        const s = 1 - t;
        x = s * s * s * x0 + 3 * s * s * t * cmd.x1 + 3 * s * t * t * cmd.x2 + t * t * t * cmd.x;
        y = s * s * s * y0 + 3 * s * s * t * cmd.y1 + 3 * s * t * t * cmd.y2 + t * t * t * cmd.y;
        cur.push([x, y]);
      }
    } else if (cmd.type === "Z") {
      x = sx;
      y = sy;
      finish();
    }
  }
  finish();
  return polys;
}

/** Exact Green's theorem signed polygon area and 2D centroid. */
function polygonAreaAndCentroid(polys: readonly Vec2[][]): {
  area: number;
  cx: number;
  cy: number;
} {
  let area2 = 0;
  let cx6 = 0;
  let cy6 = 0;
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const cross = a[0] * b[1] - b[0] * a[1];
      area2 += cross;
      cx6 += (a[0] + b[0]) * cross;
      cy6 += (a[1] + b[1]) * cross;
    }
  }
  const absArea = Math.abs(area2) * 0.5;
  if (Math.abs(area2) < 1e-8) {
    return { area: 0, cx: 0.5, cy: 0.5 };
  }
  return {
    area: absArea,
    cx: cx6 / (3 * area2),
    cy: cy6 / (3 * area2),
  };
}

function main(): void {
  const fontBuf = readFileSync(FONT_PATH);
  const font = opentype.parse(
    fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength),
  );

  const records: string[] = [];
  for (const spec of UNIQUE_SPECS) {
    const glyph = font.charToGlyph(spec.glyph);
    if (!glyph || glyph.index === 0) {
      throw new Error(`Missing glyph in NotoSerifSC: ${spec.id} (${spec.glyph})`);
    }
    const rawPath = glyph.getPath(0, font.unitsPerEm, font.unitsPerEm);
    if (rawPath.commands.length === 0) {
      throw new Error(`Empty outline for ${spec.id}`);
    }

    const bb = rawPath.getBoundingBox();
    const bw = Math.max(1, bb.x2 - bb.x1);
    const bh = Math.max(1, bb.y2 - bb.y1);
    const naturalAspect = Number((bw / bh).toFixed(4));

    // Normalize commands into [0, 1]^2 unit box of the radical's own ink bbox
    const normCommands: (number | string)[] = [];
    const norm = (vx: number, vy: number): [number, number] => [
      Math.round(((vx - bb.x1) / bw) * 1000) / 1000,
      Math.round(((vy - bb.y1) / bh) * 1000) / 1000,
    ];
    for (const cmd of rawPath.commands) {
      if (cmd.type === "M" || cmd.type === "L") {
        const [x, y] = norm(cmd.x, cmd.y);
        normCommands.push(cmd.type, x, y);
      } else if (cmd.type === "Q") {
        const [x1, y1] = norm(cmd.x1, cmd.y1);
        const [x, y] = norm(cmd.x, cmd.y);
        normCommands.push("Q", x1, y1, x, y);
      } else if (cmd.type === "C") {
        const [x1, y1] = norm(cmd.x1, cmd.y1);
        const [x2, y2] = norm(cmd.x2, cmd.y2);
        const [x, y] = norm(cmd.x, cmd.y);
        normCommands.push("C", x1, y1, x2, y2, x, y);
      } else if (cmd.type === "Z") {
        normCommands.push("Z");
      }
    }

    // Compute normalized polygon area & centroid
    const normPath = new opentype.Path();
    for (let i = 0; i < normCommands.length; ) {
      const t = normCommands[i] as string;
      if (t === "M") {
        normPath.moveTo(normCommands[i + 1] as number, normCommands[i + 2] as number);
        i += 3;
      } else if (t === "L") {
        normPath.lineTo(normCommands[i + 1] as number, normCommands[i + 2] as number);
        i += 3;
      } else if (t === "Q") {
        normPath.quadTo(
          normCommands[i + 1] as number,
          normCommands[i + 2] as number,
          normCommands[i + 3] as number,
          normCommands[i + 4] as number,
        );
        i += 5;
      } else if (t === "C") {
        normPath.curveTo(
          normCommands[i + 1] as number,
          normCommands[i + 2] as number,
          normCommands[i + 3] as number,
          normCommands[i + 4] as number,
          normCommands[i + 5] as number,
          normCommands[i + 6] as number,
        );
        i += 7;
      } else {
        normPath.close();
        i += 1;
      }
    }
    const polys = flattenPath(normPath.commands);
    const { area, cx, cy } = polygonAreaAndCentroid(polys);
    const inkWeight = Number(Math.max(0.08, Math.min(0.95, area)).toFixed(4));
    const localCx = Number(Math.max(0.1, Math.min(0.9, cx)).toFixed(4));
    const localCy = Number(Math.max(0.1, Math.min(0.9, cy)).toFixed(4));

    const overrides = spec.aspectOverrides ? JSON.stringify(spec.aspectOverrides) : "{}";
    records.push(
      `  { id: ${JSON.stringify(spec.id)}, glyph: ${JSON.stringify(spec.glyph)}, strokes: ${spec.strokes}, inkWeight: ${inkWeight}, localCentroid: [${localCx}, ${localCy}], naturalAspect: ${naturalAspect}, allowedSlots: ${JSON.stringify(spec.slots)}, slotAspectOverrides: ${overrides}, path: ${JSON.stringify(normCommands)} }`,
    );
  }

  const out = `// Auto-generated from NotoSerifSC-Regular.ttf by packages/gpu-nca/scripts/build_asemic_data.ts
// Do not edit manually. Contains ${UNIQUE_SPECS.length} Songti radicals with exact Green's-theorem ink weights & centroids.

export type RadicalSlot =
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "center"
  | "inner"
  | "surround_full"
  | "surround_top"
  | "surround_bottom"
  | "surround_left"
  | "surround_tl"
  | "surround_tr"
  | "surround_bl";

export interface RadicalOutlineRecord {
  readonly id: string;
  readonly glyph: string;
  readonly strokes: number;
  readonly inkWeight: number;
  readonly localCentroid: readonly [number, number];
  readonly naturalAspect: number;
  readonly allowedSlots: readonly RadicalSlot[];
  readonly slotAspectOverrides: Partial<Record<RadicalSlot, number>>;
  /** Compact normalized [0..1]^2 opentype command stream ("M",x,y,"L",x,y,"Q",x1,y1,x,y,"C",x1,y1,x2,y2,x,y,"Z"). */
  readonly path: readonly (string | number)[];
}

export const RADICAL_OUTLINES: readonly RadicalOutlineRecord[] = [
${records.join(",\n")}
];

export const RADICAL_BY_ID: ReadonlyMap<string, RadicalOutlineRecord> = new Map(
  RADICAL_OUTLINES.map((r) => [r.id, r]),
);
`;

  writeFileSync(OUT_PATH, out, "utf8");
  console.log(`Generated ${OUT_PATH} with ${UNIQUE_SPECS.length} Songti radicals (${out.length} bytes).`);
}

main();
