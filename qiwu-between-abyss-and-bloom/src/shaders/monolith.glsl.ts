/**
 * 纯数学拓扑光学异物「栖梧之核 / The Liminal Stone」GLSL 着色器
 * - 零外部 3D 模型，纯 GLSL Sphere Tracing（包围球早期剔除 + 48~56 步硬上限）
 * - 三态 SDF 拓扑形变（Polynomial Smooth Minimum `smin`）：
 *   1) 深渊秩序 (tension -> 0.05): 刀削黑曜石多面体晶体，极窄菲涅尔冷银锋芒
 *   2) 临界黄昏 (tension -> 0.42): 磨砂琉璃莫比乌斯环结 / Gyroid 干涉体，RGB 柯西色散折射背景字形纹理
 *   3) 炽烈自由 (tension -> 0.95): 6 颗失重液态水银/琥珀球体 (Metaballs smin 拉丝聚散 + 鼠标磁力牵引)
 */

export const MONOLITH_VERT = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const MONOLITH_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 v_uv;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_tension;
uniform vec2 u_mouse;         // 局部归一化鼠标坐标 [0..1]
uniform float u_maxSteps;     // high: 52.0, balanced: 44.0
uniform float u_noumenalFactor;
uniform sampler2D u_glyphTex; // Z-Back 背景竖排明朝体字形纹理，供物理色散折射采样

// 锁定 AGENTS.md 双极色板
const vec3 ABYSS_CARBON = vec3(0.0275, 0.0275, 0.0353); // #070709
const vec3 ABYSS_SILVER = vec3(0.6078, 0.6275, 0.6706); // #9BA0AB
const vec3 ABYSS_IRON   = vec3(0.0784, 0.0980, 0.1373); // #141923

const vec3 BLOOM_COBALT = vec3(0.0706, 0.2196, 0.7098); // #1238B5
const vec3 BLOOM_FLAME  = vec3(1.0000, 0.2667, 0.1020); // #FF441A
const vec3 BLOOM_AMBER  = vec3(0.9490, 0.7216, 0.4471); // #F2B872
const vec3 BLOOM_PAPER  = vec3(0.9294, 0.9216, 0.8941); // #EDEBE4
const vec3 BLOOM_PINE   = vec3(0.1725, 0.2510, 0.2078); // #2C4035

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// 多项式平滑最小值与平滑最大值（C1 连续拓扑融合）
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

// 1) 深渊秩序态：棱角刀削正八面体黑曜石晶体 + 非对称切面
float sdOctahedron(vec3 p, float s) {
  p = abs(p);
  float m = p.x + p.y + p.z - s;
  vec3 q;
  if (3.0 * p.x < m) q = p.xyz;
  else if (3.0 * p.y < m) q = p.yzx;
  else if (3.0 * p.z < m) q = p.zxy;
  else return m * 0.57735027;
  float k = clamp(0.5 * (q.z - q.y + s), 0.0, s);
  return length(vec3(q.x, q.y - s + k, q.z - k));
}

float sdObsidianCrystal(vec3 p, float t) {
  vec3 q = p;
  q.xz *= rot2(t * 0.24);
  q.xy *= rot2(0.32 + sin(t * 0.18) * 0.08);
  float oct = sdOctahedron(q * vec3(1.06, 0.86, 1.06), 0.94);
  // 两组非对称斜切晶面，雕琢出黑曜石锋利切角
  float cutA = dot(q, normalize(vec3(0.62, 0.58, -0.52))) - 0.54;
  float cutB = dot(q, normalize(vec3(-0.74, 0.42, 0.52))) - 0.58;
  float d = smax(oct, cutA, 0.015);
  d = smax(d, cutB, 0.015);
  return d;
}

// 2) 临界黄昏态：磨砂琉璃莫比乌斯环结 + Gyroid 干涉体
float sdLiminalMobius(vec3 p, float t) {
  vec3 q = p;
  q.xz *= rot2(t * 0.28 + 0.4);
  q.yz *= rot2(0.42 + sin(t * 0.32) * 0.12);

  float R = 0.62;
  float r = length(q.xz) - R;
  float angle = atan(q.z, q.x);
  vec2 ringP = vec2(r, q.y);
  // 半周莫比乌斯扭转 (0.5 * angle * 3 形成三叶扭转双股环结)
  ringP *= rot2(angle * 1.5 + t * 0.22);

  // 双股椭圆形截面，通过 smin 融合成有机琉璃环结
  vec2 dA = abs(ringP - vec2(0.0, 0.115)) - vec2(0.11, 0.065);
  vec2 dB = abs(ringP + vec2(0.0, 0.115)) - vec2(0.11, 0.065);
  float strandA = length(max(dA, 0.0)) + min(max(dA.x, dA.y), 0.0) - 0.048;
  float strandB = length(max(dB, 0.0)) + min(max(dB.x, dB.y), 0.0) - 0.048;
  float mobius = smin(strandA, strandB, 0.095);

  // 叠加极克制的 Gyroid 极小曲面干涉，形成琉璃内部波纹厚度变化
  float gyroid = dot(sin(q * 5.2), cos(q.yzx * 5.2)) * 0.022;
  return mobius + gyroid;
}

// 3) 炽烈自由态：6 颗受鼠标磁力牵引、以 smin 拉丝聚散的失重液态水银/琥珀球体
float sdBloomMetaballs(vec3 p, float t, vec2 mouseNdc) {
  vec3 magnet = vec3(mouseNdc.x * 0.48, mouseNdc.y * 0.48, 0.12);
  float d = 10.0;

  // 6 颗不同轨道相位与尺度比例的液态球体
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float phase = fi * 1.0472 + t * (0.42 + fi * 0.07);
    vec3 orb = vec3(
      sin(phase * 1.15 + fi) * (0.42 + 0.14 * sin(t * 0.5 + fi)),
      cos(phase * 0.92 + fi * 1.7) * (0.44 + 0.12 * cos(t * 0.4 + fi)),
      sin(phase * 0.78 - fi * 0.9) * 0.34
    );
    // 鼠标磁力轻柔牵引前排液滴
    float pullW = 0.22 + 0.18 * sin(fi * 1.3);
    orb = mix(orb, orb + magnet, pullW);
    float radius = 0.21 + 0.065 * sin(fi * 2.1 + t * 0.8);
    float sphereD = length(p - orb) - radius;
    d = i == 0 ? sphereD : smin(d, sphereD, 0.26);
  }
  return d;
}

float mapScene(vec3 p) {
  float t = u_time;
  vec2 mouseNdc = (u_mouse - 0.5) * 2.0;

  // 鼠标微倾视差旋转
  p.xz *= rot2(mouseNdc.x * 0.22);
  p.yz *= rot2(-mouseNdc.y * 0.18);

  // 三态权重分布：Abyss (0.05) -> Liminal (0.42) -> Bloom (0.95)
  float wLiminal = smoothstep(0.08, 0.42, u_tension);
  float wBloom   = smoothstep(0.48, 0.92, u_tension);

  float dAbyss = sdObsidianCrystal(p, t);
  float dLiminal = sdLiminalMobius(p, t);
  float dBloom = sdBloomMetaballs(p, t, mouseNdc);

  float d = mix(dAbyss, dLiminal, wLiminal);
  d = mix(d, dBloom, wBloom);
  return d;
}

// 四面体差分法线，仅 4 次 SDF 采样，性能优于 6 次中心差分
vec3 calcNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.0022;
  return normalize(
    k.xyy * mapScene(p + k.xyy * h) +
    k.yyx * mapScene(p + k.yyx * h) +
    k.yxy * mapScene(p + k.yxy * h) +
    k.xxx * mapScene(p + k.xxx * h)
  );
}

// 环境光场采样（模拟双极演播室柔光箱与边缘虹彩高光）
vec3 sampleEnv(vec3 dir, float tension) {
  float wLim = smoothstep(0.08, 0.44, tension);
  float wBlm = smoothstep(0.46, 0.94, tension);

  float keyLight = pow(max(dot(dir, normalize(vec3(0.65, 0.72, 0.35))), 0.0), 8.0);
  float rimLight = pow(max(dot(dir, normalize(vec3(-0.78, -0.25, 0.55))), 0.0), 6.0);
  float horizon = smoothstep(-0.35, 0.45, dir.y);

  vec3 envAbyss = mix(ABYSS_CARBON, ABYSS_IRON, horizon * 0.55) + ABYSS_SILVER * (keyLight * 0.95 + rimLight * 0.45);
  vec3 envLiminal = mix(ABYSS_IRON * 0.85, BLOOM_COBALT * 0.55, horizon) +
                    BLOOM_AMBER * keyLight * 1.15 +
                    BLOOM_PAPER * rimLight * 0.72;
  vec3 envBloom = mix(BLOOM_COBALT * 0.88, BLOOM_FLAME * 0.72, dir.x * 0.5 + 0.5) +
                  BLOOM_AMBER * keyLight * 1.35 +
                  BLOOM_PAPER * rimLight * 0.95;

  vec3 env = mix(envAbyss, envLiminal, wLim);
  return mix(env, envBloom, wBlm);
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  vec3 ro = vec3(0.0, 0.0, 3.65);
  vec3 rd = normalize(vec3(p, -2.05));

  // -------------------------------------------------------------------------
  // 1. 包围球解析早期剔除 (Bounding Sphere R = 1.54)
  // -------------------------------------------------------------------------
  float b = dot(ro, rd);
  float c = dot(ro, ro) - 1.54 * 1.54;
  float disc = b * b - c;
  if (disc < 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float sqrtDisc = sqrt(disc);
  float tNear = max(-b - sqrtDisc, 0.2);
  float tFar = min(-b + sqrtDisc, 6.2);

  // -------------------------------------------------------------------------
  // 2. Sphere Tracing 光线步进（严格限制 44~54 步）
  // -------------------------------------------------------------------------
  float t = tNear;
  float d = 1.0;
  float minD = 1e4;
  bool hit = false;

  for (int i = 0; i < 54; i++) {
    if (float(i) >= u_maxSteps) break;
    vec3 pos = ro + rd * t;
    d = mapScene(pos);
    minD = min(minD, d);
    if (d < 0.0014) {
      hit = true;
      break;
    }
    t += d * 0.92;
    if (t > tFar) break;
  }

  if (!hit) {
    // 亚像素边缘抗锯齿光晕（仅在紧贴轮廓 0.014 内保留极微菲涅尔余晖）
    float edgeSoft = smoothstep(0.014, 0.0, minD);
    if (edgeSoft <= 0.001) {
      gl_FragColor = vec4(0.0);
      return;
    }
    vec3 rimGlow = mix(ABYSS_SILVER, BLOOM_AMBER, smoothstep(0.15, 0.75, u_tension));
    gl_FragColor = vec4(rimGlow * 0.45, edgeSoft * 0.24);
    return;
  }

  vec3 hitPos = ro + rd * t;
  vec3 N = calcNormal(hitPos);
  vec3 V = -rd;
  float NoV = clamp(dot(N, V), 0.0, 1.0);

  // -------------------------------------------------------------------------
  // 3. 康德式“本体剖面视界” 1px 建筑等距线框与曲率切片模式
  // -------------------------------------------------------------------------
  if (u_noumenalFactor > 0.02) {
    float topoBands = abs(fract(hitPos.y * 9.0) - 0.5);
    float topoX = abs(fract(hitPos.x * 7.0) - 0.5);
    float wireY = 1.0 - smoothstep(0.03, 0.075, topoBands);
    float wireX = 1.0 - smoothstep(0.03, 0.075, topoX);
    float rimLine = pow(1.0 - NoV, 3.2);
    float thresholdCut = 1.0 - smoothstep(0.015, 0.04, abs(hitPos.y));

    vec3 bpCol = ABYSS_CARBON;
    bpCol = mix(bpCol, BLOOM_PAPER, clamp(wireY * 0.65 + wireX * 0.35 + rimLine * 0.7, 0.0, 1.0));
    bpCol = mix(bpCol, BLOOM_FLAME, thresholdCut * 0.92);

    float bpAlpha = clamp(0.45 + rimLine * 0.45 + wireY * 0.4, 0.0, 0.96);
    if (u_noumenalFactor > 0.98) {
      gl_FragColor = vec4(bpCol, bpAlpha);
      return;
    }
  }

  // -------------------------------------------------------------------------
  // 4. 三态物理光学着色（黑曜石菲涅尔 / 琉璃柯西色散折射 / 液态水银焦散）
  // -------------------------------------------------------------------------
  float wLim = smoothstep(0.08, 0.42, u_tension);
  float wBlm = smoothstep(0.48, 0.92, u_tension);

  vec3 R = reflect(rd, N);
  vec3 envRefl = sampleEnv(R, u_tension);
  float fresnel = pow(1.0 - NoV, 4.6);

  // [状态 A] 深渊秩序：极低粗糙度黑曜石晶体，极窄冷银锋芒
  vec3 colAbyss = ABYSS_CARBON * (0.7 + 0.3 * NoV);
  float sharpSpec = pow(max(dot(R, normalize(vec3(0.55, 0.72, 0.42))), 0.0), 64.0);
  colAbyss += ABYSS_SILVER * (fresnel * 0.78 + sharpSpec * 0.92);

  // [状态 B] 临界黄昏：磨砂琉璃折射 + RGB 三通道柯西色散 (Cauchy Dispersion)
  vec3 refrR = refract(rd, N, 1.0 / 1.482);
  vec3 refrG = refract(rd, N, 1.0 / 1.518);
  vec3 refrB = refract(rd, N, 1.0 / 1.562);

  // 将折射光线映射回背景明朝体字形纹理 u_glyphTex 坐标，产生真实透镜弯折与三色色散
  vec2 uvR = clamp(uv + refrR.xy * 0.24, 0.0, 1.0);
  vec2 uvG = clamp(uv + refrG.xy * 0.24, 0.0, 1.0);
  vec2 uvB = clamp(uv + refrB.xy * 0.24, 0.0, 1.0);

  vec4 gR = texture2D(u_glyphTex, uvR);
  vec4 gG = texture2D(u_glyphTex, uvG);
  vec4 gB = texture2D(u_glyphTex, uvB);

  vec3 dispersedGlyph = vec3(gR.r * gR.a, gG.g * gG.a, gB.b * gB.a);
  vec3 dispersedEnv = vec3(
    sampleEnv(refrR, u_tension).r,
    sampleEnv(refrG, u_tension).g,
    sampleEnv(refrB, u_tension).b
  );
  // 比尔-朗伯体积吸收（松烟青 / 冷铁玻璃体色）
  vec3 glassTint = mix(ABYSS_IRON, BLOOM_PINE, 0.45);
  vec3 colLiminal = mix(glassTint * 0.52, dispersedEnv * 0.72, 0.62) + dispersedGlyph * 1.25;
  vec3 iridescence = mix(BLOOM_COBALT, BLOOM_AMBER, fresnel);
  colLiminal += envRefl * (0.14 + 0.68 * fresnel) + iridescence * fresnel * 0.45;

  // [状态 C] 炽烈自由：失重液态水银 / 熔融琥珀焦散
  vec3 mercuryBase = mix(BLOOM_COBALT * 0.55, BLOOM_AMBER * 0.85, NoV);
  float caustic = pow(max(dot(N, normalize(vec3(-0.4, 0.65, 0.65))), 0.0), 18.0);
  vec3 colBloom = mix(mercuryBase, envRefl, 0.62 + 0.35 * fresnel);
  colBloom += BLOOM_FLAME * (fresnel * 0.55) + BLOOM_PAPER * caustic * 0.85;
  colBloom += dispersedGlyph * 0.48 * (1.0 - fresnel);

  vec3 finalRgb = mix(colAbyss, colLiminal, wLim);
  finalRgb = mix(finalRgb, colBloom, wBlm);

  // 剖面模式过渡混合
  if (u_noumenalFactor > 0.02) {
    float topoBands = abs(fract(hitPos.y * 9.0) - 0.5);
    float wireY = 1.0 - smoothstep(0.03, 0.075, topoBands);
    float rimLine = pow(1.0 - NoV, 3.2);
    float thresholdCut = 1.0 - smoothstep(0.015, 0.04, abs(hitPos.y));
    vec3 bpCol = mix(ABYSS_CARBON, BLOOM_PAPER, clamp(wireY * 0.65 + rimLine * 0.75, 0.0, 1.0));
    bpCol = mix(bpCol, BLOOM_FLAME, thresholdCut * 0.92);
    finalRgb = mix(finalRgb, bpCol, u_noumenalFactor);
  }

  // 黑曜石与液态金属不透明感较高；临界琉璃态中心保留通透感以透出底层墨迹与字形
  float alphaAbyss = 0.96;
  float alphaLiminal = clamp(0.46 + fresnel * 0.48 + max(gG.a, 0.0) * 0.35, 0.0, 0.96);
  float alphaBloom = clamp(0.84 + fresnel * 0.14, 0.0, 0.98);
  float finalAlpha = mix(alphaAbyss, alphaLiminal, wLim);
  finalAlpha = mix(finalAlpha, alphaBloom, wBlm);
  finalAlpha = mix(finalAlpha, 0.92, u_noumenalFactor * 0.5);

  gl_FragColor = vec4(clamp(finalRgb, 0.0, 1.0), clamp(finalAlpha, 0.0, 1.0));
}
`;
