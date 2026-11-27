import * as THREE from 'three';
import { ERA_ORDER, type EraId, type ExtractedPalettesJson } from '../config/eras';

export interface MonetExtractedAssets {
  palettes: ExtractedPalettesJson;
  luts: Record<EraId, THREE.Texture>;
  brushAtlas: THREE.Texture;
  brushBump: THREE.Texture;
  linenWeave: THREE.Texture;
  linenNormal: THREE.Texture;
}

function loadTexture(
  loader: THREE.TextureLoader,
  url: string,
  options: {
    flipY?: boolean;
    repeat?: boolean;
    colorSpace?: THREE.ColorSpace;
    generateMipmaps?: boolean;
  } = {}
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.flipY = options.flipY ?? true;
        tex.colorSpace = options.colorSpace ?? THREE.NoColorSpace;
        tex.wrapS = options.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        tex.wrapT = options.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        tex.minFilter = options.generateMipmaps === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = options.generateMipmaps ?? true;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(new Error(`Failed to load texture ${url}: ${String(err)}`))
    );
  });
}

export async function loadMonetExtractedAssets(): Promise<MonetExtractedAssets> {
  const resp = await fetch('./assets/extracted/palettes.json');
  if (!resp.ok) {
    throw new Error(`Failed to load palettes.json: HTTP ${resp.status}`);
  }
  const palettes = (await resp.json()) as ExtractedPalettesJson;

  const loader = new THREE.TextureLoader();

  const lutEntries = await Promise.all(
    ERA_ORDER.map(async (era) => {
      // Critical: 1024x32 3D LUT uses flipY=false and LinearFilter with NO mipmaps
      const tex = await loadTexture(loader, `./assets/extracted/luts/${era}.png`, {
        flipY: false,
        repeat: false,
        colorSpace: THREE.NoColorSpace,
        generateMipmaps: false,
      });
      return [era, tex] as const;
    })
  );
  const luts = Object.fromEntries(lutEntries) as Record<EraId, THREE.Texture>;

  const [brushAtlas, brushBump, linenWeave, linenNormal] = await Promise.all([
    loadTexture(loader, './assets/extracted/brushes/monet_brush_atlas.png', {
      flipY: true,
      repeat: false,
      colorSpace: THREE.SRGBColorSpace,
      generateMipmaps: true,
    }),
    loadTexture(loader, './assets/extracted/brushes/monet_brush_bump.png', {
      flipY: true,
      repeat: false,
      colorSpace: THREE.NoColorSpace,
      generateMipmaps: true,
    }),
    loadTexture(loader, './assets/extracted/canvas/linen_weave.png', {
      flipY: true,
      repeat: true,
      colorSpace: THREE.NoColorSpace,
      generateMipmaps: true,
    }),
    loadTexture(loader, './assets/extracted/canvas/linen_normal.png', {
      flipY: true,
      repeat: true,
      colorSpace: THREE.NoColorSpace,
      generateMipmaps: true,
    }),
  ]);

  return {
    palettes,
    luts,
    brushAtlas,
    brushBump,
    linenWeave,
    linenNormal,
  };
}
