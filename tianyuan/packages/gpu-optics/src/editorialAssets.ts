/**
 * Round 13 editorial atlas asset locations.
 *
 * Resolved relative to this module so the host never hand-derives a
 * cross-package path; Vite rewrites them into hashed asset URLs at build time.
 */
export const EDITORIAL_ATLAS_MANIFEST_URL = new URL("../assets/editorial-atlas.json", import.meta.url).href;
export const EDITORIAL_ATLAS_PNG_URL = new URL("../assets/editorial-atlas.png", import.meta.url).href;
