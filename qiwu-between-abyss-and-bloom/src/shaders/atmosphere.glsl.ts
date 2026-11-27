/**
 * 「栖梧 / QIWU」全局底层 WebGL 着色器源码
 * 严格兼容 WebGL2 / WebGL1 (GLSL ES 1.00)，确保全平台零编译分支差异：
 * - Pass 1: 全屏单三角形 FBM + Domain Warping 水墨/水彩极光流场 + 三态双极插值 + 不可逆经历余痕 (u_experienceResidue) + 柔焦丁达尔光晕 + 折射水波/色差 + 无条纹银盐颗粒 + 文字保护
 * - Pass 2: 84 颗 GPU 点精灵星云微光粒子 (Darren Yao 脉络)，随 tension 破茧渐次升腾呼吸，并在经历破茧回落后保留少数被唤醒星尘的余温慢呼吸
 */

export const ATMOSPHERE_VERT = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const ATMOSPHERE_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 v_uv;

uniform vec2 u_resolution;
uniform float u_dpr;
uniform float u_time;
uniform float u_flowTime;
uniform float u_tension;
uniform vec2 u_mouse;
uniform vec2 u_velocity;
uniform float u_speed;
uniform float u_holdCharge;
uniform vec2 u_holdOrigin;
uniform float u_shockwaveAge;
uniform vec2 u_shockwaveOrigin;
uniform float u_shockwaveStrength;
uniform vec2 u_tremor;
uniform float u_scrollVelocity;
uniform float u_liminalFactor;
uniform float u_interActCalm;
uniform float u_qualityTier;
uniform float u_reducedMotion;
uniform vec2 u_experienceResidue; // x: abyssResidue [0..1], y: bloomResidue [0..1]
uniform float u_developerPhase;   // 设计一：暗房显影液游走冷暖相位
uniform vec2 u_chronos;           // 设计二：x = thermalBias [-0.15..0.16], y = particleTempo [0.85..1.08]
uniform float u_noumenalFactor;   // 先锋跃迁二：康德式“本体剖面视界” 0.45s 光学扫描过渡 [0..1]
uniform sampler2D u_rdTex;        // 前卫优化二：宣纸墨迹反应-扩散 Ping-Pong FBO 纹理 (U, V, M, W)
uniform float u_rdEnabled;        // 1.0 = Ping-Pong FBO 活跃, 0.0 = 单 Pass 轻量残像降级
uniform vec2 u_rdTexelSize;       // 1.0 / rdResolution
uniform vec4 u_inkTrail[8];       // 降级用 8 节点残像环缓冲 (x, y, ageNorm, strength)
uniform float u_breathAirflow;    // 具身呼气/吹拂实时气流 [0..1]
uniform float u_breathMist;       // 玻璃哈气微光退散包络 [0..1]
uniform vec2 u_breathOrigin;      // 呼气散雾原点 (WebGL UV)
uniform float u_silenceCalm;      // 4s 绝对静默礼赞：对比度微柔沉降 [0..1]

// AGENTS.md 严格锁定双极色板 (Dual-Pole Palette)
const vec3 ABYSS_CARBON = vec3(0.0275, 0.0275, 0.0353); // #070709 胶片碳黑
const vec3 ABYSS_SILVER = vec3(0.6078, 0.6275, 0.6706); // #9BA0AB 银盐灰雾
const vec3 ABYSS_IRON   = vec3(0.0784, 0.0980, 0.1373); // #141923 冷铁蓝黑

const vec3 BLOOM_COBALT = vec3(0.0706, 0.2196, 0.7098); // #1238B5 Charles Lopez 钴蓝
const vec3 BLOOM_FLAME  = vec3(1.0000, 0.2667, 0.1020); // #FF441A 炽焰橙红
const vec3 BLOOM_AMBER  = vec3(0.9490, 0.7216, 0.4471); // #F2B872 琥珀丁达尔光
const vec3 BLOOM_PAPER  = vec3(0.9294, 0.9216, 0.8941); // #EDEBE4 旧相纸暖白
const vec3 BLOOM_PINE   = vec3(0.1725, 0.2510, 0.2078); // #2C4035 东方松烟青

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float value = 0.0;
  float amp = 0.54;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    value += amp * noise(p);
    p = rot * p * 2.03 + vec2(13.7, 9.2);
    amp *= 0.5;
  }
  return value;
}

float fbm4(vec2 p, float detailGain) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    float octaveWeight = i >= 2 ? detailGain : 1.0;
    value += amp * octaveWeight * noise(p);
    p = rot * p * 2.02 + vec2(13.7, 9.2);
    amp *= 0.5;
  }
  float norm = 0.9375 / max(0.75 + 0.1875 * detailGain, 0.001);
  return value * norm;
}

float fbm2(vec2 p) {
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  float v = 0.62 * noise(p);
  p = rot * p * 2.05 + vec2(7.3, 4.1);
  v += 0.38 * noise(p);
  return v;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);

  vec2 tremorUv = u_tremor / max(u_resolution, vec2(1.0));
  uv += tremorUv;

  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec2 mouseP = (u_mouse - 0.5) * vec2(aspect, 1.0);
  vec2 holdP = (u_holdOrigin - 0.5) * vec2(aspect, 1.0);
  vec2 shockP = (u_shockwaveOrigin - 0.5) * vec2(aspect, 1.0);

  // -------------------------------------------------------------------------
  // 1. 光标力学水波折射 & 蓄力聚拢 & 破茧冲击波扭曲
  // -------------------------------------------------------------------------
  vec2 dMouse = p - mouseP;
  float distMouse = length(dMouse);
  vec2 mouseDir = dMouse / max(distMouse, 0.0005);

  float speedClamped = clamp(u_speed, 0.0, 2.8);
  float mouseRipple =
    sin(distMouse * 28.0 - u_time * 7.2) *
    exp(-distMouse * 4.4) *
    min(speedClamped * 0.016, 0.024);

  vec2 mouseWake = -u_velocity * exp(-distMouse * 3.6) * 0.028;

  vec2 dHold = p - holdP;
  float distHold = length(dHold);
  vec2 holdPull = -(dHold / max(distHold, 0.001)) * exp(-distHold * 3.4) * u_holdCharge * 0.038;

  float shockRing = 0.0;
  float shockGlow = 0.0;
  vec2 shockDisplace = vec2(0.0);
  if (u_shockwaveAge >= 0.0 && u_shockwaveStrength > 0.001) {
    vec2 dShock = p - shockP;
    float distShock = length(dShock);
    vec2 shockDir = dShock / max(distShock, 0.0005);

    float ringRadius = 1.62 * (1.0 - exp(-u_shockwaveAge * 1.32));
    float fade = exp(-u_shockwaveAge * 1.38) * u_shockwaveStrength;
    float ringSharpness = mix(16.0, 7.6, smoothstep(0.0, 1.8, u_shockwaveAge));

    float crest = exp(-pow((distShock - ringRadius) * ringSharpness, 2.0));
    float trail = exp(-pow((distShock - max(ringRadius - 0.13, 0.0)) * (ringSharpness * 1.12), 2.0)) * 0.38;
    shockRing = (crest + trail) * fade;
    shockGlow = crest * fade;
    shockDisplace = -shockDir * shockRing * 0.048;
  }

  float scrollMag = min(abs(u_scrollVelocity), 1.0);
  float corridorCalm = clamp(u_interActCalm, 0.0, 1.0);
  float liminalFocus = clamp(u_liminalFactor, 0.0, 1.0);
  float abyssResidue = clamp(u_experienceResidue.x, 0.0, 1.0);
  float bloomResidue = clamp(u_experienceResidue.y, 0.0, 1.0);
  vec2 scrollDrift = vec2(0.0, u_scrollVelocity * 0.042 * (1.0 - corridorCalm * 0.55));

  vec2 fluidP = p + mouseDir * mouseRipple + mouseWake + holdPull + shockDisplace + scrollDrift;

  // -------------------------------------------------------------------------
  // 2. 多层 FBM + 两级 Domain Warping
  // -------------------------------------------------------------------------
  float flow = u_flowTime;
  vec2 warpCoord = fluidP * (1.38 + 0.18 * u_tension);
  float warpAmp = mix(1.52, 2.42, smoothstep(0.0, 1.0, u_tension)) * mix(1.0, 0.74, corridorCalm);
  float highOctaveGain = mix(1.0, 0.36, corridorCalm);

  vec2 q;
  vec2 r;
  float f;
  if (u_qualityTier > 0.75) {
    q = vec2(
      fbm3(warpCoord + vec2(0.0, flow * 0.42)),
      fbm3(warpCoord + vec2(5.2, 1.3) - vec2(flow * 0.34, flow * 0.22))
    );
    r = vec2(
      fbm3(warpCoord + warpAmp * q + vec2(1.7, 9.2) + vec2(flow * 0.28, -flow * 0.24)),
      fbm3(warpCoord + warpAmp * q + vec2(8.3, 2.8) + vec2(-flow * 0.22, flow * 0.31))
    );
    f = fbm4(warpCoord + 2.15 * r, highOctaveGain);
  } else if (u_qualityTier > 0.25) {
    q = vec2(
      fbm2(warpCoord + vec2(0.0, flow * 0.42)),
      fbm2(warpCoord + vec2(5.2, 1.3) - vec2(flow * 0.34, flow * 0.22))
    );
    r = vec2(
      fbm2(warpCoord + warpAmp * q + vec2(1.7, 9.2) + vec2(flow * 0.28, -flow * 0.24)),
      fbm2(warpCoord + warpAmp * q + vec2(8.3, 2.8) + vec2(-flow * 0.22, flow * 0.31))
    );
    f = fbm3(warpCoord + 2.15 * r);
  } else {
    q = vec2(
      fbm2(warpCoord + vec2(0.0, flow * 0.42)),
      fbm2(warpCoord + vec2(5.2, 1.3) - vec2(flow * 0.34, flow * 0.22))
    );
    r = vec2(
      noise(warpCoord + warpAmp * q + vec2(1.7, 9.2) + vec2(flow * 0.28, -flow * 0.24)),
      noise(warpCoord + warpAmp * q + vec2(8.3, 2.8) + vec2(-flow * 0.22, flow * 0.31))
    );
    f = fbm2(warpCoord + 2.15 * r);
  }

  float ridge = smoothstep(0.22, 0.86, f * 0.68 + length(r) * 0.28);
  float inkVein = smoothstep(0.46, 0.88, f * 0.55 + r.x * 0.45);

  // -------------------------------------------------------------------------
  // 3. 三态视觉平滑插值 + 不可逆经历余痕 (Hysteresis & Residual Weight)
  // -------------------------------------------------------------------------
  float wLiminal = smoothstep(0.04, 0.44, u_tension);
  float wBloom   = smoothstep(0.42, 0.96, u_tension);

  // [状态 A] tension = 0.0：深渊压抑
  vec3 colAbyss = mix(ABYSS_CARBON, ABYSS_IRON * 0.92, smoothstep(0.24, 0.80, f) * 0.65);
  float silverWisp = smoothstep(0.52, 0.90, f * 0.62 + q.y * 0.38) * 0.22;
  colAbyss = mix(colAbyss, ABYSS_SILVER * 0.52, silverWisp);

  // [状态 B] tension = 0.42：临界黄昏
  vec3 colLiminal = mix(ABYSS_CARBON, ABYSS_IRON, smoothstep(0.14, 0.80, f));
  float duskCobaltFlow = smoothstep(0.24, 0.78, q.x * 0.60 + r.y * 0.40);
  colLiminal = mix(colLiminal, mix(ABYSS_IRON, BLOOM_COBALT, 0.62), duskCobaltFlow * 0.56);

  float pineMist = smoothstep(0.32, 0.82, q.y * 0.58 + (1.0 - r.x) * 0.42);
  colLiminal = mix(colLiminal, BLOOM_PINE * 0.78, pineMist * 0.30);

  float duskHorizonBand = smoothstep(0.08, 0.92, 1.0 - abs(uv.y - 0.42) * 1.38);
  float dawnSlit = smoothstep(0.54, 0.88, f * 0.55 + r.x * 0.50) * duskHorizonBand;
  colLiminal += BLOOM_AMBER * dawnSlit * 0.36;
  colLiminal += BLOOM_FLAME * pow(max(dawnSlit, 0.0), 2.2) * 0.14;

  // [设计二：Chronos Resonance 昼夜现实时间微潮汐]
  // 在不破坏 tension = 0.42 核心设定的前提下，根据访问者本地真实时刻施加克制的色温环境基调偏置
  float chronosBias = clamp(u_chronos.x, -0.18, 0.18);
  if (chronosBias >= 0.0) {
    vec3 warmChronosTint = mix(BLOOM_AMBER, BLOOM_PAPER, 0.45);
    colLiminal = mix(colLiminal, colLiminal + warmChronosTint * (0.22 + dawnSlit * 0.35), chronosBias * 0.55);
  } else {
    vec3 coolChronosTint = mix(ABYSS_IRON, mix(ABYSS_SILVER, BLOOM_COBALT, 0.42), 0.52);
    colLiminal = mix(colLiminal, coolChronosTint, (-chronosBias) * 0.38);
    colAbyss = mix(colAbyss, ABYSS_IRON * 1.08, (-chronosBias) * 0.25);
  }

  // [哲学母题一：选择的不可逆痕迹]
  // 当访客经历过炽烈破茧或深渊沉降后回归临界区时，流场深处保留极微弱、随时间缓缓平复的余烬或冷铁暗涌
  if (bloomResidue > 0.01) {
    float emberSeam = smoothstep(0.58, 0.91, inkVein * 0.62 + r.y * 0.38) * duskHorizonBand;
    vec3 emberAfterglow = mix(BLOOM_AMBER, BLOOM_FLAME, 0.36);
    colLiminal += emberAfterglow * emberSeam * bloomResidue * 0.16;
  }
  if (abyssResidue > 0.01) {
    float abyssMemoryVein = smoothstep(0.48, 0.86, (1.0 - f) * 0.58 + q.y * 0.42);
    colLiminal = mix(colLiminal, mix(ABYSS_CARBON, ABYSS_SILVER * 0.45, abyssMemoryVein * 0.38), abyssResidue * 0.14);
  }

  // [临界双稳态实验] 聚焦 tension ∈ [0.34, 0.52]（经历过深渊跋涉后干涉肌理略增一分沉着刻痕）：
  float liminalSeamField = duskCobaltFlow - dawnSlit * 1.15;
  float seamPresence = smoothstep(0.08, 0.55, duskCobaltFlow + dawnSlit);
  float boundaryBand = exp(-pow(liminalSeamField * 5.2, 2.0)) * seamPresence;
  float slitEdge = smoothstep(0.05, 0.34, dawnSlit) * (1.0 - smoothstep(0.36, 0.72, dawnSlit));
  float interfaceMask =
    clamp(boundaryBand * 0.72 + slitEdge * 0.68, 0.0, 1.0) *
    liminalFocus *
    (1.0 + abyssResidue * 0.22) *
    (1.0 - corridorCalm * 0.62);

  if (interfaceMask > 0.008 && u_qualityTier > 0.75) {
    vec2 fiberCoord = fluidP * vec2(26.0, 19.0) + r * 4.8 + vec2(flow * 0.35, -flow * 0.22);
    float fiberA = noise(fiberCoord);
    float fiberB = noise(fiberCoord * 2.15 + vec2(fiberA * 2.6, -fiberA * 1.9));
    float capillary = smoothstep(0.36, 0.76, fiberB) - 0.5;

    float fringePhase =
      liminalSeamField * 24.0 +
      f * 8.5 +
      capillary * 4.2 +
      sin(u_time * 0.74) * 0.9;
    float fringeWave = sin(fringePhase) * 0.5 + 0.5;
    float microTear = pow(fringeWave, 3.0) * smoothstep(0.28, 0.85, fiberA);

    vec3 silverAmberCrest = mix(ABYSS_SILVER, BLOOM_AMBER, 0.62 + bloomResidue * 0.16);
    vec3 cobaltUnderEtch = mix(ABYSS_CARBON, BLOOM_COBALT, 0.35);

    colLiminal += silverAmberCrest * microTear * interfaceMask * 0.125;
    colLiminal = mix(
      colLiminal,
      cobaltUnderEtch,
      clamp(-capillary * 1.15, 0.0, 1.0) * interfaceMask * 0.24
    );
  }

  // [状态 C] tension = 1.0：自由炽烈
  float cobaltField = smoothstep(0.18, 0.78, q.x * 0.54 + r.y * 0.34 + (1.0 - uv.x) * 0.24);
  float flameField  = smoothstep(0.34, 0.84, r.x * 0.56 + f * 0.42 + uv.x * 0.16);

  vec3 bloomBase = mix(vec3(0.026, 0.048, 0.138), BLOOM_COBALT * 0.96, cobaltField);
  bloomBase = mix(bloomBase, BLOOM_PINE * 0.65, smoothstep(0.55, 0.88, q.y) * 0.26 * (1.0 - flameField));
  float collisionSeam = clamp(cobaltField * flameField * 2.8, 0.0, 1.0);
  vec3 colBloom = mix(bloomBase, BLOOM_FLAME * 0.94, flameField * 0.88);
  colBloom = mix(colBloom, BLOOM_AMBER * 0.94, smoothstep(0.30, 0.84, collisionSeam) * 0.56);
  colBloom += BLOOM_PAPER * smoothstep(0.75, 0.96, inkVein * ridge) * 0.16;

  vec3 col = mix(colAbyss, colLiminal, wLiminal);
  col = mix(col, colBloom, wBloom);

  // 减法优先：适当收敛静息态背景的高频噪波明度对比，留出绝对碳黑静默空间，衬托宣纸物理墨迹
  col = mix(col, col * 0.84 + ABYSS_CARBON * 0.16, 0.28 * (1.0 - corridorCalm * 0.35));

  // -------------------------------------------------------------------------
  // 3.5 前卫优化二：具有物理记忆的宣纸墨迹场 (ReactionDiffusionInkPass)
  // -------------------------------------------------------------------------
  float rdVein = 0.0;
  float rdMemory = 0.0;
  float rdTemp = u_tension;
  vec2 rdGrad = vec2(0.0);

  if (u_rdEnabled > 0.5) {
    vec4 rdSample = texture2D(u_rdTex, uv);
    rdVein = clamp(rdSample.g * 1.85, 0.0, 1.0);
    rdMemory = clamp(rdSample.b, 0.0, 1.0);
    rdTemp = rdSample.a;

    // 采样邻域计算宣纸墨迹边缘毛细梯度，赋予物理洇染微浮雕质感
    vec2 tx = max(u_rdTexelSize, vec2(0.002));
    float mR = texture2D(u_rdTex, uv + vec2(tx.x, 0.0)).b + texture2D(u_rdTex, uv + vec2(tx.x, 0.0)).g;
    float mL = texture2D(u_rdTex, uv - vec2(tx.x, 0.0)).b + texture2D(u_rdTex, uv - vec2(tx.x, 0.0)).g;
    float mU = texture2D(u_rdTex, uv + vec2(0.0, tx.y)).b + texture2D(u_rdTex, uv + vec2(0.0, tx.y)).g;
    float mD = texture2D(u_rdTex, uv - vec2(0.0, tx.y)).b + texture2D(u_rdTex, uv - vec2(0.0, tx.y)).g;
    rdGrad = vec2(mR - mL, mU - mD);
  } else {
    // 优雅降级：单 Pass 8 节点轻量残像混合（结合程序宣纸纤维噪声模拟 16s 风干）
    float fiberMod = 0.65 + 0.55 * noise(uv * vec2(34.0, 58.0) + q * 1.4);
    for (int i = 0; i < 8; i++) {
      vec4 node = u_inkTrail[i];
      if (node.w > 0.01) {
        float d = length((uv - node.xy) * vec2(aspect, 1.0));
        float r = mix(0.045, 0.14, node.z);
        float life = exp(-node.z * 3.1) * (1.0 - smoothstep(0.74, 1.0, node.z)) * node.w;
        float spot = exp(-pow(d / max(r, 0.01), 2.0)) * life * fiberMod;
        rdMemory = max(rdMemory, spot);
        rdVein = max(rdVein, spot * (1.0 - node.z));
      }
    }
  }

  float inkPresence = clamp(max(rdMemory * 0.88, rdVein * 0.92), 0.0, 1.0);
  if (inkPresence > 0.008) {
    float edgeCrest = clamp(length(rdGrad) * 3.0, 0.0, 1.0);
    float feathered = pow(inkPresence, 1.32);
    float coreMask = smoothstep(0.22, 0.78, feathered);
    float haloRim = smoothstep(0.05, 0.36, feathered) * (1.0 - smoothstep(0.46, 0.88, feathered));

    // 与全站双极色板完全同源的半透明暗房水痕与毛细微光（绝不生硬涂抹高饱和绿/橘块）：
    // (a) 深渊秩序极：沉入碳黑的冷铁暗涌 + 极微银盐边线
    vec3 inkAbyss = mix(ABYSS_CARBON, ABYSS_IRON * 0.92, coreMask * 0.45);
    inkAbyss = mix(inkAbyss, ABYSS_SILVER * 0.72, edgeCrest * 0.16 + haloRim * 0.08);

    // (b) 临界黄昏极：深沉冷铁幽蓝水痕 + 极淡琥珀与银盐微晕（彻底去除违和绿调）
    vec3 inkLiminalBase = mix(ABYSS_CARBON, mix(ABYSS_IRON, BLOOM_COBALT, 0.34), 0.62);
    vec3 inkLiminal = mix(inkLiminalBase, col * 0.85, 0.28);
    inkLiminal += mix(ABYSS_SILVER, BLOOM_AMBER, 0.56) * (edgeCrest * 0.14 + rdVein * 0.08);

    // (c) 炽烈自由极：深海钴蓝半透明水晕 + 柔化琥珀丁达尔边缘光
    vec3 inkBloom = mix(mix(ABYSS_IRON, BLOOM_COBALT, 0.68), col * 0.92, 0.32);
    inkBloom += mix(BLOOM_AMBER, BLOOM_PAPER, 0.32) * (edgeCrest * 0.18 + coreMask * 0.07);

    float inkTone = mix(u_tension, rdTemp, 0.25);
    float wInkLim = smoothstep(0.08, 0.44, inkTone);
    float wInkBlm = smoothstep(0.48, 0.92, inkTone);
    vec3 inkColor = mix(inkAbyss, inkLiminal, wInkLim);
    inkColor = mix(inkColor, inkBloom, wInkBlm);

    // 随气流吹散时水痕进一步柔化透明并转为微光扩散
    float windThin = 1.0 - clamp(u_breathAirflow * 0.42, 0.0, 0.42);
    float blendOpacity = clamp(feathered * 0.31 * windThin, 0.0, 0.34);
    col = mix(col, inkColor, blendOpacity);
    col += mix(ABYSS_SILVER, BLOOM_AMBER, wInkLim) * edgeCrest * rdVein * 0.055 * (0.35 + 0.65 * wInkBlm);
  }

  // -------------------------------------------------------------------------
  // 3.8 具身呼气“玻璃哈气退散微光”（Breath Condensation Mist）
  // -------------------------------------------------------------------------
  if (u_breathMist > 0.004 || u_breathAirflow > 0.004) {
    vec2 breathP = (uv - u_breathOrigin) * vec2(aspect, 1.0);
    float dBreath = length(breathP);
    float clearCore = smoothstep(0.04, mix(0.24, 0.58, 1.0 - u_breathMist * 0.55), dBreath);
    float mistCloud = exp(-dBreath * 2.15) * (0.48 + 0.52 * f) * (0.35 + 0.65 * clearCore);
    vec3 condensationTint = mix(mix(ABYSS_SILVER, BLOOM_PAPER, 0.72), BLOOM_AMBER, 0.28 + 0.26 * wLiminal);
    col = mix(col, mix(col, condensationTint, 0.46), clamp(mistCloud * u_breathMist * 0.36, 0.0, 0.34));
    col += condensationTint * exp(-dBreath * 3.4) * u_breathAirflow * 0.11;
  }

  // -------------------------------------------------------------------------
  // 4. 光标丁达尔径向光晕
  // -------------------------------------------------------------------------
  float rayPresence = smoothstep(0.34, 0.95, u_tension) + shockGlow * 0.42 + bloomResidue * 0.08 * wLiminal;
  if (rayPresence > 0.001) {
    float ang = atan(dMouse.y + 0.0001, dMouse.x + 0.0001);
    float rayWave =
      0.56 +
      0.24 * sin(ang * 4.0 + u_time * 0.28 + f * 2.6) +
      0.20 * cos(ang * 7.0 - u_time * 0.20 + q.x * 3.4);
    float centerSoften = smoothstep(0.03, 0.28, distMouse);
    float shafts = mix(0.68, pow(max(rayWave, 0.0), 1.45), centerSoften) * exp(-distMouse * 2.25);
    float warmCore = exp(-distMouse * 4.8) * 0.42;
    float mistAtmosphere = exp(-distMouse * 1.45) * (0.14 + 0.14 * f);

    vec3 tyndallColor = mix(BLOOM_AMBER, BLOOM_PAPER, 0.42);
    vec3 warmBloomTint = mix(tyndallColor, BLOOM_FLAME, 0.14 * wBloom);
    col += warmBloomTint * (shafts * 0.26 + warmCore * 0.34 + mistAtmosphere * 0.22) * clamp(rayPresence, 0.0, 1.15);
  }

  // -------------------------------------------------------------------------
  // 4.5 设计一：暗室“显影液边缘”与微光衍射光栅层
  // -------------------------------------------------------------------------
  if (u_qualityTier > 0.25) {
    // (1) 微光衍射丝线：在深渊向临界过渡、或炽烈光晕边缘，叠加随光影流转微弱闪烁的极细平行光栅与同心衍射弧线
    float haloRimEdge = smoothstep(0.08, 0.26, distMouse) * exp(-distMouse * 3.4);
    float bloomEdgeSeam = smoothstep(0.26, 0.68, ridge * (1.0 - ridge) * 3.8) * (0.35 + 0.65 * wBloom);
    float diffractionZone = clamp(interfaceMask * 0.85 + haloRimEdge * 0.92 + bloomEdgeSeam * 0.52, 0.0, 1.0) * (1.0 - corridorCalm * 0.55);

    if (diffractionZone > 0.01) {
      vec2 gratingAxis = vec2(0.9272, 0.3746); // ~22 deg 暗房放大机斜向光学轴
      float gratingWave = sin(dot(fluidP, gratingAxis) * 118.0 + f * 5.8 + r.x * 3.2 + u_time * 0.48) * 0.5 + 0.5;
      float fineGrating = pow(gratingWave, 7.0) * smoothstep(0.32, 0.88, f);

      float concentricWave = sin(distMouse * 76.0 - u_time * 0.92 + q.x * 4.2 + f * 3.0) * 0.5 + 0.5;
      float concentricArcs = pow(concentricWave, 6.0) * haloRimEdge;

      float dustSparkle = 0.65 + 0.35 * sin(u_time * 1.65 + (q.x - r.y) * 12.0);
      vec3 diffractionTint = mix(
        mix(ABYSS_SILVER, BLOOM_PAPER, 0.55),
        mix(BLOOM_AMBER, BLOOM_COBALT, 0.28 * wBloom),
        wLiminal
      );
      col += diffractionTint * (fineGrating * 0.052 + concentricArcs * 0.068) * diffractionZone * dustSparkle;
    }

    // (2) 显影液冷暖色温微偏置：光标在留白区缓慢游走时，流场产生极浅的冷银/青灰与暖琥珀色温交替
    float slowWanderEnvelope = smoothstep(0.008, 0.14, speedClamped) * (1.0 - smoothstep(0.68, 1.85, speedClamped));
    float bathPresence = clamp(0.28 + slowWanderEnvelope * 0.72, 0.0, 1.0) * exp(-distMouse * 1.85) * (1.0 - corridorCalm * 0.5);
    float thermalWave = sin(u_developerPhase + (r.x - q.y) * 4.8 + distMouse * 5.6);

    vec3 coolSilverSlate = mix(ABYSS_SILVER, BLOOM_PINE, 0.42);
    vec3 warmAmberBath = mix(BLOOM_AMBER, BLOOM_PAPER, 0.38);
    vec3 developerShift = thermalWave >= 0.0
      ? warmAmberBath * (thermalWave * 0.044)
      : coolSilverSlate * ((-thermalWave) * 0.042);

    col = clamp(col + developerShift * bathPresence * (0.65 + 0.35 * wLiminal), vec3(0.0), vec3(1.0));
  }

  // -------------------------------------------------------------------------
  // 5. 破茧冲击波光晕 & 屏息蓄力聚能环
  // -------------------------------------------------------------------------
  if (shockGlow > 0.001) {
    vec3 shockTint = mix(BLOOM_AMBER, BLOOM_FLAME, 0.38);
    col += shockTint * shockGlow * 0.42;
    col += BLOOM_PAPER * pow(max(shockGlow, 0.0), 2.0) * 0.18;
  }

  if (u_holdCharge > 0.001) {
    float chargeRadius = mix(0.16, 0.055, u_holdCharge);
    float chargeRing = exp(-pow((distHold - chargeRadius) * 32.0, 2.0)) * u_holdCharge;
    vec3 chargeTint = mix(ABYSS_SILVER, BLOOM_AMBER, smoothstep(0.15, 0.95, u_holdCharge));
    col += chargeTint * chargeRing * 0.38;
    col *= 1.0 - exp(-distHold * 6.5) * u_holdCharge * 0.20;
  }

  // -------------------------------------------------------------------------
  // 6. 极克制的 RGB 色差分离
  // -------------------------------------------------------------------------
  float caIntensity =
    min(speedClamped * 0.022, 0.028) * exp(-distMouse * 2.2) +
    scrollMag * 0.012 * (1.0 - corridorCalm * 0.65) +
    shockRing * 0.044;

  if (caIntensity > 0.0015 && u_qualityTier > 0.25 && u_reducedMotion < 0.5) {
    vec2 caDir = speedClamped > 0.05
      ? normalize(u_velocity + vec2(0.0001))
      : scrollMag > 0.05
        ? vec2(0.0, u_scrollVelocity >= 0.0 ? 1.0 : -1.0)
        : mouseDir;
    float edgeR = fbm2(warpCoord + 2.0 * r + caDir * (0.14 + caIntensity * 2.5));
    float edgeB = fbm2(warpCoord + 2.0 * r - caDir * (0.14 + caIntensity * 2.5));
    float chromaDelta = (edgeR - edgeB);

    col.r += chromaDelta * caIntensity * (2.6 + 1.4 * wBloom);
    col.b -= chromaDelta * caIntensity * (2.8 + 1.6 * wBloom);
    col = max(col, vec3(0.0));
  }

  // -------------------------------------------------------------------------
  // 7. 动态暗角（经历过深渊归来后边缘保留一丝冷铁凝重感）
  // -------------------------------------------------------------------------
  vec2 vigCoord = (uv - 0.5) * vec2(aspect * 0.68, 1.04);
  float vigDist = length(vigCoord);

  float vigInner = mix(0.18, 0.72, smoothstep(0.0, 0.96, u_tension)) - u_holdCharge * 0.14;
  float vigOuter = mix(0.76, 1.46, smoothstep(0.0, 0.96, u_tension)) - u_holdCharge * 0.16;
  float vigStrength = clamp(
    mix(0.92, 0.16, smoothstep(0.04, 0.94, u_tension)) + u_holdCharge * 0.24 + abyssResidue * 0.045 * liminalFocus,
    0.0,
    0.97
  );

  float vignette = smoothstep(vigInner, max(vigOuter, vigInner + 0.05), vigDist);
  col = mix(col, ABYSS_CARBON, vignette * vigStrength);

  // -------------------------------------------------------------------------
  // 8. 前景文字与极端对比度保护
  // -------------------------------------------------------------------------
  float extremeBloom = smoothstep(0.75, 0.96, u_tension);
  float readingCorridor = 1.0 - smoothstep(0.18, 0.78, length((uv - vec2(0.5, 0.48)) * vec2(1.15, 0.95)));
  float centralReadingZone = 1.0 - smoothstep(0.16, 0.74, length((uv - vec2(0.50, 0.48)) * vec2(1.08, 0.88)));

  if (extremeBloom > 0.001) {
    float guardMask = extremeBloom * centralReadingZone;
    float preLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(preLum) * vec3(0.88, 0.92, 1.04), guardMask * 0.22);
    col = mix(col, mix(ABYSS_CARBON, ABYSS_IRON, 0.42), guardMask * 0.30);
  }

  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float bloomCeiling = mix(0.46, 0.30, extremeBloom);
  float lumCeiling = mix(0.62, bloomCeiling, wBloom * readingCorridor);
  if (lum > lumCeiling) {
    float compressed = lumCeiling + (lum - lumCeiling) / (1.0 + (lum - lumCeiling) * 2.8);
    col *= compressed / max(lum, 0.0001);
  }
  col = col / (vec3(1.0) + col * 0.18);

  // -------------------------------------------------------------------------
  // 9. 纯净各向同性银盐动态颗粒
  // -------------------------------------------------------------------------
  float grainFrame = u_reducedMotion > 0.5 ? 0.0 : mod(floor(u_time * 24.0), 120.0);
  vec2 grainPx = floor(gl_FragCoord.xy / max(u_dpr * 0.85, 1.0));
  float gFine = hash12(grainPx + vec2(grainFrame * 59.17, grainFrame * 97.31));
  float gClump = hash12(floor(grainPx * 0.5) + vec2(grainFrame * 41.73, grainFrame * 73.19));
  float grain = (gFine * 0.72 + gClump * 0.28) - 0.5;

  float grainStrength =
    (mix(0.125, 0.032, smoothstep(0.0, 0.95, u_tension)) + u_holdCharge * 0.024 + abyssResidue * 0.012 * liminalFocus) *
    mix(1.0, 0.62, corridorCalm);
  col += vec3(grain) * grainStrength * (0.78 + 0.30 * (1.0 - u_tension));

  // 静默礼赞（4s 房间绝对静默）：微柔沉降对比度，退让出空间本身的呼吸
  if (u_silenceCalm > 0.004) {
    float calmLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 mutedField = mix(col, vec3(calmLum) * 0.88 + ABYSS_CARBON * 0.12, 0.42);
    col = mix(col, mutedField * 0.92, clamp(u_silenceCalm, 0.0, 1.0));
  }

  // -------------------------------------------------------------------------
  // 10. 先锋跃迁二：康德式“本体剖面视界”（建筑 X 光 / 池田亮司等高线与网格拓扑视图）
  //     纯极简 1px 工程黑 (#070709) / 纸白 (#EDEBE4) / 朱红 (#FF441A) 单色线稿体系
  // -------------------------------------------------------------------------
  if (u_noumenalFactor > 0.001) {
    float scanFront = clamp(u_noumenalFactor, 0.0, 1.0);
    float inNoumenal = 1.0 - smoothstep(scanFront - 0.003, scanFront + 0.003, uv.x);

    if (inNoumenal > 0.001) {
      // 压暗底层柔和光影至极高对比度胶片碳黑基底
      float baseLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 blueprintBase = mix(ABYSS_CARBON, ABYSS_IRON * 0.35, smoothstep(0.15, 0.85, baseLum) * 0.22);

      // 提取 FBM 势场、流场旋度与宣纸墨迹场的数学等高线拓扑
      float scalarField = clamp(f * 0.62 + length(r) * 0.26 + rdMemory * 0.38, 0.0, 1.0);

      // 次级等高线（24 阶，银盐灰雾 #9BA0AB 极细线）
      float minorPhase = abs(fract(scalarField * 24.0) - 0.5);
      float minorContour = 1.0 - smoothstep(0.022, 0.058, minorPhase);

      // 主等高线（8 阶，旧相纸暖白 #EDEBE4 锐利 1px 线）
      float majorPhase = abs(fract(scalarField * 8.0) - 0.5);
      float majorContour = 1.0 - smoothstep(0.014, 0.038, majorPhase);

      // 0.42 临界奇点分水岭等高线（炽焰朱红 #FF441A 刀锋线）
      float thresholdDist = abs(scalarField - 0.42);
      float thresholdContour = 1.0 - smoothstep(0.0035, 0.011, thresholdDist);

      // 瑞士建筑正交毫米网格（基于物理像素 gl_FragCoord，严格 1px 骨感）
      vec2 gridCell = mod(gl_FragCoord.xy, max(floor(64.0 * u_dpr), 32.0));
      float orthoGrid =
        (1.0 - step(1.0, gridCell.x)) + (1.0 - step(1.0, gridCell.y));
      orthoGrid = clamp(orthoGrid, 0.0, 1.0);

      vec3 noumenalCol = blueprintBase;
      noumenalCol = mix(noumenalCol, ABYSS_SILVER, minorContour * 0.24);
      noumenalCol = mix(noumenalCol, BLOOM_PAPER, orthoGrid * 0.085);
      noumenalCol = mix(noumenalCol, BLOOM_PAPER, majorContour * 0.56);
      noumenalCol = mix(noumenalCol, BLOOM_FLAME, thresholdContour * 0.88);

      col = mix(col, noumenalCol, inNoumenal);
    }

    // 0.45s 自左向右扫过的锐利白色光学扫描线前沿
    if (scanFront > 0.002 && scanFront < 0.998) {
      float laserLine = exp(-pow((uv.x - scanFront) * 320.0, 2.0));
      float laserTrail = exp(-pow((uv.x - max(scanFront - 0.012, 0.0)) * 95.0, 2.0)) * 0.35;
      col = mix(col, BLOOM_PAPER, clamp(laserLine, 0.0, 1.0));
      col += BLOOM_FLAME * laserTrail;
    }
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const PARTICLES_VERT = `
attribute vec4 a_seed;    // x: initX, y: initY, z: depthSize, w: phase
attribute vec4 a_motion;  // x: riseSpeed, y: swayAmp, z: twinkleFreq, w: colorMix

uniform float u_time;
uniform float u_tension;
uniform float u_dpr;
uniform float u_renderScale;
uniform vec2 u_mouse;
uniform vec2 u_resolution;
uniform float u_shockwaveAge;
uniform vec2 u_shockwaveOrigin;
uniform float u_shockwaveStrength;
uniform float u_scrollVelocity;
uniform float u_interActCalm;
uniform vec2 u_experienceResidue; // x: abyssResidue, y: bloomResidue
uniform vec2 u_chronos;           // x: thermalBias, y: particleTempo

varying float v_alpha;
varying float v_colorMix;
varying float v_warmth;

void main() {
  float wake = smoothstep(0.46, 0.94, u_tension);
  // 经历过破茧绽放后（bloomResidue > 0），即便回落至 0.42 临界黄昏，仍有少数被唤醒的星尘留存微弱慢呼吸
  float residueAwakened = u_experienceResidue.y * step(0.62, a_seed.z) * 0.36;
  float liminalHint = smoothstep(0.32, 0.56, u_tension) * (step(0.84, a_seed.z) * 0.22 + residueAwakened);
  float calm = clamp(u_interActCalm, 0.0, 1.0);
  float chronosTempo = clamp(u_chronos.y, 0.82, 1.12);

  float riseRate = a_motion.x * (0.48 + u_tension * 0.85) * chronosTempo * mix(1.0, 0.58, calm);
  float scrollLag = -u_scrollVelocity * (0.025 + 0.045 * a_seed.z) * (1.0 - calm * 0.5);
  float y = fract(a_seed.y + u_time * riseRate + scrollLag + 1.0);
  float sway = sin(u_time * (0.38 + a_motion.x * 6.0) + a_seed.w) * a_motion.y;
  float x = fract(a_seed.x + sway + 1.0);

  vec2 posUv = vec2(x, y);

  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 delta = (posUv - u_mouse) * vec2(aspect, 1.0);
  float dMouse = length(delta);
  vec2 push = (delta / max(dMouse, 0.002)) * exp(-dMouse * 4.5) * 0.026 * (0.35 + wake);
  posUv += vec2(push.x / max(aspect, 0.001), push.y);

  float shockBoost = 0.0;
  if (u_shockwaveAge >= 0.0 && u_shockwaveStrength > 0.001) {
    vec2 dS = (posUv - u_shockwaveOrigin) * vec2(aspect, 1.0);
    float distS = length(dS);
    float ringR = 1.62 * (1.0 - exp(-u_shockwaveAge * 1.32));
    float hit = exp(-pow((distS - ringR) * 10.5, 2.0)) * exp(-u_shockwaveAge * 1.28) * u_shockwaveStrength;
    shockBoost = hit * 0.72;
    vec2 impulse = (dS / max(distS, 0.002)) * hit * 0.026;
    posUv += vec2(impulse.x / max(aspect, 0.001), impulse.y);
  }

  float edgeFade = smoothstep(0.0, 0.14, y) * smoothstep(1.0, 0.84, y);
  float breathe = 0.42 + 0.58 * (0.5 + 0.5 * sin(u_time * a_motion.z + a_seed.w));

  float visibility = clamp(wake + liminalHint + shockBoost * 0.65, 0.0, 1.0);
  v_alpha = visibility * edgeFade * breathe * (0.48 + 0.52 * a_seed.z) * mix(1.0, 0.64, calm);
  v_colorMix = a_motion.w;
  v_warmth = clamp(u_tension + shockBoost * 0.35 + u_experienceResidue.y * 0.22 + u_chronos.x * 0.35, 0.0, 1.0);

  vec2 clip = posUv * 2.0 - 1.0;
  gl_Position = vec4(clip, 0.0, 1.0);

  float baseSize = mix(4.2, 22.0, pow(a_seed.z, 1.8));
  float breatheScale = 0.86 + 0.24 * breathe + shockBoost * 0.32;
  gl_PointSize = baseSize * breatheScale * u_dpr * u_renderScale * (0.72 + 0.34 * wake);
}
`;

export const PARTICLES_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying float v_alpha;
varying float v_colorMix;
varying float v_warmth;

const vec3 BLOOM_AMBER  = vec3(0.9490, 0.7216, 0.4471); // #F2B872
const vec3 BLOOM_PAPER  = vec3(0.9294, 0.9216, 0.8941); // #EDEBE4
const vec3 BLOOM_FLAME  = vec3(1.0000, 0.2667, 0.1020); // #FF441A
const vec3 STAR_COBALT  = vec3(0.4500, 0.6400, 0.9800); // 浅钴星尘高光

void main() {
  if (v_alpha < 0.004) discard;

  vec2 d = gl_PointCoord - vec2(0.5);
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;

  float core = exp(-r2 * 30.0);
  float halo = exp(-r2 * 6.8) * 0.54;
  float edgeMask = smoothstep(0.25, 0.06, r2);
  float intensity = (core + halo) * edgeMask;

  vec3 particleColor;
  if (v_colorMix < 0.45) {
    particleColor = mix(BLOOM_AMBER, BLOOM_PAPER, v_colorMix / 0.45);
  } else if (v_colorMix < 0.78) {
    particleColor = mix(BLOOM_PAPER, BLOOM_FLAME, (v_colorMix - 0.45) / 0.33 * 0.72);
  } else {
    particleColor = mix(STAR_COBALT, BLOOM_AMBER, v_warmth * 0.4);
  }

  vec3 finalRgb = mix(particleColor, BLOOM_PAPER, core * 0.58);
  gl_FragColor = vec4(finalRgb, intensity * v_alpha * 0.92);
}
`;
