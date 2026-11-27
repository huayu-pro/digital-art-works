/**
 * Shared WebGL2 GLSL ES 3.00 vertex shader and calibrated Display-P3 / Oklab color science
 * + Interleaved Gradient Noise for the RGBA16F optical universe.
 */

export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Single full-viewport triangle covering NDC clip space with zero VBO overhead
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const GLSL_COLOR_COMMON = /* glsl */ `
// Exact Björn Ottosson Oklab -> LMS^(1/3) inverse matrix (M2_inv)
const mat3 M2_inv = mat3(
  1.0,  0.3963377774,  0.2158037573,
  1.0, -0.1055613458, -0.0638541728,
  1.0, -0.0894841775, -1.2914855480
);

// LMS -> Linear Display-P3 chromaticity transfer matrix (D65 white row-sum = 1.0)
const mat3 M_LMS_to_P3 = mat3(
   3.127770, -2.257137,  0.129367,
  -1.091009,  2.413332, -0.322323,
  -0.026010, -0.508045,  1.534055
);

// LMS -> Linear sRGB chromaticity transfer matrix (D65 white row-sum = 1.0)
const mat3 M_LMS_to_sRGB = mat3(
   4.076742, -3.307712,  0.230970,
  -1.268438,  2.609757, -0.341319,
  -0.004196, -0.703419,  1.707615
);

// Note: GLSL mat3(row0, row1, row2) in column-major order requires transpose or dot-per-row.
// Using explicit dot() on row vectors guarantees zero row/column ambiguity across drivers.
vec3 oklabToLinearOutput(vec3 lab, float useP3) {
  float l_ = dot(vec3(1.0,  0.3963377774,  0.2158037573), lab);
  float m_ = dot(vec3(1.0, -0.1055613458, -0.0638541728), lab);
  float s_ = dot(vec3(1.0, -0.0894841775, -1.2914855480), lab);

  vec3 lms = vec3(l_ * l_ * l_, m_ * m_ * m_, s_ * s_ * s_);

  vec3 linP3 = vec3(
    dot(vec3( 3.127770, -2.257137,  0.129367), lms),
    dot(vec3(-1.091009,  2.413332, -0.322323), lms),
    dot(vec3(-0.026010, -0.508045,  1.534055), lms)
  );

  vec3 linSrgb = vec3(
    dot(vec3( 4.076742, -3.307712,  0.230970), lms),
    dot(vec3(-1.268438,  2.609757, -0.341319), lms),
    dot(vec3(-0.004196, -0.703419,  1.707615), lms)
  );

  vec3 lin = mix(linSrgb, linP3, step(0.5, useP3));

  // Soft luminance-preserving gamut guard so wide P3 hues never hard-clip on sRGB panels
  float lum = dot(lin, vec3(0.228975, 0.691739, 0.079287));
  float minC = min(lin.r, min(lin.g, lin.b));
  if (minC < 0.0 && lum > 0.001) {
    lin = mix(vec3(lum), lin, lum / (lum - minC));
  }
  float maxC = max(lin.r, max(lin.g, lin.b));
  if (maxC > 1.0 && maxC > lum + 0.001) {
    lin = mix(vec3(lum), lin, clamp((1.0 - lum) / (maxC - lum), 0.0, 1.0));
  }
  return clamp(lin, 0.0, 1.0);
}

// HDR Oklab -> Linear Display-P3 / sRGB (preserves radiant highlights > 1.0 in RGBA16F passes)
vec3 oklabToLinearUnclamped(vec3 lab, float useP3) {
  float l_ = dot(vec3(1.0,  0.3963377774,  0.2158037573), lab);
  float m_ = dot(vec3(1.0, -0.1055613458, -0.0638541728), lab);
  float s_ = dot(vec3(1.0, -0.0894841775, -1.2914855480), lab);

  vec3 lms = vec3(l_ * l_ * l_, m_ * m_ * m_, s_ * s_ * s_);

  vec3 linP3 = vec3(
    dot(vec3( 3.127770, -2.257137,  0.129367), lms),
    dot(vec3(-1.091009,  2.413332, -0.322323), lms),
    dot(vec3(-0.026010, -0.508045,  1.534055), lms)
  );

  vec3 linSrgb = vec3(
    dot(vec3( 4.076742, -3.307712,  0.230970), lms),
    dot(vec3(-1.268438,  2.609757, -0.341319), lms),
    dot(vec3(-0.004196, -0.703419,  1.707615), lms)
  );

  vec3 lin = mix(linSrgb, linP3, step(0.5, useP3));
  float lum = dot(lin, vec3(0.228975, 0.691739, 0.079287));
  float minC = min(lin.r, min(lin.g, lin.b));
  if (minC < 0.0 && lum > 0.001) {
    lin = mix(vec3(lum), lin, lum / (lum - minC));
  }
  return max(lin, vec3(0.0));
}

// Exact inverse: Linear Display-P3 or Linear sRGB -> Cartesian Oklab
vec3 linearOutputToOklab(vec3 lin, float useP3) {
  vec3 safe = max(lin, vec3(0.0));

  // Exact inverse of M_LMS_to_P3 (D65 row-sums = 1.000000)
  vec3 lmsP3 = vec3(
    dot(vec3(0.481380, 0.462119, 0.056502), safe),
    dot(vec3(0.228832, 0.653217, 0.117951), safe),
    dot(vec3(0.083946, 0.224166, 0.691888), safe)
  );

  // Exact Björn Ottosson Linear sRGB -> LMS (D65 row-sums = 1.000000)
  vec3 lmsSrgb = vec3(
    dot(vec3(0.4122214708, 0.5363325363, 0.0514459929), safe),
    dot(vec3(0.2119034982, 0.6806995451, 0.1073969566), safe),
    dot(vec3(0.0883024619, 0.2817188376, 0.6299787005), safe)
  );

  vec3 lms = max(mix(lmsSrgb, lmsP3, step(0.5, useP3)), vec3(0.0));
  vec3 lms_ = pow(lms, vec3(1.0 / 3.0));

  return vec3(
    dot(vec3(0.2104542553,  0.7936177850, -0.0040720468), lms_),
    dot(vec3(1.9779984951, -2.4285922050,  0.4505937099), lms_),
    dot(vec3(0.0259040371,  0.7827717662, -0.8086757660), lms_)
  );
}

// High-Key Mother-of-Pearl Perceptual Tonemapper:
// Smooth pearl highlight rolloff for L > 0.935 (eliminates harsh blown white) +
// velvety luminous shadow floor (guarantees strictly 0.0% dead-dark Y < 0.08 pixels).
vec3 highKeyMotherOfPearlTonemap(vec3 linRadiant, float useP3) {
  vec3 lab = linearOutputToOklab(max(linRadiant, vec3(0.0)), useP3);

  if (lab.x > 0.935) {
    float excess = lab.x - 0.935;
    lab.x = 0.935 + 0.062 * tanh(excess / 0.085);
    float roll = clamp(excess / 0.24, 0.0, 1.0);
    // Gently pull peak highlight chroma toward warm alabaster milk-pearl
    lab.yz = mix(lab.yz, vec2(0.0010, 0.0096), roll * 0.56);
  }

  if (lab.x < 0.495) {
    float deficit = 0.495 - lab.x;
    lab.x = 0.495 - 0.032 * tanh(deficit / 0.095);
  }

  vec3 lin = oklabToLinearOutput(lab, useP3);

  // Explicit BT.709 relative luminance guard so saturated deep lapis stays velvety & luminous
  float relY = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  if (relY < 0.098) {
    float lift = 0.098 - relY;
    lin = clamp(lin + vec3(0.90, 0.98, 1.12) * lift, 0.0, 1.0);
  }
  return lin;
}

vec3 linearToSrgbEncode(vec3 c) {
  vec3 safe = clamp(c, 0.0, 1.0);
  vec3 low = safe * 12.92;
  vec3 high = 1.055 * pow(max(safe, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), safe));
}

// Jimenez (2014) Interleaved Gradient Noise — blue-noise-like spatial spectrum for anti-banding
float interleavedGradientNoise(vec2 fragCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(fragCoord, magic.xy)));
}

// Exact triangular-PDF IGN micro-dither in [-0.5/255.0, +0.5/255.0] eliminating 8-bit pastel banding
float triangularIgnDither(vec2 fragCoord) {
  float n1 = interleavedGradientNoise(fragCoord);
  float n2 = interleavedGradientNoise(fragCoord + vec2(47.0, 17.0));
  return (n1 - n2) * (0.5 / 255.0);
}

/**
 * Shared 3D Liquid-Crystal Optical Relief Shading & Text-Transmitted Refractive Caustics.
 * Reads uSceneOpticalA (RGB linear tint/radiance, A = materialClass * cov) and
 * uSceneOpticalB (R = H * cov, GB = Y-up normal n_xy * cov, A = cov).
 */
vec3 shadeOpticalReliefWithCaustics(
  vec3 bgLinear,
  vec2 uv,
  sampler2D opticalA,
  sampler2D opticalB,
  vec2 atlasTexelSize,
  float breathValue,
  float useP3
) {
  // Oblique zenith Mediterranean noon light direction (upper-right -> lower-left in UV)
  vec2 lightDir2D = normalize(vec2(-0.56, -0.83));
  vec3 lightDir3D = normalize(vec3(0.42, 0.62, 0.66));
  vec3 viewDir3D = vec3(0.0, 0.0, 1.0);
  vec3 halfVec = normalize(lightDir3D + viewDir3D);

  // 1. Backlit Text-Transmitted Refractive Caustics & Soft Colored Penumbra
  //    Sample slightly upwind along the light vector to evaluate rays refracted onto vUv
  float reach = 0.0085 + 0.0022 * breathValue;
  vec2 causticUv = clamp(uv - lightDir2D * reach, 0.001, 0.999);
  vec2 penumbraUvA = clamp(uv - lightDir2D * (reach * 1.42) + vec2(0.0026, -0.0012), 0.001, 0.999);
  vec2 penumbraUvB = clamp(uv - lightDir2D * (reach * 0.72) + vec2(-0.0024, 0.0016), 0.001, 0.999);

  vec4 cB = texture(opticalB, causticUv);
  vec4 pBA = texture(opticalB, penumbraUvA);
  vec4 pBB = texture(opticalB, penumbraUvB);

  // Convex lens convergence: positive divergence of outward surface normal concentrates light
  vec2 gradStep = atlasTexelSize * 2.1;
  vec2 nL = texture(opticalB, clamp(causticUv - vec2(gradStep.x, 0.0), 0.001, 0.999)).gb;
  vec2 nR = texture(opticalB, clamp(causticUv + vec2(gradStep.x, 0.0), 0.001, 0.999)).gb;
  vec2 nD = texture(opticalB, clamp(causticUv - vec2(0.0, gradStep.y), 0.001, 0.999)).gb;
  vec2 nU = texture(opticalB, clamp(causticUv + vec2(0.0, gradStep.y), 0.001, 0.999)).gb;

  float rayConvergence = clamp(((nR.x - nL.x) + (nU.y - nD.y)) * 0.58, 0.0, 1.0);
  float causticCore = rayConvergence * smoothstep(0.06, 0.58, cB.r);

  // Restrained 2-3 hue optical penumbra tints (cerulean-air + warm apricot-saffron, NEVER gray!)
  vec3 ceruleanTint = oklabToLinearOutput(vec3(0.74, -0.052, -0.128), useP3);
  vec3 apricotTint = oklabToLinearOutput(vec3(0.83, 0.110, 0.138), useP3);
  vec3 causticGold = oklabToLinearOutput(vec3(0.992, 0.022, 0.118), useP3);

  vec3 litBg = bgLinear;
  float shadowA = pBA.a * 0.155;
  float shadowB = pBB.a * 0.135;
  litBg = mix(litBg, litBg * mix(vec3(1.0), ceruleanTint, 0.68), shadowA);
  litBg = mix(litBg, litBg * mix(vec3(1.0), apricotTint, 0.58), shadowB);

  // Luminous honey-platinum refractive caustic filament nested inside backlit crystal shadow
  litBg = mix(litBg, min(vec3(1.0), litBg * 0.68 + causticGold * 0.48), causticCore * 0.68);

  // 2. Front Liquid-Crystal 3D Relief Shading (uSceneOpticalA + uSceneOpticalB)
  vec4 optA = texture(opticalA, uv);
  vec4 optB = texture(opticalB, uv);
  float cov = clamp(optB.a, 0.0, 1.0);
  if (cov <= 0.002) {
    return litBg;
  }

  float H = clamp(optB.r / max(cov, 1e-4), 0.0, 1.0);
  vec2 nxy = clamp(optB.gb / max(cov, 1e-4), vec2(-1.0), vec2(1.0));
  float nz = sqrt(max(0.08, 1.0 - dot(nxy, nxy)));
  vec3 N = normalize(vec3(nxy, nz));
  float matClass = clamp(optA.a / max(cov, 1e-4), 0.0, 1.0);

  // Diffuse sculptural wrap + warm sunlit liquid dome specular + subtle Fresnel rim
  float diff = 0.62 + 0.38 * max(0.0, dot(N, lightDir3D));
  float spec = pow(max(0.0, dot(N, halfVec)), 16.0) * 0.30 * (0.35 + 0.65 * H);
  float fresnel = pow(1.0 - nz, 2.2) * 0.16;

  vec3 warmSheen = oklabToLinearOutput(vec3(0.985, 0.010, 0.042), useP3);
  vec3 opalRim = oklabToLinearOutput(vec3(0.920, -0.042, -0.028), useP3);
  vec3 baseCol = clamp(optA.rgb, 0.0, 1.4);

  vec3 surfaceCol;
  if (matClass > 0.88) {
    // 1.0 = Saturated luminous pearl accent bead (jewel-like spherical glow)
    vec3 jewelCore = baseCol * (0.86 + 0.28 * diff + 0.24 * H);
    surfaceCol = jewelCore + warmSheen * (spec * 1.15 + 0.10 * H) + opalRim * fresnel * 0.6;
  } else if (matClass > 0.50) {
    // 0.75 = Soft self-emitting global-illumination word light
    surfaceCol = mix(litBg, baseCol, 0.78) * (0.94 + 0.16 * H) + warmSheen * (spec * 0.75 + 0.08 * H);
  } else {
    // 0.25 = Translucent refractive liquid-crystal glyph (Beer-Lambert depth + sculpted dome)
    // Edges glow with delicate sunlit transmittance while spine core holds velvety lapis richness
    float opticalDepth = 0.56 + 0.44 * pow(H, 0.68);
    vec3 refractedTint = mix(litBg * mix(vec3(1.0), baseCol * 1.45, 0.65), baseCol, opticalDepth);
    surfaceCol = refractedTint * diff + warmSheen * spec + opalRim * fresnel;
  }

  return mix(litBg, clamp(surfaceCol, 0.0, 1.0), cov);
}
`;
