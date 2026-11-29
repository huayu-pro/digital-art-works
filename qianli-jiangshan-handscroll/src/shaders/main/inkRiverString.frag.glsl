precision highp float;

uniform sampler2D uRidgeTex;      // 128x1 texture: R = authentic scroll mountain profile, G = 1D guqin string wave displacement
uniform float uScrollProgress;    // 0=rightmost start -> 1=leftmost end
uniform float uOpacity;
uniform float uNightMode;
uniform float uHoverX;            // -1 when idle, 0..1 screen X when hovering ribbon

in vec2 vUv;
out vec4 fragColor;

void main() {
  // Handscroll direction: right (vUv.x = 1.0) is Start (progress = 0.0), left (vUv.x = 0.0) is End (progress = 1.0)
  float ribbonMargin = smoothstep(0.04, 0.09, vUv.x) * (1.0 - smoothstep(0.91, 0.96, vUv.x));
  if (ribbonMargin < 0.005 || uOpacity < 0.005) discard;

  vec2 data = texture(uRidgeTex, vec2(vUv.x, 0.5)).rg;
  float ridgeProfile = data.r;        // 0..1 authentic six-section peak skyline
  float stringWave = (data.g - 0.5) * 0.42; // 1D plucked standing-wave displacement

  // Base silk-string centerline follows gentle mountain silhouette + live vibrating standing wave
  float centerY = 0.34 + ridgeProfile * 0.28 + stringWave;
  float distToString = abs(vUv.y - centerY);

  // Crisp ink-silk filament line + delicate misty mountain echo above
  float mainFilament = smoothstep(0.048, 0.012, distToString);
  float ridgeWash = smoothstep(centerY + 0.02, centerY - 0.16, vUv.y) * smoothstep(0.16, 0.34, vUv.y) * 0.14 * ridgeProfile;

  // Cinnabar boat dot gliding from right (progress=0) to left (progress=1)
  float boatX = mix(0.93, 0.07, clamp(uScrollProgress, 0.0, 1.0));
  vec2 boatData = texture(uRidgeTex, vec2(boatX, 0.5)).rg;
  float boatY = 0.34 + boatData.r * 0.28 + (boatData.g - 0.5) * 0.42;
  vec2 boatDiff = (vUv - vec2(boatX, boatY)) * vec2(16.0, 1.0);
  float boatDot = smoothstep(0.11, 0.045, length(boatDiff));
  float boatHalo = smoothstep(0.24, 0.08, length(boatDiff)) * 0.28;

  // Subtle ink touch glow near cursor when plucking string
  float hoverGlow = uHoverX >= 0.0 ? exp(-pow((vUv.x - uHoverX) * 14.0, 2.0)) * mainFilament * 0.35 : 0.0;

  vec3 inkCol = mix(vec3(0.18, 0.16, 0.13), vec3(0.88, 0.84, 0.74), uNightMode);
  vec3 cinnabarCol = mix(vec3(0.612, 0.173, 0.137), vec3(0.85, 0.45, 0.36), uNightMode);

  float lineAlpha = clamp(mainFilament * 0.42 + ridgeWash + hoverGlow, 0.0, 0.78);
  vec3 col = mix(inkCol, cinnabarCol, clamp(boatDot + boatHalo * 0.65, 0.0, 1.0));
  float alpha = clamp(max(lineAlpha, boatDot * 0.92 + boatHalo), 0.0, 0.95) * ribbonMargin * uOpacity;

  if (alpha < 0.005) discard;
  fragColor = vec4(col, alpha);
}
