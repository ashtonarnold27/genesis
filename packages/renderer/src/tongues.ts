import { SPEECH_FIELDS } from '@genesis/protocol';
import type { Rgb } from './layers';
import { type Claim, drawClaims, reachOf } from './realms';

/**
 * Colour of a tongue. The engine gives every word and sound a pull in some
 * direction, so peoples who speak alike get colours that look alike. In OKLab,
 * directions are hues and equal steps look equally large.
 */
export function tongueColour(tintX: number, tintY: number): Rgb {
  const strength = Math.hypot(tintX, tintY);
  // Colours stay clear of grey, and of what a screen cannot show.
  const chroma = 0.055 + 0.095 * Math.min(1, strength);
  const [x, y] = strength > 0 ? [tintX / strength, tintY / strength] : [1, 0];
  const lightness = 0.7 + 0.05 * Math.min(1, strength) * x * y;
  return fromOklab(lightness, chroma * x, chroma * y);
}

function fromOklab(lightness: number, a: number, b: number): Rgb {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const encode = (value: number) => {
    const v = Math.min(1, Math.max(0, value));
    return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  };
  return [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Works out what is spoken on the land around every place with people. */
export function drawTongues(
  places: Float32Array,
  width: number,
  height: number,
  out: Uint8Array,
): void {
  const claims: Claim[] = [];
  for (let i = 0; i < places.length; i += SPEECH_FIELDS) {
    const [, x = 0, y = 0, people = 0, owner = 0, tintX = 0, tintY = 0] = places.subarray(
      i,
      i + SPEECH_FIELDS,
    );
    claims.push({ x, y, reach: reachOf(people), owner, colour: tongueColour(tintX, tintY) });
  }
  drawClaims(claims, width, height, out);
}
