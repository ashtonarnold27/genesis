import type { WorldData } from '@genesis/protocol';
import type { WorldView } from '@genesis/renderer';

/** Pictures are no wider than this, or a book would be too large to send. */
const WIDEST = 1500;

/** The map as it is now, without the emptiness around the world. */
export function pictureOf(view: WorldView, { width, height }: WorldData): string | null {
  const { camera } = view;
  if (!camera) return null;
  const { viewport, x, y, scale } = camera;
  const whole = document.createElement('canvas');
  const sharp = Math.min(2, globalThis.devicePixelRatio || 1);
  [whole.width, whole.height] = [viewport.width * sharp, viewport.height * sharp];
  view.paint(whole);
  const edge = (at: number, middle: number, size: number) =>
    Math.min(size, Math.max(0, (at - middle) * scale + size / 2));
  const [left, right] = [edge(0, x, viewport.width), edge(width, x, viewport.width)];
  const [top, bottom] = [edge(0, y, viewport.height), edge(height, y, viewport.height)];
  const share = Math.min(1, WIDEST / ((right - left) * sharp));
  const picture = document.createElement('canvas');
  picture.width = Math.max(1, Math.round((right - left) * sharp * share));
  picture.height = Math.max(1, Math.round((bottom - top) * sharp * share));
  const from = [left, top, right - left, bottom - top].map((n) => n * sharp) as [
    number,
    number,
    number,
    number,
  ];
  picture.getContext('2d')?.drawImage(whole, ...from, 0, 0, picture.width, picture.height);
  // Every browser can write this kind.
  return picture.toDataURL('image/jpeg', 0.85);
}
