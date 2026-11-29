precision highp float;

#include "../common/noise.glsl"

uniform sampler2D uSceneTex; // Live rendered opening section softly veiled through antique Song silk
uniform float uProgress;     // 0..1 brush stroke completion
uniform float uTime;
uniform float uAspect;
uniform vec2 uSplinePts[24]; // 24 authentic opening-peak ridge spline points in screen UV

in vec2 vUv;
out vec4 fragColor;

void main() {
  // Base aged Palace Museum silk canvas with delicate warp/weft weave
  vec3 silk = vec3(0.842, 0.782, 0.654);
  float warp = sin(vUv.x * 1180.0) * 0.0055;
  float weft = sin(vUv.y * 640.0) * 0.0045;
  float grain = (fbm3(vUv * vec2(14.0, 9.0)) - 0.5) * 0.018;
  vec3 col = silk + warp + weft + grain;

  // Translucent Song Xuan-paper veil over the real opening painting ("烟波初露")
  // Softly reveals the real painting on the left-center while keeping the right mounting calm pure silk for the title
  vec3 scenePreview = texture(uSceneTex, vUv).rgb;
  float mountFade = 1.0 - smoothstep(0.58, 0.74, vUv.x);
  float verticalVignette = smoothstep(0.02, 0.16, vUv.y) * (1.0 - smoothstep(0.84, 0.98, vUv.y));
  float mistBreathing = 0.88 + 0.12 * fbm3(vUv * vec2(4.2, 3.0) + vec2(-uTime * 0.018, 0.0));
  float veilReveal = clamp(mountFade * verticalVignette * mistBreathing * (0.26 + 0.14 * smoothstep(0.35, 1.0, uProgress)), 0.0, 0.42);
  col = mix(col, scenePreview, veilReveal);

  // Subtle Northern Song silk mounting divider brocade thread ("隔水金丝" separating painting field from right title colophon)
  float dividerLine = exp(-pow((vUv.x - 0.735) / 0.0008, 2.0));
  float dividerLine2 = exp(-pow((vUv.x - 0.742) / 0.0005, 2.0));
  vec3 brocadeTint = vec3(0.68, 0.60, 0.45);
  col = mix(col, brocadeTint, clamp((dividerLine * 0.42 + dividerLine2 * 0.24) * smoothstep(0.04, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 0.96, vUv.y)), 0.0, 0.5));

  // Smooth continuous Stone-Tao calligraphy ink stroke along the opening ridge silhouette (zero polygonal knots)
  float maxSeg = clamp(uProgress, 0.0, 1.0) * 23.0;
  float minDist = 10.0;
  float bestT = 0.0;

  for (int i = 0; i < 23; i++) {
    float fi = float(i);
    if (fi > maxSeg) break;
    float segFrac = clamp(maxSeg - fi, 0.0, 1.0);
    vec2 a = uSplinePts[i];
    vec2 b = mix(a, uSplinePts[i + 1], segFrac);

    vec2 p = vec2(vUv.x * uAspect, vUv.y);
    vec2 pa = p - vec2(a.x * uAspect, a.y);
    vec2 ba = vec2((b.x - a.x) * uAspect, b.y - a.y);
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    float d = length(pa - ba * h);

    if (d < minDist) {
      minDist = d;
      bestT = (fi + h * segFrac) / 23.0;
    }
  }

  // Smooth calligraphic brush pressure & silk-fiber feibai dry-brush (delicate Song ink contour along mountain crest)
  float tipTaper = smoothstep(0.0, 0.12, bestT) * (1.0 - smoothstep(0.84, 1.0, bestT) * 0.82);
  float cadence = 0.5 + 0.5 * sin(bestT * 10.0 + 0.6);
  float width = mix(0.0022, 0.0054, cadence) * (0.28 + 0.72 * tipTaper);
  float fiber = snoise(vec2(vUv.x * 280.0, vUv.y * 110.0));
  float dryBrush = smoothstep(-0.42, 0.45, fiber);

  float coreInk = smoothstep(width, width * 0.22, minDist) * mix(0.92, dryBrush, 0.42);
  float wetHalo = smoothstep(width * 3.4, width * 0.40, minDist) * 0.13;

  vec3 inkCol = vec3(0.19, 0.18, 0.15);
  vec3 haloCol = vec3(0.42, 0.38, 0.31);
  col = mix(col, haloCol, clamp(wetHalo * mountFade, 0.0, 0.22));
  col = mix(col, inkCol, clamp(coreInk * 0.56 * mountFade, 0.0, 0.62));

  fragColor = vec4(col, 1.0);
}
