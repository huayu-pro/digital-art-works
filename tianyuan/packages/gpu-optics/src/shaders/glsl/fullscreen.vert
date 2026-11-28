#version 300 es
precision highp float;
precision highp int;
out vec2 screen_uv;
void main() {
  vec2 points[3] = vec2[3](vec2(-1.0,-1.0),vec2(3.0,-1.0),vec2(-1.0,3.0));
  gl_Position = vec4(points[gl_VertexID],0.0,1.0);
  screen_uv = points[gl_VertexID] * 0.5 + 0.5;
}
