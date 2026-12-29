/** Turns daylight into moonlight. `uNight` runs from 0 to 1. */
export const NIGHT = /* glsl */ `
uniform float uNight;

/** Little light, and mostly blue: eyes see hardly any colour in the dark. */
vec3 moonlit(vec3 day) {
  float light = dot(day, vec3(0.3, 0.6, 0.1));
  vec3 night = mix(vec3(light), day, 0.32) * vec3(0.20, 0.27, 0.42) + vec3(0.006, 0.010, 0.022);
  return mix(day, night, uNight * uNatural);
}
`;
