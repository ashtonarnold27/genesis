import { LAYERS, rampToGlsl } from '../layers';
import { NOISE } from './noise.glsl';

const ramps = LAYERS.flatMap((layer) =>
  layer.ramp ? [rampToGlsl(`${layer.id}Ramp`, layer.ramp)] : [],
).join('\n');

/** A rectangle over the whole screen. All positions are worked out per pixel. */
export const TERRAIN_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vScreen;
void main() {
  vScreen = vec2(aPosition.x, -aPosition.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

/**
 * Draws the land and water of the whole world in one pass.
 *
 * Units: `cell` positions, and `uPixel` cells per pixel. Detail finer than a
 * pixel is faded out rather than drawn, which prevents shimmer and saves work.
 */
export const TERRAIN_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vScreen;
out vec4 outColour;

uniform sampler2D uTerrain; // elevation km, slope east, slope south, shore distance
uniform sampler2D uClimate; // temperature, rainfall, sunlight, exposure
uniform sampler2D uGround;  // natural colour, tree cover
uniform sampler2D uBiomes;  // biome layer colour
uniform sampler2D uPlates;  // plate layer colour
uniform sampler2D uWeather; // snow, greenness, soil water, temperature departure

uniform sampler2D uLife;    // wild food, people, fields, trade

uniform sampler2D uRealms;  // colour of the realm, lead over its rivals

uniform vec2 uWorld;
uniform vec2 uCentre;
uniform vec2 uHalfView; // half the screen, in cells
uniform float uPixel;
uniform float uTime;
uniform float uClouds;
uniform float uNatural; // 1 on the terrain layer, 0 on data layers
uniform float uRealmsShown; // 1 on the realms layer, 0 elsewhere
uniform float uLayerFrom;
uniform float uLayerTo;
uniform float uLayerMix;

${NOISE}
${ramps}

// Smooth interpolation from four bilinear reads. Plain bilinear filtering
// shows every cell as a facet once light falls on it.
vec4 smoothRead(sampler2D map, vec2 cell) {
  vec2 p = cell - 0.5;
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / uWorld;
  vec2 b = (i + 1.5 + w3 / g1) / uWorld;
  return (texture(map, a) * g0.x + texture(map, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture(map, vec2(a.x, b.y)) * g0.x + texture(map, b) * g1.x) * g1.y;
}

// How visible a pattern of this many waves per cell is at the present zoom.
float visible(float frequency) {
  return 1.0 - smoothstep(0.18, 0.5, frequency * uPixel);
}

vec3 waterColour(vec2 cell, float depth, float shore, float bed, vec3 light, float cold) {
  vec3 deep = vec3(0.020, 0.062, 0.102);
  vec3 middle = vec3(0.036, 0.150, 0.215);
  vec3 shelf = vec3(0.105, 0.335, 0.385);
  vec3 colour = mix(deep, middle, exp(-depth * 0.75));
  colour = mix(colour, shelf, exp(-depth * 13.0));
  colour = mix(colour, vec3(0.30, 0.56, 0.54), 0.6 * exp(-depth * 60.0));
  colour *= 1.0 + bed;

  // Two wave trains crossing each other, only where they can be seen.
  float near = visible(1.4);
  if (near > 0.01) {
    vec2 drift = vec2(uTime * 0.16, uTime * 0.09);
    // Three turned directions, because a single one shows the noise grid.
    vec3 a = noised(TURN * cell * 0.9 + drift);
    vec3 b = noised(TURN * TURN * cell * 2.1 - drift * 1.7);
    vec3 c = noised(TURN * TURN * TURN * cell * 4.3 + drift * 2.6);
    vec2 slope = (a.yz * TURN * 0.40 + b.yz * TURN * TURN * 0.34
               + c.yz * TURN * TURN * TURN * 0.24 * visible(4.3));
    vec3 normal = normalize(vec3(-slope * 0.22, 1.0));
    float glint = pow(max(dot(normal, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0), 90.0);
    colour += near * (0.011 * dot(slope, light.xy) + 0.035 * glint * vec3(1.0, 0.95, 0.82));
  }

  // Swell runs along the coast and fades out to sea.
  float reach = max(uPixel * 1.6, 0.9);
  float lap = 0.5 + 0.5 * sin(shore * 4.2 / max(reach, 1.0) + uTime * 0.9 + 3.0 * noised(cell * 0.35).x);
  float foam = exp(shore / (reach * 0.55)) * (0.55 + 0.45 * lap);
  colour = mix(colour, vec3(0.66, 0.80, 0.80), clamp(foam, 0.0, 1.0) * 0.42 * (1.0 - 0.5 * near));

  float ice = smoothstep(-7.5, -13.0, cold + 3.0 * noised(TURN * cell * 0.045).x
    + 2.0 * noised(TURN * TURN * cell * 0.13).x + 1.4 * noised(TURN * cell * 0.4).x * visible(0.4));
  return mix(colour, vec3(0.70, 0.78, 0.83), ice * 0.8);
}

vec3 layerColour(int layer, vec2 cell, vec3 natural, float elevation, vec4 climate, float light, bool water) {
  if (layer == 0) return natural;
  vec2 uv = cell / uWorld;
  vec3 flatColour;
  if (layer == 1) flatColour = elevationRamp(elevation * 1000.0);
  else if (layer == 2) flatColour = temperatureRamp(climate.r * 80.0 - 40.0);
  else if (layer == 3) flatColour = rainfallRamp(climate.g * climate.g * 4500.0);
  else if (layer == 4) flatColour = texture(uBiomes, uv).rgb;
  else if (layer == 5) flatColour = texture(uPlates, uv).rgb;
  else if (layer == 6) flatColour = foodRamp(texture(uLife, uv).r * 100.0);
  else if (layer == 7) flatColour = fieldsRamp(texture(uLife, uv).b * 255.0 * 6.0);
  // Five steps of a byte are one person, in a region of 256 km².
  else if (layer == 8) flatColour = peopleRamp(texture(uLife, uv).g * 51.0 / 2.56);
  // One step of a byte is twenty days of food.
  else if (layer == 9) flatColour = tradeRamp(texture(uLife, uv).a * 5100.0);
  else flatColour = natural * 0.30 + vec3(0.020, 0.026, 0.034);
  if (!water) return flatColour * mix(0.62, 1.06, light);
  if (layer == 5) return mix(natural, flatColour, 0.42) * 0.8;
  // Under other layers the sea steps back so that the land reads first.
  return vec3(0.048, 0.070, 0.095) + 0.03 * smoothstep(-3.5, 0.0, elevation);
}

void main() {
  vec2 cell = uCentre + vScreen * uHalfView;
  // Borders in nature wander. Shifting reads by noise hides the cell grid.
  vec3 wander = noised(cell * 0.55);
  vec3 wander2 = noised(TURN * cell * 1.3 + 7.0);
  vec3 broad = noised(cell * 0.14 + 21.0);
  vec3 broad2 = noised(TURN * cell * 0.16 + 5.0);
  vec2 loose = cell + vec2(broad.x, broad2.x) * 2.6 + vec2(wander.x, wander2.x) * 1.5
             + vec2(wander2.y, wander.z) * 0.15;

  vec4 terrain = smoothRead(uTerrain, cell);
  vec4 climate = smoothRead(uClimate, cell);
  vec4 weather = texture(uWeather, cell / uWorld);
  float elevation = terrain.r;

  // Detail below the size of a cell: smaller hills, following the terrain.
  float steep = length(terrain.gb);
  vec2 rough = vec2(0.0);
  float texture0 = 0.0;
  {
    // Turned from the start, or the noise grid lines up with the map.
    vec2 p = TURN * cell * 0.8;
    float strength = 1.0;
    float frequency = 0.8;
    mat2 back = transpose(TURN);
    for (int i = 0; i < 5; i++) {
      float seen = visible(frequency);
      if (seen <= 0.0) break;
      vec3 n = noised(p);
      rough += back * n.yz * strength * seen;
      texture0 += n.x * strength * seen;
      p = TURN * p * 2.1;
      back = back * transpose(TURN);
      frequency *= 2.1;
      strength *= 0.62;
    }
  }

  float shore = terrain.a;
  float ragged = 0.42 * wander.x * visible(0.55) + 0.30 * wander2.x * visible(1.3) + 0.12 * texture0;
  shore += ragged * smoothstep(3.0, 0.5, abs(shore));
  float land = smoothstep(-0.75 * uPixel, 0.75 * uPixel, shore);
  bool water = land < 0.5;

  // Light from the north-west, warm where it falls and blue where it does not.
  vec3 light = normalize(vec3(-0.62, -0.68, 0.62));
  float closeness = smoothstep(0.5, 0.04, uPixel);
  vec2 slope = terrain.gb * mix(0.62, 0.42, closeness)
             + rough * (0.05 + 0.16 * smoothstep(0.1, 2.0, steep));
  vec3 normal = normalize(vec3(-slope, 1.0));
  float lambert = max(dot(normal, light), 0.0) / light.z;
  float sun = lambert * climate.b;
  float sky = 0.72 + 0.56 * climate.a;

  vec4 ground = texture(uGround, loose / uWorld);
  float trees = ground.a;
  vec3 colour = ground.rgb * ground.rgb; // Approximately linear light.

  // Broad and fine variation, so that no biome is one flat colour.
  float patches = noised(cell * 0.045).x * 0.6 + noised(cell * 0.17 + 3.0).x * 0.4;
  colour *= 1.0 + 0.16 * patches + 0.07 * texture0;
  colour = mix(colour, vec3(0.185, 0.165, 0.145), smoothstep(1.5, 4.2, steep) * 0.75 * (1.0 - 0.5 * trees));

  // Plants turn straw-coloured when it is cold or dry.
  float growing = weather.g;
  float plants = smoothstep(0.02, 0.10, colour.g - colour.r * 0.62);
  vec3 dormant = vec3(dot(colour, vec3(0.45, 0.5, 0.05))) * vec3(1.28, 1.04, 0.66);
  colour = mix(colour, dormant, plants * (1.0 - growing) * 0.55);
  colour *= mix(vec3(1.0), vec3(0.90, 0.99, 0.93), plants * growing);
  colour = mix(vec3(dot(colour, vec3(0.3, 0.6, 0.1))), colour, 0.84);

  // Tree crowns: small lit bumps, thinning out with the tree cover.
  float crowns = visible(5.0) * trees;
  if (crowns > 0.01 && !water) {
    vec3 crown = noised(cell * 5.0 + wander.yz * 0.2);
    vec3 small = noised(TURN * cell * 11.0);
    float cover = smoothstep(0.55, -0.25, crown.x * 0.7 + small.x * 0.3 - (trees - 0.55) * 1.6 + 0.2);
    float side = dot(crown.yz * 0.7 + small.yz * 0.3, light.xy);
    vec3 leaf = colour * (0.82 + 0.34 * clamp(side * 0.5 + small.x * 0.4, -0.9, 1.2));
    colour = mix(colour * 1.10, leaf, cover * crowns);
  }

  // Snow lies where it is cold now, and clings less to steep ground.
  float now = climate.r * 80.0 - 40.0 + (weather.a - 0.5) * 80.0;
  float patchy = 1.6 * wander.x * visible(0.55) + 1.4 * patches + 1.5 * texture0;
  float snow = max(smoothstep(1.0, -5.5, now + patchy) * smoothstep(0.0, 0.25, climate.g),
                   weather.r * smoothstep(9.0, -1.0, now + patchy));
  snow *= 1.0 - 0.55 * smoothstep(1.8, 4.5, steep + 0.5 * length(rough) * closeness);
  colour = mix(colour, vec3(0.66, 0.71, 0.77), snow * mix(0.94, 0.72, trees));

  vec3 sunColour = vec3(1.16, 1.06, 0.90);
  vec3 skyColour = vec3(0.30, 0.37, 0.50);
  colour *= sun * sunColour * 1.02 + sky * skyColour * 0.92;

  // Damp sand along the water.
  float beach = smoothstep(max(0.55, uPixel * 0.9), 0.0, shore) * (1.0 - snow) * smoothstep(2.4, 0.5, steep);
  colour = mix(colour, vec3(0.44, 0.38, 0.26) * (0.45 + 0.6 * sun), beach * 0.5);

  if (land < 1.0) {
    bool lake = elevation > 0.0 && terrain.a < 0.0;
    float depth = lake ? min(-shore * 0.012, 0.6) : max(-elevation, 0.0) + max(-shore, 0.0) * 0.002;
    // Faint relief on the sea floor.
    float across = texture(uTerrain, (cell + light.xy * 1.6) / uWorld).r - elevation;
    float bed = lake ? 0.0 : clamp(-across * 0.9, -0.22, 0.22);
    vec3 sea = waterColour(cell, depth, min(shore, 0.0), bed, light, now);
    colour = mix(sea, colour, land);
  }

  // Layers blend over each other when switched.
  float shade = clamp(0.62 * sun + 0.28 * sky, 0.0, 1.35);
  vec3 display = sqrt(max(colour, 0.0));
  // Compress the brightest tones, so that sunlit snow keeps its shape.
  display -= 0.5 * max(display - 0.68, 0.0);
  if (uLayerFrom + uLayerTo > 0.0) {
    vec3 from = layerColour(int(uLayerFrom), cell, display, elevation, climate, shade, water);
    vec3 to = layerColour(int(uLayerTo), cell, display, elevation, climate, shade, water);
    display = mix(from, to, uLayerMix);
  }

  // Whose land it is: a line along each border, and a tint within it.
  float ruled = max(uRealmsShown, 0.55 * uNatural);
  if (ruled > 0.01 && !water) {
    vec4 realm = texture(uRealms, (cell + vec2(wander.x, wander2.x) * 0.9 + vec2(broad.x, broad2.x) * 0.8) / uWorld);
    // Drawn about two pixels wide, whatever the zoom.
    float width = clamp(uPixel * 0.09, 0.025, 0.16);
    float inside = smoothstep(0.0, 0.02, realm.a);
    float line = inside * smoothstep(0.03 + width * 2.0, 0.03 + width, realm.a);
    float tint = inside * mix(0.05 * smoothstep(0.05, 0.3, uPixel), 0.46, uRealmsShown);
    vec3 tone = realm.rgb * mix(1.0, 0.6 + 0.7 * shade, 0.7);
    display = mix(display, tone, tint);
    display = mix(display, min(realm.rgb * 1.25, 1.0), line * ruled * mix(0.75, 0.95, uRealmsShown));
  }

  // High cloud drifts over the widest views and clears as you come closer.
  float high = uClouds * uNatural * smoothstep(0.10, 0.42, uPixel);
  if (high > 0.01) {
    vec2 q = cell * 0.0075 + vec2(-uTime * 0.0065, uTime * 0.0012);
    vec2 bend = vec2(noised(q * 1.7).x, noised(q * 1.7 + 9.0).x) * 0.22;
    float cloud = 0.0;
    float shadow = 0.0;
    float weight = 0.5;
    vec2 p = (q + bend) * 2.0;
    vec2 s = p + vec2(0.085, 0.10);
    for (int i = 0; i < 5; i++) {
      cloud += weight * noised(p).x;
      if (i < 3) shadow += weight * noised(s).x;
      p = TURN * p * 2.15;
      s = TURN * s * 2.15;
      weight *= 0.52;
    }
    cloud = smoothstep(0.10, 0.62, cloud);
    shadow = smoothstep(0.10, 0.62, shadow);
    display *= 1.0 - 0.22 * shadow * high;
    display = mix(display, vec3(0.86, 0.89, 0.92), cloud * 0.36 * high);
  }

  // The map dissolves into the dark at its edge.
  vec2 corner = abs(cell - 0.5 * uWorld) - 0.5 * uWorld + 90.0;
  float outside = length(max(corner, 0.0)) - 90.0 + 16.0 * noised(cell * 0.03).x;
  display = mix(display, vec3(0.031, 0.046, 0.066), smoothstep(-38.0, 14.0, outside));
  display *= 1.0 - 0.16 * smoothstep(0.65, 1.55, length(vScreen));

  // A little noise hides banding in the dark water.
  display += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
  outColour = vec4(display, 1.0);
}`;
