/** Noise shared by the shaders. `noised` also returns the slope of the noise. */
export const NOISE = /* glsl */ `
float hash21(vec2 p) {
  uvec2 q = uvec2(ivec2(p)) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334677u;
  return float(n >> 8) * (1.0 / 16777216.0);
}

// Value noise in -1..1 (x) and its derivative (yz).
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  float value = a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y;
  return vec3(value * 2.0 - 1.0, 2.0 * du * (vec2(b - a, c - a) + k * u.yx));
}

const mat2 TURN = mat2(0.8, -0.6, 0.6, 0.8);
`;
