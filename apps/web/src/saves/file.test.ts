import { type Branch, DEFAULT_SETTINGS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { packWorld, readWorld } from './file';
import type { Save } from './store';

const branch = (id: number, parent: number | null, more: Partial<Branch> = {}): Branch => ({
  id,
  parent,
  fork: 0,
  end: 720,
  name: null,
  changes: [],
  alive: [120, 130],
  years: [],
  ...more,
});

const save = (branches: Branch[]): Save => ({
  id: 'here',
  savedAt: 5,
  tick: 720,
  settings: { seed: 'ember coast & more', ...DEFAULT_SETTINGS, land: 0.35, plates: 9 },
  snapshot: new Uint8Array([1, 2, 3]),
  timeline: {
    current: 1,
    branches,
    keyframes: [
      { branch: 0, tick: 360, bytes: new Uint8Array([4, 5]) },
      { branch: 1, tick: 400, bytes: new Uint8Array([6]) },
    ],
  },
  camera: { x: 1, y: 2, scale: 3 },
  thumbnail: null,
});

const history = [
  branch(0, null),
  branch(1, 0, {
    fork: 380,
    name: 'Drier',
    changes: [
      { kind: 'climate', tick: 380, warmth: -1, rainfall: 0.5 },
      { kind: 'meteor', tick: 390, x: 10, y: 20, radius: 6, strength: 1 },
    ],
  }),
];

const gzip = (text: Uint8Array<ArrayBuffer>) =>
  new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();

describe('world files', () => {
  it('come back as they were', async () => {
    const given = save(history);
    const { id, savedAt, ...read } = await readWorld(await packWorld(given));
    expect({ ...given, ...read }).toEqual(given);
  });

  it('are refused when the history makes no sense', async () => {
    const climate = { kind: 'climate', warmth: 0, rainfall: 1 } as const;
    const broken: Branch[][] = [
      [branch(1, 0)],
      [branch(0, null), branch(1, 2)],
      [branch(0, null), branch(1, 1)],
      [branch(0, null), branch(1, 0), branch(1, 0)],
      [branch(0, null, { fork: 900 }), branch(1, 0)],
      [
        branch(0, null),
        branch(1, 0, {
          changes: [
            { ...climate, tick: 9 },
            { ...climate, tick: 8 },
          ],
        }),
      ],
      [branch(0, null), branch(1, 0, { changes: [{ ...climate, tick: 9, warmth: Number.NaN }] })],
    ];
    for (const branches of broken) {
      await expect(readWorld(await packWorld(save(branches)))).rejects.toThrow();
    }
  });

  it('are refused when they are something else, or damaged', async () => {
    await expect(readWorld(new Blob(['hello']))).rejects.toThrow();
    await expect(readWorld(await gzip(new Uint8Array(2)))).rejects.toThrow();
    await expect(readWorld(await gzip(new Uint8Array(400).fill(255)))).rejects.toThrow();
    const whole = await packWorld(save(history));
    await expect(readWorld(whole.slice(0, whole.size - 20))).rejects.toThrow();
  });
});
