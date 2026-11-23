/**
 * 具有物理记忆的宣纸墨迹场（ReactionDiffusionInkPass）着色器源码
 * - 严格兼容 WebGL2 / WebGL1 (GLSL ES 1.00)
 * - 四通道物理量编码：
 *   R (U): 基底反应物浓度 [0..1]（静息态 1.0）
 *   G (V): 催化剂/鲜活墨滴浓度 [0..1]（静息态 0.0，1.2~1.6s 自然渗入消退）
 *   B (M): 宣纸纤维物理墨迹记忆层 [0..1]（3.5~4.8s 完全风干消散，绝不永久滞留）
 *   A (W): 扰动热力学极性记忆 [0..1]（记录诞生时的张力色温与冲击波能量）
 */

export const RD_SIM_VERT = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const RD_SIM_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 v_uv;

uniform sampler2D u_prevState;
uniform vec2 u_texelSize;
uniform float u_dt;
uniform float u_time;
uniform float u_tension;

uniform vec2 u_mouse;
uniform vec2 u_prevMouse;
uniform float u_mouseSpeed;

uniform float u_holdCharge;
uniform vec2 u_holdOrigin;

uniform float u_shockwaveAge;
uniform vec2 u_shockwaveOrigin;
uniform float u_shockwaveStrength;

uniform float u_scrollVelocity;
uniform float u_breathWind;
uniform vec2 u_breathOrigin;
uniform float u_is8Bit;
uniform float u_seedClear; // > 0.5 时初始化为纯净宣纸基底 (1.0, 0.0, 0.0, 0.42)

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 点到线段最短距离，确保快速划过时墨滴注入连续不断裂
float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

// ---------------------------------------------------------------------------
// 手工宣纸纤维法线与各向异性切向场 (Procedural Paper Fiber Normal)
// 由三组交叉植物纤维方向角 (18°, -37°, 64°) 合成
// ---------------------------------------------------------------------------
vec3 samplePaperFiber(vec2 uv) {
  vec2 d1 = vec2(0.9511, 0.3090);
  vec2 d2 = vec2(0.7986, -0.6018);
  vec2 d3 = vec2(0.4384, 0.8988);

  vec2 p1 = vec2(dot(uv, d1) * 48.0, dot(uv, vec2(-d1.y, d1.x)) * 185.0);
  vec2 p2 = vec2(dot(uv, d2) * 56.0, dot(uv, vec2(-d2.y, d2.x)) * 210.0);
  vec2 p3 = vec2(dot(uv, d3) * 42.0, dot(uv, vec2(-d3.y, d3.x)) * 168.0);

  float f1 = valueNoise(p1);
  float f2 = valueNoise(p2);
  float f3 = valueNoise(p3);

  vec2 tangent = normalize(
    d1 * (f1 - 0.5) * 1.1 +
    d2 * (f2 - 0.5) * 0.95 +
    d3 * (f3 - 0.5) * 0.8 +
    vec2(0.001, 0.0005)
  );
  float porosity = clamp((f1 * 0.4 + f2 * 0.35 + f3 * 0.25), 0.0, 1.0);
  return vec3(tangent, porosity);
}

void main() {
  if (u_seedClear > 0.5) {
    gl_FragColor = vec4(1.0, 0.0, 0.0, 0.42);
    return;
  }

  vec2 uv = v_uv;
  vec2 tx = u_texelSize;

  vec3 fiber = samplePaperFiber(uv);
  vec2 fiberDir = fiber.xy;
  float porosity = fiber.z;

  // -------------------------------------------------------------------------
  // 1. 炽烈热对流与具身呼气吹散平流 (Thermal Buoyancy + Breath Radial Wind)
  // -------------------------------------------------------------------------
  float bloomPhase = smoothstep(0.70, 0.95, u_tension);
  vec2 advectUv = uv;

  if (bloomPhase > 0.01) {
    float thermalCurl = (valueNoise(uv * 9.0 + vec2(0.0, -u_time * 0.35)) - 0.5) * 2.0;
    vec2 buoyancy = vec2(
      thermalCurl * 0.00065,
      0.00115
    ) * bloomPhase * (u_dt * 60.0);
    advectUv = clamp(advectUv - buoyancy, tx * 1.5, 1.0 - tx * 1.5);
  }

  if (u_breathWind > 0.01) {
    vec2 fromBreath = advectUv - u_breathOrigin;
    float breathDist = length(fromBreath);
    vec2 breathDir = breathDist > 0.0008
      ? fromBreath / breathDist
      : normalize(advectUv - vec2(0.5) + vec2(0.001, 0.0005));
    float breathEnvelope = exp(-breathDist * 1.35);
    float swirl = (valueNoise(uv * 7.5 + vec2(u_time * 0.9, -u_time * 0.6)) - 0.5) * 0.0045;
    vec2 tangentDir = vec2(-breathDir.y, breathDir.x);
    vec2 windShift = (breathDir * 0.0125 * breathEnvelope + tangentDir * swirl) * u_breathWind * (u_dt * 60.0);
    advectUv = clamp(advectUv - windShift, tx * 1.5, 1.0 - tx * 1.5);
  }

  vec4 center = texture2D(u_prevState, advectUv);

  // -------------------------------------------------------------------------
  // 2. 沿宣纸纤维切向加权的 9 点各向异性拉普拉斯算子
  // -------------------------------------------------------------------------
  vec2 n = texture2D(u_prevState, advectUv + vec2(0.0, tx.y)).rg;
  vec2 s = texture2D(u_prevState, advectUv - vec2(0.0, tx.y)).rg;
  vec2 e = texture2D(u_prevState, advectUv + vec2(tx.x, 0.0)).rg;
  vec2 w = texture2D(u_prevState, advectUv - vec2(tx.x, 0.0)).rg;

  vec2 ne = texture2D(u_prevState, advectUv + vec2(tx.x, tx.y)).rg;
  vec2 nw = texture2D(u_prevState, advectUv + vec2(-tx.x, tx.y)).rg;
  vec2 se = texture2D(u_prevState, advectUv + vec2(tx.x, -tx.y)).rg;
  vec2 sw = texture2D(u_prevState, advectUv + vec2(-tx.x, -tx.y)).rg;

  float wx = mix(0.76, 1.38, abs(fiberDir.x));
  float wy = mix(0.76, 1.38, abs(fiberDir.y));
  float wd1 = mix(0.68, 1.30, abs(dot(normalize(vec2(1.0, 1.0)), fiberDir)));
  float wd2 = mix(0.68, 1.30, abs(dot(normalize(vec2(-1.0, 1.0)), fiberDir)));

  float wAxial = 0.20;
  float wDiag = 0.05;
  float normSum = 2.0 * wAxial * (wx + wy) + 2.0 * wDiag * (wd1 + wd2);
  float scaleW = 1.0 / max(normSum, 0.001);

  vec2 lap = (
    (e + w) * (wAxial * wx) +
    (n + s) * (wAxial * wy) +
    (ne + sw) * (wDiag * wd1) +
    (nw + se) * (wDiag * wd2)
  ) * scaleW - center.rg;

  // -------------------------------------------------------------------------
  // 3. 瞬态非自持 Gray-Scott 反应-扩散（仅产生瞬态毛细晕染，3.5~4.8s 必然归零）
  //    通过提高 kill 阻尼退出自维持孤子区，避免墨痕在画布永久驻留
  // -------------------------------------------------------------------------
  float wLim = smoothstep(0.12, 0.44, u_tension);
  float wBlm = smoothstep(0.55, 0.92, u_tension);

  float feed = mix(0.025, 0.032, wLim);
  feed = mix(feed, 0.036, wBlm);
  feed += (porosity - 0.5) * 0.0035;

  float kill = mix(0.0645, 0.0665, wLim);
  kill = mix(kill, 0.0680, wBlm);

  float Du = mix(0.16, 0.19, wLim);
  Du = mix(Du, 0.21, wBlm);
  float Dv = mix(0.072, 0.092, wLim);
  Dv = mix(Dv, 0.105, wBlm) + u_breathWind * 0.055;

  float U = center.r;
  float V = center.g;
  float M = center.b;
  float W = center.a;

  float simDt = clamp(u_dt * 36.0, 0.15, 0.92);
  float uvv = U * V * V;
  float dU = Du * lap.r - uvv + feed * (1.0 - U);
  float dV = Dv * lap.g + uvv - (feed + kill) * V;

  U = clamp(U + dU * simDt, 0.0, 1.0);
  V = clamp(V + dV * simDt, 0.0, 1.0);

  // -------------------------------------------------------------------------
  // 4. 观者交互扰动注入（指针胶囊线段、长按晶核、破茧冲击波、克制滚速微痕）
  // -------------------------------------------------------------------------
  float inject = 0.0;

  // (a) 指针轨迹胶囊线段注入（收敛笔触半径与强度，保持高雅留白感）
  float speedGate = smoothstep(0.035, 0.42, u_mouseSpeed);
  if (speedGate > 0.005) {
    float dLine = sdSegment(uv, u_prevMouse, u_mouse);
    float brushR = mix(0.013, 0.022, bloomPhase) + (porosity - 0.5) * 0.004;
    float stroke = exp(-pow(dLine / max(brushR, 0.004), 2.0));
    inject += stroke * (0.20 + 0.34 * speedGate);
  }

  // (b) 屏息长按蓄力晶核注入
  if (u_holdCharge > 0.02) {
    float dHold = length(uv - u_holdOrigin);
    float holdBrush = exp(-pow(dHold / mix(0.018, 0.038, u_holdCharge), 2.0));
    inject += holdBrush * u_holdCharge * 0.38;
  }

  // (c) 破茧冲击波环状化学反应波注入
  if (u_shockwaveAge >= 0.0 && u_shockwaveAge < 1.15 && u_shockwaveStrength > 0.01) {
    float dShock = length(uv - u_shockwaveOrigin);
    float ringR = 0.62 * (1.0 - exp(-u_shockwaveAge * 1.45));
    float ringBand = exp(-pow((dShock - ringR) * 34.0, 2.0));
    float shockFade = exp(-u_shockwaveAge * 2.1) * u_shockwaveStrength;
    inject += ringBand * shockFade * 0.55;
  }

  inject = clamp(inject, 0.0, 0.68);
  if (inject > 0.002) {
    V = clamp(V + inject * 0.54, 0.0, 0.78);
    U = clamp(U - inject * 0.24, 0.12, 1.0);
    W = mix(W, u_tension, clamp(inject * 1.4, 0.0, 1.0));
  }

  // -------------------------------------------------------------------------
  // 5. 3.5 ~ 4.8 秒自然风干彻底消散（兼顾 16F 与 8-bit FBO 防量化滞留）
  // -------------------------------------------------------------------------
  float vTau = mix(1.45, 1.10, wBlm);
  float dryTau = mix(2.20, 1.65, wBlm);
  float windBoost = 1.0 + u_breathWind * 2.6;

  float vDecay = exp(-(u_dt * windBoost) / vTau);
  float dryDecay = exp(-(u_dt * windBoost) / dryTau);

  float minLinearStep = u_is8Bit > 0.5 ? 0.0024 : 0.0;
  float vLinear = max(u_dt * 0.042 * windBoost, minLinearStep);
  float mLinear = max(u_dt * 0.056 * windBoost, minLinearStep);

  V = max(0.0, V * vDecay - vLinear);
  if (V < 0.004) {
    V = 0.0;
    U = min(1.0, U + u_dt * 0.45);
  }

  float freshInk = smoothstep(0.05, 0.38, V) * 0.72 + inject * 0.48;
  float decayedM = max(0.0, M * dryDecay - mLinear);
  M = clamp(decayedM + freshInk * u_dt * 2.2, 0.0, 1.0);
  if (M < 0.003 && V < 0.004) {
    M = 0.0;
  }

  // 边界温和收敛，防止边缘像素反射堆积
  vec2 edge = smoothstep(vec2(0.0), tx * 4.0, uv) * smoothstep(vec2(0.0), tx * 4.0, 1.0 - uv);
  float edgeMask = edge.x * edge.y;
  V *= mix(0.82, 1.0, edgeMask);
  M *= mix(0.86, 1.0, edgeMask);

  gl_FragColor = vec4(U, V, M, clamp(W, 0.0, 1.0));
}
`;
