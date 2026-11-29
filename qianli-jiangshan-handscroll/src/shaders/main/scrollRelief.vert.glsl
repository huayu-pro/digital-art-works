precision highp float;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform sampler2D uDepthTex;
uniform sampler2D uMaskTex;
uniform vec2 uScrollUvWindow; // x = left u, y = right u
uniform float uTime;
uniform float uScrollVelocity;
uniform float uReliefAmplitude; // Restrained <= 0.165 (25% Song calibration from 0.22)
uniform float uShearWave;       // Restrained silk shear <= 0.010

in vec3 position;
in vec2 uv;

out vec2 vUv;
out vec2 vScrollUV;
out float vReliefHeight;
out float vCurlShade;
out vec3 vViewPos;

float sampleBilateralDepth(vec2 suv) {
  float dC = texture(uDepthTex, suv).r;
  vec2 stepUv = vec2(0.0006, 0.0045);
  float acc = dC;
  float wSum = 1.0;

  vec2 offs[4];
  offs[0] = vec2( stepUv.x, 0.0);
  offs[1] = vec2(-stepUv.x, 0.0);
  offs[2] = vec2(0.0,  stepUv.y);
  offs[3] = vec2(0.0, -stepUv.y);

  for (int i = 0; i < 4; i++) {
    float dN = texture(uDepthTex, clamp(suv + offs[i], vec2(0.001), vec2(0.999))).r;
    float rangeW = exp(-abs(dN - dC) * 14.0);
    acc += dN * rangeW * 0.5;
    wSum += rangeW * 0.5;
  }
  return acc / wSum;
}

void main() {
  vUv = uv;
  // Map local dynamic window mesh uv.x [0..1] onto exact global scroll u range
  float scrollU = mix(uScrollUvWindow.x, uScrollUvWindow.y, uv.x);
  vScrollUV = vec2(clamp(scrollU, 0.001, 0.999), uv.y);

  vec4 mask = texture(uMaskTex, vScrollUV);
  // Strict water-level flatness lock so river reflections and wave equations remain optically distortion-free
  float waterLock = 1.0 - smoothstep(0.15, 0.45, mask.r);
  float smoothDepth = sampleBilateralDepth(vScrollUV);
  float reliefZ = smoothDepth * uReliefAmplitude * waterLock;

  // Subtle handscroll margin roll shading without pulling corners inward from viewport edges
  float edgeL = smoothstep(0.045, 0.0, uv.x);
  float edgeR = smoothstep(0.955, 1.0, uv.x);
  float edgeCurl = (edgeL * edgeL + edgeR * edgeR);
  float curlBackZ = -edgeCurl * 0.014;
  vCurlShade = 1.0 - edgeCurl * 0.045;

  // Subtle physical silk shear wave when tossing the handscroll rapidly (strictly capped <= 0.010)
  float shearZ = sin(uv.x * 11.0 - uTime * 4.2 + uv.y * 3.1) * clamp(uShearWave, -0.010, 0.010) * (1.0 - edgeCurl);

  vec3 pos = position;
  pos.z += reliefZ + curlBackZ + shearZ;

  vReliefHeight = reliefZ;
  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  vViewPos = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}
