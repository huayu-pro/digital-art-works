// Kubelka-Munk physical subtractive pigment absorption/scattering mixing approximation

vec3 kmReflectanceToKS(vec3 R) {
  vec3 r = clamp(R, vec3(0.015), vec3(0.995));
  return ((1.0 - r) * (1.0 - r)) / (2.0 * r);
}

vec3 kmKSToReflectance(vec3 ks) {
  return 1.0 + ks - sqrt(max(ks * ks + 2.0 * ks, vec3(0.0)));
}

vec3 mixKubelkaMunk(vec3 basePigment, vec3 glazePigment, float amount) {
  vec3 ks = mix(kmReflectanceToKS(basePigment), kmReflectanceToKS(glazePigment), clamp(amount, 0.0, 1.0));
  return kmKSToReflectance(ks);
}
