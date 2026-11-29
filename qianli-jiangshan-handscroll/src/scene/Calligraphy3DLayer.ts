import * as THREE from 'three';
import { SCROLL_REALMS, WORLD_LAYOUT } from '../config/curatorData';
import { CALLIGRAPHY_FONT_STACK } from '../core/FontPurityGuard';
import inkTextFrag from '../shaders/main/inkText.frag.glsl';
import depthSliceVert from '../shaders/main/depthSlice.vert.glsl';

interface CalligraphyEntry {
  realmIndex: number;
  progressCenter: number;
  mesh: THREE.Mesh;
  material: THREE.RawShaderMaterial;
  texture: THREE.CanvasTexture;
  reveal: number;
  revealCompleteTime: number;
  dispersed: boolean;
  forcedVisibleUntil: number;
}

/**
 * 第九轮：Z5 三维穿行活墨书法与「拂字化烟」流体物理引擎
 * 全站纯古法书法高 DPI 光栅化为离屏纹理，按古绢经纬毛细渗墨显影；
 * 游标疾掠已显诗句或离境时，将诗句位置 Splat 注入第四轮 uInkField 化作松烟散入山谷。
 */
export class Calligraphy3DLayer {
  public readonly scene = new THREE.Scene();
  private readonly entries: CalligraphyEntry[] = [];
  private readonly resolutionVec = new THREE.Vector2(1440, 900);
  private readonly dummyWindow = new THREE.Vector2(0, 1);

  constructor(fluidVelTex: THREE.Texture) {
    const planeGeo = new THREE.PlaneGeometry(0.68, 0.92, 1, 1);

    for (let i = 0; i < SCROLL_REALMS.length; i++) {
      const realm = SCROLL_REALMS[i];
      const tex = this.rasterizeVerticalPoem(realm.poemLines[0], realm.poemLines[1], realm.name);
      const mat = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: depthSliceVert,
        fragmentShader: inkTextFrag,
        uniforms: {
          uScrollUvWindow: { value: this.dummyWindow },
          uGlyphTex: { value: tex },
          uFluidVel: { value: fluidVelTex },
          uReveal: { value: 0 },
          uOpacity: { value: 0 },
          uNightMode: { value: 0 },
          uResolution: { value: this.resolutionVec },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(0, 0.12, WORLD_LAYOUT.zLayers.calligraphy3D);
      mesh.visible = false;
      this.scene.add(mesh);

      this.entries.push({
        realmIndex: i,
        progressCenter: realm.progressCenter,
        mesh,
        material: mat,
        texture: tex,
        reveal: 0,
        revealCompleteTime: 0,
        dispersed: false,
        forcedVisibleUntil: 0,
      });
    }
  }

  /** 双击天幕留白时主动唤出当前画境唐宋孤句 */
  public summonRealmPoem(scrollProgress: number, nowSec: number): void {
    let best = this.entries[0];
    let bestD = Infinity;
    for (const e of this.entries) {
      const d = Math.abs(e.progressCenter - scrollProgress);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    best.dispersed = false;
    best.forcedVisibleUntil = nowSec + 10.0;
  }

  /**
   * 检测游标是否疾速拂过悬浮于 Z5 的诗句：满足显字 > 1.5s 且划速超阈值则触发「拂字化烟」
   */
  public checkBrushToSmoke(
    screenX01: number,
    screenY01: number,
    pointerSpeed: number,
    nowSec: number,
    onDisperseToFluid: (x01: number, y01: number, vx: number, vy: number) => void
  ): void {
    if (pointerSpeed < 0.35) return;
    for (const e of this.entries) {
      if (!e.mesh.visible || e.dispersed || e.reveal < 0.85) continue;
      if (nowSec - e.revealCompleteTime < 1.5) continue;

      // Approximate screen-space bounding zone of suspended Z5 poem plane
      const cx = 0.5 + e.mesh.position.x * 0.28;
      const cy = 0.54;
      if (Math.abs(screenX01 - cx) < 0.14 && Math.abs(screenY01 - cy) < 0.22) {
        e.dispersed = true;
        // Inject 5 vertical stroke smoke puffs into FluidEngineBFECC uInkField
        for (let k = -2; k <= 2; k++) {
          onDisperseToFluid(cx + (k % 2) * 0.02, cy + k * 0.055, -26 - pointerSpeed * 12, 12);
        }
      }
    }
  }

  public update(params: {
    dtSec: number;
    nowSec: number;
    scrollProgress: number;
    diveFactor: number;
    nightMode: number;
    fluidVelTex: THREE.Texture;
    width: number;
    height: number;
  }): void {
    this.resolutionVec.set(params.width, params.height);
    const dt = Math.max(0.001, Math.min(0.08, params.dtSec));

    for (const e of this.entries) {
      const deltaP = params.scrollProgress - e.progressCenter;
      const absD = Math.abs(deltaP);
      const forced = params.nowSec < e.forcedVisibleUntil;
      const inColophonTail = params.scrollProgress > 0.865;
      const inRange = (!inColophonTail && absD < 0.075) || forced;

      if (!inRange) {
        // Reset dispersion once viewer travels away so returning reveals poem anew
        if (absD > 0.14) e.dispersed = false;
      }

      const targetReveal = inRange && !e.dispersed && params.diveFactor < 0.45 ? 1.0 : 0.0;
      const rate = targetReveal > e.reveal ? 0.65 : 1.45;
      e.reveal += (targetReveal - e.reveal) * (1 - Math.exp(-dt * rate));

      if (e.reveal > 0.85 && e.revealCompleteTime === 0) {
        e.revealCompleteTime = params.nowSec;
      } else if (e.reveal < 0.2) {
        e.revealCompleteTime = 0;
      }

      if (e.reveal < 0.015) {
        e.mesh.visible = false;
        continue;
      }

      e.mesh.visible = true;
      // 3D walk-through parallax across Z5: glides from left-ahead across viewer as scroll unfolds
      const xOffset = (e.progressCenter - params.scrollProgress) * 14.5 * WORLD_LAYOUT.parallaxFactors.calligraphy3D;
      const zDrift = WORLD_LAYOUT.zLayers.calligraphy3D + absD * 3.8;
      e.mesh.position.set(xOffset + 0.18, 0.16, zDrift);

      e.material.uniforms.uFluidVel.value = params.fluidVelTex;
      e.material.uniforms.uReveal.value = e.reveal;
      e.material.uniforms.uOpacity.value = e.reveal * 0.72 * (1 - params.diveFactor * 0.8);
      e.material.uniforms.uNightMode.value = params.nightMode;
    }
  }

  private rasterizeVerticalPoem(line1: string, line2: string, realmTitle: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      // Right column: first line
      ctx.font = `400 54px ${CALLIGRAPHY_FONT_STACK}`;
      let y = 52;
      for (const ch of line1) {
        ctx.fillText(ch, 352, y);
        y += 66;
      }

      // Middle column: second line
      y = 92;
      for (const ch of line2) {
        ctx.fillText(ch, 248, y);
        y += 66;
      }

      // Left subtle realm colophon mark
      ctx.font = `400 32px ${CALLIGRAPHY_FONT_STACK}`;
      ctx.globalAlpha = 0.65;
      y = 148;
      for (const ch of realmTitle) {
        ctx.fillText(ch, 146, y);
        y += 46;
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  public dispose(): void {
    const sharedGeo = this.entries[0]?.mesh.geometry;
    for (const e of this.entries) {
      e.texture.dispose();
      e.material.dispose();
    }
    sharedGeo?.dispose();
  }
}
