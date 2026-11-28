import rdAsciiQuantize from "./shaders/rd_ascii_quantize.wgsl?raw";
import msdfWearRender from "./shaders/msdf_wear_render.wgsl?raw";
import spectralTonemap from "./shaders/spectral_tonemap.wgsl?raw";
import jfaSdf from "./shaders/jfa_sdf.wgsl?raw";
import radianceCascades from "./shaders/radiance_cascades.wgsl?raw";
import vmOpticsFusion from "./shaders/vm_optics_fusion.wgsl?raw";
import noise3d from "./shaders/noise3d.wgsl?raw";
import xuanPaperBake from "./shaders/xuan_paper_bake.wgsl?raw";
import depthStrata from "./shaders/depth_strata.wgsl?raw";
import volumetricGodrays from "./shaders/volumetric_godrays.wgsl?raw";
import acousticWear from "./shaders/acoustic_wear.wgsl?raw";
import qiGlyphOverlay from "./shaders/qi_glyph_overlay.wgsl?raw";
import glslVertex from "./shaders/glsl/fullscreen.vert?raw";
import glslQuantize from "./shaders/glsl/rd_ascii_quantize.frag?raw";
import glslRender from "./shaders/glsl/msdf_wear_render.frag?raw";
import glslDuty from "./shaders/glsl/msdf_wear_duty.frag?raw";
import guideEditorialHud from "./shaders/guide_editorial_hud.wgsl?raw";
import causalThread from "./shaders/causal_thread.wgsl?raw";
import glslEditorialVertex from "./shaders/glsl/guide_editorial_hud.vert?raw";
import glslEditorialFragment from "./shaders/glsl/guide_editorial_hud.frag?raw";

export function shaderSource(relative: string): string {
  const sources: Record<string, string> = {
    "rd_ascii_quantize.wgsl": rdAsciiQuantize,
    "msdf_wear_render.wgsl": msdfWearRender,
    "spectral_tonemap.wgsl": spectralTonemap,
    "jfa_sdf.wgsl": jfaSdf,
    "radiance_cascades.wgsl": radianceCascades,
    "vm_optics_fusion.wgsl": vmOpticsFusion,
    "noise3d.wgsl": noise3d,
    "xuan_paper_bake.wgsl": xuanPaperBake,
    "depth_strata.wgsl": depthStrata,
    "volumetric_godrays.wgsl": volumetricGodrays,
    "acoustic_wear.wgsl": acousticWear,
    "qi_glyph_overlay.wgsl": qiGlyphOverlay,
    "glsl/fullscreen.vert": glslVertex,
    "glsl/rd_ascii_quantize.frag": glslQuantize,
    "glsl/msdf_wear_render.frag": glslRender,
    "glsl/msdf_wear_duty.frag": glslDuty,
    "guide_editorial_hud.wgsl": guideEditorialHud,
    "causal_thread.wgsl": causalThread,
    "glsl/guide_editorial_hud.vert": glslEditorialVertex,
    "glsl/guide_editorial_hud.frag": glslEditorialFragment,
  };
  const source = sources[relative];
  if (source === undefined) throw new Error(`Unknown authored shader: ${relative}`);
  return source;
}

export function median3(r: number, g: number, b: number): number {
  return Math.max(Math.min(r, g), Math.min(Math.max(r, g), b));
}

export interface WearSample { readonly signedDistance: number; readonly coverage: number; readonly duty: 0 | 1 }

export function morphologicalWear(sd: number, erosion: number, fracture: number, wear: number): number {
  return sd - wear * (0.18 * erosion + 0.14 * fracture);
}

export function polaritySignedDistance(sd: number, polarity: number): number {
  const amount = Math.max(0, Math.min(1, polarity));
  return sd * (1 - 2 * amount);
}

/** Coverage is antialiasing only. Duty is a physical binary occupancy sample. */
export function sampleWornMsdf(r: number, g: number, b: number, width: number, erosion: number, fracture: number, wear: number, polarity: number): WearSample {
  const raw = median3(r, g, b) - 0.5;
  const worn = morphologicalWear(raw, erosion, fracture, wear);
  const signed = polaritySignedDistance(worn, polarity);
  return { signedDistance: signed, coverage: Math.max(0, Math.min(1, signed / Math.max(width, 1e-7) + 0.5)), duty: signed > 0 ? 1 : 0 };
}
