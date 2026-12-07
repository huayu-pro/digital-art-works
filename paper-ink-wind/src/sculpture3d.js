// Pure-Math True-3D Normal-Lit Volumetric ASCII Sculpture Engine & Living 3D Articulated Ink Dragon
// Zero DOM dependencies, strictly deterministic, pre-allocated TypedArrays/pools for silky 60fps.

const SHADE_RAMP = ['·', ':', '-', '~', '=', '+', '*', '%', '#', '&', 'W', 'M', '@'];
const CALLIGRAPHIC_ACCENT_GLYPHS = ['龍', '风', '云', '墨', '气', '◈', '✦', '❖', '⌒'];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// =========================================================================
// 1. VOLUMETRIC 3D Z-BUFFERED NORMAL-LIT ASCII SCULPTURE (1,296 Surface Cells)
// =========================================================================
export const SCULPTURE_SHAPES = Object.freeze(['knot', 'mobius', 'mountain', 'armillary']);

export class VolumetricAsciiSculpture {
  constructor(uSteps = 72, vSteps = 18) {
    this.uSteps = uSteps;
    this.vSteps = vSteps;
    this.count = uSteps * vSteps;
    this.shape = 'knot'; // 'knot' | 'mobius' | 'mountain' | 'armillary'
    this.spinDir = 1;
    this.rotY = 0.4;
    this.rotX = 0.28;
    this.time = 0;

    // Pre-allocated flat TypedArrays (zero GC pressure)
    this.x = new Float32Array(this.count);
    this.y = new Float32Array(this.count);
    this.z = new Float32Array(this.count);
    this.vx = new Float32Array(this.count);
    this.vy = new Float32Array(this.count);
    this.vz = new Float32Array(this.count);

    this.tx = new Float32Array(this.count);
    this.ty = new Float32Array(this.count);
    this.tz = new Float32Array(this.count);

    this.nx = new Float32Array(this.count);
    this.ny = new Float32Array(this.count);
    this.nz = new Float32Array(this.count);

    this.tnx = new Float32Array(this.count);
    this.tny = new Float32Array(this.count);
    this.tnz = new Float32Array(this.count);

    this.uNorm = new Float32Array(this.count);
    this.vNorm = new Float32Array(this.count);
    this.partId = new Uint8Array(this.count);

    for (let ui = 0; ui < uSteps; ui++) {
      for (let vi = 0; vi < vSteps; vi++) {
        const idx = ui * vSteps + vi;
        this.uNorm[idx] = ui / uSteps;
        this.vNorm[idx] = vi / vSteps;
      }
    }

    this._computeTargets(this.shape);
    this.x.set(this.tx);
    this.y.set(this.ty);
    this.z.set(this.tz);
    this.nx.set(this.tnx);
    this.ny.set(this.tny);
    this.nz.set(this.tnz);
  }

  setShape(rawShape) {
    // Support both new 4 iconic names and legacy test names ('helix' | 'tornado' | 'sphere')
    const map = {
      knot: 'knot',
      mobius: 'mobius',
      mountain: 'mountain',
      armillary: 'armillary',
      helix: 'mobius',
      tornado: 'mountain',
      sphere: 'armillary',
    };
    const next = map[rawShape] || 'knot';
    this.shape = next;
    this._computeTargets(next);
    return next;
  }

  reverseSpin() {
    this.spinDir *= -1;
    return this.spinDir;
  }

  triggerBurst(power = 1.0) {
    for (let i = 0; i < this.count; i++) {
      const px = this.x[i];
      const py = this.y[i];
      const pz = this.z[i];
      const len = Math.hypot(px, py, pz) + 1;
      const hash = ((i * 73 + 19) % 100) / 100;
      const spd = (360 + hash * 280) * power;
      this.vx[i] += (px / len) * spd + (hash - 0.5) * 140;
      this.vy[i] += (py / len) * spd + (((i * 37) % 100) / 100 - 0.5) * 140;
      this.vz[i] += (pz / len) * spd;
    }
  }

  _evalKnotCenter(u, out) {
    // Thick sculptural (2, 3) Trefoil Torus Knot ("玄龙盘空")
    const R = 152;
    const r = 64;
    const p = 2;
    const q = 3;
    const cu = Math.cos(q * u);
    const su = Math.sin(q * u);
    const cp = Math.cos(p * u);
    const sp = Math.sin(p * u);
    const rad = R + r * cu;
    out[0] = rad * cp;
    out[1] = r * su * 1.42;
    out[2] = rad * sp;
  }

  _computeTargets(shape) {
    const uSteps = this.uSteps;
    const vSteps = this.vSteps;
    const c0 = [0, 0, 0];
    const c1 = [0, 0, 0];

    for (let ui = 0; ui < uSteps; ui++) {
      const uFrac = ui / uSteps;
      const u = uFrac * Math.PI * 2;

      for (let vi = 0; vi < vSteps; vi++) {
        const vFrac = vi / vSteps;
        const v = vFrac * Math.PI * 2;
        const idx = ui * vSteps + vi;

        let px = 0;
        let py = 0;
        let pz = 0;
        let nx = 0;
        let ny = 1;
        let nz = 0;
        let pId = 0;

        if (shape === 'knot') {
          // 1. 玄龙盘空 — Sculpted 3D (2,3) Trefoil Torus Knot with subtle dragon-scale fluting
          this._evalKnotCenter(u, c0);
          this._evalKnotCenter(u + 0.012, c1);
          let tx = c1[0] - c0[0];
          let ty = c1[1] - c0[1];
          let tz = c1[2] - c0[2];
          const tLen = Math.hypot(tx, ty, tz) + 1e-6;
          tx /= tLen;
          ty /= tLen;
          tz /= tLen;

          // Frenet-like stable frame using radial up hint
          let ux = c0[0];
          let uy = c0[1] + 40;
          let uz = c0[2];
          // Binormal = T x U
          let bx = ty * uz - tz * uy;
          let by = tz * ux - tx * uz;
          let bz = tx * uy - ty * ux;
          const bLen = Math.hypot(bx, by, bz) + 1e-6;
          bx /= bLen;
          by /= bLen;
          bz /= bLen;
          // Normal = B x T
          const nfx = by * tz - bz * ty;
          const nfy = bz * tx - bx * tz;
          const nfz = bx * ty - by * tx;

          const flute = 1 + 0.12 * Math.sin(u * 18 + v * 3);
          const tubeR = 46 * flute;
          const cv = Math.cos(v);
          const sv = Math.sin(v);
          nx = nfx * cv + bx * sv;
          ny = nfy * cv + by * sv;
          nz = nfz * cv + bz * sv;
          px = c0[0] + nx * tubeR;
          py = c0[1] + ny * tubeR;
          pz = c0[2] + nz * tubeR;
          pId = (ui % 9 === 0 && vi % 3 === 0) ? 1 : 0;
        } else if (shape === 'mobius') {
          // 2. 太极双仪 — Thick 3D Sculpted Mobius Ribbon + Orbiting Celestial Halo
          if (vi < vSteps - 4) {
            const w = ((vi / (vSteps - 5)) * 2 - 1) * 76;
            const halfU = u * 0.5;
            const R = 172;
            const cosH = Math.cos(halfU);
            const sinH = Math.sin(halfU);
            const cosU = Math.cos(u);
            const sinU = Math.sin(u);
            const rad = R + w * cosH;
            px = rad * cosU;
            py = w * sinH * 1.25;
            pz = rad * sinU;

            // Surface normal of Mobius ribbon
            nx = -sinH * cosU;
            ny = cosH;
            nz = -sinH * sinU;
            pId = w > 0 ? 0 : 1;
          } else {
            // Outer tilted celestial meridian ring framing the Taiji Mobius
            const subV = ((vi - (vSteps - 4)) / 4) * Math.PI * 2;
            const ringR = 258;
            const tubeR = 16;
            const cx = Math.cos(u) * ringR;
            const cy = Math.sin(u) * ringR * 0.42;
            const cz = Math.sin(u) * ringR * 0.91;
            nx = Math.cos(u) * Math.cos(subV);
            ny = Math.sin(subV);
            nz = Math.sin(u) * Math.cos(subV);
            px = cx + nx * tubeR;
            py = cy + ny * tubeR;
            pz = cz + nz * tubeR;
            pId = 2;
          }
        } else if (shape === 'mountain') {
          // 3. 浮岳仙山 — 3D Floating Penglai Ink-Wash Island (Peaks above + Stalactite underside + Cloud Ring)
          if (vi < vSteps - 3) {
            const ringF = (vi + 0.5) / (vSteps - 3); // 0..1 from summit to floating root tip
            if (ringF < 0.62) {
              // Upper terraced Shan-Shui peaks
              const radF = ringF / 0.62;
              const ridge =
                1 +
                0.24 * Math.sin(u * 3 + 0.5) +
                0.15 * Math.cos(u * 5 - 1.1) +
                0.08 * Math.sin(u * 9 + radF * 5);
              const R = radF * 225 * ridge;
              const peakH = -175 + Math.pow(radF, 0.85) * 215 - 32 * Math.sin(u * 3 + 0.5) * Math.sin(radF * Math.PI);
              px = Math.cos(u) * R;
              py = peakH;
              pz = Math.sin(u) * R;
              nx = Math.cos(u) * 0.72;
              ny = -0.68;
              nz = Math.sin(u) * 0.72;
              pId = radF < 0.28 ? 2 : 0;
            } else {
              // Inverted floating rocky cliff roots below
              const subF = (ringF - 0.62) / 0.38; // 0..1 going down to tip
              const crag = 1 + 0.2 * Math.sin(u * 4 + subF * 4);
              const R = (1 - Math.pow(subF, 0.92)) * 215 * crag;
              px = Math.cos(u) * R;
              py = 38 + subF * 195;
              pz = Math.sin(u) * R;
              nx = Math.cos(u) * 0.65;
              ny = 0.76;
              nz = Math.sin(u) * 0.65;
              pId = 1;
            }
          } else {
            // Orbiting mist-cloud ribbon encircling the floating island waist
            const band = vi - (vSteps - 3);
            const R = 250 + band * 20;
            const waveY = 16 + Math.sin(u * 3 + band) * 22;
            px = Math.cos(u) * R;
            py = waveY;
            pz = Math.sin(u) * R;
            nx = Math.cos(u);
            ny = -0.25;
            nz = Math.sin(u);
            pId = 2;
          }
        } else {
          // 4. 浑天星仪 — 3D Armillary Celestial Sphere (3 Thick Gimbal Rings + Solid Faceted Ink Core)
          const ringGroup = vi % 4;
          const tubeAng = Math.floor(vi / 4) * ((Math.PI * 2) / 5);
          if (ringGroup < 3) {
            const ringR = ringGroup === 0 ? 242 : ringGroup === 1 ? 196 : 150;
            const tubeR = 17;
            // Base circle in XZ, then tilt each gimbal uniquely in 3D
            let bx = Math.cos(u) * (ringR + Math.cos(tubeAng) * tubeR);
            let by = Math.sin(tubeAng) * tubeR;
            let bz = Math.sin(u) * (ringR + Math.cos(tubeAng) * tubeR);
            let bnx = Math.cos(u) * Math.cos(tubeAng);
            let bny = Math.sin(tubeAng);
            let bnz = Math.sin(u) * Math.cos(tubeAng);

            const tiltX = ringGroup === 0 ? 0.36 : ringGroup === 1 ? -1.08 : 0.92;
            const tiltZ = ringGroup === 0 ? 0.18 : ringGroup === 1 ? 0.74 : -0.82;
            const cx = Math.cos(tiltX);
            const sx = Math.sin(tiltX);
            const cz = Math.cos(tiltZ);
            const sz = Math.sin(tiltZ);

            // Rotate X
            let y1 = by * cx - bz * sx;
            let z1 = by * sx + bz * cx;
            let ny1 = bny * cx - bnz * sx;
            let nz1 = bny * sx + bnz * cx;
            // Rotate Z
            px = bx * cz - y1 * sz;
            py = bx * sz + y1 * cz;
            pz = z1;
            nx = bnx * cz - ny1 * sz;
            ny = bnx * sz + ny1 * cz;
            nz = nz1;
            pId = ringGroup === 0 ? 2 : 0;
          } else {
            // Solid glowing celestial core sphere at center
            const lat = ((Math.floor(vi / 4) + 0.5) / 4.5 - 0.5) * Math.PI * 0.92;
            const coreR = 72;
            nx = Math.cos(lat) * Math.cos(u);
            ny = Math.sin(lat);
            nz = Math.cos(lat) * Math.sin(u);
            px = nx * coreR;
            py = ny * coreR;
            pz = nz * coreR;
            pId = 1;
          }
        }

        const nLen = Math.hypot(nx, ny, nz) + 1e-6;
        this.tx[idx] = px;
        this.ty[idx] = py;
        this.tz[idx] = pz;
        this.tnx[idx] = nx / nLen;
        this.tny[idx] = ny / nLen;
        this.tnz[idx] = nz / nLen;
        this.partId[idx] = pId;
      }
    }
  }

  step(dt, ptrLocalX = 0, ptrLocalY = 0, interactive = false) {
    const safeDt = Math.min(0.05, Math.max(0.004, dt));
    this.time += safeDt;
    this.rotY += safeDt * 0.62 * this.spinDir;
    this.rotX = 0.34 + Math.sin(this.time * 0.55) * 0.16;

    const stiffness = 24.0;
    const damping = 5.4;
    const nLerp = 1 - Math.exp(-safeDt * 8.0);

    for (let i = 0; i < this.count; i++) {
      let ax = (this.tx[i] - this.x[i]) * stiffness - this.vx[i] * damping;
      let ay = (this.ty[i] - this.y[i]) * stiffness - this.vy[i] * damping;
      let az = (this.tz[i] - this.z[i]) * stiffness - this.vz[i] * damping;

      if (interactive) {
        const dx = this.x[i] - ptrLocalX;
        const dy = this.y[i] - ptrLocalY;
        const d = Math.hypot(dx, dy);
        if (d < 135) {
          const w = 1 - d / 135;
          ax += (dx / (d + 10)) * 320 * w;
          ay += (dy / (d + 10)) * 320 * w;
          az += 210 * w;
        }
      }

      this.vx[i] += ax * safeDt;
      this.vy[i] += ay * safeDt;
      this.vz[i] += az * safeDt;

      this.x[i] += this.vx[i] * safeDt;
      this.y[i] += this.vy[i] * safeDt;
      this.z[i] += this.vz[i] * safeDt;

      this.nx[i] += (this.tnx[i] - this.nx[i]) * nLerp;
      this.ny[i] += (this.tny[i] - this.ny[i]) * nLerp;
      this.nz[i] += (this.tnz[i] - this.nz[i]) * nLerp;
    }
  }

  // Evaluate rotated 3D vertex + normal + directional ink lighting + Fresnel chromatic rim
  samplePoint(idx, out) {
    const cy = Math.cos(this.rotY);
    const sy = Math.sin(this.rotY);
    const cx = Math.cos(this.rotX);
    const sx = Math.sin(this.rotX);

    const x0 = this.x[idx];
    const y0 = this.y[idx];
    const z0 = this.z[idx];

    // Rotate Y then X
    const rx = x0 * cy + z0 * sy;
    const rz1 = -x0 * sy + z0 * cy;
    const ry = y0 * cx - rz1 * sx;
    const rz = y0 * sx + rz1 * cx;

    const nx0 = this.nx[idx];
    const ny0 = this.ny[idx];
    const nz0 = this.nz[idx];
    const rnx = nx0 * cy + nz0 * sy;
    const rnz1 = -nx0 * sy + nz0 * cy;
    const rny = ny0 * cx - rnz1 * sx;
    const rnz = ny0 * sx + rnz1 * cx;

    // Key light from upper-left-front (-0.52, -0.58, 0.62)
    const dotL = rnx * -0.52 + rny * -0.58 + rnz * 0.62;
    const viewDot = Math.abs(rnz);
    // Fresnel iridescent rim spikes right at silhouette edges (where surface turns away from viewer!)
    const rim = Math.pow(clamp(1 - viewDot, 0, 1), 1.9);
    // Specular glint
    const spec = Math.pow(clamp(rnx * -0.28 + rny * -0.35 + rnz * 0.89, 0, 1), 9);

    // Ink density: deep ink in shadow creases & front ridges, crisp lighter midtones on sunlit face
    const inkShade = clamp(0.18 + (1 - (dotL * 0.5 + 0.5)) * 0.68 + rim * 0.32 - spec * 0.22, 0.05, 1.0);
    const rampIdx = Math.min(SHADE_RAMP.length - 1, Math.max(0, Math.floor(inkShade * SHADE_RAMP.length)));

    out.lx = rx;
    out.ly = ry;
    out.lz = rz;
    out.shade = inkShade;
    out.rim = rim;
    out.spec = spec;
    out.partId = this.partId[idx];
    out.ch = spec > 0.62 ? '✦' : rim > 0.78 && idx % 5 === 0 ? '◈' : SHADE_RAMP[rampIdx];
    return out;
  }
}

// =========================================================================
// 2. LIVING 3D INK-CRANE FLOCK & FEIBAI CALLIGRAPHY RIBBON ("墨鹤凌风")
//    (Exports as InkDragon3D for seamless compatibility; zero worm segments!)
// =========================================================================
export class InkDragon3D {
  constructor(segmentCount = 36) {
    this.segmentCount = segmentCount;
    this.enabled = true;
    this.time = 0;

    // 3D Feibai (飞白) Calligraphy Silk Ribbon spine trailing smoothly behind the lead crane
    this.segX = new Float32Array(segmentCount);
    this.segY = new Float32Array(segmentCount);
    this.segZ = new Float32Array(segmentCount);
    this.segRad = new Float32Array(segmentCount);

    // Secondary trailing silk filament offsets (preserves whisker array API)
    this.whiskerLen = 8;
    this.whiskerLX = new Float32Array(8);
    this.whiskerLY = new Float32Array(8);
    this.whiskerLZ = new Float32Array(8);
    this.whiskerRX = new Float32Array(8);
    this.whiskerRY = new Float32Array(8);
    this.whiskerRZ = new Float32Array(8);

    // Lead Crane aerodynamic curved-flight kinematics (C2 curvature-limited heading & pitch!)
    this.headX = 140;
    this.headY = -155;
    this.headZ = 40;
    this.heading = Math.PI * 0.92; // azimuth in XZ plane
    this.pitch = 0.04;             // vertical climb/dive pitch
    this.turnRate = 0.25;          // angular velocity (rad/s)
    this.pitchRate = 0.0;
    this.cruiseSpeed = 165;
    this.headVx = Math.cos(this.heading) * this.cruiseSpeed;
    this.headVy = Math.sin(this.pitch) * this.cruiseSpeed;
    this.headVz = Math.sin(this.heading) * this.cruiseSpeed;

    // Three articulated 3D flapping Ink Cranes ("云鹤三羽") gliding in silky curved echelon arcs
    this.cranes = [
      {
        id: 0,
        scale: 1.08,
        x: 140,
        y: -155,
        z: 40,
        vx: this.headVx,
        vy: this.headVy,
        vz: this.headVz,
        heading: this.heading,
        turnRate: 0.25,
        smoothFacing: -1,
        offsetX: 0,
        offsetY: 0,
        offsetZ: 0,
        wingPhase: 0.4,
        wingFreq: 3.9,
        bank: 0,
        glideMix: 0,
      },
      {
        id: 1,
        scale: 0.78,
        x: 225,
        y: -188,
        z: -45,
        vx: this.headVx * 0.96,
        vy: this.headVy,
        vz: this.headVz * 0.96,
        heading: this.heading,
        turnRate: 0.22,
        smoothFacing: -1,
        offsetX: 98,
        offsetY: -36,
        offsetZ: -85,
        wingPhase: 2.35,
        wingFreq: 4.25,
        bank: 0,
        glideMix: 0,
      },
      {
        id: 2,
        scale: 0.66,
        x: 268,
        y: -124,
        z: 115,
        vx: this.headVx * 0.94,
        vy: this.headVy,
        vz: this.headVz * 0.94,
        heading: this.heading,
        turnRate: 0.20,
        smoothFacing: -1,
        offsetX: 138,
        offsetY: 28,
        offsetZ: 95,
        wingPhase: 4.5,
        wingFreq: 4.55,
        bank: 0,
        glideMix: 0,
      },
    ];

    // Expanding 3D poetic shockwave rings ("惊鸿破空")
    this.roarWaves = Array.from({ length: 4 }, () => ({
      active: false,
      x: 0,
      y: 0,
      z: 0,
      radius: 0,
      maxRadius: 460,
      life: 0,
    }));
    this._roarCursor = 0;

    // Tapered calligraphic silk-ribbon width envelope (razor-fine start -> sweeping brushstroke -> wispy fade)
    for (let i = 0; i < segmentCount; i++) {
      const f = i / (segmentCount - 1);
      this.segRad[i] = Math.max(1.5, Math.sin(Math.pow(f, 0.72) * Math.PI) * 14 + (1 - f) * 4);
    }

    this._seedInitialPose();
  }

  _seedInitialPose() {
    for (let i = 0; i < this.segmentCount; i++) {
      const t = i * 0.16;
      this.segX[i] = 140 + i * 14 + Math.sin(t) * 18;
      this.segY[i] = -155 + Math.sin(t * 1.1) * 28;
      this.segZ[i] = 40 - i * 7 + Math.cos(t) * 45;
    }
    this.headX = this.segX[0];
    this.headY = this.segY[0];
    this.headZ = this.segZ[0];
    for (let c = 0; c < this.cranes.length; c++) {
      const cr = this.cranes[c];
      cr.x = this.headX + cr.offsetX;
      cr.y = this.headY + cr.offsetY;
      cr.z = this.headZ + cr.offsetZ;
    }
    this._resetWhiskers();
  }

  _resetWhiskers() {
    for (let k = 0; k < this.whiskerLen; k++) {
      this.whiskerLX[k] = this.headX + k * 10;
      this.whiskerLY[k] = this.headY - 4 - k * 2;
      this.whiskerLZ[k] = this.headZ + 8 + k * 3;
      this.whiskerRX[k] = this.headX + k * 10;
      this.whiskerRY[k] = this.headY + 4 + k * 2;
      this.whiskerRZ[k] = this.headZ - 8 - k * 3;
    }
  }

  toggle(force = null) {
    this.enabled = force === null ? !this.enabled : Boolean(force);
    if (this.enabled) {
      this.triggerRoar();
    }
    return this.enabled;
  }

  triggerRoar(lx = null, ly = null, lz = null) {
    const wave = this.roarWaves[this._roarCursor];
    this._roarCursor = (this._roarCursor + 1) % this.roarWaves.length;
    wave.active = true;
    wave.x = lx === null ? this.segX[0] : lx;
    wave.y = ly === null ? this.segY[0] : ly;
    wave.z = lz === null ? this.segZ[0] : lz;
    wave.radius = 22;
    wave.maxRadius = 470;
    wave.life = 1.0;

    // Graceful upward banking thermal lift on flock flare (smooth pitch impulse, never jagged!)
    this.pitchRate -= 0.85;
    this.cruiseSpeed = Math.min(220, this.cruiseSpeed + 28);
    for (let c = 0; c < this.cranes.length; c++) {
      this.cranes[c].wingPhase += 0.9;
    }
  }

  step(dt, targetX = 0, targetY = 0, hasPointer = false) {
    const safeDt = Math.min(0.05, Math.max(0.004, dt));
    this.time += safeDt;

    // Update expanding calligraphic shockwaves
    for (let i = 0; i < this.roarWaves.length; i++) {
      const w = this.roarWaves[i];
      if (!w.active) continue;
      w.life -= safeDt * 0.9;
      w.radius += (w.maxRadius - w.radius) * Math.min(1, safeDt * 4.2);
      if (w.life <= 0) w.active = false;
    }

    if (!this.enabled) return;

    const t = this.time;
    const wrapAngle = (a) => {
      let r = a;
      while (r > Math.PI) r -= Math.PI * 2;
      while (r < -Math.PI) r += Math.PI * 2;
      return r;
    };

    // Wide, serene 3D figure-8 / banking thermal curve high in open Xuan sky
    // (carves broad, sweeping oval loops with zero abrupt turnarounds!)
    const orbitPhase = t * 0.34;
    const skyX = Math.sin(orbitPhase) * 390 + Math.sin(orbitPhase * 0.5) * 70;
    const skyY = -164 + Math.sin(orbitPhase * 2.0 + 0.5) * 56 + Math.cos(orbitPhase * 0.7) * 18;
    const skyZ = Math.cos(orbitPhase) * 195 + Math.sin(orbitPhase * 2.0) * 85;

    const pull = hasPointer ? 0.32 : 0.0;
    const goalX = skyX * (1 - pull) + clamp(targetX, -430, 430) * pull;
    const goalY = skyY * (1 - pull) + clamp(targetY - 75, -245, -35) * pull;
    const goalZ = skyZ;

    // C2 Curvature-Limited Aerodynamic Heading & Pitch Steering:
    // Lead crane continuously banks along wide smooth curves at steady soaring speed (never snaps/reverses!)
    const toX = goalX - this.headX;
    const toY = goalY - this.headY;
    const toZ = goalZ - this.headZ;
    const horizDist = Math.hypot(toX, toZ) + 1e-4;

    const desiredHeading = Math.atan2(toZ, toX);
    const headingErr = wrapAngle(desiredHeading - this.heading);
    const turnAccel = clamp(headingErr * 2.5 - this.turnRate * 2.4, -2.4, 2.4);
    this.turnRate = clamp(this.turnRate + turnAccel * safeDt, -1.12, 1.12);
    this.heading = wrapAngle(this.heading + this.turnRate * safeDt);

    const desiredPitch = clamp(Math.atan2(toY, Math.max(110, horizDist)), -0.34, 0.34);
    const pitchErr = desiredPitch - this.pitch;
    const pitchAccel = clamp(pitchErr * 3.0 - this.pitchRate * 3.4, -2.2, 2.2);
    this.pitchRate = clamp(this.pitchRate + pitchAccel * safeDt, -0.78, 0.78);
    this.pitch = clamp(this.pitch + this.pitchRate * safeDt, -0.36, 0.36);

    // Gentle aerodynamic speed modulation: slightly faster gliding downward, calmer while banking
    const targetSpeed = clamp(162 - Math.abs(this.turnRate) * 24 + this.pitch * 36, 130, 198);
    this.cruiseSpeed += (targetSpeed - this.cruiseSpeed) * Math.min(1, safeDt * 2.4);

    const cosP = Math.cos(this.pitch);
    this.headVx = Math.cos(this.heading) * cosP * this.cruiseSpeed;
    this.headVy = Math.sin(this.pitch) * this.cruiseSpeed;
    this.headVz = Math.sin(this.heading) * cosP * this.cruiseSpeed;

    this.headX += this.headVx * safeDt;
    this.headY += this.headVy * safeDt;
    this.headZ += this.headVz * safeDt;

    // Soft elastic sky-corridor containment (gently curves cranes back inside scenic sky without sudden bounce)
    if (this.headY < -255) this.headY += (-255 - this.headY) * Math.min(1, safeDt * 2.5);
    if (this.headY > -42) this.headY += (-42 - this.headY) * Math.min(1, safeDt * 2.5);

    this.segX[0] = this.headX;
    this.segY[0] = this.headY;
    this.segZ[0] = this.headZ;

    // Smooth aerodynamic silk-ribbon spline trailing behind lead crane
    const spacing = 16.5;
    for (let i = 1; i < this.segmentCount; i++) {
      const px = this.segX[i - 1];
      const py = this.segY[i - 1];
      const pz = this.segZ[i - 1];

      let dx = this.segX[i] - px;
      let dy = this.segY[i] - py;
      let dz = this.segZ[i] - pz;

      const flutter = Math.sin(t * 2.2 - i * 0.22) * 0.75 * (i / this.segmentCount);
      dy += flutter * safeDt * 14;
      dz += Math.cos(t * 1.8 - i * 0.18) * 0.7 * safeDt * 14;

      const dist = Math.hypot(dx, dy, dz) + 1e-5;
      this.segX[i] = px + (dx / dist) * spacing;
      this.segY[i] = py + (dy / dist) * spacing;
      this.segZ[i] = pz + (dz / dist) * spacing;
    }

    // Update all 3 articulated 3D Ink Cranes with smooth curved-echelon follow & aerodynamic wing banking
    const hCos = Math.cos(this.heading);
    const hSin = Math.sin(this.heading);

    for (let c = 0; c < this.cranes.length; c++) {
      const cr = this.cranes[c];
      if (c === 0) {
        cr.x = this.headX;
        cr.y = this.headY;
        cr.z = this.headZ;
        cr.vx = this.headVx;
        cr.vy = this.headVy;
        cr.vz = this.headVz;
        cr.heading = this.heading;
        cr.turnRate = this.turnRate;
      } else {
        // Sample lagged curve spine point behind lead crane so companions follow the EXACT graceful curve!
        const spineIdx = c === 1 ? 6 : 10;
        const side = c === 1 ? -1 : 1;
        const sideDist = c === 1 ? 64 : 94;
        const tx = this.segX[spineIdx] - hSin * side * sideDist + Math.sin(t * 0.85 + c * 2.1) * 16;
        const ty = this.segY[spineIdx] + cr.offsetY + Math.cos(t * 1.05 + c * 1.7) * 14;
        const tz = this.segZ[spineIdx] + hCos * side * sideDist;

        // Curvature-smoothed pursuit velocity (zero jerky snapping!)
        const desiredVx = (tx - cr.x) * 2.2 + this.headVx * 0.65;
        const desiredVy = (ty - cr.y) * 2.2 + this.headVy * 0.65;
        const desiredVz = (tz - cr.z) * 2.2 + this.headVz * 0.65;

        const velBlend = 1 - Math.exp(-safeDt * (c === 1 ? 3.2 : 2.6));
        const prevHeading = cr.heading;
        cr.vx += (desiredVx - cr.vx) * velBlend;
        cr.vy += (desiredVy - cr.vy) * velBlend;
        cr.vz += (desiredVz - cr.vz) * velBlend;

        cr.x += cr.vx * safeDt;
        cr.y += cr.vy * safeDt;
        cr.z += cr.vz * safeDt;

        cr.heading = Math.atan2(cr.vz, cr.vx);
        const instTurn = wrapAngle(cr.heading - prevHeading) / safeDt;
        cr.turnRate += (clamp(instTurn, -1.2, 1.2) - cr.turnRate) * Math.min(1, safeDt * 4.5);
      }

      // Natural crane flight rhythm: unhurried rhythmic wingbeats alternating with graceful thermal glides
      const glideWave = Math.sin(t * 0.62 + c * 2.1);
      const bankGlide = Math.min(0.45, Math.abs(cr.turnRate) * 0.42);
      cr.glideMix = clamp((glideWave - 0.30) * 1.45 + bankGlide, 0, 0.78);
      cr.wingPhase += safeDt * cr.wingFreq * (1.0 - cr.glideMix * 0.62);

      const targetBank = clamp(cr.turnRate * 0.48 + (cr.vy / 260) * 0.25, -0.56, 0.56);
      cr.bank += (targetBank - cr.bank) * Math.min(1, safeDt * 4.2);
    }

    // Keep secondary trailing silk-filament buffers updated cleanly
    this.whiskerLX[0] = this.headX;
    this.whiskerLY[0] = this.headY - 4;
    this.whiskerLZ[0] = this.headZ + 6;
    this.whiskerRX[0] = this.headX;
    this.whiskerRY[0] = this.headY + 4;
    this.whiskerRZ[0] = this.headZ - 6;
    const wStep = 12;
    for (let k = 1; k < this.whiskerLen; k++) {
      let ldx = this.whiskerLX[k] - this.whiskerLX[k - 1] - this.headVx * safeDt * 0.25;
      let ldy = this.whiskerLY[k] - this.whiskerLY[k - 1] + Math.sin(t * 3.1 - k * 0.5) * 12 * safeDt;
      let ldz = this.whiskerLZ[k] - this.whiskerLZ[k - 1];
      const ld = Math.hypot(ldx, ldy, ldz) + 1e-5;
      this.whiskerLX[k] = this.whiskerLX[k - 1] + (ldx / ld) * wStep;
      this.whiskerLY[k] = this.whiskerLY[k - 1] + (ldy / ld) * wStep;
      this.whiskerLZ[k] = this.whiskerLZ[k - 1] + (ldz / ld) * wStep;

      let rdx = this.whiskerRX[k] - this.whiskerRX[k - 1] - this.headVx * safeDt * 0.25;
      let rdy = this.whiskerRY[k] - this.whiskerRY[k - 1] + Math.cos(t * 2.9 - k * 0.5) * 12 * safeDt;
      let rdz = this.whiskerRZ[k] - this.whiskerRZ[k - 1];
      const rd = Math.hypot(rdx, rdy, rdz) + 1e-5;
      this.whiskerRX[k] = this.whiskerRX[k - 1] + (rdx / rd) * wStep;
      this.whiskerRY[k] = this.whiskerRY[k - 1] + (rdy / rd) * wStep;
      this.whiskerRZ[k] = this.whiskerRZ[k - 1] + (rdz / rd) * wStep;
    }
  }
}

export { SHADE_RAMP, CALLIGRAPHIC_ACCENT_GLYPHS };
