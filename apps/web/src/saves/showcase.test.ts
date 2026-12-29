import { YEAR_FIELDS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { unpack } from './showcase';

describe('unpack', () => {
  it('turns the packed file into a save with a past', () => {
    const years = Array.from({ length: 2 * YEAR_FIELDS.length }, (_, i) => i);
    const parts = [
      { tick: 360, length: 2 },
      { tick: 700, length: 3 },
    ];
    const header = new TextEncoder().encode(
      JSON.stringify({ seed: 'old', settings: { islands: 1 }, years, parts }),
    );
    const file = new Uint8Array(4 + header.length + 5);
    new DataView(file.buffer).setUint32(0, header.length, true);
    file.set(header, 4);
    file.set([1, 2, 3, 4, 5], 4 + header.length);

    const save = unpack(file.buffer);
    expect(save.settings.seed).toBe('old');
    expect(save.settings.islands).toBe(1);
    expect(save.tick).toBe(700);
    expect([...save.snapshot]).toEqual([3, 4, 5]);
    expect(save.timeline?.keyframes.map(({ tick, bytes }) => [tick, ...bytes])).toEqual([
      [360, 1, 2],
    ]);
    expect(save.timeline?.branches[0]?.alive).toEqual([0, YEAR_FIELDS.length]);
  });
});
