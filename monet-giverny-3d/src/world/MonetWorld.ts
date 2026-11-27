import * as THREE from 'three';
import {
  buildEraConfigs,
  getSunDirection,
  type EraId,
  type EraLightingConfig,
} from '../config/eras';
import { POND_BOUNDS } from '../config/worldLayout';
import { PainterlyPipeline } from '../post/PainterlyPipeline';
import { createMonetSkyMaterial } from '../shaders/monetSky.glsl';
import { createMonetWaterMaterial } from '../shaders/monetWater.glsl';
import { createPainterlySplatMaterial } from '../shaders/painterlySplat.glsl';
import { createPainterlySurfaceMaterial } from '../shaders/painterlySurface.glsl';
import { SplatCollector, mulberry32 } from '../systems/splatBuilder';
import type { MonetExtractedAssets } from '../textures/extractedAssets';
import { buildGardenVegetation } from './gardenVegetation';
import { buildJapaneseBridge } from './japaneseBridge';
import { buildMonetHouseAndAlley } from './monetHouseAndAlley';
import {
  buildFlagstonePathGeometry,
  buildGivernyTerrainGeometry,
  buildPondWaterGeometry,
} from './terrainAndWater';

export type QualityTier = 'low' | 'medium' | 'high';

const QUALITY_FRACTION: Record<QualityTier, number> = {
  low: 0.42,
  medium: 0.72,
  high: 1.0,
};

export class MonetWorld {
  public readonly scene: THREE.Scene;
  public readonly eras: Record<EraId, EraLightingConfig>;
  public readonly waterMesh: THREE.Mesh;
  public readonly totalInstances: number;

  private readonly assets: MonetExtractedAssets;
  private readonly pipeline: PainterlyPipeline;

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly splatMat: THREE.ShaderMaterial;
  private readonly surfaceMaterials: THREE.ShaderMaterial[] = [];
  private readonly reflectionFlagMaterials: THREE.ShaderMaterial[] = [];

  private readonly nonSplatMeshes: THREE.Object3D[] = [];
  private readonly foliageMesh: THREE.InstancedMesh;
  private readonly verticalMesh: THREE.InstancedMesh;
  private readonly floralMesh: THREE.InstancedMesh;
  private readonly lilyPadMesh: THREE.InstancedMesh;
  private readonly fullCounts: { foliage: number; vertical: number; floral: number };

  private eraFrom: EraId = 'morning_1899';
  private eraTo: EraId = 'morning_1899';
  private eraTransitionProgress = 1.0;
  private readonly eraTransitionDuration = 2.5;

  private readonly curSunDir = new THREE.Vector3();
  private readonly curShadowTint = new THREE.Color();
  private readonly curHighlightTint = new THREE.Color();
  private readonly curFogColor = new THREE.Color();
  private readonly curSunGlowColor = new THREE.Color();
  private readonly curSkyTop = new THREE.Color();
  private readonly curSkyHorizon = new THREE.Color();
  private readonly curWaterDeep = new THREE.Color();
  private readonly curWaterShallow = new THREE.Color();

  constructor(
    assets: MonetExtractedAssets,
    pipeline: PainterlyPipeline,
    initialEra: EraId = 'morning_1899'
  ) {
    this.assets = assets;
    this.pipeline = pipeline;
    this.scene = new THREE.Scene();
    this.eras = buildEraConfigs(assets.palettes);

    this.eraFrom = initialEra;
    this.eraTo = initialEra;

    const era = this.eras[initialEra];
    const sunDir = getSunDirection(era);

    // 1. Sky Dome
    this.skyMat = createMonetSkyMaterial({
      brushAtlas: assets.brushAtlas,
      skyTopColor: era.skyTopColor,
      skyHorizonColor: era.skyHorizonColor,
      sunGlowColor: era.sunGlowColor,
      shadowTint: era.shadowTint,
      sunDir,
    });
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(210, 36, 22), this.skyMat);
    skyMesh.name = 'MonetSkyDome';
    this.scene.add(skyMesh);
    this.reflectionFlagMaterials.push(this.skyMat);
    this.nonSplatMeshes.push(skyMesh);

    // Helper for painterly surface materials
    const makeSurfMat = (opts: {
      base: string;
      secondary?: string;
      brushScale?: number;
      brushCell?: number;
      impasto?: number;
      useVertexColor?: boolean;
      side?: THREE.Side;
    }) => {
      const m = createPainterlySurfaceMaterial({
        brushAtlas: assets.brushAtlas,
        brushBump: assets.brushBump,
        baseColor: opts.base,
        secondaryColor: opts.secondary,
        sunDir,
        sunIntensity: era.sunIntensity,
        shadowTint: era.shadowTint,
        highlightTint: era.highlightTint,
        fogColor: era.fogColor,
        sunGlowColor: era.sunGlowColor,
        fogNear: era.fogNear,
        fogDensity: era.fogDensity,
        brushScale: opts.brushScale ?? 0.65,
        brushCell: opts.brushCell ?? 13,
        roughnessImpasto: opts.impasto ?? 0.85,
        useVertexColor: opts.useVertexColor ?? false,
        side: opts.side ?? THREE.FrontSide,
      });
      this.surfaceMaterials.push(m);
      this.reflectionFlagMaterials.push(m);
      return m;
    };

    // 2. Continuous Terrain + Flagstones
    const terrainMat = makeSurfMat({
      base: '#ffffff',
      secondary: '#7a8a59',
      brushScale: 0.38,
      brushCell: 12,
      impasto: 0.65,
      useVertexColor: true,
    });
    const terrainMesh = new THREE.Mesh(buildGivernyTerrainGeometry(), terrainMat);
    terrainMesh.name = 'GivernyTerrain';
    this.scene.add(terrainMesh);
    this.nonSplatMeshes.push(terrainMesh);

    const stoneMat = makeSurfMat({
      base: '#8d928f',
      secondary: '#6b757d',
      brushScale: 1.35,
      brushCell: 14,
      impasto: 0.9,
    });
    const flagstoneMesh = new THREE.Mesh(buildFlagstonePathGeometry(), stoneMat);
    flagstoneMesh.name = 'FlagstonePath';
    this.scene.add(flagstoneMesh);
    this.nonSplatMeshes.push(flagstoneMesh);

    // 3. Shared Brushstroke Splat Material
    this.splatMat = createPainterlySplatMaterial({
      brushAtlas: assets.brushAtlas,
      brushBump: assets.brushBump,
      sunDir,
      sunIntensity: era.sunIntensity,
      shadowTint: era.shadowTint,
      highlightTint: era.highlightTint,
      fogColor: era.fogColor,
      sunGlowColor: era.sunGlowColor,
      fogNear: era.fogNear,
      fogDensity: era.fogDensity,
    });
    this.reflectionFlagMaterials.push(this.splatMat);

    const rng = mulberry32(18991924);
    const foliageSplats = new SplatCollector();
    const verticalSplats = new SplatCollector();
    const floralSplats = new SplatCollector();

    // 4. Japanese Bridge & Wisteria Trellises
    const bridgeParts = buildJapaneseBridge(foliageSplats, floralSplats, rng);
    const bridgeWoodMat = makeSurfMat({
      base: '#4a7a64',
      secondary: '#375c50',
      brushScale: 1.5,
      brushCell: 13,
      impasto: 0.95,
    });
    const bridgeWoodMesh = new THREE.Mesh(bridgeParts.woodGeometry, bridgeWoodMat);
    bridgeWoodMesh.name = 'JapaneseBridgeWood';
    this.scene.add(bridgeWoodMesh);
    this.nonSplatMeshes.push(bridgeWoodMesh);

    const bridgeStoneMesh = new THREE.Mesh(bridgeParts.stoneAbutmentGeometry, stoneMat);
    bridgeStoneMesh.name = 'JapaneseBridgeAbutments';
    this.scene.add(bridgeStoneMesh);
    this.nonSplatMeshes.push(bridgeStoneMesh);

    // 5. Monet's Pink House + 6 Iron Rose Arches
    const houseParts = buildMonetHouseAndAlley(foliageSplats, floralSplats, rng);
    const stuccoMat = makeSurfMat({
      base: '#c98e85',
      secondary: '#d9aba0',
      brushScale: 0.72,
      brushCell: 15,
      impasto: 1.0,
    });
    const roofMat = makeSurfMat({
      base: '#566279',
      secondary: '#737d92',
      brushScale: 0.95,
      brushCell: 14,
      impasto: 0.85,
    });
    const shutterMat = makeSurfMat({
      base: '#397353',
      secondary: '#2b5842',
      brushScale: 1.8,
      brushCell: 12,
      impasto: 0.85,
    });
    const glassMat = makeSurfMat({
      base: '#4a5f78',
      secondary: '#6b7e96',
      brushScale: 1.6,
      brushCell: 0,
      impasto: 0.45,
    });
    const trimStoneMat = makeSurfMat({
      base: '#d8ceb9',
      secondary: '#bcae98',
      brushScale: 1.3,
      brushCell: 13,
      impasto: 0.8,
    });
    const ironArchMat = makeSurfMat({
      base: '#314c3d',
      secondary: '#436351',
      brushScale: 1.9,
      brushCell: 5,
      impasto: 0.7,
    });

    const houseMeshes: Array<[string, THREE.BufferGeometry, THREE.ShaderMaterial]> = [
      ['MonetHouseWalls', houseParts.stuccoWallGeometry, stuccoMat],
      ['MonetHouseRoof', houseParts.slateRoofGeometry, roofMat],
      ['MonetHouseShutters', houseParts.shutterGreenGeometry, shutterMat],
      ['MonetHouseWindows', houseParts.windowGlassGeometry, glassMat],
      ['MonetHouseStoneTrim', houseParts.stoneTrimGeometry, trimStoneMat],
      ['RoseAlleyIronArches', houseParts.ironArchGeometry, ironArchMat],
    ];
    for (const [name, geom, mat] of houseMeshes) {
      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = name;
      this.scene.add(mesh);
      this.nonSplatMeshes.push(mesh);
    }

    // 6. Complete Botanical Ecosystem & Lily Pad Mask
    const padMat = makeSurfMat({
      base: '#ffffff',
      secondary: '#3c4962',
      brushScale: 3.4,
      brushCell: 0,
      impasto: 0.95,
      side: THREE.DoubleSide,
    });

    const veg = buildGardenVegetation({
      foliageSplats,
      verticalSplats,
      floralSplats,
      splatMaterial: this.splatMat,
      padMaterial: padMat,
      rng,
    });

    const trunkMat = makeSurfMat({
      base: '#4e4842',
      secondary: '#3c424c',
      brushScale: 1.25,
      brushCell: 5,
      impasto: 0.95,
    });
    const trunkMesh = new THREE.Mesh(veg.trunkGeometry, trunkMat);
    trunkMesh.name = 'WillowAndOrchardTrunks';
    this.scene.add(trunkMesh);
    this.nonSplatMeshes.push(trunkMesh);

    this.foliageMesh = veg.foliageMesh;
    this.verticalMesh = veg.verticalMesh;
    this.floralMesh = veg.floralMesh;
    this.lilyPadMesh = veg.lilyPadMesh;
    this.fullCounts = {
      foliage: veg.foliageMesh.count,
      vertical: veg.verticalMesh.count,
      floral: veg.floralMesh.count,
    };
    this.totalInstances = veg.totalInstances;

    this.scene.add(this.foliageMesh);
    this.scene.add(this.verticalMesh);
    this.scene.add(this.floralMesh);
    this.scene.add(this.lilyPadMesh);
    this.nonSplatMeshes.push(this.lilyPadMesh);

    // 7. Real-Time Planar-Reflection Monet Pond Water
    this.waterMat = createMonetWaterMaterial({
      reflectionTex: pipeline.rtReflection.texture,
      brushAtlas: assets.brushAtlas,
      lilyMaskTex: veg.lilyMaskTex,
      pondBounds: new THREE.Vector4(
        POND_BOUNDS.minX,
        POND_BOUNDS.minZ,
        POND_BOUNDS.width,
        POND_BOUNDS.depth
      ),
      waterDeepColor: era.waterDeepColor,
      waterShallowColor: era.waterShallowColor,
      skyTopColor: era.skyTopColor,
      skyHorizonColor: era.skyHorizonColor,
      sunGlowColor: era.sunGlowColor,
      shadowTint: era.shadowTint,
      fogColor: era.fogColor,
      fogNear: era.fogNear,
      fogDensity: era.fogDensity,
      sunDir,
    });
    this.waterMesh = new THREE.Mesh(buildPondWaterGeometry(), this.waterMat);
    this.waterMesh.name = 'MonetLilyPondWater';
    this.scene.add(this.waterMesh);
    this.nonSplatMeshes.push(this.waterMesh);

    this.applyInterpolatedEra(1.0);
  }

  public getCurrentEra(): EraId {
    return this.eraTo;
  }

  public setEra(era: EraId, instant = false): void {
    if (instant) {
      this.eraFrom = era;
      this.eraTo = era;
      this.eraTransitionProgress = 1.0;
      this.applyInterpolatedEra(1.0);
      return;
    }
    if (era === this.eraTo && this.eraTransitionProgress >= 1.0) return;
    this.eraFrom = this.eraTo;
    this.eraTo = era;
    this.eraTransitionProgress = 0.0;
  }

  public setQuality(tier: QualityTier): void {
    const f = QUALITY_FRACTION[tier];
    this.foliageMesh.count = Math.floor(this.fullCounts.foliage * f);
    this.verticalMesh.count = Math.floor(this.fullCounts.vertical * f);
    this.floralMesh.count = Math.floor(this.fullCounts.floral * f);
  }

  public setSplatsOnlyMode(splatsOnly: boolean): void {
    for (const obj of this.nonSplatMeshes) {
      obj.visible = !splatsOnly;
    }
  }

  public setReflectionPass(active: boolean): void {
    const val = active ? 1 : 0;
    for (const mat of this.reflectionFlagMaterials) {
      mat.uniforms.uReflectionPass.value = val;
    }
  }

  public syncReflectionMatrix(vp: THREE.Matrix4): void {
    this.waterMat.uniforms.uReflectionViewProj.value.copy(vp);
  }

  public setWindSpeed(speed: number): void {
    this.splatMat.uniforms.uWindSpeed.value = speed;
  }

  public update(dt: number, elapsedSec: number): void {
    this.splatMat.uniforms.uTime.value = elapsedSec;
    this.waterMat.uniforms.uTime.value = elapsedSec;
    this.skyMat.uniforms.uTime.value = elapsedSec;

    if (this.eraTransitionProgress < 1.0) {
      this.eraTransitionProgress = Math.min(
        1.0,
        this.eraTransitionProgress + dt / this.eraTransitionDuration
      );
      const t = this.eraTransitionProgress;
      const smoothT = t * t * (3 - 2 * t);
      this.applyInterpolatedEra(smoothT);
    }
  }

  private applyInterpolatedEra(t: number): void {
    const a = this.eras[this.eraFrom];
    const b = this.eras[this.eraTo];

    const sunA = getSunDirection(a);
    const sunB = getSunDirection(b);
    this.curSunDir.copy(sunA).lerp(sunB, t).normalize();

    const sunInt = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t);
    const fogNear = THREE.MathUtils.lerp(a.fogNear, b.fogNear, t);
    const fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t);

    this.curShadowTint.copy(a.shadowTint).lerp(b.shadowTint, t);
    this.curHighlightTint.copy(a.highlightTint).lerp(b.highlightTint, t);
    this.curFogColor.copy(a.fogColor).lerp(b.fogColor, t);
    this.curSunGlowColor.copy(a.sunGlowColor).lerp(b.sunGlowColor, t);
    this.curSkyTop.copy(a.skyTopColor).lerp(b.skyTopColor, t);
    this.curSkyHorizon.copy(a.skyHorizonColor).lerp(b.skyHorizonColor, t);
    this.curWaterDeep.copy(a.waterDeepColor).lerp(b.waterDeepColor, t);
    this.curWaterShallow.copy(a.waterShallowColor).lerp(b.waterShallowColor, t);

    // Update sky
    this.skyMat.uniforms.uSkyTopColor.value.copy(this.curSkyTop);
    this.skyMat.uniforms.uSkyHorizonColor.value.copy(this.curSkyHorizon);
    this.skyMat.uniforms.uSunGlowColor.value.copy(this.curSunGlowColor);
    this.skyMat.uniforms.uShadowTint.value.copy(this.curShadowTint);
    this.skyMat.uniforms.uSunDir.value.copy(this.curSunDir);

    // Update splats
    this.splatMat.uniforms.uSunDir.value.copy(this.curSunDir);
    this.splatMat.uniforms.uSunIntensity.value = sunInt;
    this.splatMat.uniforms.uShadowTint.value.copy(this.curShadowTint);
    this.splatMat.uniforms.uHighlightTint.value.copy(this.curHighlightTint);
    this.splatMat.uniforms.uFogColor.value.copy(this.curFogColor);
    this.splatMat.uniforms.uSunGlowColor.value.copy(this.curSunGlowColor);
    this.splatMat.uniforms.uFogNear.value = fogNear;
    this.splatMat.uniforms.uFogDensity.value = fogDensity;

    // Update surfaces
    for (const m of this.surfaceMaterials) {
      m.uniforms.uSunDir.value.copy(this.curSunDir);
      m.uniforms.uSunIntensity.value = sunInt;
      m.uniforms.uShadowTint.value.copy(this.curShadowTint);
      m.uniforms.uHighlightTint.value.copy(this.curHighlightTint);
      m.uniforms.uFogColor.value.copy(this.curFogColor);
      m.uniforms.uSunGlowColor.value.copy(this.curSunGlowColor);
      m.uniforms.uFogNear.value = fogNear;
      m.uniforms.uFogDensity.value = fogDensity;
    }

    // Update water
    this.waterMat.uniforms.uWaterDeepColor.value.copy(this.curWaterDeep);
    this.waterMat.uniforms.uWaterShallowColor.value.copy(this.curWaterShallow);
    this.waterMat.uniforms.uSkyTopColor.value.copy(this.curSkyTop);
    this.waterMat.uniforms.uSkyHorizonColor.value.copy(this.curSkyHorizon);
    this.waterMat.uniforms.uSunGlowColor.value.copy(this.curSunGlowColor);
    this.waterMat.uniforms.uShadowTint.value.copy(this.curShadowTint);
    this.waterMat.uniforms.uFogColor.value.copy(this.curFogColor);
    this.waterMat.uniforms.uFogNear.value = fogNear;
    this.waterMat.uniforms.uFogDensity.value = fogDensity;
    this.waterMat.uniforms.uSunDir.value.copy(this.curSunDir);

    // Update post pipeline LUT mix
    this.pipeline.setEraLuts(
      this.assets.luts[this.eraFrom],
      this.assets.luts[this.eraTo],
      t
    );
    this.pipeline.setParameters({ sunDir: this.curSunDir });
  }
}
