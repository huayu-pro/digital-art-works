#!/usr/bin/env python3
"""
Download official github.com/ButTaiwan open-source fonts and build lightweight
unicode-range WOFF2 slices into public/fonts/buttaiwan/ + src/styles/fonts.css.

Families:
  - GenRyuMin2 (ButTaiwan/genryu-font v2.100): TW & PJP, weights 300/400/500
  - GenWanMin2 (ButTaiwan/genwan-font v2.100): TW & PJP, weights 300/400
  - GenSekiGothic2 (ButTaiwan/genseki-font v2.100): TW & PJP, weights 400/500
  - Iansui (ButTaiwan/iansui v1.020): Regular 400

Zero monolithic 15MB font files ever enter public/ or dist/.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".cache" / "buttaiwan"
EXTRACT_DIR = CACHE_DIR / "extracted"
OUT_DIR = ROOT / "public" / "fonts" / "buttaiwan"
FONTS_CSS_PATH = ROOT / "src" / "styles" / "fonts.css"

RELEASES = {
    "GenRyuMin2TW-otf.zip": "https://github.com/ButTaiwan/genryu-font/releases/download/v2.100/GenRyuMin2TW-otf.zip",
    "GenRyuMin2PJP-otf.zip": "https://github.com/ButTaiwan/genryu-font/releases/download/v2.100/GenRyuMin2PJP-otf.zip",
    "GenWanMin2TW-otf.zip": "https://github.com/ButTaiwan/genwan-font/releases/download/v2.100/GenWanMin2TW-otf.zip",
    "GenWanMin2PJP-otf.zip": "https://github.com/ButTaiwan/genwan-font/releases/download/v2.100/GenWanMin2PJP-otf.zip",
    "GenSekiGothic2TW-otf.zip": "https://github.com/ButTaiwan/genseki-font/releases/download/v2.100/GenSekiGothic2TW-otf.zip",
    "GenSekiGothic2PJP-otf.zip": "https://github.com/ButTaiwan/genseki-font/releases/download/v2.100/GenSekiGothic2PJP-otf.zip",
    "iansui.zip": "https://github.com/ButTaiwan/iansui/releases/download/v1.020/iansui.zip",
}

# (css_family, weight, file_slug, source_archive, font_filename_pattern)
FONT_SPECS = [
    ("GenRyuMin2", 300, "genryumin2-tw-300", "GenRyuMin2TW-otf.zip", "GenRyuMin2TW-L.otf"),
    ("GenRyuMin2", 400, "genryumin2-tw-400", "GenRyuMin2TW-otf.zip", "GenRyuMin2TW-R.otf"),
    ("GenRyuMin2", 500, "genryumin2-tw-500", "GenRyuMin2TW-otf.zip", "GenRyuMin2TW-M.otf"),
    ("GenRyuMin2 PJP", 300, "genryumin2-pjp-300", "GenRyuMin2PJP-otf.zip", "GenRyuMin2PJP-L.otf"),
    ("GenRyuMin2 PJP", 400, "genryumin2-pjp-400", "GenRyuMin2PJP-otf.zip", "GenRyuMin2PJP-R.otf"),
    ("GenRyuMin2 PJP", 500, "genryumin2-pjp-500", "GenRyuMin2PJP-otf.zip", "GenRyuMin2PJP-M.otf"),
    ("GenWanMin2", 300, "genwanmin2-tw-300", "GenWanMin2TW-otf.zip", "GenWanMin2TW-L.otf"),
    ("GenWanMin2", 400, "genwanmin2-tw-400", "GenWanMin2TW-otf.zip", "GenWanMin2TW-R.otf"),
    ("GenWanMin2 PJP", 300, "genwanmin2-pjp-300", "GenWanMin2PJP-otf.zip", "GenWanMin2PJP-L.otf"),
    ("GenWanMin2 PJP", 400, "genwanmin2-pjp-400", "GenWanMin2PJP-otf.zip", "GenWanMin2PJP-R.otf"),
    ("GenSekiGothic2", 400, "gensekigothic2-tw-400", "GenSekiGothic2TW-otf.zip", "GenSekiGothic2TW-R.otf"),
    ("GenSekiGothic2", 500, "gensekigothic2-tw-500", "GenSekiGothic2TW-otf.zip", "GenSekiGothic2TW-M.otf"),
    ("GenSekiGothic2 PJP", 400, "gensekigothic2-pjp-400", "GenSekiGothic2PJP-otf.zip", "GenSekiGothic2PJP-R.otf"),
    ("GenSekiGothic2 PJP", 500, "gensekigothic2-pjp-500", "GenSekiGothic2PJP-otf.zip", "GenSekiGothic2PJP-M.otf"),
    ("Iansui", 400, "iansui-400", "iansui.zip", "Iansui-Regular.ttf"),
]

LAYOUT_FEATURES = "kern,liga,calt,palt,vpal,locl,tnum,vert,vrt2,fwid,pwid"


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 100_000:
        print(f"  [cache] {dest.name} ({dest.stat().st_size / 1_048_576:.1f} MB)")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp")
    print(f"  [download] {dest.name} <- {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "qiwu-font-subsetter/1.0"})
    with urllib.request.urlopen(req, timeout=180) as resp, open(tmp, "wb") as fh:
        while True:
            chunk = resp.read(262_144)
            if not chunk:
                break
            fh.write(chunk)
    tmp.replace(dest)
    print(f"  [saved] {dest.name} ({dest.stat().st_size / 1_048_576:.1f} MB)")


def extract_needed_fonts() -> dict[str, Path]:
    EXTRACT_DIR.mkdir(parents=True, exist_ok=True)
    needed_by_zip: dict[str, set[str]] = {}
    for _, _, _, archive, fname in FONT_SPECS:
        needed_by_zip.setdefault(archive, set()).add(fname)

    resolved: dict[str, Path] = {}
    for archive, wanted in needed_by_zip.items():
        zip_path = CACHE_DIR / archive
        with zipfile.ZipFile(zip_path, "r") as zf:
            members = zf.namelist()
            for fname in wanted:
                out_path = EXTRACT_DIR / fname
                if out_path.exists() and out_path.stat().st_size > 100_000:
                    resolved[fname] = out_path
                    continue
                matched = [m for m in members if Path(m).name.lower() == fname.lower()]
                if not matched:
                    raise FileNotFoundError(
                        f"Could not find {fname} inside {archive}. Available: {members[:15]}"
                    )
                with zf.open(matched[0]) as src, open(out_path, "wb") as dst:
                    dst.write(src.read())
                resolved[fname] = out_path
                print(f"  [extract] {fname} ({out_path.stat().st_size / 1_048_576:.1f} MB)")
    return resolved


def collect_project_codepoints() -> tuple[set[int], set[int], set[int], set[int]]:
    """
    Scan src/ for all characters and partition into:
      - latin_cps: Basic Latin, Latin-1/Extended-A (French diacritics), general punctuation & symbols
      - kana_cps: CJK punctuation, Hiragana, Katakana, fullwidth punctuation
      - cjk_cps: All Hanzi / CJK Ideographs used across all 5 languages + source files
      - locale_cps: Exact characters from src/i18n/locales/*.ts for strict zero-tofu verification
    """
    all_chars: set[int] = set()
    locale_chars: set[int] = set()

    src_dir = ROOT / "src"
    for path in sorted(src_dir.rglob("*")):
        if path.suffix not in {".ts", ".tsx", ".html"}:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for ch in text:
            cp = ord(ch)
            if cp >= 0x20:
                all_chars.add(cp)
        if "i18n" in path.parts and "locales" in path.parts:
            # Extract string literals and template text to inspect actual displayed glyphs
            for ch in text:
                cp = ord(ch)
                if cp >= 0x20:
                    locale_chars.add(cp)

    # Core Latin + Latin-1 + Latin Extended-A (French: é è ê ë à â ä ç œ Œ ù û ü ô î ï ÿ æ Æ « »)
    latin_cps: set[int] = set(range(0x0020, 0x007F))
    latin_cps.update(range(0x00A0, 0x0180))
    # General punctuation, thin/narrow spaces, dashes, quotes, ellipsis, primes, bullets
    latin_cps.update([
        0x2009, 0x200A, 0x2010, 0x2013, 0x2014, 0x2015, 0x2018, 0x2019,
        0x201C, 0x201D, 0x2022, 0x2026, 0x202F, 0x2032, 0x2033, 0x2039, 0x203A,
        0x2190, 0x2191, 0x2192, 0x2193, 0x2194, 0x21C4, 0x21C5,
        0x2212, 0x221E, 0x2248, 0x2260, 0x2264, 0x2265, 0x2316,
        0x2500, 0x2502, 0x25A1, 0x25B3, 0x25BD, 0x25C6, 0x25C7, 0x25CB, 0x25CE, 0x25CF, 0x25E6,
        0x2726, 0x2727, 0x00B0, 0x00B7, 0x00D7, 0x00F7, 0x00D8, 0x00F8, 0x0394,
    ])
    # Include any non-CJK non-kana symbols found in src/
    for cp in all_chars:
        if cp < 0x3000:
            latin_cps.add(cp)

    # CJK punctuation + Hiragana + Katakana + Fullwidth forms
    kana_cps: set[int] = set(range(0x3000, 0x30FF + 1))
    kana_cps.update([
        0xFF01, 0xFF08, 0xFF09, 0xFF0C, 0xFF0E, 0xFF1A, 0xFF1B, 0xFF1F, 0xFF5E,
        0x2014, 0x2026, 0x30FB, 0x30FC,
    ])

    # CJK Ideographs found in src/ (Simplified, Traditional, Japanese Kanji)
    cjk_cps: set[int] = set()
    for cp in all_chars:
        if (
            0x3400 <= cp <= 0x4DBF
            or 0x4E00 <= cp <= 0x9FFF
            or 0xF900 <= cp <= 0xFAFF
            or 0x20000 <= cp <= 0x2A6DF
        ):
            cjk_cps.add(cp)
    # Extra essential poetic Hanzi/Kanji + digits/seals
    for ch in "栖棲梧深淵渊熾炽烈臨临界黃黄昏微光塵尘埃秩序混沌記憶记憶時間时間孤獨独呼呼吸風风雲云樹树年輪轮金繕缮破繭茧失重凝視视星雲云靜静默銀银鹽盐暗房日光莫奈森林松煙烟青琥珀":
        cjk_cps.add(ord(ch))

    return latin_cps, kana_cps, cjk_cps, locale_chars


def compress_unicode_ranges(cps: set[int]) -> str:
    if not cps:
        return ""
    sorted_cps = sorted(cps)
    ranges: list[str] = []
    start = prev = sorted_cps[0]
    for cp in sorted_cps[1:]:
        if cp == prev + 1:
            prev = cp
        else:
            ranges.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
            start = prev = cp
    ranges.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
    return ", ".join(ranges)


def find_pyftsubset() -> str:
    candidates = [
        "/home/huayu/.local/bin/pyftsubset",
        "pyftsubset",
    ]
    for c in candidates:
        if os.path.isabs(c) and os.path.exists(c):
            return c
    return "pyftsubset"


def run_subset(
    pyftsubset_bin: str,
    src_font: Path,
    out_woff2: Path,
    cps: set[int],
) -> int:
    unicodes_arg = ",".join(f"U+{cp:04X}" for cp in sorted(cps))
    cmd = [
        pyftsubset_bin,
        str(src_font),
        f"--unicodes={unicodes_arg}",
        "--flavor=woff2",
        f"--output-file={out_woff2}",
        f"--layout-features={LAYOUT_FEATURES}",
        "--no-hinting",
        "--desubroutinize",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"pyftsubset failed for {out_woff2.name}:\n{proc.stderr}")
    return out_woff2.stat().st_size


def main() -> None:
    print("== 1. Downloading official github.com/ButTaiwan releases ==")
    for fname, url in RELEASES.items():
        download_file(url, CACHE_DIR / fname)

    print("\n== 2. Extracting selected weights ==")
    extracted = extract_needed_fonts()

    print("\n== 3. Scanning project text for 5-language glyph inventory ==")
    latin_cps, kana_cps, cjk_cps, locale_chars = collect_project_codepoints()
    print(
        f"  Collected: latin/sym={len(latin_cps)}, kana/punct={len(kana_cps)}, "
        f"cjk={len(cjk_cps)}, locale_chars={len(locale_chars)}"
    )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Clean old woff2 files so stale slices never remain
    for old in OUT_DIR.glob("*.woff2"):
        old.unlink()

    pyftsubset_bin = find_pyftsubset()
    css_blocks: list[str] = [
        "/* ==========================================================================",
        "   「栖梧 / QIWU」ButTaiwan 开源字族分片系统（由 scripts/build-buttaiwan-fonts.py 自动生成）",
        "   - 源流明体 GenRyuMin2 (ButTaiwan/genryu-font v2.100) — 文学标题 / 诗句展示",
        "   - 源云明体 GenWanMin2 (ButTaiwan/genwan-font v2.100) — 温润墨晕长文叙事",
        "   - 芫荽     Iansui     (ButTaiwan/iansui v1.020)       — 硬笔楷韵手札眉批",
        "   - 源石黑体 GenSekiGothic2 (ButTaiwan/genseki-font v2.100) — 空间 HUD 与刻度",
        "   - 按 latin / kana / cjk unicode-range 分片为极轻 WOFF2，并配置 font-display: swap",
        "   ========================================================================== */",
        "",
    ]

    print("\n== 4. Verifying cmap coverage & generating WOFF2 slices ==")
    total_bytes = 0
    hard_missing_errors: list[str] = []

    for css_family, weight, slug, _, fname in FONT_SPECS:
        src_path = extracted[fname]
        tt = TTFont(src_path, lazy=True)
        cmap = set(tt.getBestCmap().keys())
        tt.close()

        # Verify locale coverage (strict for GenRyuMin2/GenWanMin2/GenSekiGothic2; advisory for Iansui)
        missing_locale = sorted(
            cp for cp in locale_chars if cp not in cmap and cp not in {0x200B, 0xFEFF}
        )
        if missing_locale:
            preview = "".join(chr(cp) for cp in missing_locale[:24])
            if css_family == "Iansui":
                print(
                    f"  [advisory] Iansui lacks {len(missing_locale)} chars (falls back to GenWanMin2): {preview}"
                )
            else:
                msg = f"{fname} missing {len(missing_locale)} locale chars: {preview}"
                print(f"  [ERROR] {msg}")
                hard_missing_errors.append(msg)
        else:
            print(f"  [cmap OK] {fname} covers 100% of all 5-language glyphs (0 missing)")

        slices = [
            ("latin", latin_cps & cmap),
            ("kana", (kana_cps & cmap) - (latin_cps & cmap)),
            ("cjk", (cjk_cps & cmap) - (latin_cps & cmap) - (kana_cps & cmap)),
        ]

        for slice_name, slice_cps in slices:
            if not slice_cps:
                continue
            out_name = f"{slug}-{slice_name}.woff2"
            out_path = OUT_DIR / out_name
            size = run_subset(pyftsubset_bin, src_path, out_path, slice_cps)
            total_bytes += size
            urange = compress_unicode_ranges(slice_cps)
            css_blocks.append(
                f"@font-face {{\n"
                f"  font-family: '{css_family}';\n"
                f"  src: url('/fonts/buttaiwan/{out_name}') format('woff2');\n"
                f"  font-weight: {weight};\n"
                f"  font-style: normal;\n"
                f"  font-display: swap;\n"
                f"  unicode-range: {urange};\n"
                f"}}\n"
            )
            print(f"    -> {out_name}: {size / 1024:.1f} KB ({len(slice_cps)} glyphs)")

    css_blocks.append(
        """
:root {
  /* 全站统一 ButTaiwan 开源字族四大核心变量 */
  --font-display: 'GenRyuMin2', 'GenWanMin2', Georgia, serif;
  --font-serif: 'GenWanMin2', 'GenRyuMin2', Georgia, serif;
  --font-hand: 'Iansui', 'GenWanMin2', 'GenRyuMin2', cursive, serif;
  --font-sans: 'GenSekiGothic2', system-ui, -apple-system, sans-serif;

  /* 兼容历史变量名（全部重映射至 ButTaiwan 字族，零旧字体残留） */
  --qiwu-font-zh-display: var(--font-display);
  --qiwu-font-zh-body: var(--font-serif);
  --qiwu-font-en-display: var(--font-display);
  --qiwu-font-en-accent: var(--font-serif);
  --qiwu-font-hand: var(--font-hand);
  --qiwu-font-mono: var(--font-sans);
}

/* 日语语境优先启用 ButTaiwan PJP 比例假名变体，假名间距更清雅自然 */
:root:lang(ja) {
  --font-display: 'GenRyuMin2 PJP', 'GenRyuMin2', 'GenWanMin2 PJP', serif;
  --font-serif: 'GenWanMin2 PJP', 'GenWanMin2', 'GenRyuMin2 PJP', serif;
  --font-hand: 'Iansui', 'GenWanMin2 PJP', 'GenRyuMin2 PJP', cursive, serif;
  --font-sans: 'GenSekiGothic2 PJP', 'GenSekiGothic2', system-ui, sans-serif;
}
""".lstrip()
    )

    FONTS_CSS_PATH.write_text("\n".join(css_blocks), encoding="utf-8")
    print(f"\n== Done! Generated {FONTS_CSS_PATH.relative_to(ROOT)} ==")
    print(f"Total WOFF2 slices across all 15 faces: {total_bytes / 1_048_576:.2f} MB")

    if hard_missing_errors:
        print("\nWARNING: Some core ButTaiwan faces had missing glyphs:", file=sys.stderr)
        for err in hard_missing_errors:
            print("  -", err, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
