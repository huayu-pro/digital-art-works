# AGENTS.md — NOON WITHOUT WEIGHT (《白炽正午》· 馆藏级全物理光学宇宙)

## 1. Mandatory Gate Commands (Must Pass 100% Zero-Error After Every Round)
```bash
npm run typecheck    # tsc --noEmit (strict: true, noUnusedLocals, noUnusedParameters)
npm run build        # vite build (100% self-contained offline static dist/)
npm run audit:laws   # node scripts/audit-laws.mjs (Zero-Font + Zero-Gray + Zero-Religion + Zero-CDN + Zero-Framework)
npm run audit:visual # node scripts/audit-visual.mjs (Headless Playwright: Luminance Histogram + FPS + Optics + Audio)
```

## 2. Supreme Artistic & Technical Mandate
Build a pure static single-page avant-garde digital masterwork (Vite + strict TypeScript; NO React, NO Vue, NO Tailwind, NO Three.js, NO PixiJS, NO icon/font packs).

Emotional & Aesthetic North Star: Blindingly sunlit yet velvety soft, exuberant, unrestrained, surreal, poetic, effortlessly breathable, and quietly awe-inspiring.

Anti-Kitsch ("不俗") & Anti-Sharpness ("不锋利"):
- Lineage: James Turrell (velvety Ganzfeld light architecture) × Olafur Eliasson (true triple-source colored soft penumbras) × Helen Frankenthaler & Mark Rothko (soak-stain luminous color fields) × Carlos Cruz-Diez (delicate retinal chromatic shimmer) × Ryuichi Sakamoto / Nils Frahm / Hiroshi Yoshimura (felt-piano & spatial hall acoustics).
- FORBIDDEN: 7-band cartoon rainbows, neon fireworks, spiky stars, glowing constellations, razor 1:6 blade fonts, cold metallic glints, dark mode, glassmorphism cards, Bento grids, navbars, CTA buttons, tutorials, Emojis, realistic scenes (no skies/clouds/water pools/petals/rooms/paper grain), heavy 3D statues, or cartoon rubber bounces.
- The Numinous Feeling — NEVER Literalized: Evoke quiet, tear-welling awe solely through pure light transport, vastness, stillness, optical wonder, and acoustic warmth. Strictly BAN literal religious words (神, 神性, 神迹, 圣殿, 圣环, 圣纹, 祈祷, 祝福, God, Divine, Sacred, Holy, Sanctuary, Cathedral, Blessing, Halo, Choir, Astrolabe) from all visible copy, aria labels, and visual motifs.

## 3. Unified GPU Pipeline & Exact Texture Channel Contract (Zero Flat Canvas2D Hacks)
NEVER composite final artwork using flat Canvas2D `shadowBlur` or `ctx.clip()`. Everything lives inside one coupled WebGL2 RGBA16F Floating-Point Pipeline (`drawingBufferColorSpace = "display-p3"` with automatic sRGB fallback):
- `uVelocityTex` (256×256 RGBA16F): `RG` = Eulerian fluid velocity `(vx, vy)`, `B` = curl vorticity, `A` = unused.
- `uDyeTex` (256×256 RGBA16F): `RGB` = Oklab delta chromatic light energy `(ΔL, Δa, Δb)`, `A` = light density.
- `uWaveTex` (256×256 RGBA16F): `R` = optical wave height `u(t)`, `G` = previous height `u(t-1)`, `B` = `∂u/∂x`, `A` = `∂u/∂y` (real-time refractive air ripples!).
- `uSceneOpticalA` (1024×1024 RGBA16F aspect-matched): `RGB` = linear P3/sRGB transmittance or emission radiance, `A` = `materialClass` (`0.0`=air, `0.25`=refractive crystal glyph, `0.75`=soft GI emitter, `1.0`=opaque tint).
- `uSceneOpticalB` (1024×1024 RGBA16F): `R` = smooth parabolic optical thickness `H ∈ [0,1]`, `G` = surface normal `nx ∈ [-1,1]`, `B` = surface normal `ny ∈ [-1,1]`, `A` = opacity/coverage.
- `uSdfTex` (512×512 RGBA16F, Jump Flooding 9 passes): `R` = exact Euclidean SDF distance, `G` = `nearestSeedU`, `B` = `nearestSeedV`, `A` = `seedOpacity`.
- `uCascade[0..5]` (6-level 2D Radiance Cascades, RGBA16F): Noise-free multi-angular spectral global illumination merged top-down (`C5 -> C0`) into `uFinalGITex`.

## 4. Curated Gamut-Verified Display-P3 OKLCH Palette (ZERO Acid-Neon, ZERO Gray/Black)
- `--ether-milk-sun: oklch(0.990 0.011 88)` (Incandescent warm alabaster ground)
- `--saffron-noon: oklch(0.885 0.145 86)` (Liquid honey-saffron)
- `--persimmon-glow: oklch(0.735 0.195 44)` (Mediterranean persimmon-apricot)
- `--vermilion-silk: oklch(0.655 0.235 30)` (Matisse poppy-vermilion, selective spark)
- `--camellia-blush: oklch(0.785 0.152 10)` (Velvety sunlit camellia rose)
- `--cerulean-air: oklch(0.655 0.145 250)` (Serene open air-cerulean)
- `--opal-mist: oklch(0.865 0.095 198)` (Pearlescent turquoise opalescence)
- `--pistachio-sun: oklch(0.885 0.135 122)` (Gentle sunlit celadon vitality)
- `--ink-lapis: oklch(0.380 0.135 260)` (Velvety painterly lapis-indigo — NEVER `#000000` or `rgba(0,0,0,...)`)

## 5. Absolute Zero-Font Law & Breathing Space Law
- ZERO `<link>` font CDNs, ZERO `@font-face`, ZERO `.woff/.woff2/.ttf/.otf`, ZERO `ctx.fillText/strokeText`, ZERO visible OS/web text (`.sr-only` only). ALL visible text is generated mathematically by 《流曦体 / LUMAIA 3.0》 (`src/typeface/`).
- Resting scenes MUST maintain ≥ 60%–74% luminous bright negative space (verified programmatically via Playwright luminance histogram: `>= 60%` pixels with relative luminance `Y >= 0.88`).
- Honor `prefers-reduced-motion: reduce`; cap `devicePixelRatio <= 2`; freeze all GPU/audio loops cleanly when `document.hidden === true`.
