import { SITE_FIELDS } from '@genesis/protocol';
import type { Rgb } from './layers';

/** Cells along the side of one texel of the territory texture. */
export const TERRITORY_CELLS = 2;

/** Muted, evenly spaced hues. Amber is left to people and mint to trade. */
const COLOURS: readonly Rgb[] = [
  [122, 148, 214],
  [201, 108, 116],
  [150, 184, 98],
  [168, 122, 200],
  [98, 176, 204],
  [212, 136, 176],
  [128, 128, 224],
  [190, 120, 86],
  [112, 160, 128],
  [204, 188, 150],
  [156, 92, 148],
  [136, 170, 196],
];

/** Colour of a realm. Neighbours in time differ, and none ever changes. */
export function realmColour(id: number): Rgb {
  const base = COLOURS[(id * 5) % COLOURS.length] ?? [150, 150, 150];
  const shade = 1 - 0.13 * (Math.floor(id / COLOURS.length) % 3);
  return [base[0] * shade, base[1] * shade, base[2] * shade];
}

/**
 * Works out whose land is whose, for the terrain shader to draw.
 *
 * Every settlement holds the land around it, further out the more people it
 * has, and the strongest hold wins. The colour is the realm's. Alpha is the
 * lead over the strongest rival, or over nobody, so it falls to zero exactly
 * on a border and the graphics card can draw a smooth line from few texels.
 */
export function drawTerritory(
  sites: Float32Array,
  width: number,
  height: number,
  out: Uint8Array,
): void {
  const owner = new Uint32Array(width * height);
  const first = new Float32Array(width * height);
  const second = new Float32Array(width * height);
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    const [, x = 0, y = 0, people = 0] = sites.subarray(i, i + 4);
    const realm = sites[i + 9] ?? 0;
    if (realm === 0 || people === 0) continue;
    const reach = (9 + 3.2 * Math.sqrt(Math.min(people, 150))) / TERRITORY_CELLS;
    const [atX, atY] = [x / TERRITORY_CELLS - 0.5, y / TERRITORY_CELLS - 0.5];
    const right = Math.min(width - 1, Math.floor(atX + reach));
    const bottom = Math.min(height - 1, Math.floor(atY + reach));
    for (let ty = Math.max(0, Math.ceil(atY - reach)); ty <= bottom; ty++) {
      for (let tx = Math.max(0, Math.ceil(atX - reach)); tx <= right; tx++) {
        const hold = 1 - Math.hypot(tx - atX, ty - atY) / reach;
        const t = ty * width + tx;
        if (hold <= 0) continue;
        if (owner[t] === realm) {
          first[t] = Math.max(first[t] ?? 0, hold);
        } else if (hold > (first[t] ?? 0)) {
          second[t] = first[t] ?? 0;
          first[t] = hold;
          owner[t] = realm;
        } else {
          second[t] = Math.max(second[t] ?? 0, hold);
        }
      }
    }
  }
  for (let t = 0; t < owner.length; t++) {
    const realm = owner[t] ?? 0;
    if (realm === 0) {
      out.fill(0, t * 4, t * 4 + 4);
      continue;
    }
    out.set(realmColour(realm), t * 4);
    out[t * 4 + 3] = Math.min(255, Math.ceil(((first[t] ?? 0) - (second[t] ?? 0)) * 640));
  }
}
