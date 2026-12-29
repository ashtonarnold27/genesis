import { type Branch, DEFAULT_SETTINGS, type WorldSettings, YEAR_FIELDS } from '@genesis/protocol';
import type { Save } from './store';

/** Written by `scripts/make-showcase.mjs`. Not every copy of the page has it. */
const ADDRESS = 'worlds/showcase.bin';

interface Header {
  seed: string;
  /** Settings that are not the usual ones. */
  settings: Partial<WorldSettings>;
  /** See `YEAR_FIELDS`. */
  years: number[];
  /** Moments of its history, and then the present. */
  parts: { tick: number; length: number }[];
}

export async function hasShowcase(): Promise<boolean> {
  try {
    const answer = await fetch(ADDRESS, { method: 'HEAD' });
    // Some servers answer with the page itself when a file is missing.
    return answer.ok && !answer.headers.get('content-type')?.startsWith('text/html');
  } catch {
    return false;
  }
}

/** Fetches a world that has grown old already, in the shape of a save. */
export async function loadShowcase(): Promise<Save> {
  const answer = await fetch(ADDRESS);
  if (!answer.ok || !answer.body) throw new Error('The old world could not be loaded');
  const plain = answer.body.pipeThrough(new DecompressionStream('gzip'));
  return unpack(await new Response(plain).arrayBuffer());
}

export function unpack(file: ArrayBuffer): Save {
  const length = new DataView(file).getUint32(0, true);
  const text = new TextDecoder().decode(new Uint8Array(file, 4, length));
  const { seed, settings, years, parts } = JSON.parse(text) as Header;
  let from = 4 + length;
  const moments = parts.map(({ tick, length }) => {
    const bytes = new Uint8Array(file.slice(from, from + length));
    from += length;
    return { branch: 0, tick, bytes };
  });
  const present = moments.pop();
  if (!present) throw new Error('The old world is empty');
  const branch: Branch = {
    id: 0,
    parent: null,
    fork: 0,
    end: present.tick,
    name: null,
    changes: [],
    alive: years.filter((_, i) => i % YEAR_FIELDS.length === 0),
    years,
  };
  return {
    id: 'showcase',
    savedAt: 0,
    tick: present.tick,
    settings: { ...DEFAULT_SETTINGS, ...settings, seed },
    snapshot: present.bytes,
    timeline: { current: 0, branches: [branch], keyframes: moments },
    camera: null,
    thumbnail: null,
  };
}
