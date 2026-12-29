import {
  type Branch,
  type Change,
  DEEDS,
  type SavedTimeline,
  type WorldSettings,
} from '@genesis/protocol';
import { fromLink, toLink } from '../state/link';
import type { Save } from './store';

/** What the names of world files end in. */
export const ENDING = '.genesis';
const FORMAT = 'genesis-world';
/** Raise this when older copies of the page could not read the file. */
const VERSION = 1;
/** Far more than any world needs. A small file could unpack to gigabytes. */
const MOST_BYTES = 300_000_000;
const MOST_BRANCHES = 1000;

interface Header {
  format: typeof FORMAT;
  version: number;
  settings: WorldSettings;
  tick: number;
  camera: Save['camera'];
  current: number;
  branches: Branch[];
  /** Lengths of the byte strings after the header. The first is the present. */
  present: number;
  keyframes: { branch: number; tick: number; length: number }[];
}

/**
 * Packs a world with its whole history: the length of the header, the header
 * as JSON, then the snapshots, all compressed together.
 */
export function packWorld({ settings, tick, camera, snapshot, timeline }: Save): Promise<Blob> {
  const { current = 0, branches = [], keyframes = [] } = timeline ?? {};
  const header: Header = {
    format: FORMAT,
    version: VERSION,
    settings,
    tick,
    camera,
    current,
    branches,
    present: snapshot.length,
    keyframes: keyframes.map(({ branch, tick, bytes }) => ({ branch, tick, length: bytes.length })),
  };
  const text = new TextEncoder().encode(JSON.stringify(header));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, text.length, true);
  const whole = new Blob([size, text, snapshot, ...keyframes.map(({ bytes }) => bytes)]);
  return new Response(whole.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

/**
 * Reads a file that `packWorld` wrote. Files come from anywhere, so all that
 * the page relies on is checked. The engine checks the snapshots itself.
 */
export async function readWorld(file: Blob): Promise<Save> {
  const bytes = await unzip(file);
  if (bytes.length < 4) throw new Error('The file is too short');
  const length = new DataView(bytes.buffer).getUint32(0, true);
  const header: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)));
  if (!isRecord(header) || header.format !== FORMAT) throw new Error('This is not a world');
  if (header.version !== VERSION) throw new Error('A newer Genesis made this file');

  const settings = isRecord(header.settings)
    ? fromLink(toLink(header.settings as unknown as WorldSettings))
    : null;
  if (!settings) throw new Error('The world has no name');

  let at = 4 + length;
  const take = (count: unknown): Uint8Array<ArrayBuffer> => {
    if (!isWhole(count) || at + count > bytes.length) throw new Error('The file is cut short');
    at += count;
    return bytes.slice(at - count, at);
  };
  const snapshot = take(header.present);
  const branches = readBranches(header.branches);
  const known = new Set(branches.map(({ id }) => id));
  const keyframes = list(header.keyframes).map((entry) => {
    const { branch, tick, length } = entry;
    if (!isWhole(tick) || !isWhole(branch) || !known.has(branch)) throw new Error('A lost moment');
    return { branch, tick, bytes: take(length) };
  });
  const timeline: SavedTimeline = {
    current: isWhole(header.current) && known.has(header.current) ? header.current : 0,
    branches,
    // Finding the way back relies on their order.
    keyframes: keyframes.sort((a, b) => a.tick - b.tick),
  };
  return {
    id: 'file',
    savedAt: 0,
    tick: isWhole(header.tick) ? header.tick : 0,
    settings,
    snapshot,
    ...(branches.length > 0 ? { timeline } : {}),
    camera: readCamera(header.camera),
    thumbnail: null,
  };
}

async function unzip(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MOST_BYTES) {
      await reader.cancel();
      throw new Error('The file is too large');
    }
    parts.push(value);
  }
  const whole = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** Each branch must lead back to the first through earlier ones. */
function readBranches(value: unknown): Branch[] {
  const seen = new Set<number>();
  const entries = list(value);
  if (entries.length > MOST_BRANCHES) throw new Error('Too many branches');
  const branches = entries.map((entry): Branch => {
    const { id, parent, fork, end, name } = entry;
    const isFirst = id === 0 && parent === null;
    const isLater = isWhole(id) && isWhole(parent) && seen.has(parent) && !seen.has(id);
    if (!(isFirst ? seen.size === 0 : isLater)) throw new Error('A branch hangs in the air');
    if (!isWhole(fork) || !isWhole(end) || end < fork) throw new Error('A branch has no length');
    seen.add(id as number);
    return {
      id: id as number,
      parent: parent as number | null,
      fork,
      end,
      name: typeof name === 'string' ? name.slice(0, 60) : null,
      changes: list(entry.changes).map(readChange),
      alive: numbers(entry.alive),
      years: numbers(entry.years),
    };
  });
  for (const { changes } of branches) {
    if (changes.some(({ tick }, i) => i > 0 && tick < (changes[i - 1]?.tick ?? 0))) {
      throw new Error('Changes are out of order');
    }
  }
  return branches;
}

function readChange(entry: Record<string, unknown>): Change {
  const { kind, tick, ...rest } = entry;
  if (!isWhole(tick) || !DEEDS.includes(kind as (typeof DEEDS)[number])) {
    throw new Error('An unknown change');
  }
  const wanted = kind === 'climate' ? ['warmth', 'rainfall'] : ['x', 'y', 'radius', 'strength'];
  if (!wanted.every((key) => Number.isFinite(rest[key]))) throw new Error('A broken change');
  const kept = Object.fromEntries(wanted.map((key) => [key, rest[key]]));
  return { kind, tick, ...kept } as Change;
}

function readCamera(value: unknown): Save['camera'] {
  if (!isRecord(value)) return null;
  const [x, y, scale] = numbers([value.x, value.y, value.scale]);
  return x === undefined || y === undefined || !scale || scale < 0 ? null : { x, y, scale };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isWhole = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

function list(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error('A list is missing');
  return value;
}

function numbers(value: unknown): number[] {
  if (!Array.isArray(value) || !value.every(Number.isFinite))
    throw new Error('A number is missing');
  return value;
}
