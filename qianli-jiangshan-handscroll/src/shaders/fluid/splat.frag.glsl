precision highp float;

uniform sampler2D uTargetTex;
uniform vec2 uPointA;
uniform vec2 uPointB;
uniform vec3 uSplatValue;
uniform float uRadius;
uniform float uAspect;
uniform float uMode; // 0 = additive, 1 = soft clamped scalar density

in vec2 vUv;
out vec4 fragColor;

float capsuleDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec4 base = texture(uTargetTex, vUv);
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 a = vec2(uPointA.x * uAspect, uPointA.y);
  vec2 b = vec2(uPointB.x * uAspect, uPointB.y);

  float d = capsuleDist(p, a, b);
  float falloff = exp(-(d * d) / max(uRadius * uRadius, 1e-6));

  vec3 added = base.rgb + uSplatValue * falloff;
  // Soft tanh clamp when in density mode so mist/ink never blows out to white
  vec3 softDensity = mix(added, tanh(added), step(0.5, uMode));
  fragColor = vec4(softDensity, 1.0);
}
