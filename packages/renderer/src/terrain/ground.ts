/** Biomes below this number are water. */
const FIRST_LAND = 2;
const RADIUS = 3;

/**
 * Blends ground colours across biome borders, in place.
 *
 * Water cells are left out of the average. Otherwise sea colours would bleed
 * onto the coast, and the shader, which reads slightly around each point,
 * would show them on land.
 */
export function softenBorders(
  pixels: Uint8Array,
  biome: Uint8Array,
  width: number,
  height: number,
): void {
  const cells = width * height;
  let source = new Float32Array(cells * 5);
  for (let i = 0; i < cells; i++) {
    if ((biome[i] ?? 0) < FIRST_LAND) continue;
    for (let c = 0; c < 4; c++) source[i * 5 + c] = pixels[i * 4 + c] ?? 0;
    source[i * 5 + 4] = 1;
  }
  // Two rounds of box blur in each direction: a smooth, cheap falloff.
  for (let round = 0; round < 2; round++) {
    source = blurLines(source, width, height, 1, width);
    source = blurLines(source, height, width, width, 1);
  }
  for (let i = 0; i < cells; i++) {
    const weight = source[i * 5 + 4] ?? 0;
    if (weight < 0.001) continue;
    for (let c = 0; c < 4; c++) pixels[i * 4 + c] = (source[i * 5 + c] ?? 0) / weight;
  }
}

/** Blurs along lines of `length` cells, `step` apart in memory. */
function blurLines(
  source: Float32Array,
  length: number,
  lines: number,
  step: number,
  lineStep: number,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(source.length);
  const scale = 1 / (2 * RADIUS + 1);
  for (let line = 0; line < lines; line++) {
    for (let channel = 0; channel < 5; channel++) {
      const at = (i: number) =>
        source[(line * lineStep + Math.min(length - 1, Math.max(0, i)) * step) * 5 + channel] ?? 0;
      let sum = 0;
      for (let i = -RADIUS; i <= RADIUS; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        out[(line * lineStep + i * step) * 5 + channel] = sum * scale;
        sum += at(i + RADIUS + 1) - at(i - RADIUS);
      }
    }
  }
  return out;
}
