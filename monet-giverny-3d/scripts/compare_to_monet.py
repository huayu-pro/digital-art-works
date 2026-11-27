#!/usr/bin/env python3
"""
Side-by-side comparison and quantitative aesthetic verification against Monet originals.
Computes 4 metrics per benchmark view:
  1. Pure-black dead shadow ratio (CIE-LAB L* < 8, target < 1.5%)
  2. Color distribution match (CIE-LAB Bhattacharyya correlation >= 0.72 or mean Delta-E < 18)
  3. Digital oversaturation ratio (HSV S > 0.92, target < 2.0%)
  4. Brushstroke texture frequency energy (Laplacian variance)
"""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "references" / "manifest.json"
RAW_DIR = ROOT / "references" / "raw"
RENDERS_DIR = ROOT / "artifacts" / "renders"
OUT_DIR = ROOT / "artifacts" / "comparisons"


def load_rgb_trimmed(path: Path) -> np.ndarray:
    with Image.open(path) as im:
        rgb = np.array(im.convert("RGB"), dtype=np.uint8)
    h, w, _ = rgb.shape
    max_trim_y = max(2, int(h * 0.06))
    max_trim_x = max(2, int(w * 0.06))
    gray = rgb.mean(axis=2)
    chroma = rgb.max(axis=2).astype(np.int16) - rgb.min(axis=2).astype(np.int16)
    is_border = ((gray > 236) & (chroma < 20)) | ((gray < 12) & (chroma < 12))

    top = 0
    while top < max_trim_y and is_border[top].mean() > 0.72:
        top += 1
    bottom = h
    while (h - bottom) < max_trim_y and is_border[bottom - 1].mean() > 0.72:
        bottom -= 1
    left = 0
    while left < max_trim_x and is_border[top:bottom, left].mean() > 0.72:
        left += 1
    right = w
    while (w - right) < max_trim_x and is_border[top:bottom, right - 1].mean() > 0.72:
        right -= 1

    pad_y = max(top, int(h * 0.015))
    pad_x = max(left, int(w * 0.015))
    end_y = min(bottom, h - int(h * 0.015))
    end_x = min(right, w - int(w * 0.015))
    return rgb[pad_y:end_y, pad_x:end_x]


def srgb_to_lab_exact(rgb_u8: np.ndarray) -> np.ndarray:
    rgb = rgb_u8.astype(np.float32) / 255.0
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    m = np.array([
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ], dtype=np.float32)
    xyz = lin @ m.T
    scaled = xyz / np.array([0.95047, 1.00000, 1.08883], dtype=np.float32)
    eps = 216.0 / 24389.0
    kappa = 24389.0 / 27.0
    f = np.where(scaled > eps, np.cbrt(np.maximum(scaled, 0.0)), (kappa * scaled + 16.0) / 116.0)
    L = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def bhattacharyya_corr_lab(lab_a: np.ndarray, lab_b: np.ndarray, bins: int = 32) -> float:
    """Compute average 3-channel CIE-LAB Bhattacharyya correlation (1 - D_bhatt) in [0, 1]."""
    ranges = [(0.0, 100.0), (-80.0, 80.0), (-80.0, 80.0)]
    corrs = []
    for ch, (lo, hi) in enumerate(ranges):
        ha, _ = np.histogram(lab_a[..., ch].ravel(), bins=bins, range=(lo, hi))
        hb, _ = np.histogram(lab_b[..., ch].ravel(), bins=bins, range=(lo, hi))
        pa = ha.astype(np.float64) / max(ha.sum(), 1)
        pb = hb.astype(np.float64) / max(hb.sum(), 1)
        # Bhattacharyya coefficient sum(sqrt(pa * pb)) equals 1 - Bhattacharyya distance^2
        bc = float(np.sum(np.sqrt(pa * pb)))
        corrs.append(bc)
    return float(np.mean(corrs))


def compute_metrics(orig_rgb: np.ndarray, rend_rgb: np.ndarray) -> dict[str, float]:
    lab_orig = srgb_to_lab_exact(orig_rgb)
    lab_rend = srgb_to_lab_exact(rend_rgb)

    # 1. Pure black dead shadows (L* < 8)
    black_shadow_pct = float((lab_rend[..., 0] < 8.0).mean() * 100.0)

    # 2. Color distribution match: Bhattacharyya correlation & Delta-E between mean LAB distributions
    bhatt_corr = bhattacharyya_corr_lab(lab_orig, lab_rend, bins=32)
    mean_orig = lab_orig.mean(axis=(0, 1))
    mean_rend = lab_rend.mean(axis=(0, 1))
    delta_e_mean = float(np.linalg.norm(mean_orig - mean_rend))

    # 3. Digital oversaturation check (HSV S > 0.92)
    hsv = cv2.cvtColor(rend_rgb, cv2.COLOR_RGB2HSV)
    sat_norm = hsv[..., 1].astype(np.float32) / 255.0
    oversat_pct = float((sat_norm > 0.92).mean() * 100.0)

    # 4. Brushstroke texture frequency energy (Laplacian variance)
    gray_orig = cv2.cvtColor(orig_rgb, cv2.COLOR_RGB2GRAY)
    gray_rend = cv2.cvtColor(rend_rgb, cv2.COLOR_RGB2GRAY)
    lap_orig = float(cv2.Laplacian(gray_orig, cv2.CV_64F).var())
    lap_rend = float(cv2.Laplacian(gray_rend, cv2.CV_64F).var())

    return {
        "black_shadow_pct": round(black_shadow_pct, 3),
        "bhatt_corr": round(bhatt_corr, 4),
        "delta_e_mean": round(delta_e_mean, 2),
        "oversat_pct": round(oversat_pct, 3),
        "laplacian_var_render": round(lap_rend, 1),
        "laplacian_var_monet": round(lap_orig, 1),
        "orig_lab_mean": [round(float(x), 2) for x in mean_orig],
        "rend_lab_mean": [round(float(x), 2) for x in mean_rend],
    }


def make_comparison_plate(
    orig_rgb: np.ndarray,
    rend_rgb: np.ndarray,
    title: str,
    metrics: dict[str, float],
    out_path: Path,
) -> None:
    target_h = 640
    o_h, o_w, _ = orig_rgb.shape
    r_h, r_w, _ = rend_rgb.shape
    new_ow = max(100, int(round(o_w * (target_h / o_h))))
    new_rw = max(100, int(round(r_w * (target_h / r_h))))

    orig_pil = Image.fromarray(orig_rgb).resize((new_ow, target_h), Image.Resampling.BICUBIC)
    rend_pil = Image.fromarray(rend_rgb).resize((new_rw, target_h), Image.Resampling.BICUBIC)

    header_h = 46
    footer_h = 34
    gap = 12
    canvas_w = new_ow + gap + new_rw
    canvas_h = header_h + target_h + footer_h
    plate = Image.new("RGB", (canvas_w, canvas_h), (26, 30, 38))
    plate.paste(orig_pil, (0, header_h))
    plate.paste(rend_pil, (new_ow + gap, header_h))

    draw = ImageDraw.Draw(plate)
    draw.text((14, 14), f"MONET ORIGINAL | {title}", fill=(240, 232, 218))
    draw.text((new_ow + gap + 14, 14), "3D REAL-TIME RENDER (WebGL2)", fill=(240, 232, 218))

    summary = (
        f"Black(L*<8): {metrics['black_shadow_pct']:.2f}% (<1.5%)  |  "
        f"BhattCorr: {metrics['bhatt_corr']:.3f} (>=0.72)  |  "
        f"dE_mean: {metrics['delta_e_mean']:.2f} (<18)  |  "
        f"Oversat(S>0.92): {metrics['oversat_pct']:.2f}% (<2.0%)  |  "
        f"LapVar: {metrics['laplacian_var_render']:.0f} vs {metrics['laplacian_var_monet']:.0f}"
    )
    draw.text((14, header_h + target_h + 9), summary, fill=(205, 218, 230))
    plate.save(out_path)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--round", type=int, default=1)
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    benchmarks = [it for it in manifest["items"] if it.get("is_benchmark")]
    all_results: dict[str, dict] = {}
    all_pass = True

    print(f"\n=== MONET COMPARISON ROUND {args.round} ===")
    for item in benchmarks:
        key = item["benchmark_key"]
        orig_path = RAW_DIR / item["filename"]
        rend_path = RENDERS_DIR / f"{key}.png"
        if not rend_path.exists():
            raise FileNotFoundError(f"Missing render: {rend_path}")

        orig_rgb = load_rgb_trimmed(orig_path)
        rend_rgb = np.array(Image.open(rend_path).convert("RGB"), dtype=np.uint8)
        metrics = compute_metrics(orig_rgb, rend_rgb)

        pass_black = metrics["black_shadow_pct"] < 1.5
        pass_color = (metrics["bhatt_corr"] >= 0.72) or (metrics["delta_e_mean"] < 18.0)
        pass_sat = metrics["oversat_pct"] < 2.0
        pass_lap = 25.0 <= metrics["laplacian_var_render"] <= 1400.0
        passed = pass_black and pass_color and pass_sat and pass_lap
        if not passed:
            all_pass = False

        out_plate = OUT_DIR / f"round_{args.round}_{key}.png"
        make_comparison_plate(orig_rgb, rend_rgb, item["filename"], metrics, out_plate)

        all_results[key] = {
            "benchmark": item["filename"],
            "passed": passed,
            "metrics": metrics,
        }
        status = "PASS" if passed else "FAIL"
        print(
            f"  [{status}] {key:22s} | "
            f"L*<8={metrics['black_shadow_pct']:5.2f}% | "
            f"Bhatt={metrics['bhatt_corr']:.3f} | "
            f"dE={metrics['delta_e_mean']:5.2f} | "
            f"S>0.92={metrics['oversat_pct']:5.2f}% | "
            f"Lap={metrics['laplacian_var_render']:6.1f} (Monet={metrics['laplacian_var_monet']:6.1f})"
        )

    with open(OUT_DIR / f"round_{args.round}_metrics.json", "w", encoding="utf-8") as f:
        json.dump(all_results, f, indent=2, ensure_ascii=False)
    print(f"Saved comparison plates to {OUT_DIR} (round {args.round}, all_pass={all_pass})")


if __name__ == "__main__":
    main()
