#!/usr/bin/env python3
"""
Extract Monet's real painterly DNA from ./references/raw/ using ./references/manifest.json:
1. Per-era CIE-LAB palettes (shadow/midtone/highlight clusters, lab_mean, lab_std) & per-zone stats -> public/assets/extracted/palettes.json
2. Per-era 32^3 unwrapped 1024x32 3D LUTs via Soft Gamut Projection + Reinhard LAB Pull -> public/assets/extracted/luts/{era}.png
3. Real brushstroke 4x4 atlas (1024x1024) + impasto bump map -> public/assets/extracted/brushes/monet_brush_{atlas,bump}.png
4. Seamless 512x512 linen canvas weave + tangent normal map via 2D FFT bandpass -> public/assets/extracted/canvas/linen_{weave,normal}.png
"""

import json
import math
import os
import shutil
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from sklearn.cluster import MiniBatchKMeans

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "references" / "manifest.json"
RAW_DIR = ROOT / "references" / "raw"
CLASSIFIED_DIR = ROOT / "references" / "classified"
OUT_DIR = ROOT / "public" / "assets" / "extracted"

ERAS = ["morning_1899", "summer_1900", "sunset_orangerie", "late_1918"]
ZONES = ["water_bridge", "water_lilies", "clos_normand", "house", "willows", "other"]


def load_rgb_trimmed(path: Path) -> np.ndarray:
    """Load an image as uint8 RGB and strip white/near-black scanner margins."""
    with Image.open(path) as im:
        rgb = np.array(im.convert("RGB"), dtype=np.uint8)

    h, w, _ = rgb.shape
    # Detect white/neutral scanner frame borders along outer up to 6%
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

    # Always trim at least 1.5% on low-res scans to ensure no edge JPEG ringing
    pad_y = max(top, int(h * 0.015))
    pad_x = max(left, int(w * 0.015))
    end_y = min(bottom, h - int(h * 0.015))
    end_x = min(right, w - int(w * 0.015))
    if end_y - pad_y > 32 and end_x - pad_x > 32:
        return rgb[pad_y:end_y, pad_x:end_x]
    return rgb


def srgb_to_lab(rgb_float01: np.ndarray) -> np.ndarray:
    """Exact sRGB [0,1] -> CIE-LAB (D65, L* in [0,100], a*,b* in ~[-128,127])."""
    rgb = np.clip(rgb_float01, 0.0, 1.0).astype(np.float32)
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)

    # sRGB D65 -> XYZ
    m = np.array([
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ], dtype=np.float32)
    xyz = linear @ m.T

    # Normalize by D65 white point
    xyz_ref = np.array([0.95047, 1.00000, 1.08883], dtype=np.float32)
    scaled = xyz / xyz_ref

    eps = 216.0 / 24389.0
    kappa = 24389.0 / 27.0
    f = np.where(scaled > eps, np.cbrt(np.maximum(scaled, 0.0)), (kappa * scaled + 16.0) / 116.0)

    L = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def lab_to_srgb(lab: np.ndarray) -> np.ndarray:
    """CIE-LAB (D65) -> sRGB [0,1] with soft chroma compression if outside sRGB gamut."""
    L = lab[..., 0]
    a = lab[..., 1]
    b = lab[..., 2]

    def lab_to_lin_rgb(L_in: np.ndarray, a_in: np.ndarray, b_in: np.ndarray) -> np.ndarray:
        fy = (L_in + 16.0) / 116.0
        fx = a_in / 500.0 + fy
        fz = fy - b_in / 200.0

        eps = 216.0 / 24389.0
        kappa = 24389.0 / 27.0
        xr = np.where(fx ** 3 > eps, fx ** 3, (116.0 * fx - 16.0) / kappa)
        yr = np.where(L_in > kappa * eps, ((L_in + 16.0) / 116.0) ** 3, L_in / kappa)
        zr = np.where(fz ** 3 > eps, fz ** 3, (116.0 * fz - 16.0) / kappa)

        xyz = np.stack([xr * 0.95047, yr * 1.00000, zr * 1.08883], axis=-1)
        m_inv = np.array([
            [3.2404542, -1.5371385, -0.4985314],
            [-0.9692660, 1.8760108, 0.0415560],
            [0.0556434, -0.2040259, 1.0572252],
        ], dtype=np.float32)
        return xyz @ m_inv.T

    lin = lab_to_lin_rgb(L, a, b)
    # Soft chroma pull back inside [0, 1] linear sRGB to preserve hue without clipping distortion
    out_of_gamut = (lin.min(axis=-1) < 0.0) | (lin.max(axis=-1) > 1.0)
    if np.any(out_of_gamut):
        lo = np.zeros(L.shape, dtype=np.float32)
        hi = np.ones(L.shape, dtype=np.float32)
        for _ in range(10):
            mid = 0.5 * (lo + hi)
            test_lin = lab_to_lin_rgb(L, a * mid, b * mid)
            ok = (test_lin.min(axis=-1) >= -1e-4) & (test_lin.max(axis=-1) <= 1.0 + 1e-4)
            lo = np.where(ok, mid, lo)
            hi = np.where(ok, hi, mid)
        scale = np.where(out_of_gamut, lo, 1.0)
        lin = lab_to_lin_rgb(L, a * scale, b * scale)

    lin = np.clip(lin, 0.0, 1.0)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * (lin ** (1.0 / 2.4)) - 0.055)
    return np.clip(srgb, 0.0, 1.0).astype(np.float32)


def lab_to_hex(lab_vec: np.ndarray) -> tuple[str, list[int]]:
    rgb01 = lab_to_srgb(lab_vec.reshape(1, 1, 3)).reshape(3)
    rgb255 = np.clip(np.round(rgb01 * 255.0), 0, 255).astype(int).tolist()
    return f"#{rgb255[0]:02x}{rgb255[1]:02x}{rgb255[2]:02x}", rgb255


def sample_pixels_balanced(images: list[np.ndarray], total_samples: int = 120000, seed: int = 42) -> np.ndarray:
    rng = np.random.default_rng(seed)
    per_img = max(5000, total_samples // max(1, len(images)))
    chunks = []
    for img in images:
        flat = img.reshape(-1, 3)
        # Filter out pure neutral frame/black artifacts if any remain
        luma = flat.mean(axis=1)
        chroma = flat.max(axis=1).astype(np.int16) - flat.min(axis=1).astype(np.int16)
        valid = ~(((luma > 246) & (chroma < 8)) | ((luma < 10) & (chroma < 8)))
        pool = flat[valid] if valid.sum() > 1000 else flat
        idx = rng.integers(0, len(pool), size=min(per_img, len(pool)))
        chunks.append(pool[idx])
    return np.concatenate(chunks, axis=0)


def extract_palettes_and_luts(manifest_items: list[dict[str, Any]]) -> dict[str, Any]:
    rng = np.random.default_rng(42)
    era_images: dict[str, list[np.ndarray]] = {e: [] for e in ERAS}
    zone_images: dict[str, list[np.ndarray]] = {z: [] for z in ZONES}

    # Rebuild classified symlinks/copies cleanly
    if CLASSIFIED_DIR.exists():
        shutil.rmtree(CLASSIFIED_DIR)
    for e in ERAS:
        (CLASSIFIED_DIR / e).mkdir(parents=True, exist_ok=True)

    for item in manifest_items:
        if item.get("exclude_from_extraction", False):
            continue
        src_path = RAW_DIR / item["filename"]
        if not src_path.exists():
            raise FileNotFoundError(f"Missing raw painting: {src_path}")

        rgb = load_rgb_trimmed(src_path)
        era = item["era"]
        zone = item["zone"]
        if era in era_images:
            era_images[era].append(rgb)
            # Symlink into references/classified/{era}/
            dst = CLASSIFIED_DIR / era / item["filename"]
            if not dst.exists():
                os.symlink(os.path.relpath(src_path, dst.parent), dst)
        if zone in zone_images:
            zone_images[zone].append(rgb)

    palettes: dict[str, Any] = {"eras": {}, "zones": {}}
    (OUT_DIR / "luts").mkdir(parents=True, exist_ok=True)

    for era in ERAS:
        imgs = era_images[era]
        if not imgs:
            raise RuntimeError(f"No paintings assigned to era {era}")

        samples_u8 = sample_pixels_balanced(imgs, total_samples=140000, seed=42)
        samples_lab = srgb_to_lab(samples_u8.astype(np.float32) / 255.0)

        kmeans = MiniBatchKMeans(n_clusters=12, random_state=42, batch_size=4096, n_init=5)
        labels = kmeans.fit_predict(samples_lab)
        centers = kmeans.cluster_centers_
        counts = np.bincount(labels, minlength=12).astype(np.float64)
        weights = counts / counts.sum()

        # Sort clusters ascending by L*
        order = np.argsort(centers[:, 0])
        centers = centers[order]
        weights = weights[order]

        def serialize_cluster(idx: int) -> dict[str, Any]:
            lab_v = centers[idx].copy()
            # Ensure authentic Monet shadow chroma: never pure black/achromatic gray
            if lab_v[0] < 14.0:
                lab_v[0] = 14.0
            chroma = math.hypot(float(lab_v[1]), float(lab_v[2]))
            if idx < 3 and chroma < 6.0:
                # Gently shift towards cobalt-violet shadow axis if a cluster was near-neutral
                lab_v[1] += 3.5
                lab_v[2] -= 7.5
            hx, rgb255 = lab_to_hex(lab_v)
            return {
                "hex": hx,
                "rgb": rgb255,
                "lab": [round(float(x), 3) for x in lab_v],
                "weight": round(float(weights[idx]), 4),
            }

        all_clusters = [serialize_cluster(i) for i in range(12)]
        shadow_colors = all_clusters[:3]       # lowest ~20-25% L*
        midtone_colors = all_clusters[3:9]     # 20%-75% L*
        highlight_colors = all_clusters[9:12]  # highest 25% L*

        lab_mean = samples_lab.mean(axis=0)
        lab_std = samples_lab.std(axis=0)

        # Pick authentic atmospheric colors for era lighting/sky/water from clusters
        # Sky: highest b* blue (most negative b*) among midtone/highlight
        sky_cand = sorted(all_clusters[4:], key=lambda c: c["lab"][2] - 0.12 * c["lab"][0])[0]
        # Horizon / Sun highlight: brightest warm cluster
        sun_cand = sorted(highlight_colors, key=lambda c: c["lab"][0] + 0.35 * c["lab"][2], reverse=True)[0]
        # Water deep: coolest shadow/low-midtone blue-green
        water_deep_cand = sorted(all_clusters[:6], key=lambda c: c["lab"][2] + 0.25 * c["lab"][1])[0]

        palettes["eras"][era] = {
            "painting_count": len(imgs),
            "shadow_colors": shadow_colors,
            "midtone_colors": midtone_colors,
            "highlight_colors": highlight_colors,
            "all_clusters": all_clusters,
            "lab_mean": [round(float(x), 4) for x in lab_mean],
            "lab_std": [round(float(x), 4) for x in lab_std],
            "atmosphere": {
                "sky_hex": sky_cand["hex"],
                "sun_hex": sun_cand["hex"],
                "water_deep_hex": water_deep_cand["hex"],
            },
        }

        # Build 32^3 3D LUT using Soft Gamut Projection + Reinhard LAB Pull
        build_monet_3d_lut(era, samples_lab, lab_mean, lab_std, OUT_DIR / "luts" / f"{era}.png", rng)

    # Per-zone palette summary (including water_bridge derived from water_lilies + willows if empty)
    for zone in ZONES:
        imgs = zone_images[zone]
        derived_from = None
        if not imgs and zone == "water_bridge":
            imgs = zone_images["water_lilies"] + zone_images["willows"]
            derived_from = ["water_lilies", "willows"]
        samples_u8 = sample_pixels_balanced(imgs, total_samples=60000, seed=101)
        samples_lab = srgb_to_lab(samples_u8.astype(np.float32) / 255.0)
        mean_lab = samples_lab.mean(axis=0)
        std_lab = samples_lab.std(axis=0)
        hx, rgb255 = lab_to_hex(mean_lab)
        zone_entry: dict[str, Any] = {
            "painting_count": len(zone_images[zone]),
            "mean_hex": hx,
            "mean_rgb": rgb255,
            "lab_mean": [round(float(x), 4) for x in mean_lab],
            "lab_std": [round(float(x), 4) for x in std_lab],
        }
        if derived_from:
            zone_entry["derived_from"] = derived_from
        palettes["zones"][zone] = zone_entry

    with open(OUT_DIR / "palettes.json", "w", encoding="utf-8") as f:
        json.dump(palettes, f, indent=2, ensure_ascii=False)
    return palettes


def build_monet_3d_lut(
    era: str,
    samples_lab: np.ndarray,
    era_mean: np.ndarray,
    era_std: np.ndarray,
    out_path: Path,
    rng: np.random.Generator,
) -> None:
    """
    Create a 1024x32 unwrapped 32^3 3D LUT:
    PNG layout: width = 32 * 32 = 1024 (col = b_idx * 32 + r_idx), height = 32 (row = g_idx).
    Uses Soft Gamut Projection toward real Monet pigment cloud + Reinhard LAB Pull, blended at 0.65.
    """
    n = 32
    idx = np.linspace(0.0, 1.0, n, dtype=np.float32)
    # Grid indexing: g (height), b (tile), r (within tile)
    g_grid, b_grid, r_grid = np.meshgrid(idx, idx, idx, indexing="ij")
    identity_rgb = np.stack([r_grid, g_grid, b_grid], axis=-1).reshape(-1, 3)
    identity_lab = srgb_to_lab(identity_rgb)

    # 1. Reinhard LAB Pull (with gentle range preservation)
    # Identity cube mean/std in LAB (~[53, 0, 0], ~[27, 45, 45])
    cube_mean = identity_lab.mean(axis=0)
    cube_std = np.maximum(identity_lab.std(axis=0), 1e-4)

    # Damped std ratio prevents crushing contrast or blowing highlights
    std_ratio = np.clip(era_std / cube_std, 0.45, 0.92)
    reinhard_lab = (identity_lab - cube_mean) * std_ratio + era_mean

    # 2. Soft Gamut Projection onto empirical Monet pigment cloud
    # Build KDTree in scaled LAB (L weighted 0.55 so chrominance matches smoothly across lightness)
    sub_idx = rng.choice(len(samples_lab), size=min(30000, len(samples_lab)), replace=False)
    cloud = samples_lab[sub_idx]
    weights = np.array([0.55, 1.0, 1.0], dtype=np.float32)
    tree = cKDTree(cloud * weights)

    dists, nn_indices = tree.query(identity_lab * weights, k=16)
    # Gaussian kernel weights over top-16 nearest Monet pigments
    sigma = 14.0
    w_k = np.exp(-0.5 * (dists / sigma) ** 2)
    w_k /= np.maximum(w_k.sum(axis=1, keepdims=True), 1e-6)
    gamut_target_lab = np.sum(cloud[nn_indices] * w_k[..., None], axis=1)

    # Pull out-of-gamut (distant) colors stronger toward Monet's oil pigment cloud,
    # while preserving delicate luminance steps from identity_lab
    d_min = dists[:, 0:1]
    gamut_pull = np.clip((d_min - 4.0) / 36.0, 0.25, 0.85)
    projected_ab = identity_lab[:, 1:3] * (1.0 - gamut_pull) + gamut_target_lab[:, 1:3] * gamut_pull
    projected_L = 0.72 * reinhard_lab[:, 0:1] + 0.28 * gamut_target_lab[:, 0:1]
    projected_lab = np.concatenate([projected_L, projected_ab], axis=1)

    # 3. Mix factor 0.65 toward Monet pigment distribution (per playbook spec)
    final_lab = 0.35 * identity_lab + 0.65 * projected_lab

    # Lift pure black shadow corner slightly into cool Monet shadow tint (never #000000)
    shadow_mask = np.clip(1.0 - identity_lab[:, 0] / 18.0, 0.0, 1.0)
    shadow_target = samples_lab[samples_lab[:, 0] < np.percentile(samples_lab[:, 0], 15)].mean(axis=0)
    final_lab[:, 0] = np.maximum(final_lab[:, 0], 7.0 * shadow_mask)
    final_lab[:, 1] += shadow_mask * (shadow_target[1] - final_lab[:, 1]) * 0.45
    final_lab[:, 2] += shadow_mask * (shadow_target[2] - final_lab[:, 2]) * 0.45

    final_srgb = lab_to_srgb(final_lab).reshape(n, n, n, 3)  # (g, b, r, 3)
    # Reshape to (height=32 [g], width=1024 [b*32 + r], 3)
    lut_img = final_srgb.reshape(n, n * n, 3)
    lut_u8 = np.clip(np.round(lut_img * 255.0), 0, 255).astype(np.uint8)
    Image.fromarray(lut_u8, mode="RGB").save(out_path)
    print(f"[LUT] Saved {out_path.name} ({lut_u8.shape[1]}x{lut_u8.shape[0]})")


def extract_brush_atlas() -> None:
    """
    Extract 16 authentic Monet directional brushstroke patches (4x4 grid, 1024x1024)
    using Sobel structure tensor coherence & directional filtering.
    Generates monet_brush_atlas.png (RGBA) and monet_brush_bump.png (L).
    """
    (OUT_DIR / "brushes").mkdir(parents=True, exist_ok=True)
    cell = 256
    atlas_rgba = np.zeros((cell * 4, cell * 4, 4), dtype=np.uint8)
    atlas_bump = np.zeros((cell * 4, cell * 4), dtype=np.uint8)

    # Source paintings curated per category (prioritizing high-resolution & crisp impasto scans)
    sources = {
        "water": [
            ("Seascape_Pourville_(1881)_Claude_Monet_–_Collection_Simonow_(W662).jpg", 0.0),
            ("Chaumière_normande_(1885)_de_Claude_Monet_(W_1023)_-_Kunsthaus_Zurich.jpg", 0.0),
            ("Vétheuil,_après-midi_d'automne_(1901)_Claude_Monet_(W1642).jpg", 0.0),
            ("Nymphéas_(1903)_Claude_Monet_-_Musée_Marmottan_Monet_(W_1661).jpg", 0.0),
        ],
        "willow": [
            ("Claude_Monet_-_Woman_with_a_Parasol_-_Madame_Monet_and_Her_Son_-_Google_Art_Project.jpg", math.pi / 2),
            ("Les_Tilleuls_à_Poissy.png", math.pi / 2),
            ("Claude_Monet_023.jpg", math.pi / 2),
            ("MONET_CLAUDE_-_Nymphéas_(1916-1919)_-_Musée_Marmottan_Monet.jpg", math.pi / 2),
        ],
        "floral": [
            ("Clématites_(1887)_Claude_Monet_(W_1145).jpg", None),
            ("Azalées_blanches_en_pot_(1885)_Claude_Monet_(W_929).jpg", None),
            ("Chrysanthèmes_(1897)_Claude_Monet_(W_1498).jpg", None),
            ("Les_Tilleuls_à_Poissy.png", None),
        ],
        "sky_foliage": [
            ("Claude_Monet_-_Woman_with_a_Parasol_-_Madame_Monet_and_Her_Son_-_Google_Art_Project.jpg", None),
            ("Branche_de_citronnier_(1884)_Claude_Monet_(W_923).jpg", None),
            ("Clématites_(1887)_Claude_Monet_(W_1145).jpg", None),
            ("Chaumière_normande_(1885)_de_Claude_Monet_(W_1023)_-_Kunsthaus_Zurich.jpg", None),
        ],
    }

    categories = ["water", "willow", "floral", "sky_foliage"]
    yy, xx = np.mgrid[0:cell, 0:cell].astype(np.float32)
    nx = (xx - cell * 0.5) / (cell * 0.5)
    ny = (yy - cell * 0.5) / (cell * 0.5)

    for row_idx, cat in enumerate(categories):
        for col_idx, (fname, target_theta) in enumerate(sources[cat]):
            rgb = load_rgb_trimmed(RAW_DIR / fname)
            h, w, _ = rgb.shape
            gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0

            # Adaptive patch size proportional to image scale (~8-14% of short edge)
            short_edge = min(h, w)
            patch_sz = int(np.clip(short_edge * (0.09 if short_edge > 1500 else 0.16), 72, 320))

            # Compute structure tensor on image
            gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
            gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
            k_sigma = max(5, (patch_sz // 6) | 1)
            E = cv2.GaussianBlur(gx * gx, (k_sigma, k_sigma), 0)
            F = cv2.GaussianBlur(gx * gy, (k_sigma, k_sigma), 0)
            G = cv2.GaussianBlur(gy * gy, (k_sigma, k_sigma), 0)

            coherence = np.sqrt((E - G) ** 2 + 4.0 * F * F) / (E + G + 1e-5)
            grad_mag = np.sqrt(gx * gx + gy * gy)
            theta_grad = 0.5 * np.arctan2(2.0 * F, E - G)
            theta_stroke = theta_grad + math.pi / 2.0

            # Scan candidate grid for highest stroke quality
            step = max(12, patch_sz // 4)
            best_score = -1.0
            best_box = (0, 0, patch_sz)
            best_angle = 0.0

            # Keep away from very edges
            margin_y = max(4, int(h * 0.06))
            margin_x = max(4, int(w * 0.06))
            for y0 in range(margin_y, max(margin_y + 1, h - margin_y - patch_sz), step):
                for x0 in range(margin_x, max(margin_x + 1, w - margin_x - patch_sz), step):
                    coh_p = coherence[y0:y0 + patch_sz, x0:x0 + patch_sz]
                    mag_p = grad_mag[y0:y0 + patch_sz, x0:x0 + patch_sz]
                    g_p = gray[y0:y0 + patch_sz, x0:x0 + patch_sz]
                    mean_coh = float(coh_p.mean())
                    mean_mag = float(mag_p.mean())
                    # Avoid blown-out white or deep black regions
                    mid_score = 1.0 - abs(float(g_p.mean()) - 0.55) * 1.4
                    if target_theta is not None:
                        # Measure alignment of dominant stroke angle to target_theta
                        ang_p = theta_stroke[y0:y0 + patch_sz, x0:x0 + patch_sz]
                        align = float(np.mean(np.abs(np.cos(ang_p - target_theta))))
                        score = mean_coh * (0.4 + 2.5 * mean_mag) * (0.3 + align ** 2) * max(0.2, mid_score)
                    else:
                        score = mean_coh * (0.4 + 2.8 * mean_mag) * max(0.2, mid_score)
                        # Slight preference for col_idx diversity via spatial offset
                        score *= (0.9 + 0.1 * ((x0 + y0 + col_idx * 37) % 5) / 4.0)

                    # Encourage spatial diversity across columns from the same painting
                    if col_idx > 0 and abs(x0 - w * (col_idx * 0.25)) < w * 0.3:
                        score *= 1.08

                    if score > best_score:
                        best_score = score
                        best_box = (x0, y0, patch_sz)
                        # Dominant stroke angle inside winning patch
                        ep = float(E[y0:y0 + patch_sz, x0:x0 + patch_sz].mean())
                        fp = float(F[y0:y0 + patch_sz, x0:x0 + patch_sz].mean())
                        gp = float(G[y0:y0 + patch_sz, x0:x0 + patch_sz].mean())
                        best_angle = 0.5 * math.atan2(2.0 * fp, ep - gp) + math.pi / 2.0

            x0, y0, psz = best_box
            # Extract slightly larger patch so rotation doesn't introduce border artifacts
            pad = psz // 4
            cy = y0 + psz // 2
            cx = x0 + psz // 2
            y1 = max(0, cy - psz // 2 - pad)
            y2 = min(h, cy + psz // 2 + pad)
            x1 = max(0, cx - psz // 2 - pad)
            x2 = min(w, cx + psz // 2 + pad)
            sub_gray = gray[y1:y2, x1:x2]

            # Rotate so the stroke axis aligns canonically: horizontal for water/floral/sky, vertical for willow
            desired = (math.pi / 2.0) if cat == "willow" else 0.0
            rot_rad = desired - best_angle
            # Wrap to [-pi/2, pi/2]
            while rot_rad > math.pi / 2.0:
                rot_rad -= math.pi
            while rot_rad < -math.pi / 2.0:
                rot_rad += math.pi
            rot_deg = math.degrees(rot_rad)
            M = cv2.getRotationMatrix2D((sub_gray.shape[1] * 0.5, sub_gray.shape[0] * 0.5), -rot_deg, 1.0)
            rotated = cv2.warpAffine(sub_gray, M, (sub_gray.shape[1], sub_gray.shape[0]), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)

            # Center crop psz x psz and resize to 256x256
            rh, rw = rotated.shape
            sy = max(0, (rh - psz) // 2)
            sx = max(0, (rw - psz) // 2)
            crop = rotated[sy:sy + psz, sx:sx + psz]
            patch = cv2.resize(crop, (cell, cell), interpolation=cv2.INTER_CUBIC)

            # High-pass + directional bristle filament extraction
            low_freq = cv2.GaussianBlur(patch, (35, 35), 0)
            detail = patch - low_freq
            # Normalize detail cleanly
            d_std = max(float(detail.std()), 1e-4)
            bristle = np.clip(0.5 + detail / (4.2 * d_std), 0.0, 1.0)

            # Procedural tapered bristle mask (elliptical core + longitudinal bristle forks, ZERO hard box edges)
            if cat == "willow":
                rx, ry = 0.42, 0.88
                freq_mask = cv2.GaussianBlur(bristle, (3, 17), 0)
                tip_noise = np.interp(nx, np.linspace(-1, 1, cell), np.mean(bristle, axis=0))
                dist = np.sqrt((nx / rx) ** 2 + (ny / ry) ** 2)
                edge_fray = (bristle - 0.5) * 0.55 + (freq_mask - 0.5) * 0.45 + (tip_noise - 0.5) * 0.25
            elif cat == "floral":
                rx, ry = 0.68, 0.64
                freq_mask = cv2.GaussianBlur(bristle, (7, 7), 0)
                dist = np.sqrt((nx / rx) ** 2 + (ny / ry) ** 2)
                edge_fray = (bristle - 0.5) * 0.50 + (freq_mask - 0.5) * 0.35
            else:
                rx, ry = 0.84, 0.50
                freq_mask = cv2.GaussianBlur(bristle, (17, 3), 0)
                tip_noise = np.interp(ny, np.linspace(-1, 1, cell), np.mean(bristle, axis=1))
                dist = np.sqrt((nx / rx) ** 2 + (ny / ry) ** 2)
                edge_fray = (bristle - 0.5) * 0.55 + (freq_mask - 0.5) * 0.45 + (tip_noise - 0.5) * 0.25

            # Strict radial guard so outer 10% of tile is guaranteed alpha = 0 (zero edge bleeding!)
            radial_r = np.sqrt(nx * nx + ny * ny)
            outer_guard = np.clip((0.92 - radial_r) / 0.16, 0.0, 1.0)
            outer_guard = outer_guard * outer_guard * (3.0 - 2.0 * outer_guard)

            raw_alpha = np.clip((0.88 - dist + edge_fray * 0.65) / 0.36, 0.0, 1.0)
            alpha = raw_alpha * outer_guard

            # Luminance texture (kept in 0.72..1.0 range so color splats preserve true Monet pigments while showing bristle texture!)
            lum = np.clip(0.84 + (bristle - 0.5) * 0.32, 0.68, 1.0)
            # Slight warm ivory cream tint modulation so RGB doesn't look sterile
            rgb_cell = np.stack([
                np.clip(lum * 255.0, 0, 255),
                np.clip(lum * 253.0, 0, 255),
                np.clip(lum * 249.0, 0, 255),
            ], axis=-1).astype(np.uint8)
            alpha_u8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)

            # Impasto bump height: thick center ridge + fine bristle ridges, fading smoothly to 0 at boundary
            bump_val = alpha * np.clip(0.55 + (bristle - 0.5) * 0.90, 0.0, 1.0)
            bump_u8 = np.clip(np.round(bump_val * 255.0), 0, 255).astype(np.uint8)

            y_dst = row_idx * cell
            x_dst = col_idx * cell
            atlas_rgba[y_dst:y_dst + cell, x_dst:x_dst + cell, :3] = rgb_cell
            atlas_rgba[y_dst:y_dst + cell, x_dst:x_dst + cell, 3] = alpha_u8
            atlas_bump[y_dst:y_dst + cell, x_dst:x_dst + cell] = bump_u8

    Image.fromarray(atlas_rgba, mode="RGBA").save(OUT_DIR / "brushes" / "monet_brush_atlas.png")
    Image.fromarray(atlas_bump, mode="L").save(OUT_DIR / "brushes" / "monet_brush_bump.png")
    print("[BRUSH] Saved monet_brush_atlas.png (1024x1024 RGBA) and monet_brush_bump.png (1024x1024 L)")


def extract_linen_canvas() -> None:
    """
    Extract seamless 512x512 linen weave & tangent-space normal map from flat regions of ultra-HD Monet canvases
    via 2D FFT bandpass filtering and seamless offset crossfade blending.
    """
    (OUT_DIR / "canvas").mkdir(parents=True, exist_ok=True)
    # Highest-resolution canvases where bare/thinly-painted linen weave is clearly visible
    hd_files = [
        "Claude_Monet_-_Woman_with_a_Parasol_-_Madame_Monet_and_Her_Son_-_Google_Art_Project.jpg",
        "Branche_de_citronnier_(1884)_Claude_Monet_(W_923).jpg",
    ]
    tile_sz = 512
    accum_weave = np.zeros((tile_sz, tile_sz), dtype=np.float64)
    used = 0

    for fname in hd_files:
        rgb = load_rgb_trimmed(RAW_DIR / fname)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float64) / 255.0
        h, w = gray.shape

        # Find a 768x768 region with minimum low-frequency paint variation (flat sky/background)
        patch_sz = min(768, h // 2, w // 2)
        best_var = 1e9
        best_patch = None
        step = patch_sz // 3
        for y in range(int(h * 0.05), h - int(h * 0.05) - patch_sz, step):
            for x in range(int(w * 0.05), w - int(w * 0.05) - patch_sz, step):
                p = gray[y:y + patch_sz, x:x + patch_sz]
                # Low-frequency variance vs high-frequency weave energy
                p_low = cv2.GaussianBlur(p, (21, 21), 0)
                low_var = float(p_low.std())
                high_std = float((p - p_low).std())
                score = low_var / max(high_std, 1e-4)
                if 0.15 < float(p.mean()) < 0.90 and score < best_var:
                    best_var = score
                    best_patch = p

        if best_patch is None:
            continue

        # Crop/resize slightly if needed, preserving weave period near 512
        sub = best_patch[:tile_sz, :tile_sz] if best_patch.shape[0] >= tile_sz else cv2.resize(best_patch, (tile_sz, tile_sz))

        # 2D FFT bandpass filter isolating linen warp & weft frequency band
        F = np.fft.fftshift(np.fft.fft2(sub - sub.mean()))
        fy = np.fft.fftshift(np.fft.fftfreq(tile_sz))[:, None]
        fx = np.fft.fftshift(np.fft.fftfreq(tile_sz))[None, :]
        freq_r = np.sqrt(fx * fx + fy * fy)

        # Bandpass: drop macro shading (< 0.05 cyc/px) and JPEG micro-noise (> 0.38 cyc/px)
        band = np.exp(-0.5 * ((freq_r - 0.16) / 0.085) ** 2)
        # Emphasize horizontal/vertical axis linen weave harmonics gently
        axis_boost = 1.0 + 0.55 * np.exp(-0.5 * (np.minimum(np.abs(fx), np.abs(fy)) / 0.025) ** 2)
        filtered = np.real(np.fft.ifft2(np.fft.ifftshift(F * band * axis_boost)))

        # Exact C-infinity variance-preserving 4-quadrant periodic overlap-add (ZERO seams!)
        yy, xx = np.mgrid[0:tile_sz, 0:tile_sz].astype(np.float64)
        u = math.pi * xx / tile_sz
        v = math.pi * yy / tile_sz
        sin_u2 = np.sin(u) ** 2
        cos_u2 = np.cos(u) ** 2
        sin_v2 = np.sin(v) ** 2
        cos_v2 = np.cos(v) ** 2

        w00 = sin_u2 * sin_v2
        w10 = cos_u2 * sin_v2
        w01 = sin_u2 * cos_v2
        w11 = cos_u2 * cos_v2
        norm_w = np.sqrt(w00 * w00 + w10 * w10 + w01 * w01 + w11 * w11 + 1e-12)

        f00 = filtered
        f10 = np.roll(filtered, tile_sz // 2, axis=1)
        f01 = np.roll(filtered, tile_sz // 2, axis=0)
        f11 = np.roll(np.roll(filtered, tile_sz // 2, axis=0), tile_sz // 2, axis=1)
        seamless = (w00 * f00 + w10 * f10 + w01 * f01 + w11 * f11) / norm_w

        s_std = max(float(seamless.std()), 1e-6)
        accum_weave += seamless / s_std
        used += 1

    weave = accum_weave / max(1, used)
    weave_norm = np.clip(0.5 + weave * 0.16, 0.0, 1.0)
    weave_u8 = np.clip(np.round(weave_norm * 255.0), 0, 255).astype(np.uint8)
    Image.fromarray(weave_u8, mode="L").save(OUT_DIR / "canvas" / "linen_weave.png")

    # Compute seamless tangent-space normal map via cyclic finite differences
    h_field = weave_norm.astype(np.float32) * 2.2
    dx = (np.roll(h_field, -1, axis=1) - np.roll(h_field, 1, axis=1)) * 0.5
    dy = (np.roll(h_field, -1, axis=0) - np.roll(h_field, 1, axis=0)) * 0.5
    nx_n = -dx
    ny_n = -dy
    nz_n = np.ones_like(h_field)
    inv_len = 1.0 / np.sqrt(nx_n * nx_n + ny_n * ny_n + nz_n * nz_n + 1e-8)
    normal_rgb = np.stack([
        (nx_n * inv_len * 0.5 + 0.5) * 255.0,
        (ny_n * inv_len * 0.5 + 0.5) * 255.0,
        (nz_n * inv_len * 0.5 + 0.5) * 255.0,
    ], axis=-1)
    normal_u8 = np.clip(np.round(normal_rgb), 0, 255).astype(np.uint8)
    Image.fromarray(normal_u8, mode="RGB").save(OUT_DIR / "canvas" / "linen_normal.png")
    print("[CANVAS] Saved linen_weave.png and linen_normal.png (512x512 seamless)")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    palettes = extract_palettes_and_luts(manifest["items"])
    extract_brush_atlas()
    extract_linen_canvas()

    print("\n=== ERA SHADOW COLORS VERIFICATION ===")
    for era, info in palettes["eras"].items():
        shadows = [f"{c['hex']} (L*={c['lab'][0]:.1f}, a*={c['lab'][1]:.1f}, b*={c['lab'][2]:.1f})" for c in info["shadow_colors"]]
        print(f"  {era}: {shadows}")
    print("\n=== ZONE SUMMARY ===")
    for zone, info in palettes["zones"].items():
        print(f"  {zone}: mean={info['mean_hex']} std={info['lab_std']}")


if __name__ == "__main__":
    main()
