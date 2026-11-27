export const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Pass 2a: Raw Structure Tensor E = Ix^2, F = Ix*Iy, G = Iy^2
export const STRUCTURE_TENSOR_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uTexelSize;
varying vec2 vUv;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec2 d = uTexelSize;
  float tl = luma(texture2D(tScene, vUv + vec2(-d.x,  d.y)).rgb);
  float tc = luma(texture2D(tScene, vUv + vec2( 0.0,  d.y)).rgb);
  float tr = luma(texture2D(tScene, vUv + vec2( d.x,  d.y)).rgb);
  float ml = luma(texture2D(tScene, vUv + vec2(-d.x,  0.0)).rgb);
  float mr = luma(texture2D(tScene, vUv + vec2( d.x,  0.0)).rgb);
  float bl = luma(texture2D(tScene, vUv + vec2(-d.x, -d.y)).rgb);
  float bc = luma(texture2D(tScene, vUv + vec2( 0.0, -d.y)).rgb);
  float br = luma(texture2D(tScene, vUv + vec2( d.x, -d.y)).rgb);

  float ix = (-tl + tr - 2.0 * ml + 2.0 * mr - bl + br) * 0.25;
  float iy = ( tl + 2.0 * tc + tr - bl - 2.0 * bc - br) * 0.25;

  gl_FragColor = vec4(ix * ix, ix * iy, iy * iy, 1.0);
}
`;

// Pass 2b/2c: Separable Gaussian Blur (sigma = 2.0) on Structure Tensor
export const TENSOR_BLUR_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexelSize;
uniform vec2 uDirection;
varying vec2 vUv;

void main() {
  // 11-tap Gaussian weights for sigma = 2.0
  float w[6];
  w[0] = 0.20236;
  w[1] = 0.17904;
  w[2] = 0.12401;
  w[3] = 0.06723;
  w[4] = 0.02853;
  w[5] = 0.00948;

  vec4 sum = texture2D(tInput, vUv) * w[0];
  vec2 stepUv = uDirection * uTexelSize;
  for (int i = 1; i <= 5; i++) {
    vec2 off = stepUv * float(i);
    sum += (texture2D(tInput, vUv + off) + texture2D(tInput, vUv - off)) * w[i];
  }
  gl_FragColor = vec4(sum.rgb, 1.0);
}
`;

// Pass 3: Depth-Adaptive 8-Sector Anisotropic Kuwahara Filter
export const KUWAHARA_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tTensor;
uniform sampler2D tDepth;
uniform vec2 uTexelSize;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uKuwaharaRadius;
varying vec2 vUv;

const float PI = 3.14159265359;

float getLinearDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  float zNdc = d * 2.0 - 1.0;
  return (2.0 * uCameraNear * uCameraFar) / max(uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear), 0.0001);
}

void main() {
  vec4 centerCol = texture2D(tScene, vUv);
  vec3 efg = texture2D(tTensor, vUv).rgb;
  float E = efg.r;
  float F = efg.g;
  float G = efg.b;

  float lambdaDiff = sqrt(max(0.0, (E - G) * (E - G) + 4.0 * F * F));
  float anisotropy = lambdaDiff / max(E + G, 1.0e-5);
  float phi = 0.5 * atan(2.0 * F, E - G);
  // Stroke runs tangent to edge (orthogonal to gradient)
  float theta = phi + PI * 0.5;

  float linearDepth = getLinearDepth(vUv);
  // Preserve delicate foreground/midground details (bridge, shutters, petals 0-18m) while fusing distant woods (32m+)
  float depthScale = mix(0.46, 1.08, smoothstep(18.0, 32.0, linearDepth));
  float effRadius = max(1.0, uKuwaharaRadius * depthScale);

  // Anisotropic scaling matrix aligning kernel with dominant brushstroke direction
  float alpha = clamp(anisotropy * 0.85, 0.0, 0.75);
  float scaleX = 1.0 + alpha;
  float scaleY = 1.0 / (1.0 + alpha);
  float c = cos(theta);
  float s = sin(theta);
  mat2 rot = mat2(c, -s, s, c);

  vec3 outColor = vec3(0.0);
  float totalW = 0.0;
  float q = 8.0;

  // Fast 8-sector anisotropic Kuwahara (4 rotated elliptical taps per sector, zero nested loop)
  vec3 centerS = centerCol.rgb;
  for (int k = 0; k < 8; k++) {
    float baseAng = -PI + (float(k) + 0.5) * (PI * 0.25);
    vec2 dir0 = vec2(cos(baseAng - 0.18), sin(baseAng - 0.18));
    vec2 dir1 = vec2(cos(baseAng + 0.18), sin(baseAng + 0.18));
    vec2 dirC = vec2(cos(baseAng), sin(baseAng));

    vec2 o0 = rot * vec2(dir0.x * scaleX, dir0.y * scaleY) * (effRadius * 0.48);
    vec2 o1 = rot * vec2(dir1.x * scaleX, dir1.y * scaleY) * (effRadius * 0.48);
    vec2 o2 = rot * vec2(dir0.x * scaleX, dir0.y * scaleY) * (effRadius * 0.92);
    vec2 o3 = rot * vec2(dir1.x * scaleX, dir1.y * scaleY) * (effRadius * 0.92);
    vec2 o4 = rot * vec2(dirC.x * scaleX, dirC.y * scaleY) * (effRadius * 0.72);

    vec3 c0 = texture2D(tScene, clamp(vUv + o0 * uTexelSize, vec2(0.001), vec2(0.999))).rgb;
    vec3 c1 = texture2D(tScene, clamp(vUv + o1 * uTexelSize, vec2(0.001), vec2(0.999))).rgb;
    vec3 c2 = texture2D(tScene, clamp(vUv + o2 * uTexelSize, vec2(0.001), vec2(0.999))).rgb;
    vec3 c3 = texture2D(tScene, clamp(vUv + o3 * uTexelSize, vec2(0.001), vec2(0.999))).rgb;
    vec3 c4 = texture2D(tScene, clamp(vUv + o4 * uTexelSize, vec2(0.001), vec2(0.999))).rgb;

    vec3 mean = centerS * 0.12 + (c0 + c1) * 0.22 + (c2 + c3) * 0.13 + c4 * 0.18;
    vec3 meanSq = centerS * centerS * 0.12
                + (c0 * c0 + c1 * c1) * 0.22
                + (c2 * c2 + c3 * c3) * 0.13
                + c4 * c4 * 0.18;
    vec3 varVec = max(vec3(0.0), meanSq - mean * mean);
    float sigma2 = varVec.r + varVec.g + varVec.b;
    float wk = 1.0 / (1.0 + pow(sigma2 * 48.0, 0.5 * q));
    outColor += mean * wk;
    totalW += wk;
  }

  vec3 kuwahara = outColor / max(totalW, 1.0e-5);
  // Preserve crisp bristle frequency in foreground while blending smoothly into distance
  float mixAmt = mix(0.64, 0.88, smoothstep(10.0, 28.0, linearDepth));
  gl_FragColor = vec4(mix(centerCol.rgb, kuwahara, mixAmt), 1.0);
}
`;

// Pass 4: Monet Pigment 3D LUT + Canvas Linen Impasto Finish + Debug Channels
export const MONET_FINISH_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tKuwahara;
uniform sampler2D tTensor;
uniform sampler2D tDepth;
uniform sampler2D tLutA;
uniform sampler2D tLutB;
uniform sampler2D tLinenWeave;
uniform sampler2D tLinenNormal;
uniform float uEraMix;
uniform float uLutStrength;
uniform float uCanvasStrength;
uniform vec2 uResolution;
uniform vec3 uSunDir;
uniform int uViewMode; // 0: Final, 1: Raw 3D, 2: Kuwahara only, 3: Tensor, 4: Split Raw vs Final
varying vec2 vUv;

vec3 linearToSrgb(vec3 lin) {
  vec3 c = clamp(lin, 0.0, 1.0);
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), c));
}

// Gentle Monet-friendly Filmic Curve (soft shoulder, lifted shadow floor)
vec3 filmicSoft(vec3 x) {
  vec3 c = max(x, vec3(0.0));
  return (c * (2.35 * c + 0.08)) / (c * (2.25 * c + 0.62) + 0.08);
}

// Sample 1024x32 unwrapped 32^3 LUT (flipY=false: slice=b along X, r within slice, g along Y)
vec3 sampleLut3D(sampler2D lutTex, vec3 srgb) {
  vec3 c = clamp(srgb, 0.0, 1.0);
  float bScaled = c.b * 31.0;
  float b0 = floor(bScaled);
  float b1 = min(31.0, b0 + 1.0);
  float fb = bScaled - b0;

  float uInTile = (c.r * 31.0 + 0.5) / 32.0;
  float v = (c.g * 31.0 + 0.5) / 32.0;

  float u0 = (b0 + uInTile) / 32.0;
  float u1 = (b1 + uInTile) / 32.0;

  vec3 col0 = texture2D(lutTex, vec2(u0, v)).rgb;
  vec3 col1 = texture2D(lutTex, vec2(u1, v)).rgb;
  return mix(col0, col1, fb);
}

void main() {
  if (uViewMode == 3) {
    // Structure tensor visualization: direction angle + anisotropy
    vec3 efg = texture2D(tTensor, vUv).rgb;
    float E = efg.r, F = efg.g, G = efg.b;
    float aniso = sqrt(max(0.0, (E - G) * (E - G) + 4.0 * F * F)) / max(E + G, 1.0e-5);
    float theta = 0.5 * atan(2.0 * F, E - G) + 1.5708;
    vec3 vis = 0.5 + 0.5 * vec3(cos(2.0 * theta), sin(2.0 * theta), aniso * 2.0 - 1.0);
    gl_FragColor = vec4(vis, 1.0);
    return;
  }

  bool showRawHalf = (uViewMode == 1) || (uViewMode == 4 && vUv.x < 0.5);
  if (uViewMode == 4 && abs(vUv.x - 0.5) < 0.0018) {
    // Crisp white divider line for debug_raw_vs_final split view
    gl_FragColor = vec4(0.96, 0.94, 0.90, 1.0);
    return;
  }

  if (showRawHalf) {
    vec3 rawLin = texture2D(tScene, vUv).rgb;
    vec3 rawSrgb = linearToSrgb(filmicSoft(rawLin));
    gl_FragColor = vec4(rawSrgb, 1.0);
    return;
  }

  vec3 kuwLin = texture2D(tKuwahara, vUv).rgb;
  vec3 baseSrgb = linearToSrgb(filmicSoft(kuwLin));

  if (uViewMode == 2) {
    gl_FragColor = vec4(baseSrgb, 1.0);
    return;
  }

  // Apply blended 3D Monet Pigment LUT
  vec3 lutA = sampleLut3D(tLutA, baseSrgb);
  vec3 lutB = sampleLut3D(tLutB, baseSrgb);
  vec3 gradedSrgb = mix(baseSrgb, mix(lutA, lutB, uEraMix), uLutStrength);

  // Subtle seamless linen canvas weave + directional canvas relief lighting
  vec2 canvasUv = (vUv * uResolution) / 512.0 * 1.15;
  float weave = texture2D(tLinenWeave, canvasUv).r; // centered ~0.5
  vec3 weaveN = texture2D(tLinenNormal, canvasUv).xyz * 2.0 - 1.0;
  vec3 light2D = normalize(vec3(uSunDir.x, uSunDir.y + 0.35, 0.65));
  float weaveRelief = dot(weaveN, light2D) - light2D.z;

  float grainMod = ((weave - 0.5) * 0.16 + weaveRelief * 0.08) * uCanvasStrength;
  vec3 finalSrgb = clamp(gradedSrgb + grainMod * (0.65 + 0.35 * gradedSrgb), 0.0, 1.0);

  gl_FragColor = vec4(finalSrgb, 1.0);
}
`;
