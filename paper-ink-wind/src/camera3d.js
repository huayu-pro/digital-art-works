// Pure-Math Cinema 3D Perspective Camera & Complete 11.9m《千里江山图》Handscroll Engine
// Choreographs silky crane-dolly-pan camera flights across all 6 canonical sections
// of Wang Ximeng's full 11.9-meter Palace Museum masterpiece (I 卷首 -> VI 卷尾)
// with quintic smootherstep easing and graceful velocity-coupled horizon banking.

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smootherstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

// 6 Continuous Chapters across the Complete 19-Meter《千里江山图》Pure-Landscape Handscroll
export const REALM_3D_ANCHORS = Object.freeze([
  Object.freeze({ id: 0, act: 'I', name: '卷首', x: 0, y: 0, z: 0, pitchBias: 0, dollyBias: 0 }),
  Object.freeze({ id: 1, act: 'II', name: '虹桥', x: 1400, y: -40, z: -320, pitchBias: 0, dollyBias: -8 }),
  Object.freeze({ id: 2, act: 'III', name: '飞瀑', x: 2800, y: -70, z: -640, pitchBias: 0, dollyBias: -10 }),
  Object.freeze({ id: 3, act: 'IV', name: '主峰', x: 4200, y: -95, z: -960, pitchBias: 0, dollyBias: -12 }),
  Object.freeze({ id: 4, act: 'V', name: '烟波', x: 5600, y: 20, z: -1280, pitchBias: 0, dollyBias: 6 }),
  Object.freeze({ id: 5, act: 'VI', name: '远岫', x: 7000, y: 36, z: -1600, pitchBias: 0, dollyBias: 8 }),
]);

export const MAX_REALM_INDEX = REALM_3D_ANCHORS.length - 1;

export class Camera3D {
  constructor() {
    this.fov = 980;
    this.baseDist = 980;

    this.focusX = 0;
    this.focusY = 0;
    this.focusZ = 0;

    this.x = 0;
    this.y = 0;
    this.z = this.baseDist;

    this.yaw = 0;
    this.pitch = 0;
    this.dollyOffset = 0;
    this.flightVel = 0;
    this._prevJourneyT = 0;

    // Interactive orbit offsets (right-drag / Shift+drag)
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.targetOrbitYaw = 0;
    this.targetOrbitPitch = 0;

    this.dioramaMix = 0;
    this.isDiorama = false;

    this.pointerYaw = 0;
    this.pointerPitch = 0;

    this._cosY = 1;
    this._sinY = 0;
    this._cosP = 1;
    this._sinP = 0;

    this.journeyT = 0;
    this.time = 0;
    this._focusScratch = { x: 0, y: 0, z: 0 };
    this._recomputeEye();
  }

  sampleRealmAnchor(journeyT, out) {
    const t = clamp(journeyT, 0, MAX_REALM_INDEX);
    const seg = Math.min(MAX_REALM_INDEX - 1, Math.floor(t));
    const localT = t - seg;
    const ease = smootherstep(localT);
    const a = REALM_3D_ANCHORS[seg];
    const b = REALM_3D_ANCHORS[seg + 1];

    const arcLift = Math.sin(localT * Math.PI) * 76;
    out.x = lerp(a.x, b.x, ease);
    out.y = lerp(a.y, b.y, ease) - arcLift * 0.44;
    out.z = lerp(a.z, b.z, ease);
    return out;
  }

  addOrbitDelta(dyaw, dpitch) {
    this.targetOrbitYaw = clamp(this.targetOrbitYaw + dyaw, -0.52, 0.52);
    this.targetOrbitPitch = clamp(this.targetOrbitPitch + dpitch, -0.36, 0.36);
  }

  resetOrbit() {
    this.targetOrbitYaw = 0;
    this.targetOrbitPitch = 0;
  }

  setDiorama(active) {
    this.isDiorama = Boolean(active);
  }

  // Continuous panoramic scroll coordinate mapped across the full 6-section handscroll
  getPanoramaU() {
    return 0.5 + this.journeyT;
  }

  update(dt, journeyT, normPointerX = 0, normPointerY = 0) {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    this.time += safeDt;

    const nextT = clamp(journeyT, 0, MAX_REALM_INDEX);
    const instVel = (nextT - this._prevJourneyT) / safeDt;
    this._prevJourneyT = nextT;
    this.flightVel += (clamp(instVel, -3.5, 3.5) - this.flightVel) * (1 - Math.exp(-safeDt * 7.5));
    this.journeyT = nextT;

    this.sampleRealmAnchor(this.journeyT, this._focusScratch);
    this.focusX = this._focusScratch.x;
    this.focusY = this._focusScratch.y;
    this.focusZ = this._focusScratch.z;

    const targetDio = this.isDiorama ? 1 : 0;
    this.dioramaMix += (targetDio - this.dioramaMix) * (1 - Math.exp(-safeDt * 6.8));

    const orbitEase = 1 - Math.exp(-safeDt * 9.0);
    this.orbitYaw += (this.targetOrbitYaw - this.orbitYaw) * orbitEase;
    this.orbitPitch += (this.targetOrbitPitch - this.orbitPitch) * orbitEase;

    const pScale = this.isDiorama ? 0.085 : 0.056;
    this.pointerYaw += (normPointerX * pScale - this.pointerYaw) * (1 - Math.exp(-safeDt * 5.8));
    this.pointerPitch += (-normPointerY * (pScale * 0.62) - this.pointerPitch) * (1 - Math.exp(-safeDt * 5.8));

    const seg = Math.min(MAX_REALM_INDEX - 1, Math.floor(this.journeyT));
    const segFrac = this.journeyT - seg;
    const easeFrac = smootherstep(segFrac);
    const a = REALM_3D_ANCHORS[seg];
    const b = REALM_3D_ANCHORS[seg + 1];

    const transitionArc = Math.sin(segFrac * Math.PI);
    const chapterDolly = lerp(a.dollyBias, b.dollyBias, easeFrac);
    const breathDolly = Math.sin(this.time * 0.42) * 12;
    const targetDolly = chapterDolly + transitionArc * 135 + breathDolly;
    this.dollyOffset += (targetDolly - this.dollyOffset) * (1 - Math.exp(-safeDt * 6.2));

    const chapterPitch = lerp(a.pitchBias, b.pitchBias, easeFrac);
    const flightBankYaw = transitionArc * 0.068 + clamp(this.flightVel * 0.036, -0.075, 0.075);
    const flightPitchLift = transitionArc * 0.024;

    this.yaw = clamp(this.orbitYaw + this.pointerYaw + this.dioramaMix * 0.24 + flightBankYaw, -0.58, 0.58);
    this.pitch = clamp(
      this.orbitPitch + this.pointerPitch + this.dioramaMix * 0.21 + chapterPitch + flightPitchLift,
      -0.38,
      0.38
    );

    this._recomputeEye();
  }

  _recomputeEye() {
    const dist = this.baseDist + this.dioramaMix * 360 + this.dollyOffset;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);

    this.x = this.focusX + Math.sin(this.yaw) * cp * dist;
    this.y = this.focusY - sp * dist;
    this.z = this.focusZ + Math.cos(this.yaw) * cp * dist;

    this._cosY = cy;
    this._sinY = sy;
    this._cosP = cp;
    this._sinP = sp;
  }

  project(wx, wy, wz, vw, vh, out) {
    const dx = wx - this.x;
    const dy = wy - this.y;
    const dz = wz - this.z;

    const rx = dx * this._cosY - dz * this._sinY;
    const rz1 = dx * this._sinY + dz * this._cosY;

    const ry = dy * this._cosP + rz1 * this._sinP;
    const rz = -dy * this._sinP + rz1 * this._cosP;

    const depth = -rz;
    if (depth < 75 || depth > 4800) {
      out.visible = false;
      out.depth = depth;
      out.scale = 0;
      out.fog = 0;
      out.sx = -9999;
      out.sy = -9999;
      return out;
    }

    const scale = this.fov / depth;
    const sx = vw * 0.5 + rx * scale;
    const sy = vh * 0.5 + ry * scale;

    const focusDist = this.baseDist + this.dioramaMix * 360 + this.dollyOffset;
    const distFromFocus = Math.abs(depth - focusDist);
    const nearFade = depth < 240 ? clamp((depth - 75) / 165, 0, 1) : 1;
    const farFade = clamp(1 - Math.max(0, distFromFocus - 320) / 2200, 0.08, 1);

    out.sx = sx;
    out.sy = sy;
    out.scale = scale;
    out.depth = depth;
    out.fog = nearFade * farFade;
    out.visible = sx > -280 && sx < vw + 280 && sy > -280 && sy < vh + 280;
    return out;
  }

  screenToFocusPlane(sx, sy, vw, vh, out) {
    const depth = this.baseDist + this.dioramaMix * 360 + this.dollyOffset;
    const invScale = depth / this.fov;
    const cx = (sx - vw * 0.5) * invScale;
    const cy = (sy - vh * 0.5) * invScale;
    const cz = -depth;

    const dy = cy * this._cosP - cz * this._sinP;
    const rz1 = cy * this._sinP + cz * this._cosP;

    out.x = this.x + (cx * this._cosY + rz1 * this._sinY);
    out.y = this.y + dy;
    out.z = this.z + (-cx * this._sinY + rz1 * this._cosY);
    return out;
  }
}
