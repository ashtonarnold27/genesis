import { type Change, DEEDS, type Destination, type WorldSettings } from '@genesis/protocol';
import { LAYERS, type LayerId } from '@genesis/renderer';
import { fromLink, toLink } from './link';

/** What the map shows: its centre, how close it is, and the layer. */
export interface Look {
  x: number;
  y: number;
  scale: number;
  layer: LayerId;
}

/** A day in the life of a world, and where to look. */
export interface MomentLink {
  settings: WorldSettings;
  destination: Destination | null;
  look: Look | null;
  /** Whether the link speaks of a day, but not in a way that can be read. */
  damaged: boolean;
}

/** Nobody waits longer than it takes to get here. */
const LAST_DAY = 1000 * 360;
/** Some programs cut off addresses that are longer. */
const LONGEST = 8000;

/**
 * In how many steps each number is usually set. A number that fits is written
 * as the steps since the last one of its kind, which in a stroke is one byte.
 */
const STEPS = { x: 8, y: 8, radius: 2, strength: 64, warmth: 2, rainfall: 20 } as const;
type Field = keyof typeof STEPS;
const CLIMATE: Field[] = ['warmth', 'rainfall'];
const ACT: Field[] = ['x', 'y', 'radius', 'strength'];
const fresh = (): Record<Field, number> => ({
  ...{ x: 0, y: 0, radius: 0, strength: 0 },
  ...{ warmth: 0, rainfall: 0 },
});
/** Announces a number that is written in full, because it lies between steps. */
const IN_FULL = 1;

/** Moves a place or a strength to the nearest step, so that links stay short. */
export const toStep = (field: Field, value: number) =>
  Math.round(value * STEPS[field]) / STEPS[field];

/** Writes a history so that it fits into a link. The engine knows `f32` only. */
export function pack(changes: Change[]): string {
  const bytes: number[] = [];
  const whole = (value: number) => {
    let left = value;
    for (; left > 127; left = Math.floor(left / 128)) bytes.push((left % 128) + 128);
    bytes.push(left);
  };
  const last = fresh();
  let day = 0;
  for (const change of changes) {
    whole(DEEDS.indexOf(change.kind));
    whole(change.tick - day);
    day = change.tick;
    const values = change as unknown as Record<Field, number>;
    for (const field of change.kind === 'climate' ? CLIMATE : ACT) {
      const value = Math.fround(values[field]);
      const steps = Math.round(value * STEPS[field]);
      if (Math.fround(steps / STEPS[field]) === value) {
        const by = steps - last[field];
        last[field] = steps;
        // Even numbers go up, and odd ones go down. One is never needed.
        whole(by < 0 ? -2 * by + 1 : 2 * by);
      } else {
        whole(IN_FULL);
        bytes.push(...new Uint8Array(new Float32Array([value]).buffer));
      }
    }
  }
  const text = btoa(bytes.map((byte) => String.fromCharCode(byte)).join(''));
  return text.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Reads what `pack` wrote. Throws if it is anything else. */
export function unpack(text: string): Change[] {
  const letters = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const view = new DataView(Uint8Array.from(letters, (letter) => letter.charCodeAt(0)).buffer);
  let at = 0;
  // Reading past the end throws as well.
  const whole = () => {
    let value = 0;
    for (let place = 1; place < 2 ** 35; place *= 128) {
      const byte = view.getUint8(at++);
      value += (byte % 128) * place;
      if (byte < 128) return value;
    }
    throw new Error('Too large');
  };
  const last = fresh();
  const number = (field: Field) => {
    const code = whole();
    if (code === IN_FULL) {
      const value = view.getFloat32(at, true);
      at += 4;
      if (!Number.isFinite(value)) throw new Error('Not a number');
      return value;
    }
    last[field] += code % 2 ? -(code - 1) / 2 : code / 2;
    return Math.fround(last[field] / STEPS[field]);
  };
  const changes: Change[] = [];
  let tick = 0;
  while (at < view.byteLength) {
    const kind = DEEDS[whole()];
    if (!kind) throw new Error('Nothing that can be done');
    tick += whole();
    if (tick > LAST_DAY) throw new Error('Too far away');
    if (kind === 'climate') {
      changes.push({ tick, kind, warmth: number('warmth'), rainfall: number('rainfall') });
    } else {
      const [x, y] = [number('x'), number('y')];
      changes.push({ tick, kind, x, y, radius: number('radius'), strength: number('strength') });
    }
  }
  return changes;
}

/** The part of a link after `#`, or null if too much was done to fit into one. */
export function toMomentLink(
  settings: WorldSettings,
  { tick, changes, hash }: Destination,
  look: Look | null,
): string | null {
  const params = new URLSearchParams({ day: String(tick), print: hash });
  if (changes.length > 0) params.set('done', pack(changes));
  if (look) {
    const { x, y, scale, layer } = look;
    // Dots and letters need no escaping in an address, unlike commas.
    params.set('look', [Math.round(x), Math.round(y), scale.toFixed(2), layer].join('_'));
  }
  const link = `${toLink(settings)}&${params}`;
  return link.length > LONGEST ? null : link;
}

/** Reads any link to a world. Links come from anywhere, so nothing is trusted. */
export function fromMomentLink(hash: string): MomentLink | null {
  const settings = fromLink(hash);
  if (!settings) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const look = readLook(params.get('look'), settings);
  if (!params.has('day')) return { settings, destination: null, look, damaged: false };
  try {
    const tick = Number(params.get('day'));
    const print = params.get('print') ?? '';
    if (!Number.isInteger(tick) || tick < 0 || tick > LAST_DAY) throw new Error('No such day');
    const changes = unpack(params.get('done') ?? '');
    if ((changes.at(-1)?.tick ?? 0) > tick) throw new Error('Not done yet');
    return { settings, destination: { tick, changes, hash: print }, look, damaged: false };
  } catch {
    return { settings, destination: null, look: null, damaged: true };
  }
}

function readLook(text: string | null, { width, height }: WorldSettings): Look | null {
  const [x, y, scale, name] = text?.split('_') ?? [];
  const layer = LAYERS.find(({ id }) => id === name)?.id;
  const [across, down, close] = [Number(x), Number(y), Number(scale)];
  const inside = across >= 0 && across <= width && down >= 0 && down <= height;
  return layer && inside && close > 0 && close < 1000
    ? { x: across, y: down, scale: close, layer }
    : null;
}
